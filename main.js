const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const { createArchiveStore } = require('./server/historical-archive-store');

const APP_NAME = 'StormLens Archive';
const MAX_FETCH_URL_LENGTH = 600;
const MAX_SAVE_BYTES = 5 * 1024 * 1024;
const ALLOWED_SAVE_EXTENSIONS = new Set(['html', 'htm', 'md', 'txt', 'json', 'csv']);
const CLOUDML_FORECAST_ROUTE = '/api/cloudml/forecast';
const CLOUDML_STATUS_ROUTE = '/api/cloudml/status';
const CLOUDML_SCHEMA_VERSION = 'cloudmlForecast.v1';
const DATA_DEFINITION_SCHEMA_VERSION = 'dataDefinition.v3.historical';
const CLOUDML_PROMPT_TEMPLATE_VERSION = 'mission-shield-historical-backtest-prompt-v1';
const CLOUDML_MODULE_VERSION = 'cloudmlGemini.v1';
const GEMINI_PROVIDER_ML_ROUTE = '/api/provider-ml/forecast';
const GEMINI_PROVIDER_ML_SCHEMA_VERSION = 'geminiProviderMl.v1';
const GEMINI_PROVIDER_ML_MODULE_VERSION = 'geminiProviderMl.v1';
const GEMINI_PROVIDER_ML_PROMPT_TEMPLATE_VERSION = 'mission-shield-gemini-provider-ml-v1';
const CLOUDML_MANDATORY_LIMIT = 'Training-grade archive explanation only. Current/live data is excluded; verify official NOAA SWPC/authorized products and mission procedures before real decisions.';
const DEFAULT_GEMINI_FORECAST_MODEL = 'gemini-3.6-flash';
const GEMINI_GENERATE_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const CLOUDML_PROXY_ORIGIN = process.env.CLOUDML_PROXY_ORIGIN || 'https://api.your-mission-shield-domain.example';
const MAX_CLOUDML_REQUEST_BYTES = 900 * 1024;
const CLOUDML_TIMEOUT_MS = Math.min(Math.max(Number(process.env.CLOUDML_TIMEOUT_MS) || 45000, 5000), 120000);

// Patched by 2026-09-01.archive-progress-cancel-v1: archive download progress/cancel IPC.
let archiveCancelState = { cancelled: false, cancelledAtUtc: null };

function archiveProgressPublicPayload(payload = {}) {
  return {
    ...payload,
    cancellable: payload.cancellable !== false && payload.status === 'running',
    cancelled: Boolean(payload.cancelled || archiveCancelState.cancelled)
  };
}

function emitArchiveProgress(payload = {}) {
  if (payload.phase === 'start' || payload.phase === 'operation-start') {
    archiveCancelState = { cancelled: false, cancelledAtUtc: null };
  }
  const publicPayload = archiveProgressPublicPayload(payload);
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (!win.isDestroyed()) win.webContents.send('archive-progress', publicPayload);
    } catch {
      // Ignore renderer-progress delivery failures.
    }
  }
}

const archiveStore = createArchiveStore({
  getUserData: () => app.getPath('userData'),
  progressSink: emitArchiveProgress,
  isCancelled: () => archiveCancelState.cancelled
});

// Patched by 2026-09-01.debug-logs-canvas-v1: terminal diagnostics.
const SHIELD_DEBUG = ['1', 'true', 'yes', 'debug'].includes(String(process.env.SHIELD_DEBUG || '').toLowerCase());

function safeJsonForLog(value) {
  const seen = new WeakSet();
  return JSON.stringify(value, (key, item) => {
    if (!item || typeof item !== 'object') return item;
    if (seen.has(item)) return '[Circular]';
    seen.add(item);
    if (Array.isArray(item) && item.length > 12) {
      return [...item.slice(0, 12), `... ${item.length - 12} more`];
    }
    return item;
  }, 2);
}

function summarizeArchiveAutoDownload(autoDownload = {}) {
  const data = autoDownload?.data || {};
  const attempts = Array.isArray(autoDownload?.attempts) ? autoDownload.attempts : [];
  const dataAttempts = Array.isArray(data?.attempts) ? data.attempts : [];
  const warnings = Array.isArray(data?.warnings) ? data.warnings : [];
  const series = data?.series || {};
  const seriesCounts = Object.fromEntries(Object.entries(series)
    .filter(([, value]) => Array.isArray(value))
    .map(([key, value]) => [key, value.length]));
  return {
    enabled: autoDownload?.enabled,
    requestEnabled: autoDownload?.requestEnabled,
    statusBootstrapAllowed: autoDownload?.statusBootstrapAllowed,
    defaultGfzKpEnabled: autoDownload?.defaultGfzKpEnabled,
    defaultCdawebOmniEnabled: autoDownload?.defaultCdawebOmniEnabled,
    defaultSwpcRecentEnabled: autoDownload?.defaultSwpcRecentEnabled,
    configuredUrl: autoDownload?.configuredUrl,
    ok: autoDownload?.ok,
    skipped: autoDownload?.skipped,
    reason: autoDownload?.reason,
    source: autoDownload?.source,
    missingMetrics: autoDownload?.missingMetrics,
    requestedDownloadMetrics: autoDownload?.requestedDownloadMetrics,
    nceiSwpcDailyMaxDays: autoDownload?.nceiSwpcDailyMaxDays,
    writableArchivePath: autoDownload?.writableArchivePath,
    loadedRows: data?.loadedRows,
    archiveAsOfUtc: data?.archiveAsOfUtc,
    downloadSources: data?.downloadSources,
    seriesCounts,
    warningCount: warnings.length,
    warnings: warnings.slice(0, 8),
    attempts: attempts.concat(dataAttempts).slice(0, 24).map((attempt) => ({
      source: attempt?.source,
      ok: attempt?.ok,
      message: attempt?.message,
      url: attempt?.url
    }))
  };
}

function summarizeArchiveIpcResult(result) {
  const seriesCounts = Object.fromEntries(Object.entries(result?.series || {})
    .filter(([, value]) => Array.isArray(value))
    .map(([key, value]) => [key, value.length]));
  const coverage = Object.fromEntries(Object.entries(result?.coverage || {})
    .map(([key, value]) => [key, {
      status: value?.status,
      selectedPointCount: value?.selectedPointCount,
      expectedPointCount: value?.expectedPointCount,
      coveragePct: value?.coveragePct,
      selectedStartUtc: value?.selectedStartUtc,
      selectedEndUtc: value?.selectedEndUtc,
      warnings: value?.warnings
    }]));
  return {
    ok: result?.ok,
    status: result?.status,
    archiveAsOfUtc: result?.archiveAsOfUtc,
    analysisAsOfUtc: result?.analysisAsOfUtc,
    request: result?.request,
    seriesCounts,
    coverage,
    autoDownload: summarizeArchiveAutoDownload(result?.autoDownload),
    message: result?.message,
    error: result?.error
  };
}

function summarizeForecastIpcPayload(payload = {}) {
  const dd = payload?.dataDefinition || {};
  const coverage = dd?.sourceCoverage || {};
  const coverageSummary = Object.fromEntries(Object.entries(coverage)
    .map(([key, value]) => [key, {
      status: value?.status,
      coveragePct: value?.coveragePct,
      selectedPointCount: value?.selectedPointCount,
      expectedPointCount: value?.expectedPointCount
    }]));
  const digest = payload?.selectedSeriesDigest || {};
  return {
    schemaVersion: payload?.schemaVersion,
    runId: payload?.runId,
    analysisAsOfUtc: payload?.analysisAsOfUtc,
    archiveAsOfUtc: payload?.archiveAsOfUtc,
    currentDataExcluded: payload?.currentDataExcluded,
    futureRowsExcludedFromInputs: payload?.futureRowsExcludedFromInputs,
    horizonHours: dd?.outlook?.horizonHours,
    timeRange: dd?.timeRange?.label,
    interval: dd?.dataInterval?.label,
    featureWindowMinutes: dd?.featureWindow?.effectiveMinutes,
    featureKeys: Object.keys(payload?.featureVector || {}).slice(0, 48),
    deterministicModelKeys: Object.keys(payload?.deterministicModels || {}).slice(0, 24),
    seriesDigestKeys: Object.keys(digest).filter(key => !key.startsWith("_")).slice(0, 24),
    coverageSummary
  };
}

function summarizeForecastIpcResult(result = {}) {
  const model = result?.model || result?.forecast || {};
  return {
    ok: result?.ok,
    status: result?.status,
    error: result?.error,
    providerError: result?.providerError,
    runId: result?.runId || model?.modelRunId || model?.runId,
    schemaVersion: model?.schemaVersion,
    modelId: model?.modelId,
    probability: model?.probability,
    probabilityBand: model?.probabilityBand,
    confidence: model?.confidence,
    topContributorCount: Array.isArray(model?.topContributors) ? model.topContributors.length : undefined,
    rationaleCount: Array.isArray(model?.rationale) ? model.rationale.length : undefined,
    uncertaintyCount: Array.isArray(model?.uncertainty) ? model.uncertainty.length : undefined,
    safeFallback: result?.safeFallback,
    route: model?.provenance?.route
  };
}

function debugMainLog(label, value) {
  if (!SHIELD_DEBUG) return;
  try {
    console.log(`[shield-debug] ${label}: ${safeJsonForLog(value)}`);
  } catch (error) {
    console.log(`[shield-debug] ${label}:`, value);
  }
}


function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 930,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: '#06162f',
    title: APP_NAME,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL();
    if (url !== current && !url.startsWith('file://')) event.preventDefault();
  });

  win.once('ready-to-show', () => win.show());
  win.loadFile('index.html');
  if (SHIELD_DEBUG) {
    win.webContents.openDevTools({ mode: 'detach' });
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function isAllowedUrl(url) {
  if (typeof url !== 'string' || url.length > MAX_FETCH_URL_LENGTH) return false;
  try {
    const u = new URL(url);
    let cloudMlProxyOrigin = '';
    try {
      cloudMlProxyOrigin = new URL(CLOUDML_PROXY_ORIGIN).origin;
    } catch {
      cloudMlProxyOrigin = '';
    }
    if (u.protocol !== 'https:') return false;

    // Historical-only build: renderer fetch-json is not a live data path.
    // It is retained only for the optional app-owned CloudML proxy origin.
    // NOAA/SWPC rolling feeds and generic NASA endpoints are intentionally
    // not allow-listed here; historical data comes through the archive IPC layer.
    return Boolean(cloudMlProxyOrigin && u.origin === cloudMlProxyOrigin);
  } catch {
    return false;
  }
}

function normalizeFilters(filters) {
  if (!Array.isArray(filters)) return [{ name: 'Text', extensions: ['txt'] }];
  return filters.slice(0, 5).map(filter => {
    const name = typeof filter?.name === 'string' && filter.name.length <= 60 ? filter.name : 'Text';
    const extensions = Array.isArray(filter?.extensions)
      ? filter.extensions
          .map(ext => String(ext || '').toLowerCase().replace(/[^a-z0-9]/g, ''))
          .filter(ext => ALLOWED_SAVE_EXTENSIONS.has(ext))
          .slice(0, 5)
      : ['txt'];
    return { name, extensions: extensions.length ? extensions : ['txt'] };
  });
}

function safeDefaultPath(defaultPath) {
  const clean = typeof defaultPath === 'string' && defaultPath.length <= 160
    ? defaultPath.replace(/[\\/:*?"<>|]/g, '-')
    : 'mission-shield-export.txt';
  const ext = path.extname(clean).replace('.', '').toLowerCase();
  return ALLOWED_SAVE_EXTENSIONS.has(ext) ? clean : `${clean}.txt`;
}

function cloudMlStatusPayload() {
  const configured = Boolean(process.env.GEMINI_API_KEY);
  const modelId = process.env.GEMINI_FORECAST_MODEL || DEFAULT_GEMINI_FORECAST_MODEL;
  return {
    configured,
    status: configured ? 'ready' : 'not-configured',
    provider: 'gemini',
    modelId,
    route: CLOUDML_FORECAST_ROUTE,
    statusRoute: CLOUDML_STATUS_ROUTE,
    schemaVersion: CLOUDML_SCHEMA_VERSION,
    promptTemplateVersion: CLOUDML_PROMPT_TEMPLATE_VERSION,
    moduleVersion: CLOUDML_MODULE_VERSION,
    providerMl: {
      route: GEMINI_PROVIDER_ML_ROUTE,
      schemaVersion: GEMINI_PROVIDER_ML_SCHEMA_VERSION,
      moduleVersion: GEMINI_PROVIDER_ML_MODULE_VERSION,
      promptTemplateVersion: GEMINI_PROVIDER_ML_PROMPT_TEMPLATE_VERSION,
      modelId: process.env.GEMINI_ML_MODEL || modelId,
      modelVariable: 'GEMINI_ML_MODEL'
    },
    proxyOrigin: CLOUDML_PROXY_ORIGIN,
    timeoutMs: CLOUDML_TIMEOUT_MS,
    environment: {
      apiKeyConfigured: configured,
      modelVariable: 'GEMINI_FORECAST_MODEL',
      timeoutVariable: 'CLOUDML_TIMEOUT_MS'
    },
    limitations: [
      'CloudML/Gemini is an optional historical/backtest explanation layer, not an official forecast or measurement model.',
      'Provider secrets are read only in the Electron main/backend process.',
      'Renderer code must not call Gemini directly.'
    ]
  };
}

function cloudMlRunId() {
  return `cloudml-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function byteLengthJson(value) {
  return Buffer.byteLength(JSON.stringify(value || {}), 'utf8');
}

function limitedText(value, max = 1200) {
  const text = String(value ?? '');
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

function validateCloudMlRequest(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid CloudML request payload.');
  if (byteLengthJson(payload) > MAX_CLOUDML_REQUEST_BYTES) throw new Error('CloudML request payload is too large.');

  const { dataDefinition, deterministicModels, featureVector, selectedSeriesDigest, latestSample } = payload;
  if (!dataDefinition || typeof dataDefinition !== 'object') throw new Error('Missing dataDefinition.');
  if (dataDefinition.schemaVersion !== DATA_DEFINITION_SCHEMA_VERSION) throw new Error('Unsupported dataDefinition schema.');
  if (!featureVector || typeof featureVector !== 'object') throw new Error('Missing unified featureVector.');
  if (!selectedSeriesDigest || typeof selectedSeriesDigest !== 'object') throw new Error('Missing selectedSeriesDigest.');
  if (!deterministicModels || typeof deterministicModels !== 'object') throw new Error('Missing deterministicModels.');

  const horizon = Number(dataDefinition.outlook?.horizonHours || 0);
  if (!Number.isFinite(horizon) || horizon < 0 || horizon > 168) throw new Error('Invalid forecast horizon.');
  if (dataDefinition.currentDataExcluded !== true || payload.currentDataExcluded !== true) throw new Error('Historical CloudML requests must exclude current/live data.');
  if (dataDefinition.futureRowsExcludedFromInputs !== true || payload.futureRowsExcludedFromInputs !== true) throw new Error('Historical CloudML requests must exclude future rows from inputs.');
  const analysisAsOfUtc = typeof payload.analysisAsOfUtc === 'string'
    ? payload.analysisAsOfUtc
    : (dataDefinition.analysisAsOfUtc || dataDefinition.timeRange?.endUtc || new Date().toISOString());
  const archiveAsOfUtc = typeof payload.archiveAsOfUtc === 'string'
    ? payload.archiveAsOfUtc
    : (dataDefinition.archiveAsOfUtc || analysisAsOfUtc);

  return {
    schemaVersion: payload.schemaVersion || 'mission-shield-cloudml-request.v3.historical',
    runId: typeof payload.runId === 'string' ? payload.runId.slice(0, 120) : null,
    runAtUtc: typeof payload.runAtUtc === 'string' ? payload.runAtUtc : new Date().toISOString(),
    analysisAsOfUtc,
    archiveAsOfUtc,
    currentDataExcluded: true,
    futureRowsExcludedFromInputs: true,
    historicalOnly: true,
    withheldVerification: payload.withheldVerification && typeof payload.withheldVerification === 'object' ? payload.withheldVerification : null,
    analysisContextSchemaVersion: payload.analysisContextSchemaVersion || 'analysisContext.v2.historical',
    dataDefinition,
    latestSample: latestSample && typeof latestSample === 'object' ? latestSample : null,
    featureVector,
    selectedSeriesDigest,
    deterministicModels,
    missionProfile: payload.missionProfile && typeof payload.missionProfile === 'object' ? payload.missionProfile : null,
    sourceMode: typeof payload.sourceMode === 'string' ? payload.sourceMode.slice(0, 40) : '',
    promptTemplateVersion: payload.promptTemplateVersion || CLOUDML_PROMPT_TEMPLATE_VERSION
  };
}

function geminiResponseSchema() {
  return {
    type: 'object',
    properties: {
      schemaVersion: { type: 'string' },
      provider: { type: 'string' },
      modelId: { type: 'string' },
      generatedAtUtc: { type: 'string' },
      forecastHorizonHours: { type: 'number' },
      inputSummary: {
        type: 'object',
        properties: {
          timeRangeLabel: { type: 'string' },
          dataIntervalLabel: { type: 'string' },
          featureWindowMinutes: { type: 'number' },
          coverageWarnings: { type: 'array', items: { type: 'string' } }
        }
      },
      possibleEvents: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            eventType: { type: 'string' },
            earliestUtc: { type: 'string', nullable: true },
            latestUtc: { type: 'string', nullable: true },
            probabilityBand: { type: 'string', enum: ['lower', 'medium', 'higher', 'unknown'] },
            confidence: { type: 'string', enum: ['low', 'medium-low', 'medium', 'medium-high'] },
            plainLanguage: { type: 'string' },
            evidence: { type: 'array', items: { type: 'string' } },
            modelAgreement: { type: 'object' }
          }
        }
      },
      explanation: { type: 'array', items: { type: 'string' } },
      uncertainty: { type: 'array', items: { type: 'string' } },
      mandatoryLimit: { type: 'string' }
    },
    required: [
      'schemaVersion',
      'provider',
      'modelId',
      'generatedAtUtc',
      'forecastHorizonHours',
      'inputSummary',
      'possibleEvents',
      'explanation',
      'uncertainty',
      'mandatoryLimit'
    ]
  };
}

function buildCloudMlPrompt(request, modelId) {
  return {
    task: 'Return an educational historical archive/backtest explanation as valid JSON only.',
    outputSchema: CLOUDML_SCHEMA_VERSION,
    provider: 'gemini',
    modelId,
    hardRules: [
      'Use only the provided historical dataDefinition, analysisAsOfUtc, archiveAsOfUtc, latest/window-end sample, featureVector, selectedSeriesDigest, deterministicModels, and missionProfile.',
      'Do not invent measurements, timestamps, archive coverage, official forecasts, source products, future outcomes, or mission conditions.',
      'Do not issue operational, safety, crew, shielding, radiation-dose, or spacecraft-command advice.',
      'Use likelihood bands (lower, medium, higher, unknown), not precise certainty.',
      'Every possible event must include evidence, modelAgreement, confidence, probabilityBand, uncertainty context, and the mandatory educational limit.',
      'Do not use current/live/now wording except to say those rows are excluded.',
      'If horizonHours is greater than zero, treat it as a backtest as-of simulation and do not use withheld future rows as inputs.',
      'Mark probability bands educational unless calibration/backtest evidence is supplied.'
    ],
    expectedJsonShape: {
      schemaVersion: CLOUDML_SCHEMA_VERSION,
      provider: 'gemini',
      modelId,
      generatedAtUtc: 'ISO-8601 timestamp',
      forecastHorizonHours: request.dataDefinition.outlook?.horizonHours || 0,
      inputSummary: {
        timeRangeLabel: request.dataDefinition.timeRange?.label || '',
        dataIntervalLabel: request.dataDefinition.dataInterval?.label || '',
        featureWindowMinutes: request.dataDefinition.featureWindow?.effectiveMinutes || request.dataDefinition.featureWindow?.minutes || 0,
        coverageWarnings: request.dataDefinition.coverageWarnings || []
      },
      possibleEvents: [],
      explanation: [],
      uncertainty: [],
      mandatoryLimit: CLOUDML_MANDATORY_LIMIT
    },
    runId: request.runId,
    analysisAsOfUtc: request.analysisAsOfUtc,
    archiveAsOfUtc: request.archiveAsOfUtc,
    currentDataExcluded: true,
    futureRowsExcludedFromInputs: true,
    withheldVerification: request.withheldVerification,
    analysisContextSchemaVersion: request.analysisContextSchemaVersion,
    dataDefinition: request.dataDefinition,
    latestSample: request.latestSample,
    featureVector: request.featureVector,
    selectedSeriesDigest: request.selectedSeriesDigest,
    deterministicModels: request.deterministicModels,
    missionProfile: request.missionProfile
  };
}

function extractGeminiText(apiJson) {
  const parts = apiJson?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    return parts.map(part => part?.text || '').join('').trim();
  }
  return String(apiJson?.text || '').trim();
}

function parseJsonObjectText(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) throw new Error('Gemini response did not include text.');
  try {
    return JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Gemini response did not contain a JSON object.');
    return JSON.parse(match[0]);
  }
}

function requireEnum(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function normalizeCloudMlEvent(event, index) {
  if (!event || typeof event !== 'object') throw new Error(`CloudML event ${index + 1} is not an object.`);
  const probabilityBand = requireEnum(event.probabilityBand, ['lower', 'medium', 'higher', 'unknown'], 'unknown');
  const confidence = requireEnum(event.confidence, ['low', 'medium-low', 'medium', 'medium-high'], 'low');
  const evidence = Array.isArray(event.evidence) ? event.evidence.map(item => limitedText(item, 420)).filter(Boolean) : [];
  if (!evidence.length) throw new Error(`CloudML event ${index + 1} is missing evidence.`);
  const agreement = event.modelAgreement && typeof event.modelAgreement === 'object' ? event.modelAgreement : null;
  if (!agreement) throw new Error(`CloudML event ${index + 1} is missing model agreement.`);

  return {
    eventType: limitedText(event.eventType || `Possible event ${index + 1}`, 160),
    earliestUtc: event.earliestUtc || null,
    latestUtc: event.latestUtc || null,
    probabilityBand,
    confidence,
    plainLanguage: limitedText(event.plainLanguage || 'No plain-language summary returned.', 800),
    evidence,
    modelAgreement: Object.fromEntries(Object.entries(agreement).map(([key, value]) => [limitedText(key, 80), limitedText(value, 120)]))
  };
}


function validateForecastSemantics(forecast, request) {
  const horizon = Number(request.dataDefinition?.outlook?.horizonHours || forecast.forecastHorizonHours || 0);
  const startMs = Date.parse(request.analysisAsOfUtc || request.dataDefinition?.analysisAsOfUtc || request.dataDefinition?.timeRange?.endUtc || new Date().toISOString());
  const endMs = Number.isFinite(startMs) ? startMs + Math.max(0, horizon) * 3600000 : null;
  const allowedEvidenceTerms = [
    'kp', 'bz', 'bt', 'speed', 'wind', 'density', 'pressure', 'x-ray', 'xray', 'flare',
    'rules', 'trend', 'analog', 'ensemble', 'coverage', 'archive', 'historical', 'as-of', 'backtest', 'retrospective', 'data definition',
    'feature', 'window', 'horizon', 'source', 'mission'
  ];

  for (const [index, event] of (forecast.possibleEvents || []).entries()) {
    for (const key of ['earliestUtc', 'latestUtc']) {
      if (!event[key]) continue;
      const eventMs = Date.parse(event[key]);
      if (!Number.isFinite(eventMs)) throw new Error(`CloudML event ${index + 1} has invalid ${key}.`);
      if (endMs && (eventMs < startMs - 5 * 60000 || eventMs > endMs + 5 * 60000)) {
        throw new Error(`CloudML event ${index + 1} falls outside the selected backtest horizon.`);
      }
    }

    const evidenceText = (event.evidence || []).join(' ').toLowerCase();
    if (!allowedEvidenceTerms.some(term => evidenceText.includes(term))) {
      throw new Error(`CloudML event ${index + 1} references evidence outside the provided feature/model bundle.`);
    }

    const narrative = `${event.eventType || ''} ${event.plainLanguage || ''} ${(event.evidence || []).join(' ')}`.toLowerCase();
    if (/(official|noaa|swpc)\s+(alert|watch|warning)\s+(issued|active|in effect|declared)/.test(narrative)) {
      throw new Error(`CloudML event ${index + 1} appears to invent an official alert/watch/warning.`);
    }
    if (/\b(currently|right now|live now|as of now)\b/.test(narrative)) {
      throw new Error(`CloudML event ${index + 1} uses current/live wording in a historical-only context.`);
    }
  }
}

function validateCloudMlForecastOutput(candidate, request, modelId, runId) {
  if (!candidate || typeof candidate !== 'object') throw new Error('CloudML output is not a JSON object.');
  if (candidate.schemaVersion !== CLOUDML_SCHEMA_VERSION) throw new Error('CloudML output schemaVersion mismatch.');
  if (candidate.provider !== 'gemini') throw new Error('CloudML output provider mismatch.');

  const possibleEvents = Array.isArray(candidate.possibleEvents)
    ? candidate.possibleEvents.map(normalizeCloudMlEvent)
    : [];
  const explanation = Array.isArray(candidate.explanation) ? candidate.explanation.map(item => limitedText(item, 700)).filter(Boolean) : [];
  const uncertainty = Array.isArray(candidate.uncertainty) ? candidate.uncertainty.map(item => limitedText(item, 700)).filter(Boolean) : [];
  const mandatoryLimit = limitedText(candidate.mandatoryLimit || CLOUDML_MANDATORY_LIMIT, 600);
  if (!/(educational|training-grade)/.test(mandatoryLimit.toLowerCase())) throw new Error('AI output failed mandatory safety-limit validation.');

  const inputSummary = candidate.inputSummary && typeof candidate.inputSummary === 'object' ? candidate.inputSummary : {};
  const forecastForSemanticCheck = {
    forecastHorizonHours: Number(candidate.forecastHorizonHours || request.dataDefinition.outlook?.horizonHours || 0),
    possibleEvents
  };
  validateForecastSemantics(forecastForSemanticCheck, request);
  const dataDefinition = request.dataDefinition;
  return {
    schemaVersion: CLOUDML_SCHEMA_VERSION,
    provider: 'gemini',
    implementationRequirement: 'OPTIONAL_HISTORICAL_EXPLAINER',
    prototypeTool: 'Google AI Studio / GeminiStudio',
    modelId: limitedText(candidate.modelId || modelId, 120),
    generatedAtUtc: candidate.generatedAtUtc || new Date().toISOString(),
    forecastHorizonHours: Number(candidate.forecastHorizonHours || dataDefinition.outlook?.horizonHours || 0),
    inputSummary: {
      timeRangeLabel: limitedText(inputSummary.timeRangeLabel || dataDefinition.timeRange?.label || 'Selected range', 160),
      dataIntervalLabel: limitedText(inputSummary.dataIntervalLabel || dataDefinition.dataInterval?.label || 'Selected interval', 160),
      featureWindowMinutes: Number(inputSummary.featureWindowMinutes || dataDefinition.featureWindow?.effectiveMinutes || dataDefinition.featureWindow?.minutes || 0),
      coverageWarnings: Array.isArray(inputSummary.coverageWarnings)
        ? inputSummary.coverageWarnings.map(item => limitedText(item, 360)).filter(Boolean)
        : (dataDefinition.coverageWarnings || [])
    },
    possibleEvents,
    explanation,
    uncertainty: uncertainty.length ? uncertainty : ['CloudML uncertainty was not detailed; treat this as experimental and verify official products.'],
    mandatoryLimit,
    provenance: {
      runId,
      analysisRunId: request.runId || null,
      provider: 'gemini',
      prototypeTool: 'Google AI Studio / GeminiStudio',
      modelId,
      route: CLOUDML_FORECAST_ROUTE,
      schemaVersion: CLOUDML_SCHEMA_VERSION,
      dataDefinitionSchemaVersion: DATA_DEFINITION_SCHEMA_VERSION,
      promptTemplateVersion: request.promptTemplateVersion || CLOUDML_PROMPT_TEMPLATE_VERSION,
      inputTimeRange: dataDefinition.timeRange || null,
      dataInterval: dataDefinition.dataInterval || null,
      featureWindow: dataDefinition.featureWindow || null,
      horizon: dataDefinition.outlook || null,
      runTimestampUtc: new Date().toISOString(),
      limitations: [
        CLOUDML_MANDATORY_LIMIT,
        'Server validated schema before renderer display.',
        'Historical/backtest CloudML explanations must not use current/live rows or post-window outcomes as inputs.'
      ],
      serverValidated: true
    }
  };
}

async function callGeminiCloudMl(request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      ok: false,
      status: 'not-configured',
      error: 'Gemini CloudML backend is not configured.',
      safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
      statusInfo: cloudMlStatusPayload()
    };
  }

  const modelId = process.env.GEMINI_FORECAST_MODEL || DEFAULT_GEMINI_FORECAST_MODEL;
  const runId = cloudMlRunId();
  const prompt = buildCloudMlPrompt(request, modelId);
  const url = `${GEMINI_GENERATE_BASE_URL}/${encodeURIComponent(modelId)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLOUDML_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: JSON.stringify(prompt) }]
          }
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: geminiResponseSchema()
        }
      }),
      signal: controller.signal
    });

    const apiJson = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        status: 'failed',
        error: `Gemini API request failed: HTTP ${response.status}`,
        providerError: limitedText(apiJson?.error?.message || response.statusText || 'Unknown provider error', 600),
        safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
        runId,
        statusInfo: cloudMlStatusPayload()
      };
    }

    const text = extractGeminiText(apiJson);
    const candidate = parseJsonObjectText(text);
    const forecast = validateCloudMlForecastOutput(candidate, request, modelId, runId);
    return { ok: true, status: 'ok', forecast };
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 'timeout',
        error: `CloudML forecast timed out after ${Math.round(CLOUDML_TIMEOUT_MS / 1000)} seconds.`,
        safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
        runId,
        statusInfo: cloudMlStatusPayload()
      };
    }
    return {
      ok: false,
      status: 'failed',
      error: String(error?.message || error || 'Gemini CloudML request failed.'),
      safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
      runId,
      statusInfo: cloudMlStatusPayload()
    };
  } finally {
    clearTimeout(timer);
  }
}

ipcMain.handle('historical-cancel', async () => {
  archiveCancelState = { cancelled: true, cancelledAtUtc: new Date().toISOString() };
  emitArchiveProgress({
    phase: 'cancel-requested',
    status: 'running',
    cancellable: false,
    cancelled: true,
    message: 'Cancel requested. Current archive request will stop as soon as possible.'
  });
  return { ok: true, status: 'cancel-requested', cancelledAtUtc: archiveCancelState.cancelledAtUtc };
});


// Patched by 2026-09-01.gemini-provider-ml-v1: provider-backed Gemini AI/ML classifier.
function providerMlNumber(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function providerMlClamp(value, min = 0, max = 1, fallback = 0) {
  const n = providerMlNumber(value, fallback);
  return Math.max(min, Math.min(max, n));
}

function providerMlBandFromProbability(probability) {
  const p = providerMlClamp(probability, 0, 1, 0);
  if (p >= 0.66) return 'higher';
  if (p >= 0.38) return 'medium';
  return 'lower';
}

function geminiProviderMlResponseSchema() {
  return {
    type: 'object',
    properties: {
      schemaVersion: { type: 'string' },
      provider: { type: 'string' },
      modelId: { type: 'string' },
      generatedAtUtc: { type: 'string' },
      forecastHorizonHours: { type: 'number' },
      probability: { type: 'number' },
      probabilityBand: { type: 'string', enum: ['lower', 'medium', 'higher', 'unknown'] },
      confidence: { type: 'string', enum: ['low', 'medium-low', 'medium', 'medium-high'] },
      riskScores: { type: 'object' },
      target: { type: 'string' },
      topContributors: { type: 'array', items: { type: 'string' } },
      counterSignals: { type: 'array', items: { type: 'string' } },
      rationale: { type: 'array', items: { type: 'string' } },
      uncertainty: { type: 'array', items: { type: 'string' } },
      mandatoryLimit: { type: 'string' }
    },
    required: ['schemaVersion', 'provider', 'modelId', 'generatedAtUtc', 'forecastHorizonHours', 'probability', 'probabilityBand', 'confidence', 'riskScores', 'target', 'topContributors', 'counterSignals', 'rationale', 'uncertainty', 'mandatoryLimit']
  };
}

function buildGeminiProviderMlPrompt(request, modelId) {
  const horizon = Number(request.dataDefinition?.outlook?.horizonHours || 0);
  return {
    task: 'Return a provider-backed AI/ML classifier result as valid JSON only. This is a model output, not a narrative explanation.',
    outputSchema: GEMINI_PROVIDER_ML_SCHEMA_VERSION,
    provider: 'gemini',
    modelId,
    modelRole: 'alternative provider AI classifier over supplied historical features',
    target: 'Educational probability of a threshold-relevant space-weather disturbance proxy within the selected horizon.',
    targetDefinition: [
      'Disturbance proxy includes Kp >= 5, sustained or strong southward IMF Bz, elevated Bt, fast solar wind, high proton density/pressure proxy, or GOES X-ray flare proxy.',
      'Return probability from 0 to 1 plus a probabilityBand.',
      'Be conservative when archive coverage is thin or signals disagree.'
    ],
    hardRules: [
      'Use only supplied historical dataDefinition, analysisAsOfUtc, archiveAsOfUtc, latestSample, featureVector, selectedSeriesDigest, deterministicModels, and missionProfile.',
      'Do not invent measurements, source rows, official forecasts, NOAA/SWPC alerts, current/live data, or post-window outcomes.',
      'Do not issue operational, safety, crew, shielding, radiation-dose, or spacecraft-command advice.',
      'Every contributor and rationale item must reference a supplied feature, digest metric, deterministic model, or coverage fact.'
    ],
    expectedJsonShape: {
      schemaVersion: GEMINI_PROVIDER_ML_SCHEMA_VERSION,
      provider: 'gemini',
      modelId,
      generatedAtUtc: 'ISO-8601',
      forecastHorizonHours: horizon,
      probability: 0.0,
      probabilityBand: 'lower|medium|higher|unknown',
      confidence: 'low|medium-low|medium|medium-high',
      riskScores: { geomagnetic: 0, solarWind: 0, radiationProxy: 0, xrayFlareProxy: 0, overall: 0 },
      target: 'short target statement',
      topContributors: [],
      counterSignals: [],
      rationale: [],
      uncertainty: [],
      mandatoryLimit: CLOUDML_MANDATORY_LIMIT
    },
    runId: request.runId,
    analysisAsOfUtc: request.analysisAsOfUtc,
    archiveAsOfUtc: request.archiveAsOfUtc,
    currentDataExcluded: true,
    futureRowsExcludedFromInputs: true,
    historicalOnly: true,
    withheldVerification: request.withheldVerification,
    dataDefinition: request.dataDefinition,
    latestSample: request.latestSample,
    featureVector: request.featureVector,
    selectedSeriesDigest: request.selectedSeriesDigest,
    deterministicModels: request.deterministicModels,
    missionProfile: request.missionProfile || null
  };
}

function providerMlTextArray(value, maxItems = 8, maxChars = 420) {
  return Array.isArray(value)
    ? value.map(item => limitedText(item, maxChars)).filter(Boolean).slice(0, maxItems)
    : [];
}

function validateGeminiProviderMlOutput(candidate, request, modelId, runId) {
  if (!candidate || typeof candidate !== 'object') throw new Error('Gemini provider ML output is not a JSON object.');
  if (candidate.schemaVersion !== GEMINI_PROVIDER_ML_SCHEMA_VERSION) throw new Error('Gemini provider ML schemaVersion mismatch.');
  if (candidate.provider !== 'gemini') throw new Error('Gemini provider ML provider mismatch.');

  const probability = providerMlClamp(candidate.probability, 0, 1, 0);
  const band = requireEnum(candidate.probabilityBand, ['lower', 'medium', 'higher', 'unknown'], providerMlBandFromProbability(probability));
  const confidence = requireEnum(candidate.confidence, ['low', 'medium-low', 'medium', 'medium-high'], 'low');
  const rawScores = candidate.riskScores && typeof candidate.riskScores === 'object' ? candidate.riskScores : {};
  const mandatoryLimit = limitedText(candidate.mandatoryLimit || CLOUDML_MANDATORY_LIMIT, 700);
  if (!/(educational|training-grade)/.test(mandatoryLimit.toLowerCase())) throw new Error('Gemini ML support mandatory safety limit missing.');

  const topContributors = providerMlTextArray(candidate.topContributors, 10, 420);
  const rationale = providerMlTextArray(candidate.rationale, 10, 520);
  if (!topContributors.length || !rationale.length) throw new Error('Gemini provider ML output must include topContributors and rationale.');

  return {
    schemaVersion: GEMINI_PROVIDER_ML_SCHEMA_VERSION,
    provider: 'gemini',
    implementationRequirement: 'PROVIDER_BACKED_AI_MODEL',
    modelRunId: runId,
    modelId: limitedText(candidate.modelId || modelId, 120),
    generatedAtUtc: candidate.generatedAtUtc || new Date().toISOString(),
    forecastHorizonHours: Number(candidate.forecastHorizonHours || request.dataDefinition?.outlook?.horizonHours || 0),
    probability,
    probabilityBand: band,
    confidence,
    riskScores: {
      geomagnetic: providerMlClamp(rawScores.geomagnetic, 0, 1, probability),
      solarWind: providerMlClamp(rawScores.solarWind, 0, 1, probability),
      radiationProxy: providerMlClamp(rawScores.radiationProxy, 0, 1, 0),
      xrayFlareProxy: providerMlClamp(rawScores.xrayFlareProxy, 0, 1, 0),
      overall: providerMlClamp(rawScores.overall, 0, 1, probability)
    },
    target: limitedText(candidate.target || 'Educational disturbance-proxy classification within selected horizon.', 400),
    topContributors,
    counterSignals: providerMlTextArray(candidate.counterSignals, 8, 420),
    rationale,
    uncertainty: providerMlTextArray(candidate.uncertainty, 8, 520),
    mandatoryLimit,
    evidence: [...topContributors, ...rationale].slice(0, 12),
    limitations: [
      CLOUDML_MANDATORY_LIMIT,
      'Gemini provider ML is a provider-backed AI classifier over supplied historical features, not an official forecast and not a calibrated operational model.',
      'Gemini API key was used only by the Electron main/backend process; the renderer never receives the key.'
    ],
    provenance: {
      runId,
      analysisRunId: request.runId || null,
      provider: 'gemini',
      modelId,
      route: GEMINI_PROVIDER_ML_ROUTE,
      schemaVersion: GEMINI_PROVIDER_ML_SCHEMA_VERSION,
      promptTemplateVersion: GEMINI_PROVIDER_ML_PROMPT_TEMPLATE_VERSION,
      dataDefinitionSchemaVersion: DATA_DEFINITION_SCHEMA_VERSION,
      inputTimeRange: request.dataDefinition?.timeRange || null,
      dataInterval: request.dataDefinition?.dataInterval || null,
      featureWindow: request.dataDefinition?.featureWindow || null,
      horizon: request.dataDefinition?.outlook || null,
      runTimestampUtc: new Date().toISOString(),
      serverValidated: true,
      keyExposure: 'server-side-only'
    }
  };
}

async function callGeminiProviderMl(request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      ok: false,
      status: 'not-configured',
      error: 'Gemini provider ML is not configured. Set GEMINI_API_KEY in the main/backend environment.',
      safeFallback: 'Rules, trend, analog, and archive analysis remain available.',
      statusInfo: cloudMlStatusPayload()
    };
  }

  const modelId = process.env.GEMINI_ML_MODEL || process.env.GEMINI_FORECAST_MODEL || DEFAULT_GEMINI_FORECAST_MODEL;
  const runId = `gemini-ml-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const prompt = buildGeminiProviderMlPrompt(request, modelId);
  const url = `${GEMINI_GENERATE_BASE_URL}/${encodeURIComponent(modelId)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLOUDML_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(prompt) }] }],
        generationConfig: {
          temperature: 0.15,
          responseMimeType: 'application/json',
          responseSchema: geminiProviderMlResponseSchema()
        }
      }),
      signal: controller.signal
    });

    const apiJson = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        status: 'failed',
        error: `Gemini provider ML request failed: HTTP ${response.status}`,
        providerError: limitedText(apiJson?.error?.message || response.statusText || 'Unknown provider error', 700),
        safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
        runId,
        statusInfo: cloudMlStatusPayload()
      };
    }

    const candidate = parseJsonObjectText(extractGeminiText(apiJson));
    return { ok: true, status: 'ok', model: validateGeminiProviderMlOutput(candidate, request, modelId, runId) };
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 'timeout',
        error: `Gemini provider ML timed out after ${Math.round(CLOUDML_TIMEOUT_MS / 1000)} seconds.`,
        safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
        runId,
        statusInfo: cloudMlStatusPayload()
      };
    }
    return {
      ok: false,
      status: 'failed',
      error: String(error?.message || error || 'Gemini provider ML request failed.'),
      safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
      runId,
      statusInfo: cloudMlStatusPayload()
    };
  } finally {
    clearTimeout(timer);
  }
}


ipcMain.handle('archive-status', async (_event, payload = {}) => {
  try {
    debugMainLog('archive-status request', payload || {});
    const result = await archiveStore.status(payload || {});
    debugMainLog('archive-status result', summarizeArchiveIpcResult(result));
    return result;
  } catch (error) {
    console.error('[archive-status] failed:', error);
    throw error;
  }
});

ipcMain.handle('historical-query', async (_event, payload) => {
  try {
    debugMainLog('historical-query request', payload);
    const result = await archiveStore.queryWindow(payload);
    debugMainLog('historical-query result', summarizeArchiveIpcResult(result));
    return result;
  } catch (error) {
    console.error('[historical-query] failed:', error);
    return {
      ok: false,
      status: 'failed',
      error: String(error?.message || error),
      currentDataExcluded: true,
      futureRowsExcludedFromInputs: true
    };
  }
});

ipcMain.handle('historical-ingest', async (_event, payload) => {
  try {
    debugMainLog('historical-ingest request', payload);
    const result = await archiveStore.ingestRange(payload);
    debugMainLog('historical-ingest result', summarizeArchiveIpcResult(result));
    return result;
  } catch (error) {
    console.error('[historical-ingest] failed:', error);
    return {
      ok: false,
      status: 'failed',
      error: String(error?.message || error)
    };
  }
});

ipcMain.handle('fetch-json', async (_event, url, timeoutMs = 10000) => {
  if (!isAllowedUrl(url)) {
    throw new Error('Blocked URL. Historical-only builds load data through the archive IPC layer, not live rolling endpoints.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(Math.max(Number(timeoutMs) || 10000, 3000), 20000));

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': `${APP_NAME}/2.1.0 educational app`,
        'Accept': 'application/json,text/plain,*/*'
      },
      cache: 'no-store',
      signal: controller.signal
    });

    if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_SAVE_BYTES) throw new Error('Response too large.');
    return JSON.parse(text);
  } catch (error) {
    if (error && error.name === 'AbortError') throw new Error('Fetch timeout');
    throw error;
  } finally {
    clearTimeout(timer);
  }
});

ipcMain.handle('save-text-file', async (_event, payload) => {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid save payload.');
  const content = typeof payload.content === 'string' ? payload.content : '';
  if (Buffer.byteLength(content, 'utf8') > MAX_SAVE_BYTES) throw new Error('Export is too large.');

  const filters = normalizeFilters(payload.filters);
  const defaultPath = safeDefaultPath(payload.defaultPath);
  const result = await dialog.showSaveDialog({
    title: 'Save StormLens Archive export',
    defaultPath,
    filters
  });

  if (result.canceled || !result.filePath) return { canceled: true };

  const ext = path.extname(result.filePath).replace('.', '').toLowerCase();
  if (!ALLOWED_SAVE_EXTENSIONS.has(ext)) throw new Error('Unsupported export file extension.');

  await fs.writeFile(result.filePath, content, 'utf8');
  return { canceled: false, filePath: result.filePath };
});

ipcMain.handle('open-data-folder', async () => {
  const folder = path.join(app.getPath('userData'), 'historical-archive');
  await fs.mkdir(folder, { recursive: true });
  await shell.openPath(folder);
  return folder;
});

ipcMain.handle('provider-ml-forecast', async (_event, payload) => {
  try {
    debugMainLog('provider-ml-forecast request', summarizeForecastIpcPayload(payload));
    const request = validateCloudMlRequest(payload);
    const result = await callGeminiProviderMl(request);
    debugMainLog('provider-ml-forecast result', summarizeForecastIpcResult(result));
    return result;
  } catch (error) {
    debugMainLog('provider-ml-forecast error', {
      error: String(error?.message || error),
      statusInfo: cloudMlStatusPayload()
    });
    return {
      ok: false,
      status: 'failed',
      error: String(error?.message || error),
      safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
      statusInfo: cloudMlStatusPayload()
    };
  }
});

ipcMain.handle('cloudml-status', async () => cloudMlStatusPayload());

ipcMain.handle('cloudml-forecast', async (_event, payload) => {
  try {
    debugMainLog('cloudml-forecast request', summarizeForecastIpcPayload(payload));
    const request = validateCloudMlRequest(payload);
    const result = await callGeminiCloudMl(request);
    debugMainLog('cloudml-forecast result', summarizeForecastIpcResult(result));
    return result;
  } catch (error) {
    debugMainLog('cloudml-forecast error', {
      error: String(error?.message || error),
      statusInfo: cloudMlStatusPayload()
    });
    return {
      ok: false,
      status: 'failed',
      error: String(error?.message || error),
      safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
      statusInfo: cloudMlStatusPayload()
    };
  }
});

ipcMain.handle('app-info', async () => ({
  name: APP_NAME,
  version: app.getVersion(),
  userData: app.getPath('userData'),
  platform: process.platform,
  historicalOnly: true,
  archiveAutoDownloadEnabled: !/^(0|false|no|off)$/i.test(String(process.env.HISTORICAL_ARCHIVE_AUTO_DOWNLOAD || process.env.MISSION_SHIELD_ARCHIVE_AUTO_DOWNLOAD || '1')),
  archiveUserDataFolder: path.join(app.getPath('userData'), 'historical-archive')
}));
