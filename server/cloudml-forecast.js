#!/usr/bin/env node
/*
 * Historical Shield Lite optional CloudML Gemini explanation/backtest backend proxy.
 *
 * Standalone optional proxy for deployments that prefer HTTP instead of the
 * Electron main-process IPC bridge. The Electron app already uses a protected
 * main-process handler with the same route/provenance contract; this server
 * exposes compatible HTTP endpoints:
 *
 *   GET  /api/cloudml/status
 *   POST /api/cloudml/forecast
 *
 * Environment:
 *   GEMINI_API_KEY=server-side-key
 *   GEMINI_FORECAST_MODEL=gemini-3.6-flash
 *   CLOUDML_PROXY_PORT=8787
 */

'use strict';

const http = require('http');

const PORT = Number(process.env.CLOUDML_PROXY_PORT || 8787);
const ROUTE_FORECAST = '/api/cloudml/forecast';
const ROUTE_STATUS = '/api/cloudml/status';
const SCHEMA_VERSION = 'cloudmlForecast.v1';
const DATA_DEFINITION_SCHEMA_VERSION = 'dataDefinition.v3.historical';
const PROMPT_TEMPLATE_VERSION = 'mission-shield-historical-backtest-prompt-v1';
const MODEL_ID = process.env.GEMINI_FORECAST_MODEL || 'gemini-3.6-flash';
const MANDATORY_LIMIT = 'Training-grade archive explanation only. Current/live data is excluded; verify official NOAA SWPC/authorized products and mission procedures before real decisions.';
const GEMINI_GENERATE_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_BODY_BYTES = 900 * 1024;
const CLOUDML_TIMEOUT_MS = Math.min(Math.max(Number(process.env.CLOUDML_TIMEOUT_MS) || 45000, 5000), 120000);

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
        reject(new Error('Request body too large.'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function statusPayload() {
  const configured = Boolean(process.env.GEMINI_API_KEY);
  return {
    configured,
    status: configured ? 'ready' : 'not-configured',
    provider: 'gemini',
    modelId: MODEL_ID,
    route: ROUTE_FORECAST,
    schemaVersion: SCHEMA_VERSION,
    promptTemplateVersion: PROMPT_TEMPLATE_VERSION,
    mandatoryLimit: MANDATORY_LIMIT,
    timeoutMs: CLOUDML_TIMEOUT_MS
  };
}

function validateRequest(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid CloudML request.');
  if (!payload.dataDefinition || payload.dataDefinition.schemaVersion !== DATA_DEFINITION_SCHEMA_VERSION) {
    throw new Error('Missing or unsupported historical dataDefinition.');
  }
  if (payload.dataDefinition.currentDataExcluded !== true || payload.currentDataExcluded !== true) {
    throw new Error('Historical CloudML requests must exclude current/live data.');
  }
  if (payload.dataDefinition.futureRowsExcludedFromInputs !== true || payload.futureRowsExcludedFromInputs !== true) {
    throw new Error('Historical CloudML requests must exclude future rows from inputs.');
  }
  if (!payload.featureVector || typeof payload.featureVector !== 'object') {
    throw new Error('Missing unified featureVector.');
  }
  if (!payload.selectedSeriesDigest || typeof payload.selectedSeriesDigest !== 'object') {
    throw new Error('Missing selectedSeriesDigest.');
  }
  if (!payload.deterministicModels || typeof payload.deterministicModels !== 'object') {
    throw new Error('Missing deterministic model bundle.');
  }
  const analysisAsOfUtc = typeof payload.analysisAsOfUtc === 'string'
    ? payload.analysisAsOfUtc
    : (payload.dataDefinition.analysisAsOfUtc || payload.dataDefinition.timeRange?.endUtc || new Date().toISOString());
  const archiveAsOfUtc = typeof payload.archiveAsOfUtc === 'string'
    ? payload.archiveAsOfUtc
    : (payload.dataDefinition.archiveAsOfUtc || analysisAsOfUtc);
  return {
    ...payload,
    schemaVersion: payload.schemaVersion || 'mission-shield-cloudml-request.v3.historical',
    runId: typeof payload.runId === 'string' ? payload.runId.slice(0, 120) : null,
    runAtUtc: typeof payload.runAtUtc === 'string' ? payload.runAtUtc : new Date().toISOString(),
    analysisAsOfUtc,
    archiveAsOfUtc,
    currentDataExcluded: true,
    futureRowsExcludedFromInputs: true,
    historicalOnly: true,
    withheldVerification: payload.withheldVerification && typeof payload.withheldVerification === 'object' ? payload.withheldVerification : null,
    analysisContextSchemaVersion: payload.analysisContextSchemaVersion || 'analysisContext.v2.historical'
  };
}

function promptFor(payload) {
  return {
    task: 'Return an educational historical archive/backtest explanation as valid JSON only.',
    outputSchema: SCHEMA_VERSION,
    provider: 'gemini',
    modelId: MODEL_ID,
    hardRules: [
      'Use only the provided historical dataDefinition, analysisAsOfUtc, archiveAsOfUtc, latest/window-end sample, featureVector, selectedSeriesDigest, deterministicModels, and missionProfile.',
      'Do not invent measurements, timestamps, archive coverage, official forecasts, source products, future outcomes, or mission conditions.',
      'Do not issue operational, safety, crew, shielding, radiation-dose, or spacecraft-command advice.',
      'Use likelihood bands (lower, medium, higher, unknown), not precise certainty.',
      'Every possible event must include evidence, probabilityBand, confidence, modelAgreement, uncertainty, and the mandatory educational limit.',
      'Do not use current/live/now wording except to say those rows are excluded.',
      'If horizonHours is greater than zero, treat it as a backtest as-of simulation and do not use withheld future rows as inputs.',
      'Mark probability bands educational unless calibration/backtest evidence is supplied.'
    ],
    expectedJsonShape: {
      schemaVersion: SCHEMA_VERSION,
      provider: 'gemini',
      modelId: MODEL_ID,
      generatedAtUtc: 'ISO-8601',
      forecastHorizonHours: payload.dataDefinition.outlook?.horizonHours || 0,
      inputSummary: {
        timeRangeLabel: payload.dataDefinition.timeRange?.label || '',
        dataIntervalLabel: payload.dataDefinition.dataInterval?.label || '',
        featureWindowMinutes: payload.dataDefinition.featureWindow?.effectiveMinutes || payload.dataDefinition.featureWindow?.minutes || 0,
        coverageWarnings: payload.dataDefinition.coverageWarnings || []
      },
      possibleEvents: [],
      explanation: [],
      uncertainty: [],
      mandatoryLimit: MANDATORY_LIMIT
    },
    runId: payload.runId,
    analysisAsOfUtc: payload.analysisAsOfUtc,
    archiveAsOfUtc: payload.archiveAsOfUtc,
    currentDataExcluded: true,
    futureRowsExcludedFromInputs: true,
    withheldVerification: payload.withheldVerification,
    analysisContextSchemaVersion: payload.analysisContextSchemaVersion,
    dataDefinition: payload.dataDefinition,
    latestSample: payload.latestSample || null,
    featureVector: payload.featureVector,
    selectedSeriesDigest: payload.selectedSeriesDigest,
    deterministicModels: payload.deterministicModels,
    missionProfile: payload.missionProfile || null
  };
}

function responseSchema() {
  return {
    type: 'object',
    properties: {
      schemaVersion: { type: 'string' },
      provider: { type: 'string' },
      modelId: { type: 'string' },
      generatedAtUtc: { type: 'string' },
      forecastHorizonHours: { type: 'number' },
      inputSummary: { type: 'object' },
      possibleEvents: { type: 'array', items: { type: 'object' } },
      explanation: { type: 'array', items: { type: 'string' } },
      uncertainty: { type: 'array', items: { type: 'string' } },
      mandatoryLimit: { type: 'string' }
    },
    required: ['schemaVersion', 'provider', 'modelId', 'generatedAtUtc', 'forecastHorizonHours', 'inputSummary', 'possibleEvents', 'explanation', 'uncertainty', 'mandatoryLimit']
  };
}

function extractText(apiJson) {
  const parts = apiJson?.candidates?.[0]?.content?.parts;
  return Array.isArray(parts) ? parts.map(part => part.text || '').join('').trim() : String(apiJson?.text || '').trim();
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    const match = String(text || '').match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Gemini response did not contain JSON.');
    return JSON.parse(match[0]);
  }
}

function asText(value, max = 1000) {
  const text = String(value ?? '');
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

function eventOut(event, index) {
  if (!event || typeof event !== 'object') throw new Error(`CloudML event ${index + 1} is not an object.`);
  const evidence = Array.isArray(event.evidence) ? event.evidence.map(item => asText(item, 420)).filter(Boolean) : [];
  if (!evidence.length) throw new Error(`CloudML event ${index + 1} is missing evidence.`);
  if (!event.modelAgreement || typeof event.modelAgreement !== 'object') throw new Error(`CloudML event ${index + 1} is missing model agreement.`);
  return {
    eventType: asText(event.eventType || `Possible event ${index + 1}`, 160),
    earliestUtc: event.earliestUtc || null,
    latestUtc: event.latestUtc || null,
    probabilityBand: ['lower', 'medium', 'higher', 'unknown'].includes(event.probabilityBand) ? event.probabilityBand : 'unknown',
    confidence: ['low', 'medium-low', 'medium', 'medium-high'].includes(event.confidence) ? event.confidence : 'low',
    plainLanguage: asText(event.plainLanguage || 'No plain-language summary returned.', 800),
    evidence,
    modelAgreement: event.modelAgreement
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

function validateForecast(candidate, request, runId) {
  if (!candidate || typeof candidate !== 'object') throw new Error('CloudML output is not an object.');
  if (candidate.schemaVersion !== SCHEMA_VERSION) throw new Error('CloudML schema mismatch.');
  if (candidate.provider !== 'gemini') throw new Error('CloudML provider mismatch.');
  const mandatoryLimit = asText(candidate.mandatoryLimit || MANDATORY_LIMIT, 600);
  if (!/(educational|training-grade)/.test(mandatoryLimit.toLowerCase())) throw new Error('Mandatory safety limit missing.');
  const possibleEvents = Array.isArray(candidate.possibleEvents) ? candidate.possibleEvents.map(eventOut) : [];
  validateForecastSemantics({ forecastHorizonHours: Number(candidate.forecastHorizonHours || request.dataDefinition.outlook?.horizonHours || 0), possibleEvents }, request);
  return {
    schemaVersion: SCHEMA_VERSION,
    provider: 'gemini',
    implementationRequirement: 'OPTIONAL_HISTORICAL_EXPLAINER',
    prototypeTool: 'Google AI Studio / GeminiStudio',
    modelId: asText(candidate.modelId || MODEL_ID, 120),
    generatedAtUtc: candidate.generatedAtUtc || new Date().toISOString(),
    forecastHorizonHours: Number(candidate.forecastHorizonHours || request.dataDefinition.outlook?.horizonHours || 0),
    inputSummary: candidate.inputSummary || {
      timeRangeLabel: request.dataDefinition.timeRange?.label || 'Selected range',
      dataIntervalLabel: request.dataDefinition.dataInterval?.label || 'Selected interval',
      featureWindowMinutes: request.dataDefinition.featureWindow?.effectiveMinutes || request.dataDefinition.featureWindow?.minutes || 0,
      coverageWarnings: request.dataDefinition.coverageWarnings || []
    },
    possibleEvents,
    explanation: Array.isArray(candidate.explanation) ? candidate.explanation.map(item => asText(item, 700)) : [],
    uncertainty: Array.isArray(candidate.uncertainty) ? candidate.uncertainty.map(item => asText(item, 700)) : ['CloudML uncertainty was not detailed; treat this as experimental.'],
    mandatoryLimit,
    provenance: {
      runId,
      analysisRunId: request.runId || null,
      provider: 'gemini',
      prototypeTool: 'Google AI Studio / GeminiStudio',
      modelId: MODEL_ID,
      route: ROUTE_FORECAST,
      schemaVersion: SCHEMA_VERSION,
      dataDefinitionSchemaVersion: DATA_DEFINITION_SCHEMA_VERSION,
      promptTemplateVersion: PROMPT_TEMPLATE_VERSION,
      inputTimeRange: request.dataDefinition.timeRange || null,
      dataInterval: request.dataDefinition.dataInterval || null,
      featureWindow: request.dataDefinition.featureWindow || null,
      horizon: request.dataDefinition.outlook || null,
      runTimestampUtc: new Date().toISOString(),
      serverValidated: true,
      limitations: [
        MANDATORY_LIMIT,
        'Server validated schema before renderer display.',
        'Historical/backtest CloudML explanations must not use current/live rows or post-window outcomes as inputs.'
      ]
    }
  };
}

async function forecast(payload) {
  if (!process.env.GEMINI_API_KEY) {
    return {
      ok: false,
      status: 'not-configured',
      error: 'Gemini CloudML backend is not configured.',
      safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
      statusInfo: statusPayload()
    };
  }
  const request = validateRequest(payload);
  const runId = `cloudml-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const url = `${GEMINI_GENERATE_BASE_URL}/${encodeURIComponent(MODEL_ID)}:generateContent`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLOUDML_TIMEOUT_MS);
  let geminiResponse;
  try {
    geminiResponse = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': process.env.GEMINI_API_KEY
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(promptFor(request)) }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: responseSchema()
      }
    }),
    signal: controller.signal
  });
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return {
        ok: false,
        status: 'timeout',
        error: `CloudML forecast timed out after ${Math.round(CLOUDML_TIMEOUT_MS / 1000)} seconds.`,
        safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
        runId,
        statusInfo: statusPayload()
      };
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
  const apiJson = await geminiResponse.json().catch(() => ({}));
  if (!geminiResponse.ok) {
    return {
      ok: false,
      status: 'failed',
      error: `Gemini API request failed: HTTP ${geminiResponse.status}`,
      providerError: asText(apiJson?.error?.message || geminiResponse.statusText || 'Unknown provider error', 600),
      safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.',
      runId
    };
  }
  const candidate = parseJson(extractText(apiJson));
  return { ok: true, status: 'ok', forecast: validateForecast(candidate, request, runId) };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    if (req.method === 'GET' && url.pathname === ROUTE_STATUS) {
      sendJson(res, 200, statusPayload());
      return;
    }
    if (req.method === 'POST' && url.pathname === ROUTE_FORECAST) {
      const body = await readBody(req);
      const payload = JSON.parse(body || '{}');
      const result = await forecast(payload);
      sendJson(res, result.ok ? 200 : 503, result);
      return;
    }
    sendJson(res, 404, { error: 'Not found.', routes: [ROUTE_STATUS, ROUTE_FORECAST] });
  } catch (error) {
    sendJson(res, 500, {
      ok: false,
      status: 'failed',
      error: String(error?.message || error),
      safeFallback: 'Rules, trend, analog, and ensemble fallback remain available.'
    });
  }
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Mission Shield Lite CloudML proxy listening on http://127.0.0.1:${PORT}`);
  });
}

module.exports = { server, statusPayload, forecast };
