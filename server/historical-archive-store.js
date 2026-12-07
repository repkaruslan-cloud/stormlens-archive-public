'use strict';

// Patched by strict archive graph/no-report gate: missing archive rows must not produce model/report fallbacks.

const fs = require('fs/promises');
const path = require('path');
const https = require('https');
const http = require('http');
const zlib = require('zlib');

const METRICS = ['kp', 'bz', 'bt', 'speed', 'density', 'xray', 'alerts'];
const DEFAULT_FINALIZATION_LAG_HOURS = Math.min(Math.max(Number(process.env.HISTORICAL_ARCHIVE_FINALIZATION_LAG_HOURS) || 48, 0), 720);
const MAX_RANGE_DAYS = 370;
const MAX_ARCHIVE_BYTES = Math.min(Math.max(Number(process.env.HISTORICAL_ARCHIVE_MAX_BYTES) || 120 * 1024 * 1024, 1024 * 1024), 300 * 1024 * 1024);
const AUTO_DOWNLOAD_TIMEOUT_MS = Math.min(Math.max(Number(process.env.HISTORICAL_ARCHIVE_DOWNLOAD_TIMEOUT_MS) || 45000, 5000), 180000);
const AUTO_DOWNLOAD_MAX_DAYS_PER_REQUEST = Math.min(Math.max(Number(process.env.HISTORICAL_ARCHIVE_DOWNLOAD_CHUNK_DAYS) || 31, 1), 45);
const AUTO_DOWNLOAD_URL = String(process.env.HISTORICAL_ARCHIVE_URL || process.env.MISSION_SHIELD_ARCHIVE_URL || '').trim();

// v3.2 fetch fix: the previous patch used kp.gfz.de, which is not the
// public JSON API host. GFZ documents kp.gfz.de/app/json/.
const GFZ_KP_URL_TEMPLATE = String(
  process.env.HISTORICAL_ARCHIVE_GFZ_KP_URL
  || 'https://kp.gfz.de/app/json/?start={{startDate}}&end={{endDate}}&index=Kp'
).trim();

const CDAWEB_OMNI_URL_TEMPLATE = String(
  process.env.HISTORICAL_ARCHIVE_CDAWEB_OMNI_URL
  || 'https://cdaweb.gsfc.nasa.gov/hapi/data?format=json&id=OMNI_HRO2_5MIN&parameters=F,BZ_GSM,flow_speed,proton_density&time.min={{startUtcNoMs}}&time.max={{endUtcNoMs}}'
).trim();

const SWPC_MAG_7DAY_URL = String(process.env.HISTORICAL_ARCHIVE_SWPC_MAG_URL || 'https://services.swpc.noaa.gov/products/solar-wind/mag-7-day.json').trim();
const SWPC_PLASMA_7DAY_URL = String(process.env.HISTORICAL_ARCHIVE_SWPC_PLASMA_URL || 'https://services.swpc.noaa.gov/products/solar-wind/plasma-7-day.json').trim();
const SWPC_RTSW_MAG_URL = String(process.env.HISTORICAL_ARCHIVE_SWPC_RTSW_MAG_URL || 'https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json').trim();
const SWPC_RTSW_WIND_URL = String(process.env.HISTORICAL_ARCHIVE_SWPC_RTSW_WIND_URL || 'https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json').trim();
const SWPC_XRAY_7DAY_URL = String(process.env.HISTORICAL_ARCHIVE_SWPC_XRAY_URL || 'https://services.swpc.noaa.gov/json/goes/primary/xrays-7-day.json').trim();
const SWPC_XRAY_6HOUR_URL = String(process.env.HISTORICAL_ARCHIVE_SWPC_XRAY_6HOUR_URL || 'https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json').trim();

const disabled = value => /^(0|false|no|off)$/i.test(String(value || '').trim());
const AUTO_DOWNLOAD_ENABLED = !disabled(process.env.HISTORICAL_ARCHIVE_AUTO_DOWNLOAD ?? process.env.MISSION_SHIELD_ARCHIVE_AUTO_DOWNLOAD ?? '1');
const DEFAULT_GFZ_DOWNLOAD_ENABLED = !disabled(process.env.HISTORICAL_ARCHIVE_DEFAULT_GFZ_KP ?? '1');
const DEFAULT_CDAWEB_OMNI_ENABLED = !disabled(process.env.HISTORICAL_ARCHIVE_DEFAULT_CDAWEB_OMNI ?? '1');
const DEFAULT_SWPC_RECENT_ENABLED = !disabled(process.env.HISTORICAL_ARCHIVE_DEFAULT_SWPC_RECENT ?? '1');
const ALLOW_LOCAL_HTTP_DOWNLOAD = !disabled(process.env.HISTORICAL_ARCHIVE_ALLOW_LOCAL_HTTP ?? '0');

const INTERVALS = {
  native: null,
  '1m': 60_000,
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '30m': 30 * 60_000,
  '1h': 60 * 60_000,
  '3h': 3 * 60 * 60_000,
  '6h': 6 * 60 * 60_000,
  '1d': 24 * 60 * 60_000
};

const DEFAULT_CADENCE_MS = {
  kp: 3 * 60 * 60_000,
  bz: 60_000,
  bt: 60_000,
  speed: 60_000,
  density: 60_000,
  xray: 60_000,
  alerts: 24 * 60 * 60_000
};

const DEFAULT_SOURCE_VERSIONS = Object.freeze({
  kp: 'local-or-auto-archive.kp.v3',
  bz: 'local-or-auto-archive.imf.v3',
  bt: 'local-or-auto-archive.imf.v3',
  speed: 'local-or-auto-archive.solarwind.v3',
  density: 'local-or-auto-archive.solarwind.v3',
  xray: 'local-or-auto-archive.xray.v3',
  alerts: 'local-or-auto-archive.events.v3'
});

const GFZ_SOURCE_VERSIONS = Object.freeze({
  kp: 'gfz-potsdam-kp-json-api.auto-download.v2'
});

const CDAWEB_SOURCE_VERSIONS = Object.freeze({
  bz: 'nasa-cdaweb-omni-hro2-5min-hapi.auto-download.v1',
  bt: 'nasa-cdaweb-omni-hro2-5min-hapi.auto-download.v1',
  speed: 'nasa-cdaweb-omni-hro2-5min-hapi.auto-download.v1',
  density: 'nasa-cdaweb-omni-hro2-5min-hapi.auto-download.v1'
});

const SWPC_SOURCE_VERSIONS = Object.freeze({
  bz: 'noaa-swpc-solar-wind-7day.filtered-auto-backfill.v1',
  bt: 'noaa-swpc-solar-wind-7day.filtered-auto-backfill.v1',
  speed: 'noaa-swpc-solar-wind-7day.filtered-auto-backfill.v1',
  density: 'noaa-swpc-solar-wind-7day.filtered-auto-backfill.v1',
  xray: 'noaa-swpc-goes-xray-7day.filtered-auto-backfill.v1'
});

const METRIC_DEFAULT_AGGREGATION = {
  kp: 'max',
  kpNow: 'max',
  kp3h: 'max',
  bz: 'min',
  bt: 'max',
  speed: 'mean',
  density: 'median',
  xray: 'peak',
  alerts: 'count'
};

function iso(value) {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function utcNoFraction(value) {
  const parsed = Date.parse(value || '');
  if (Number.isFinite(parsed)) {
    return new Date(Math.floor(parsed / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }
  return String(value || '').replace(/\.\d+Z$/, 'Z');
}

function noCurrentCutoffMs() {
  return Date.now() - DEFAULT_FINALIZATION_LAG_HOURS * 3600000;
}

function nowArchiveAsOf() {
  return new Date(noCurrentCutoffMs()).toISOString();
}

function parseKpValue(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  if (!text) return null;
  const normalized = text.replace(/[−–—]/g, '-');
  const match = normalized.match(/^([0-9](?:\.[0-9]+)?)([+\-oO])?$/);
  if (match) {
    const base = Number(match[1]);
    if (!Number.isFinite(base)) return null;
    const mark = match[2];
    if (mark === '+') return Math.min(9, base + 1 / 3);
    if (mark === '-') return Math.max(0, base - 1 / 3);
    return base;
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function safeNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function valueIsFill(value, fill) {
  const n = safeNumber(value);
  if (n === null) return true;
  const fillNumber = safeNumber(fill);
  if (fillNumber !== null && Math.abs(n - fillNumber) < 1e-9) return true;
  return Math.abs(n) >= 9999 || n === 999.99 || n === 99999.9 || n === 9999999;
}

function metricNumber(value, metric, fill = null) {
  if (metric === 'kp' || metric === 'kpNow' || metric === 'kp3h') {
    return parseKpValue(value);
  }
  if (valueIsFill(value, fill)) return null;
  return safeNumber(value);
}

function pointTimeMs(point) {
  if (!point || typeof point !== 'object') return null;
  if (Number.isFinite(point.x)) return point.x;
  const parsed = Date.parse(point.t || point.time || point.time_tag || point.timestamp || point.date || point.datetime || point.Time || '');
  return Number.isFinite(parsed) ? parsed : null;
}

function coercePoint(point, metric) {
  if (!point || typeof point !== 'object') return null;
  const x = pointTimeMs(point);
  if (!Number.isFinite(x)) return null;
  if (metric === 'alerts') {
    return {
      x,
      t: new Date(x).toISOString(),
      v: 1,
      title: String(point.title || point.event || point.message || 'Archived event').slice(0, 180),
      message: String(point.message || point.summary || '').slice(0, 1200),
      sourceVersion: point.sourceVersion || null
    };
  }
  const raw = point.v ?? point.value ?? point[metric] ?? point.flux ?? point.kp ?? point.Kp;
  const v = metricNumber(raw, metric, point.fill ?? null);
  if (v === null) return null;
  return {
    ...point,
    x,
    t: new Date(x).toISOString(),
    v
  };
}

function emptySeries() {
  return {
    kp: [],
    kpNow: [],
    kp3h: [],
    bz: [],
    bt: [],
    speed: [],
    density: [],
    xray: [],
    alerts: []
  };
}

function emptyNormalized(asOfUtc = nowArchiveAsOf()) {
  return {
    archiveAsOfUtc: asOfUtc,
    sourceVersions: { ...DEFAULT_SOURCE_VERSIONS },
    series: emptySeries(),
    loadedRows: 0,
    paths: [],
    downloadSources: [],
    autoDownloaded: false,
    warnings: []
  };
}

function pushIfPresent(series, row, metric) {
  if (metric === 'alerts') return;
  const value = metric === 'xray'
    ? row.xray ?? row.xrayFlux ?? row.flux
    : row[metric];
  const v = metricNumber(value, metric);
  const x = pointTimeMs(row);
  if (!Number.isFinite(x) || v === null) return;
  series[metric].push({ x, t: new Date(x).toISOString(), v });
}

function firstArray(data, names) {
  for (const name of names) {
    if (Array.isArray(data?.[name])) return data[name];
  }
  return null;
}


// Patched by 2026-09-01.archive-stack-safe-v3: stack-safe array/time helpers for large archives.
function archiveAppendArraySafe(target, input) {
  if (!Array.isArray(target) || !Array.isArray(input) || !input.length) return target;
  for (let i = 0; i < input.length; i += 1) {
    target.push(input[i]);
  }
  return target;
}

function archiveSeriesLatestMs(series) {
  let latest = -Infinity;
  if (!series || typeof series !== 'object') return latest;
  for (const arr of Object.values(series)) {
    if (!Array.isArray(arr) || !arr.length) continue;
    for (let i = 0; i < arr.length; i += 1) {
      const x = arr[i]?.x;
      if (Number.isFinite(x) && x > latest) latest = x;
    }
  }
  return latest;
}

function archiveSeriesLoadedRows(series) {
  let total = 0;
  if (!series || typeof series !== 'object') return total;
  for (const arr of Object.values(series)) {
    if (Array.isArray(arr)) total += arr.length;
  }
  return total;
}

function archiveMaxNumber(values) {
  let best = -Infinity;
  if (!Array.isArray(values)) return best;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (Number.isFinite(value) && value > best) best = value;
  }
  return best;
}

function archiveMinNumber(values) {
  let best = Infinity;
  if (!Array.isArray(values)) return best;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (Number.isFinite(value) && value < best) best = value;
  }
  return best;
}

function archiveSafePointKey(point) {
  return `${point?.x}:${point?.v}:${point?.title || ''}`;
}



function finalizeAliasesAndMeta(normalized, sourceVersions = null, sourceName = null) {
  // Patched by 2026-09-01.archive-stack-safe-v3: no Object.values(...).flat() or Math.max(...hugeArray).
  if (!normalized?.series) return normalized;

  if (!normalized.series.kp.length && normalized.series.kp3h.length) normalized.series.kp = normalized.series.kp3h.slice();
  if (!normalized.series.kp3h.length && normalized.series.kp.length) normalized.series.kp3h = normalized.series.kp.slice();
  if (!normalized.series.kpNow.length && normalized.series.kp.length) normalized.series.kpNow = normalized.series.kp.slice();

  for (const metric of Object.keys(normalized.series)) {
    if (Array.isArray(normalized.series[metric]) && normalized.series[metric].length > 1) {
      normalized.series[metric].sort((a, b) => a.x - b.x);
    }
  }

  const latest = archiveSeriesLatestMs(normalized.series);
  if (Number.isFinite(latest)) {
    normalized.archiveAsOfUtc = new Date(Math.min(latest, noCurrentCutoffMs())).toISOString();
  }

  normalized.loadedRows = archiveSeriesLoadedRows(normalized.series);
  if (sourceVersions) normalized.sourceVersions = { ...normalized.sourceVersions, ...sourceVersions };
  if (sourceName) normalized.downloadSources.push(sourceName);
  return normalized;
}

function normalizeGfzKpJson(data) {
  const times = firstArray(data, ['datetime', 'time', 'times', 'Time', 'DATE_TIME', 'timestamp']);
  const kpValues = firstArray(data, ['Kp', 'kp', 'KP', 'Kp_index', 'kp_index', 'index']);
  if (!times || !kpValues || times.length !== kpValues.length) return null;

  const normalized = emptyNormalized();
  normalized.sourceVersions = { ...normalized.sourceVersions, ...GFZ_SOURCE_VERSIONS };
  normalized.downloadSources = ['GFZ Potsdam Kp JSON API'];
  normalized.autoDownloaded = true;

  for (let i = 0; i < times.length; i += 1) {
    const x = Date.parse(times[i]);
    const v = parseKpValue(kpValues[i]);
    if (Number.isFinite(x) && v !== null && x <= noCurrentCutoffMs()) {
      normalized.series.kp.push({ x, t: new Date(x).toISOString(), v });
    }
  }
  return finalizeAliasesAndMeta(normalized, GFZ_SOURCE_VERSIONS, null);
}

function normalizeHapiOmniJson(data) {
  if (!data || !Array.isArray(data.parameters) || !Array.isArray(data.data)) return null;
  const names = data.parameters.map(p => p.name);
  const indexOf = (...wanted) => {
    for (const name of wanted) {
      const idx = names.findIndex(n => String(n).toLowerCase() === String(name).toLowerCase());
      if (idx >= 0) return idx;
    }
    return -1;
  };
  const fillFor = idx => idx >= 0 ? data.parameters[idx]?.fill : null;
  const timeIdx = indexOf('Time');
  const bzIdx = indexOf('BZ_GSM', 'Bz_GSM', 'bz_gsm');
  const btIdx = indexOf('F', 'ABS_B', 'BT');
  const speedIdx = indexOf('flow_speed', 'Flow_Speed', 'V');
  const densityIdx = indexOf('proton_density', 'N', 'density');
  if (timeIdx < 0 || (bzIdx < 0 && btIdx < 0 && speedIdx < 0 && densityIdx < 0)) return null;

  const normalized = emptyNormalized();
  normalized.sourceVersions = { ...normalized.sourceVersions, ...CDAWEB_SOURCE_VERSIONS };
  normalized.downloadSources = ['NASA CDAWeb OMNI HAPI'];
  normalized.autoDownloaded = true;

  for (const row of data.data) {
    const values = Array.isArray(row) ? row : names.map(name => row?.[name]);
    const x = Date.parse(values[timeIdx]);
    if (!Number.isFinite(x) || x > noCurrentCutoffMs()) continue;
    const bz = bzIdx >= 0 ? metricNumber(values[bzIdx], 'bz', fillFor(bzIdx)) : null;
    const bt = btIdx >= 0 ? metricNumber(values[btIdx], 'bt', fillFor(btIdx)) : null;
    const speed = speedIdx >= 0 ? metricNumber(values[speedIdx], 'speed', fillFor(speedIdx)) : null;
    const density = densityIdx >= 0 ? metricNumber(values[densityIdx], 'density', fillFor(densityIdx)) : null;
    if (bz !== null) normalized.series.bz.push({ x, t: new Date(x).toISOString(), v: bz });
    if (bt !== null) normalized.series.bt.push({ x, t: new Date(x).toISOString(), v: bt });
    if (speed !== null) normalized.series.speed.push({ x, t: new Date(x).toISOString(), v: speed });
    if (density !== null) normalized.series.density.push({ x, t: new Date(x).toISOString(), v: density });
  }

  return finalizeAliasesAndMeta(normalized, CDAWEB_SOURCE_VERSIONS, null);
}

function tableRows(data) {
  if (Array.isArray(data) && data.length && Array.isArray(data[0])) {
    const headers = data[0].map(h => String(h).trim());
    return data.slice(1).map(row => Object.fromEntries(headers.map((h, i) => [h, row[i]])));
  }
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return tableRows(data.data);
  if (Array.isArray(data?.rows)) return data.rows;
  return [];
}

function rowValue(row, names) {
  for (const name of names) {
    if (row && row[name] !== undefined && row[name] !== null && row[name] !== '') return row[name];
  }
  return null;
}

function normalizeSwpcRows(kind, data, request = null) {
  const rows = tableRows(data);
  if (!rows.length) return null;

  const normalized = emptyNormalized();
  normalized.sourceVersions = { ...normalized.sourceVersions, ...SWPC_SOURCE_VERSIONS };
  normalized.downloadSources = ['NOAA SWPC filtered recent JSON backfill'];
  normalized.autoDownloaded = true;

  const minMs = Number.isFinite(request?.startMs) ? request.startMs : -Infinity;
  const maxMs = Math.min(Number.isFinite(request?.endMs) ? request.endMs : Infinity, noCurrentCutoffMs());

  for (const row of rows) {
    const x = pointTimeMs(row);
    if (!Number.isFinite(x) || x < minMs || x > maxMs) continue;

    if (kind === 'mag') {
      const bz = metricNumber(rowValue(row, ['bz_gsm', 'bz', 'Bz', 'BZ_GSM']), 'bz');
      const bt = metricNumber(rowValue(row, ['bt', 'Bt', 'total_field', 'F']), 'bt');
      if (bz !== null) normalized.series.bz.push({ x, t: new Date(x).toISOString(), v: bz });
      if (bt !== null) normalized.series.bt.push({ x, t: new Date(x).toISOString(), v: bt });
    }

    if (kind === 'wind' || kind === 'plasma') {
      const speed = metricNumber(rowValue(row, ['proton_speed', 'speed', 'bulk_speed', 'flow_speed']), 'speed');
      const density = metricNumber(rowValue(row, ['proton_density', 'density', 'n', 'N']), 'density');
      if (speed !== null) normalized.series.speed.push({ x, t: new Date(x).toISOString(), v: speed });
      if (density !== null) normalized.series.density.push({ x, t: new Date(x).toISOString(), v: density });
    }

    if (kind === 'xray') {
      const energy = String(row.energy || row.channel || row.band || '').toLowerCase();
      if (energy && !energy.includes('0.1-0.8') && !energy.includes('long')) continue;
      const flux = metricNumber(rowValue(row, ['flux', 'observed_flux', 'xray_flux']), 'xray');
      if (flux !== null) normalized.series.xray.push({ x, t: new Date(x).toISOString(), v: flux });
    }
  }

  if (!normalized.series.xray.length && kind === 'xray') {
    // If the feed does not tag energy bands, keep the valid flux rows.
    for (const row of rows) {
      const x = pointTimeMs(row);
      if (!Number.isFinite(x) || x < minMs || x > maxMs) continue;
      const flux = metricNumber(rowValue(row, ['flux', 'observed_flux', 'xray_flux']), 'xray');
      if (flux !== null) normalized.series.xray.push({ x, t: new Date(x).toISOString(), v: flux });
    }
  }

  return finalizeAliasesAndMeta(normalized, SWPC_SOURCE_VERSIONS, null);
}

function normalizeArchiveData(data) {
  const gfz = normalizeGfzKpJson(data);
  if (gfz) return gfz;
  const hapi = normalizeHapiOmniJson(data);
  if (hapi) return hapi;

  const normalized = emptyNormalized();
  if (!data || typeof data !== 'object') {
    return normalized;
  }

  if (data.series && typeof data.series === 'object') {
    for (const metric of Object.keys(normalized.series)) {
      const input = Array.isArray(data.series[metric]) ? data.series[metric] : [];
      normalized.series[metric] = input.map(point => coercePoint(point, metric)).filter(Boolean);
    }
  }

  const rows = Array.isArray(data.rows) ? data.rows : Array.isArray(data.data) && !Array.isArray(data.data[0]) ? data.data : [];
  for (const row of rows) {
    for (const metric of ['kp', 'bz', 'bt', 'speed', 'density']) pushIfPresent(normalized.series, row, metric);
    pushIfPresent(normalized.series, { ...row, xray: row.xray ?? row.xrayFlux ?? row.flux }, 'xray');
    if (row.alert || row.event || row.title || row.messageType === 'alert') {
      const alertPoint = coercePoint(row, 'alerts');
      if (alertPoint) normalized.series.alerts.push(alertPoint);
    }
  }

  finalizeAliasesAndMeta(normalized);
  // Patched by 2026-09-01.archive-stack-safe-v3: stack-safe latest timestamp calculation.
  const latestMs = archiveSeriesLatestMs(normalized.series);
  const latest = Number.isFinite(latestMs) ? new Date(latestMs).toISOString() : null;
  const requestedAsOf = iso(data.archiveAsOfUtc || data.finalizedThroughUtc || latest || nowArchiveAsOf());
  const asOfMs = Math.min(Date.parse(requestedAsOf || nowArchiveAsOf()), noCurrentCutoffMs());
  normalized.archiveAsOfUtc = new Date(asOfMs).toISOString();
  normalized.sourceVersions = {
    ...DEFAULT_SOURCE_VERSIONS,
    ...(data.sourceVersions && typeof data.sourceVersions === 'object' ? data.sourceVersions : {})
  };
  normalized.loadedRows = (Array.isArray(data.rows) ? data.rows.length : 0) + Object.values(normalized.series).reduce((sum, arr) => sum + arr.length, 0);
  normalized.paths = [];
  normalized.downloadSources = Array.isArray(data.downloadSources) ? data.downloadSources.slice(0, 20) : [];
  normalized.autoDownloaded = Boolean(data.autoDownloaded);
  normalized.warnings = Array.isArray(data.warnings) ? data.warnings.slice(0, 50) : [];
  return normalized;
}

async function readJsonIfExists(file) {
  try {
    const stat = await fs.stat(file);
    if (stat.size > MAX_ARCHIVE_BYTES) {
      throw new Error(`Archive file too large: ${file}`);
    }
    const text = await fs.readFile(file, 'utf8');
    return { path: file, data: JSON.parse(text) };
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}


function mergeNormalizedData(records) {
  // Patched by 2026-09-01.archive-stack-safe-v3: stack-safe merge for large NOAA/NCEI RTSW archives.
  const merged = emptyNormalized();
  let latestAsOfMs = 0;

  for (const record of records || []) {
    if (!record) continue;
    archiveAppendArraySafe(merged.paths, record.paths || []);
    archiveAppendArraySafe(merged.downloadSources, record.downloadSources || []);
    merged.sourceVersions = { ...merged.sourceVersions, ...(record.sourceVersions || {}) };
    merged.loadedRows += record.loadedRows || 0;
    merged.autoDownloaded = merged.autoDownloaded || Boolean(record.autoDownloaded);
    archiveAppendArraySafe(merged.warnings, record.warnings || []);

    const asOfMs = Date.parse(record.archiveAsOfUtc || '');
    if (Number.isFinite(asOfMs)) latestAsOfMs = Math.max(latestAsOfMs, asOfMs);

    for (const metric of Object.keys(merged.series)) {
      archiveAppendArraySafe(merged.series[metric], record.series?.[metric] || []);
    }
  }

  for (const metric of Object.keys(merged.series)) {
    const source = merged.series[metric];
    if (!Array.isArray(source) || !source.length) {
      merged.series[metric] = [];
      continue;
    }

    const seen = new Set();
    const output = [];
    for (let i = 0; i < source.length; i += 1) {
      const point = source[i];
      const key = archiveSafePointKey(point);
      if (seen.has(key)) continue;
      seen.add(key);
      output.push(point);
    }
    output.sort((a, b) => a.x - b.x);
    merged.series[metric] = output;
  }

  finalizeAliasesAndMeta(merged);
  if (latestAsOfMs) {
    merged.archiveAsOfUtc = new Date(Math.min(latestAsOfMs, noCurrentCutoffMs())).toISOString();
  }
  merged.downloadSources = [...new Set(merged.downloadSources)].slice(0, 20);
  merged.warnings = [...new Set(merged.warnings)].slice(0, 50);
  return merged;
}

function mergeArchiveData(items) {
  if (!items.length) {
    return emptyNormalized();
  }
  return mergeNormalizedData(items.map(item => {
    const normalized = normalizeArchiveData(item.data);
    normalized.paths = [item.path];
    return normalized;
  }));
}


function aggregateValues(values, mode) {
  // Patched by 2026-09-01.archive-stack-safe-v3: min/max avoid Math.min/Math.max spread.
  const nums = values.filter(Number.isFinite);
  if (!nums.length) return null;
  if (mode === 'count') return nums.length;
  if (mode === 'min') return archiveMinNumber(nums);
  if (mode === 'max') return archiveMaxNumber(nums);
  if (mode === 'peak') return nums.reduce((best, v) => Math.abs(v) > Math.abs(best) ? v : best, nums[0]);
  if (mode === 'mean') return nums.reduce((a, b) => a + b, 0) / nums.length;
  if (mode === 'median') {
    const sorted = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return nums[nums.length - 1];
}

function bucketSeries(points, metric, bucketMs, aggregationMode) {
  const normalized = (Array.isArray(points) ? points : []).map(point => coercePoint(point, metric)).filter(Boolean).sort((a, b) => a.x - b.x);
  if (!bucketMs) return normalized;
  const mode = metric === 'alerts' ? 'count' : (aggregationMode && aggregationMode !== 'metricDefault' ? aggregationMode : METRIC_DEFAULT_AGGREGATION[metric] || 'latest');
  const buckets = new Map();
  normalized.forEach(point => {
    const bucketStart = Math.floor(point.x / bucketMs) * bucketMs;
    if (!buckets.has(bucketStart)) buckets.set(bucketStart, []);
    buckets.get(bucketStart).push(point);
  });
  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([bucketStart, bucketPoints]) => {
      if (metric === 'alerts') {
        return {
          x: bucketStart,
          t: new Date(bucketStart).toISOString(),
          v: bucketPoints.length,
          title: `${bucketPoints.length} archived event(s)`,
          message: bucketPoints.map(point => point.title).filter(Boolean).slice(0, 5).join('; ')
        };
      }
      const v = aggregateValues(bucketPoints.map(point => point.v), mode);
      return v === null ? null : { x: bucketStart, t: new Date(bucketStart).toISOString(), v };
    })
    .filter(Boolean);
}

function findGaps(points, expectedMs) {
  const sorted = (Array.isArray(points) ? points : []).map(point => point.x).filter(Number.isFinite).sort((a, b) => a - b);
  const gaps = [];
  if (sorted.length < 2 || !Number.isFinite(expectedMs) || expectedMs <= 0) return gaps;
  for (let i = 1; i < sorted.length; i += 1) {
    const delta = sorted[i] - sorted[i - 1];
    if (delta > expectedMs * 2.5) {
      gaps.push({
        startUtc: new Date(sorted[i - 1]).toISOString(),
        endUtc: new Date(sorted[i]).toISOString(),
        minutes: Math.round(delta / 60000)
      });
    }
  }
  return gaps.slice(0, 20);
}

function coverageForMetric(metric, points, request, sourceVersions, archiveAsOfUtc, extraWarnings = []) {
  const startMs = Date.parse(request.startUtc);
  const endMs = Date.parse(request.endUtc);
  const bucketMs = INTERVALS[request.intervalPreset] || DEFAULT_CADENCE_MS[metric] || 3600000;
  const expectedPointCount = metric === 'alerts'
    ? 0
    : Math.max(1, Math.floor((endMs - startMs) / Math.max(bucketMs, DEFAULT_CADENCE_MS[metric] || bucketMs)) + 1);
  const selectedPointCount = Array.isArray(points) ? points.length : 0;
  const coveragePct = metric === 'alerts'
    ? (selectedPointCount ? 100 : 0)
    : Math.max(0, Math.min(100, Math.round((selectedPointCount / expectedPointCount) * 100)));
  const status = selectedPointCount <= 0
    ? 'missing'
    : coveragePct >= 90
      ? 'full'
      : coveragePct >= 25
        ? 'partial'
        : 'thin';
  const warnings = selectedPointCount ? [] : ['No archive rows found for this metric in the selected window.'];
  return {
    field: metric,
    feedKey: metric,
    selectedPointCount,
    expectedPointCount,
    coveragePct,
    status,
    gaps: findGaps(points, Math.max(bucketMs, DEFAULT_CADENCE_MS[metric] || bucketMs)),
    sourceVersion: sourceVersions[metric] || DEFAULT_SOURCE_VERSIONS[metric],
    finalizedThroughUtc: archiveAsOfUtc,
    finalizationLagHours: DEFAULT_FINALIZATION_LAG_HOURS,
    processingLevel: 'finalized-or-filtered-auto-backfill',
    warnings: [...warnings, ...extraWarnings].slice(0, 20)
  };
}

function validateHistoricalQuery(payload = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid historical query payload.');
  const startMs = Date.parse(payload.startUtc || '');
  const endMs = Date.parse(payload.endUtc || '');
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) throw new Error('Historical query requires valid startUtc and endUtc.');
  if (endMs <= startMs) throw new Error('Historical query endUtc must be after startUtc.');
  const days = (endMs - startMs) / 86400000;
  if (days > MAX_RANGE_DAYS) throw new Error(`Historical query range exceeds ${MAX_RANGE_DAYS} days.`);
  if (endMs > noCurrentCutoffMs() + 1000) throw new Error(`Historical query endUtc is after the no-current-data cutoff (${nowArchiveAsOf()}).`);
  const metrics = Array.isArray(payload.metrics) && payload.metrics.length
    ? payload.metrics.map(metric => String(metric)).filter(metric => METRICS.includes(metric)).slice(0, METRICS.length)
    : METRICS.slice();
  if (!metrics.length) throw new Error('No supported historical metrics requested.');
  const intervalPreset = Object.prototype.hasOwnProperty.call(INTERVALS, payload.intervalPreset) ? payload.intervalPreset : '1h';
  const aggregationMode = ['metricDefault', 'latest', 'mean', 'median', 'min', 'max', 'peak'].includes(payload.aggregationMode)
    ? payload.aggregationMode
    : 'metricDefault';
  const maxRows = Math.min(Math.max(Number(payload.maxRows) || 12000, 500), 50000);
  // Patched by 2026-09-01.archive-controls-charts-v1: per-request archive download controls.
  const nceiSwpcDailyMaxDays = Math.min(Math.max(Number(payload.nceiSwpcDailyMaxDays) || Number(process.env.HISTORICAL_ARCHIVE_NCEI_SWPC_DAILY_MAX_DAYS) || 7, 1), 120);
  const autoDownloadEnabled = payload.autoDownloadEnabled !== false;
  const forceAutoDownload = Boolean(payload.forceAutoDownload);
  return {
    startUtc: new Date(startMs).toISOString(),
    endUtc: new Date(endMs).toISOString(),
    startMs,
    endMs,
    metrics,
    intervalPreset,
    aggregationMode,
    maxRows,
    nceiSwpcDailyMaxDays,
    autoDownloadEnabled,
    forceAutoDownload
  };
}

function decimateSeries(series, maxRows) {
  const total = Object.values(series).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
  if (total <= maxRows) return series;
  const ratio = Math.ceil(total / maxRows);
  const next = {};
  for (const [key, points] of Object.entries(series)) {
    next[key] = (Array.isArray(points) ? points : []).filter((_, index) => index % ratio === 0);
  }
  return next;
}

function hasAnyRows(data) {
  return Object.values(data?.series || {}).some(points => Array.isArray(points) && points.length);
}

function countRowsInWindow(data, metric, request) {
  const points = data?.series?.[metric] || [];
  return points.filter(point => point.x >= request.startMs && point.x <= request.endMs).length;
}

function rowsInWindow(data, metric, request) {
  return countRowsInWindow(data, metric, request) > 0;
}

function expectedRowsForRequest(metric, request) {
  if (metric === 'alerts') return 0;
  const requestedMs = INTERVALS[request.intervalPreset] || DEFAULT_CADENCE_MS[metric] || 3600000;
  const expectedMs = Math.max(requestedMs, DEFAULT_CADENCE_MS[metric] || requestedMs);
  return Math.max(1, Math.floor((request.endMs - request.startMs) / expectedMs) + 1);
}

function coveragePctForRequest(data, metric, request) {
  const expected = expectedRowsForRequest(metric, request);
  if (!expected) return rowsInWindow(data, metric, request) ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round((countRowsInWindow(data, metric, request) / expected) * 100)));
}

function missingMetricsForRequest(data, request) {
  // Missing includes absent and materially incomplete coverage for the selected
  // window, so switching from 30d to 90d backfills the older part automatically.
  return request.metrics.filter(metric => (
    metric !== 'alerts'
    && (countRowsInWindow(data, metric, request) <= 0 || coveragePctForRequest(data, metric, request) < 70)
  ));
}

function hasRequestedRows(data, request) {
  return request.metrics.some(metric => rowsInWindow(data, metric, request));
}

function renderTemplateUrl(template, request) {
  const startUtcNoMs = utcNoFraction(request.startUtc);
  const endUtcNoMs = utcNoFraction(request.endUtc);
  const values = {
    startUtc: request.startUtc,
    endUtc: request.endUtc,
    startUtcNoMs,
    endUtcNoMs,
    startDate: request.startUtc.slice(0, 10),
    endDate: request.endUtc.slice(0, 10),
    startMs: String(request.startMs),
    endMs: String(request.endMs),
    startNoZ: request.startUtc.replace(/Z$/, ''),
    endNoZ: request.endUtc.replace(/Z$/, ''),
    startNoMsNoZ: startUtcNoMs.replace(/Z$/, ''),
    endNoMsNoZ: endUtcNoMs.replace(/Z$/, '')
  };
  return template
    .replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_match, key) => encodeURIComponent(values[key] || ''))
    .replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key) => encodeURIComponent(values[key] || ''));
}


// Patched by 2026-09-01.archive-sources-v2: normalize source query timestamps.
function stripFractionalUtcQueryParams(rawUrl, names = []) {
  try {
    const u = new URL(rawUrl);
    for (const name of names) {
      const value = u.searchParams.get(name);
      if (value) u.searchParams.set(name, utcNoFraction(value));
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function ensureGfzKpUrl(rawUrl) {
  return stripFractionalUtcQueryParams(rawUrl, ['start', 'end']);
}

function validateDownloadUrl(rawUrl) {
  const u = new URL(rawUrl);
  const localHttpAllowed = ALLOW_LOCAL_HTTP_DOWNLOAD && u.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !localHttpAllowed) {
    throw new Error('Archive auto-download URL must use HTTPS unless HISTORICAL_ARCHIVE_ALLOW_LOCAL_HTTP=1 is set for localhost testing.');
  }
  if (u.username || u.password) {
    throw new Error('Archive auto-download URL must not contain embedded credentials.');
  }
  return u;
}

function decodeBody(buffer, encoding = '') {
  const e = String(encoding || '').toLowerCase();
  if (e.includes('gzip')) return zlib.gunzipSync(buffer).toString('utf8');
  if (e.includes('deflate')) return zlib.inflateSync(buffer).toString('utf8');
  if (e.includes('br') && typeof zlib.brotliDecompressSync === 'function') return zlib.brotliDecompressSync(buffer).toString('utf8');
  return buffer.toString('utf8');
}


// Patched by 2026-09-01.archive-debuglog-scope-hotfix-v1: top-level helpers used by fetchText().
const ARCHIVE_DEBUG_DOWNLOADS_TOP_LEVEL = ['1', 'true', 'yes', 'debug'].includes(
  String(process.env.SHIELD_DEBUG || process.env.HISTORICAL_ARCHIVE_DEBUG || '').toLowerCase()
);

function redactArchiveUrl(rawUrl) {
  return String(rawUrl || '').replace(/([?&](?:key|api_key|token|access_token|password|secret)=)[^&]+/gi, '$1<redacted>');
}

function archiveDebugLog(label, value = '') {
  if (!ARCHIVE_DEBUG_DOWNLOADS_TOP_LEVEL) return;
  const suffix = value === '' ? '' : ` ${typeof value === 'string' ? value : JSON.stringify(value)}`;
  console.log(`[archive:${label}]${suffix}`);
}


// Patched by 2026-09-01.archive-progress-cancel-v1: archive progress/cancel bridge.
let archiveProgressSink = null;
let archiveCancelChecker = null;
let archiveProgressSeq = 0;
let archiveProgressState = {
  active: false,
  startedAtMs: 0,
  totalRequests: 0,
  completedRequests: 0,
  startedRequests: 0,
  activeFetch: null,
  reason: '',
  request: null
};

function configureArchiveProgress(options = {}) {
  if (typeof options.progressSink === 'function') archiveProgressSink = options.progressSink;
  if (typeof options.isCancelled === 'function') archiveCancelChecker = options.isCancelled;
}

function archiveIsCancelled() {
  try {
    return Boolean(typeof archiveCancelChecker === 'function' && archiveCancelChecker());
  } catch {
    return false;
  }
}

function archiveCancelledError() {
  const error = new Error('Archive download cancelled by user.');
  error.code = 'ARCHIVE_DOWNLOAD_CANCELLED';
  return error;
}

function rethrowIfArchiveCancelled(error) {
  if (archiveIsCancelled() || error?.code === 'ARCHIVE_DOWNLOAD_CANCELLED' || /archive download cancelled/i.test(String(error?.message || error || ''))) {
    throw error;
  }
}

function throwIfArchiveCancelled() {
  if (!archiveIsCancelled()) return;
  archiveProgressFinish('cancelled', 'Archive download cancelled by user.', { cancelled: true, ok: false });
  throw archiveCancelledError();
}

function archiveProgressUtcNoFraction(value) {
  const parsed = Date.parse(value || '');
  if (Number.isFinite(parsed)) return new Date(Math.floor(parsed / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return String(value || '').replace(/\.\d+Z$/, 'Z');
}

function archiveProgressDayStartMs(ms) {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function archiveProgressYmd(ms) {
  return new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
}

function archiveProgressYmdToIso(ymd, endOfDay = false) {
  const y = Number(String(ymd).slice(0, 4));
  const m = Number(String(ymd).slice(4, 6)) - 1;
  const d = Number(String(ymd).slice(6, 8));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return new Date(Date.UTC(y, m, d, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0)).toISOString();
}

function archiveProgressDayCount(request) {
  if (!request || !Number.isFinite(request.startMs) || !Number.isFinite(request.endMs) || request.endMs < request.startMs) return 0;
  const count = Math.floor((archiveProgressDayStartMs(request.endMs) - archiveProgressDayStartMs(request.startMs)) / 86400000) + 1;
  const maxDays = Math.min(Math.max(Number(request.nceiSwpcDailyMaxDays) || Number(process.env.HISTORICAL_ARCHIVE_NCEI_SWPC_DAILY_MAX_DAYS) || 7, 1), 120);
  return Math.min(Math.max(count, 0), maxDays);
}

function archiveProgressInferFromUrl(rawUrl) {
  const info = {
    url: String(rawUrl || ''),
    urlOrigin: '',
    urlPath: '',
    fileName: '',
    source: 'archive',
    sourceLabel: 'Archive source',
    rangeLabel: 'Selected archive window',
    rangeStartUtc: '',
    rangeEndUtc: ''
  };
  try {
    const u = new URL(rawUrl);
    info.urlOrigin = u.origin;
    info.urlPath = u.pathname;
    info.fileName = u.pathname.split('/').filter(Boolean).pop() || u.hostname;

    if (/kp\.gfz\.de/i.test(u.hostname)) {
      info.source = 'gfz-kp';
      info.sourceLabel = 'GFZ Kp';
      info.rangeStartUtc = archiveProgressUtcNoFraction(u.searchParams.get('start') || '');
      info.rangeEndUtc = archiveProgressUtcNoFraction(u.searchParams.get('end') || '');
    } else if (/cdaweb\.gsfc\.nasa\.gov/i.test(u.hostname)) {
      info.source = 'nasa-cdaweb-omni';
      info.sourceLabel = 'NASA CDAWeb OMNI';
      info.rangeStartUtc = archiveProgressUtcNoFraction(u.searchParams.get('time.min') || '');
      info.rangeEndUtc = archiveProgressUtcNoFraction(u.searchParams.get('time.max') || '');
    } else if (/ngdc\.noaa\.gov/i.test(u.hostname) && /rtsw-mag-1m_/i.test(u.pathname)) {
      info.source = 'noaa-ncei-mag';
      info.sourceLabel = 'NOAA/NCEI daily RTSW magnetometer';
      const m = u.pathname.match(/_(\d{8})\.json$/);
      if (m) {
        info.rangeStartUtc = archiveProgressYmdToIso(m[1], false) || '';
        info.rangeEndUtc = archiveProgressYmdToIso(m[1], true) || '';
      }
    } else if (/ngdc\.noaa\.gov/i.test(u.hostname) && /rtsw-wind-1m_/i.test(u.pathname)) {
      info.source = 'noaa-ncei-wind';
      info.sourceLabel = 'NOAA/NCEI daily RTSW plasma';
      const m = u.pathname.match(/_(\d{8})\.json$/);
      if (m) {
        info.rangeStartUtc = archiveProgressYmdToIso(m[1], false) || '';
        info.rangeEndUtc = archiveProgressYmdToIso(m[1], true) || '';
      }
    } else if (/services\.swpc\.noaa\.gov/i.test(u.hostname) && /xray/i.test(u.pathname)) {
      info.source = 'noaa-swpc-xray';
      info.sourceLabel = 'NOAA SWPC GOES X-ray';
      info.rangeLabel = info.fileName || 'Recent GOES X-ray';
    } else if (/services\.swpc\.noaa\.gov/i.test(u.hostname) && /rtsw_mag/i.test(u.pathname)) {
      info.source = 'noaa-swpc-rtsw-mag';
      info.sourceLabel = 'NOAA SWPC RTSW magnetometer';
    } else if (/services\.swpc\.noaa\.gov/i.test(u.hostname) && /rtsw_wind/i.test(u.pathname)) {
      info.source = 'noaa-swpc-rtsw-wind';
      info.sourceLabel = 'NOAA SWPC RTSW plasma';
    } else if (/services\.swpc\.noaa\.gov/i.test(u.hostname)) {
      info.source = 'noaa-swpc';
      info.sourceLabel = 'NOAA SWPC';
    }

    if (info.rangeStartUtc || info.rangeEndUtc) {
      info.rangeLabel = `${info.rangeStartUtc || 'start?'} → ${info.rangeEndUtc || 'end?'}`;
    }
  } catch {
    // Keep defaults.
  }
  return info;
}

function archiveProgressEstimateFetchCount(request) {
  const metrics = Array.isArray(request?.metrics) ? request.metrics : [];
  const has = (...names) => names.some(name => metrics.includes(name));
  let total = 0;
  try {
    if (AUTO_DOWNLOAD_URL) {
      const templated = /\{\{?[a-zA-Z0-9_]+\}?\}/.test(AUTO_DOWNLOAD_URL);
      total += templated ? Math.max(1, rangeChunks(request || {}).length) : 1;
    }
  } catch { total += AUTO_DOWNLOAD_URL ? 1 : 0; }
  try {
    if (has('kp', 'kpNow', 'kp3h') && DEFAULT_GFZ_DOWNLOAD_ENABLED) total += Math.max(1, rangeChunks({ ...(request || {}), metrics: ['kp'] }).length);
  } catch { if (has('kp', 'kpNow', 'kp3h')) total += 1; }
  try {
    if (has('bz', 'bt', 'speed', 'density') && DEFAULT_CDAWEB_OMNI_ENABLED) {
      total += Math.max(1, rangeChunks({ ...(request || {}), metrics: metrics.filter(metric => ['bz', 'bt', 'speed', 'density'].includes(metric)) }, Math.min(AUTO_DOWNLOAD_MAX_DAYS_PER_REQUEST, 10)).length);
    }
  } catch { if (has('bz', 'bt', 'speed', 'density')) total += 1; }

  const days = archiveProgressDayCount(request || {});
  if (has('bz', 'bt')) total += days;
  if (has('speed', 'density')) total += days;

  if (DEFAULT_SWPC_RECENT_ENABLED) {
    if (has('bz', 'bt')) total += 2;
    if (has('speed', 'density')) total += 2;
    if (has('xray')) total += 2;
  }
  return Math.max(1, total);
}

function archiveProgressPayload(update = {}) {
  const now = Date.now();
  const state = archiveProgressState || {};
  const activeFetch = update.activeFetch || state.activeFetch || {};
  const totalRequests = Math.max(1, Number(update.totalRequests ?? state.totalRequests ?? 1));
  const completedRequests = Math.max(0, Math.min(totalRequests, Number(update.completedRequests ?? state.completedRequests ?? 0)));
  const bytesLoaded = Number(update.bytesLoaded ?? activeFetch.bytesLoaded ?? 0);
  const bytesTotal = Number(update.bytesTotal ?? activeFetch.bytesTotal ?? 0);
  const filePercent = bytesTotal > 0 ? Math.max(0, Math.min(100, (bytesLoaded / bytesTotal) * 100)) : Number(update.filePercent ?? 0);
  const requestFraction = Math.max(0, Math.min(1, (completedRequests + (filePercent > 0 ? filePercent / 100 : 0)) / totalRequests));
  const overallPercent = Number.isFinite(Number(update.overallPercent))
    ? Number(update.overallPercent)
    : Math.max(0, Math.min(100, requestFraction * 100));
  const elapsedSeconds = state.startedAtMs ? Math.max(0, (now - state.startedAtMs) / 1000) : 0;
  const etaSeconds = overallPercent > 0 && overallPercent < 100
    ? Math.max(0, elapsedSeconds * ((100 - overallPercent) / overallPercent))
    : 0;

  return {
    eventVersion: 'archive-progress.v1',
    seq: ++archiveProgressSeq,
    patchedBy: '2026-09-01.archive-progress-cancel-v1',
    timestampUtc: new Date(now).toISOString(),
    active: Boolean(state.active),
    cancellable: Boolean(state.active),
    status: update.status || (state.active ? 'running' : 'idle'),
    phase: update.phase || 'progress',
    reason: update.reason || state.reason || '',
    message: update.message || '',
    request: update.request || state.request || null,
    source: update.source || activeFetch.source || '',
    sourceLabel: update.sourceLabel || activeFetch.sourceLabel || '',
    rangeLabel: update.rangeLabel || activeFetch.rangeLabel || '',
    rangeStartUtc: update.rangeStartUtc || activeFetch.rangeStartUtc || '',
    rangeEndUtc: update.rangeEndUtc || activeFetch.rangeEndUtc || '',
    urlOrigin: update.urlOrigin || activeFetch.urlOrigin || '',
    urlPath: update.urlPath || activeFetch.urlPath || '',
    fileName: update.fileName || activeFetch.fileName || '',
    bytesLoaded,
    bytesTotal: bytesTotal || 0,
    filePercent,
    completedRequests,
    startedRequests: Number(state.startedRequests || 0),
    totalRequests,
    overallPercent,
    elapsedSeconds,
    etaSeconds,
    ok: update.ok,
    cancelled: Boolean(update.cancelled),
    warning: update.warning || '',
    error: update.error || ''
  };
}

function archiveProgressEmit(update = {}) {
  if (typeof archiveProgressSink !== 'function') return;
  try {
    archiveProgressSink(archiveProgressPayload(update));
  } catch {
    // Progress must never break data loading.
  }
}

function archiveProgressStart(request, reason = 'archive-download') {
  archiveProgressState = {
    active: true,
    startedAtMs: Date.now(),
    totalRequests: archiveProgressEstimateFetchCount(request),
    completedRequests: 0,
    startedRequests: 0,
    activeFetch: null,
    reason,
    request: request ? {
      startUtc: request.startUtc,
      endUtc: request.endUtc,
      metrics: request.metrics,
      intervalPreset: request.intervalPreset,
      aggregationMode: request.aggregationMode,
      maxRows: request.maxRows,
      nceiSwpcDailyMaxDays: request.nceiSwpcDailyMaxDays,
      autoDownloadEnabled: request.autoDownloadEnabled,
      forceAutoDownload: request.forceAutoDownload
    } : null
  };
  archiveProgressEmit({
    phase: 'start',
    status: 'running',
    reason,
    message: `Preparing archive download for ${(request?.metrics || []).join(', ') || 'selected metrics'}.`,
    overallPercent: 0,
    request: archiveProgressState.request
  });
}

function archiveProgressFetchStart(rawUrl) {
  throwIfArchiveCancelled();
  const info = archiveProgressInferFromUrl(rawUrl);
  const task = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    startedAtMs: Date.now(),
    lastEmitMs: 0,
    bytesLoaded: 0,
    bytesTotal: 0,
    ...info
  };
  if (!archiveProgressState.active) {
    archiveProgressStart(null, 'ad-hoc-fetch');
  }
  archiveProgressState.startedRequests += 1;
  if (archiveProgressState.startedRequests > archiveProgressState.totalRequests) {
    archiveProgressState.totalRequests = archiveProgressState.startedRequests;
  }
  archiveProgressState.activeFetch = task;
  archiveProgressEmit({
    phase: 'fetch-start',
    status: 'running',
    message: `Downloading ${task.sourceLabel || task.fileName || 'archive file'}…`,
    ...task
  });
  return task;
}

function archiveProgressFetchData(task, bytesLoaded, bytesTotal = 0, extra = {}) {
  if (!task) return;
  task.bytesLoaded = Number(bytesLoaded) || 0;
  task.bytesTotal = Number(bytesTotal) || Number(task.bytesTotal) || 0;
  const now = Date.now();
  if (!extra.force && now - (task.lastEmitMs || 0) < 250) return;
  task.lastEmitMs = now;
  archiveProgressState.activeFetch = task;
  archiveProgressEmit({
    phase: extra.phase || 'fetch-progress',
    status: 'running',
    message: extra.message || `Downloading ${task.sourceLabel || task.fileName || 'archive file'}…`,
    bytesLoaded: task.bytesLoaded,
    bytesTotal: task.bytesTotal,
    ...task,
    ...extra
  });
}

function archiveProgressFetchDone(task, status = 'complete', extra = {}) {
  if (!task || task.done) return;
  task.done = true;
  const cancelled = status === 'cancelled' || Boolean(extra.cancelled);
  const ok = status === 'complete';
  if (archiveProgressState.completedRequests < archiveProgressState.totalRequests) archiveProgressState.completedRequests += 1;
  archiveProgressState.activeFetch = null;
  archiveProgressEmit({
    phase: cancelled ? 'fetch-cancelled' : ok ? 'fetch-complete' : 'fetch-error',
    status: cancelled ? 'cancelled' : ok ? 'running' : 'running',
    ok,
    cancelled,
    message: extra.message || (cancelled ? 'Download cancelled.' : ok ? `Finished ${task.sourceLabel || task.fileName || 'archive file'}.` : `Failed ${task.sourceLabel || task.fileName || 'archive file'}.`),
    bytesLoaded: task.bytesLoaded || extra.bytesLoaded || 0,
    bytesTotal: task.bytesTotal || extra.bytesTotal || 0,
    ...task,
    ...extra
  });
}

function archiveProgressFinish(status = 'complete', message = 'Archive download finished.', extra = {}) {
  const cancelled = status === 'cancelled' || Boolean(extra.cancelled);
  const ok = Boolean(extra.ok ?? (status === 'complete'));
  archiveProgressState.active = false;
  archiveProgressEmit({
    phase: cancelled ? 'cancelled' : status,
    status: cancelled ? 'cancelled' : status,
    ok,
    cancelled,
    message,
    overallPercent: ok ? 100 : archiveProgressPayload({}).overallPercent,
    ...extra
  });
}


function fetchText(rawUrl, timeoutMs = AUTO_DOWNLOAD_TIMEOUT_MS, redirects = 0) {
  return new Promise((resolve, reject) => {
    let url;
    let task = null;
    let settled = false;
    let cancelTimer = null;

    function finishReject(error, status = 'error') {
      if (settled) return;
      settled = true;
      if (cancelTimer) clearInterval(cancelTimer);
      if (task) archiveProgressFetchDone(task, status, {
        error: String(error?.message || error),
        message: status === 'cancelled' ? 'Archive download cancelled.' : String(error?.message || error)
      });
      reject(error);
    }

    function finishResolve(value, extra = {}) {
      if (settled) return;
      settled = true;
      if (cancelTimer) clearInterval(cancelTimer);
      if (task) archiveProgressFetchDone(task, 'complete', extra);
      resolve(value);
    }

    try {
      throwIfArchiveCancelled();
      url = validateDownloadUrl(rawUrl);
    } catch (error) {
      reject(error);
      return;
    }

    const mod = url.protocol === 'https:' ? https : http;
    if (typeof archiveDebugLog === 'function') archiveDebugLog('fetch-start', typeof redactArchiveUrl === 'function' ? redactArchiveUrl(url.toString()) : url.toString());
    task = archiveProgressFetchStart(url.toString());

    const req = mod.get(url, {
      headers: {
        Accept: 'application/json,text/plain;q=0.9,*/*;q=0.1',
        'Accept-Encoding': 'gzip,deflate,br',
        'User-Agent': 'HistoricalShieldLiteArchiveDownloader/3.3 progress'
      },
      timeout: timeoutMs
    }, res => {
      if (typeof archiveDebugLog === 'function') archiveDebugLog('fetch-status', `${res.statusCode || 0} ${typeof redactArchiveUrl === 'function' ? redactArchiveUrl(url.toString()) : url.toString()}`);
      archiveProgressFetchData(task, 0, Number(res.headers['content-length']) || 0, {
        phase: 'fetch-response',
        force: true,
        httpStatus: res.statusCode || 0,
        message: `HTTP ${res.statusCode || 0} from ${task.sourceLabel || task.urlOrigin || 'archive source'}.`
      });

      if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location && redirects < 4) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        if (cancelTimer) clearInterval(cancelTimer);
        archiveProgressFetchDone(task, 'complete', {
          message: `Redirecting ${task.sourceLabel || 'archive source'}…`,
          redirectUrl: next
        });
        task = null;
        fetchText(next, timeoutMs, redirects + 1).then(resolve, reject);
        return;
      }

      if ((res.statusCode || 0) < 200 || (res.statusCode || 0) >= 300) {
        res.resume();
        finishReject(new Error(`Archive auto-download failed with HTTP ${res.statusCode}`));
        return;
      }

      const chunks = [];
      let bytes = 0;
      const contentLength = Number(res.headers['content-length']) || 0;

      res.on('data', chunk => {
        try {
          throwIfArchiveCancelled();
        } catch (error) {
          req.destroy(error);
          return;
        }
        bytes += chunk.length;
        if (bytes > MAX_ARCHIVE_BYTES) {
          req.destroy(new Error(`Archive auto-download exceeded ${MAX_ARCHIVE_BYTES} bytes.`));
          return;
        }
        chunks.push(chunk);
        archiveProgressFetchData(task, bytes, contentLength);
      });

      res.on('end', () => {
        try {
          const body = decodeBody(Buffer.concat(chunks), res.headers['content-encoding']);
          archiveProgressFetchData(task, bytes, contentLength, {
            phase: 'fetch-decode',
            force: true,
            message: `Decoded ${task.sourceLabel || task.fileName || 'archive file'}.`
          });
          finishResolve(body, {
            bytesLoaded: bytes,
            bytesTotal: contentLength,
            bytesDecoded: Buffer.byteLength(body, 'utf8')
          });
        } catch (error) {
          finishReject(error);
        }
      });
    });

    cancelTimer = setInterval(() => {
      if (!archiveIsCancelled()) return;
      req.destroy(archiveCancelledError());
    }, 250);

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Archive auto-download timed out after ${timeoutMs} ms.`));
    });

    req.on('error', error => {
      finishReject(error, error?.code === 'ARCHIVE_DOWNLOAD_CANCELLED' ? 'cancelled' : 'error');
    });
  });
}

async function fetchJson(rawUrl) {
  const text = await fetchText(rawUrl);
  try {
    return JSON.parse(text);
  } catch (error) {
    if (/OK\s*-\s*no data for time range/i.test(String(text || ''))) {
      return { HAPI: '2.0', format: 'json', data: [], status: { code: 1201, message: 'OK - no data for time range' } };
    }
    const preview = String(text || '').slice(0, 320).replace(/\s+/g, ' ');
    throw new Error(`Archive auto-download returned non-JSON from ${new URL(rawUrl).origin}: ${String(error?.message || error)}. Response preview: ${preview}`);
  }
}

function rangeChunks(request, maxDays = AUTO_DOWNLOAD_MAX_DAYS_PER_REQUEST) {
  const chunks = [];
  const maxMs = maxDays * 86400000;
  let cursor = request.startMs;
  while (cursor < request.endMs && chunks.length < 40) {
    const endMs = Math.min(request.endMs, cursor + maxMs);
    chunks.push({
      ...request,
      startMs: cursor,
      endMs,
      startUtc: new Date(cursor).toISOString(),
      endUtc: new Date(endMs).toISOString()
    });
    if (endMs === request.endMs) break;
    cursor = endMs;
  }
  return chunks;
}

async function downloadCustomArchiveRange(request) {
  if (!AUTO_DOWNLOAD_URL) return null;
  const templated = /\{\{?[a-zA-Z0-9_]+\}?\}/.test(AUTO_DOWNLOAD_URL);
  const chunks = templated ? rangeChunks(request) : [request];
  const records = [];
  const sources = [];

  for (const chunk of chunks) {
    const url = templated ? renderTemplateUrl(AUTO_DOWNLOAD_URL, chunk) : AUTO_DOWNLOAD_URL;
    const json = await fetchJson(url);
    const normalized = normalizeArchiveData(json);
    normalized.archiveAsOfUtc = new Date(Math.min(Math.max(Date.parse(normalized.archiveAsOfUtc || chunk.endUtc), chunk.endMs), noCurrentCutoffMs())).toISOString();
    normalized.autoDownloaded = true;
    normalized.downloadSources.push(`custom:${new URL(url).origin}`);
    normalized.sourceVersions = {
      ...normalized.sourceVersions,
      _customArchive: `auto-download:${new URL(url).origin}`
    };
    records.push(normalized);
    sources.push(url);
  }

  const merged = mergeNormalizedData(records);
  merged.autoDownloaded = true;
  merged.downloadSources.push('Configured historical archive URL');
  merged.warnings.push(`Downloaded from configured historical archive URL (${sources.length} request${sources.length === 1 ? '' : 's'}).`);
  return merged;
}

async function downloadGfzKpRange(request) {
  const needsKp = request.metrics.includes('kp') || request.metrics.includes('kpNow') || request.metrics.includes('kp3h');
  if (!DEFAULT_GFZ_DOWNLOAD_ENABLED || !GFZ_KP_URL_TEMPLATE || !needsKp) return null;

  const chunks = rangeChunks({ ...request, metrics: ['kp'] });
  const records = [];
  for (const chunk of chunks) {
    const url = ensureGfzKpUrl(renderTemplateUrl(GFZ_KP_URL_TEMPLATE, chunk));
    const json = await fetchJson(url);
    const normalized = normalizeArchiveData(json);
    const filtered = normalized.series.kp.filter(point => point.x >= chunk.startMs && point.x <= chunk.endMs && point.x <= noCurrentCutoffMs());
    if (filtered.length) {
      normalized.series = { ...emptySeries(), kp: filtered, kp3h: filtered.slice(), kpNow: filtered.slice() };
      const latestFilteredKpMs = archiveSeriesLatestMs({ kp: filtered });
      normalized.archiveAsOfUtc = new Date(Math.min(chunk.endMs, latestFilteredKpMs, noCurrentCutoffMs())).toISOString();
      normalized.sourceVersions = { ...normalized.sourceVersions, ...GFZ_SOURCE_VERSIONS };
      normalized.autoDownloaded = true;
      normalized.downloadSources.push('GFZ Potsdam Kp JSON API');
      normalized.loadedRows = filtered.length * 3;
      records.push(normalized);
    }
  }

  if (!records.length) return null;
  const merged = mergeNormalizedData(records);
  merged.archiveAsOfUtc = new Date(Math.min(request.endMs, noCurrentCutoffMs())).toISOString();
  merged.sourceVersions = { ...merged.sourceVersions, ...GFZ_SOURCE_VERSIONS };
  merged.autoDownloaded = true;
  merged.downloadSources.push('GFZ Potsdam Kp JSON API');
  merged.warnings.push('Auto-downloaded historical Kp from the GFZ Potsdam Kp JSON API.');
  return merged;
}


// Patched by 2026-09-01.historical-fetch-v1: make CDAWeb HAPI downloads parseable by fetchJson().
function ensureCdawebHapiJsonUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const normalizedPath = u.pathname.replace(/\/+$/, '');
    if (u.hostname === 'cdaweb.gsfc.nasa.gov' && normalizedPath === '/hapi/data') {
      if (String(u.searchParams.get('format') || '').toLowerCase() !== 'json') {
        u.searchParams.set('format', 'json');
      }
    }
    return stripFractionalUtcQueryParams(u.toString(), ['time.min', 'time.max']);
  } catch {
    return rawUrl;
  }
}

async function downloadCdawebOmniRange(request) {
  const omniMetrics = request.metrics.filter(metric => ['bz', 'bt', 'speed', 'density'].includes(metric));
  if (!DEFAULT_CDAWEB_OMNI_ENABLED || !CDAWEB_OMNI_URL_TEMPLATE || !omniMetrics.length) return null;

  // Use shorter chunks for HAPI stability and to avoid very large JSON responses.
  const chunks = rangeChunks({ ...request, metrics: omniMetrics }, Math.min(AUTO_DOWNLOAD_MAX_DAYS_PER_REQUEST, 10));
  const records = [];
  for (const chunk of chunks) {
    const url = ensureCdawebHapiJsonUrl(renderTemplateUrl(CDAWEB_OMNI_URL_TEMPLATE, chunk));
    const json = await fetchJson(url);
    const normalized = normalizeArchiveData(json);
    if (['bz', 'bt', 'speed', 'density'].some(metric => normalized.series[metric].length)) {
      normalized.archiveAsOfUtc = new Date(Math.min(chunk.endMs, Date.parse(normalized.archiveAsOfUtc || chunk.endUtc), noCurrentCutoffMs())).toISOString();
      normalized.sourceVersions = { ...normalized.sourceVersions, ...CDAWEB_SOURCE_VERSIONS };
      normalized.autoDownloaded = true;
      normalized.downloadSources.push('NASA CDAWeb OMNI HAPI');
      records.push(normalized);
    }
  }

  if (!records.length) return null;
  const merged = mergeNormalizedData(records);
  merged.sourceVersions = { ...merged.sourceVersions, ...CDAWEB_SOURCE_VERSIONS };
  merged.autoDownloaded = true;
  merged.downloadSources.push('NASA CDAWeb OMNI HAPI');
  merged.warnings.push('Auto-downloaded historical OMNI Bz/Bt/solar-wind rows from NASA CDAWeb HAPI when available.');
  return merged;
}

async function tryFetchFirst(urls, normalize, request, attempts, sourceLabel) {
  for (const url of urls.filter(Boolean)) {
    try {
      const json = await fetchJson(url);
      const normalized = normalize(json, request);
      if (normalized && hasAnyRows(normalized)) {
        normalized.autoDownloaded = true;
        normalized.downloadSources.push(sourceLabel);
        attempts.push({ source: sourceLabel, ok: true, url: new URL(url).origin });
        return normalized;
      }
      attempts.push({ source: sourceLabel, ok: false, url: new URL(url).origin, message: 'source returned no matching rows' });
    } catch (error) {
      rethrowIfArchiveCancelled(error);
      let origin = sourceLabel;
      try { origin = new URL(url).origin; } catch { /* ignore */ }
      attempts.push({ source: sourceLabel, ok: false, url: origin, message: String(error?.message || error) });
    }
  }
  return null;
}


// Patched by 2026-09-01.archive-sources-v2: NCEI archived SWPC RTSW daily JSON backfill.
const NCEI_SWPC_DAILY_ENABLED = !disabled(process.env.HISTORICAL_ARCHIVE_NCEI_SWPC_DAILY_ENABLED ?? '1');
const NCEI_SWPC_DAILY_MAX_DAYS = Math.min(Math.max(Number(process.env.HISTORICAL_ARCHIVE_NCEI_SWPC_DAILY_MAX_DAYS) || 35, 1), 120);
const NCEI_SWPC_MAG_BASE_URL = String(process.env.HISTORICAL_ARCHIVE_NCEI_SWPC_MAG_BASE_URL || 'https://www.ngdc.noaa.gov/stp/space-weather/swpc-products/temp/usaf/mag').replace(/\/+$/, '');
const NCEI_SWPC_PLASMA_BASE_URL = String(process.env.HISTORICAL_ARCHIVE_NCEI_SWPC_PLASMA_BASE_URL || 'https://www.ngdc.noaa.gov/stp/space-weather/swpc-products/temp/usaf/plasma').replace(/\/+$/, '');

function utcDayStartMs(ms) {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function yyyymmddFromDayMs(ms) {
  return new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
}

function dayMsFromYyyymmdd(ymd) {
  const text = String(ymd || '');
  return Date.UTC(Number(text.slice(0, 4)), Number(text.slice(4, 6)) - 1, Number(text.slice(6, 8)));
}

function dailyYmdRange(startMs, endMs, maxDays = NCEI_SWPC_DAILY_MAX_DAYS) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return [];
  const days = [];
  for (let t = utcDayStartMs(startMs); t <= utcDayStartMs(endMs); t += 86400000) {
    days.push(yyyymmddFromDayMs(t));
  }
  // For very large requests, fetch the most recent slice. CDAWeb/other archives
  // should handle older rows; this NCEI fallback is for recent RTSW gaps.
  return days.slice(Math.max(0, days.length - maxDays));
}

function nceiSwpcDailyCandidateUrls(kind, ymd) {
  const isRtswEra = String(ymd) >= '20260709';
  if (kind === 'mag') {
    const rtsw = `${NCEI_SWPC_MAG_BASE_URL}/rtsw-mag-1m_${ymd}.json`;
    const legacy = `${NCEI_SWPC_MAG_BASE_URL}/mag-7-day_${ymd}.json`;
    return isRtswEra ? [rtsw, legacy] : [legacy, rtsw];
  }
  const rtsw = `${NCEI_SWPC_PLASMA_BASE_URL}/rtsw-wind-1m_${ymd}.json`;
  const legacy = `${NCEI_SWPC_PLASMA_BASE_URL}/plasma-7-day_${ymd}.json`;
  return isRtswEra ? [rtsw, legacy] : [legacy, rtsw];
}

function swpcMetricCount(normalized, kind) {
  if (!normalized?.series) return 0;
  if (kind === 'mag') return (normalized.series.bz?.length || 0) + (normalized.series.bt?.length || 0);
  return (normalized.series.speed?.length || 0) + (normalized.series.density?.length || 0);
}

async function fetchNceiSwpcDailyKind(kind, ymd, request, stats) {
  for (const url of nceiSwpcDailyCandidateUrls(kind, ymd)) {
    try {
      const json = await fetchJson(url);
      const normalized = normalizeSwpcRows(kind, json, request);
      const count = swpcMetricCount(normalized, kind);
      if (normalized && count > 0) {
        stats.ok += 1;
        stats.rows += count;
        return normalized;
      }
      stats.empty += 1;
    } catch (error) {
      rethrowIfArchiveCancelled(error);
      const message = String(error?.message || error);
      if (/HTTP 404/i.test(message)) {
        stats.missing += 1;
        continue;
      }
      stats.failed += 1;
      stats.errors.push(`${url}: ${message}`);
    }
  }
  return null;
}

async function downloadNceiSwpcDailyRange(request, attempts = []) {
  const needsMag = request.metrics.some(metric => ['bz', 'bt'].includes(metric));
  const needsWind = request.metrics.some(metric => ['speed', 'density'].includes(metric));
  if (!NCEI_SWPC_DAILY_ENABLED || (!needsMag && !needsWind)) return null;

  const maxMs = Math.min(Number.isFinite(request.endMs) ? request.endMs : noCurrentCutoffMs(), noCurrentCutoffMs());
  const dates = dailyYmdRange(request.startMs, maxMs, request.nceiSwpcDailyMaxDays || NCEI_SWPC_DAILY_MAX_DAYS);
  if (!dates.length) return null;

  const records = [];
  const stats = { ok: 0, missing: 0, empty: 0, failed: 0, rows: 0, errors: [] };

  for (const ymd of dates) {
    if (needsMag) {
      const mag = await fetchNceiSwpcDailyKind('mag', ymd, request, stats);
      if (mag) records.push(mag);
    }
    if (needsWind) {
      const wind = await fetchNceiSwpcDailyKind('wind', ymd, request, stats);
      if (wind) records.push(wind);
    }
  }

  const summary = `dates=${dates[0]}..${dates[dates.length - 1]}, okFiles=${stats.ok}, missingFiles=${stats.missing}, emptyFiles=${stats.empty}, failedFiles=${stats.failed}, metricRows=${stats.rows}`;
  if (typeof archiveProgressEmit === 'function') archiveProgressEmit({ phase: 'ncei-summary', status: 'running', message: `NOAA/NCEI daily RTSW summary: ${summary}`, source: 'noaa-ncei-swpc-daily-rtsw', sourceLabel: 'NOAA/NCEI daily RTSW', ok: stats.ok > 0, warning: 'noaa-ncei-swpc-daily-rtsw stack-safe rows' });
  if (!records.length) {
    attempts.push({
      source: 'noaa-ncei-swpc-daily-rtsw',
      ok: false,
      message: `NCEI daily SWPC fallback returned no matching rows (${summary})${stats.errors.length ? '; first error: ' + stats.errors[0] : ''}`
    });
    return null;
  }

  const merged = mergeNormalizedData(records);
  merged.sourceVersions = {
    ...merged.sourceVersions,
    bz: 'noaa-ncei-swpc-rtsw-daily-json.v1',
    bt: 'noaa-ncei-swpc-rtsw-daily-json.v1',
    speed: 'noaa-ncei-swpc-rtsw-daily-json.v1',
    density: 'noaa-ncei-swpc-rtsw-daily-json.v1'
  };
  merged.autoDownloaded = true;
  merged.downloadSources.push('NOAA NCEI archived SWPC RTSW daily JSON');
  merged.warnings.push(`Auto-downloaded recent archived SWPC RTSW day files from NOAA/NCEI (${summary}).`);
  attempts.push({ source: 'noaa-ncei-swpc-daily-rtsw', ok: true, message: summary });
  return merged;
}

async function downloadSwpcRecentRange(request, attempts = []) {
  const needsMag = request.metrics.some(metric => ['bz', 'bt'].includes(metric));
  const needsWind = request.metrics.some(metric => ['speed', 'density'].includes(metric));
  const needsXray = request.metrics.includes('xray');
  if (!DEFAULT_SWPC_RECENT_ENABLED || (!needsMag && !needsWind && !needsXray)) return null;

  const records = [];
  if (needsMag) {
    const mag = await tryFetchFirst([SWPC_MAG_7DAY_URL, SWPC_RTSW_MAG_URL], (json, req) => normalizeSwpcRows('mag', json, req), request, attempts, 'NOAA SWPC filtered recent magnetometer backfill');
    if (mag) records.push(mag);
  }
  if (needsWind) {
    const wind = await tryFetchFirst([SWPC_PLASMA_7DAY_URL, SWPC_RTSW_WIND_URL], (json, req) => normalizeSwpcRows('wind', json, req), request, attempts, 'NOAA SWPC filtered recent plasma backfill');
    if (wind) records.push(wind);
  }
  if (needsXray) {
    const xray = await tryFetchFirst([SWPC_XRAY_7DAY_URL, SWPC_XRAY_6HOUR_URL], (json, req) => normalizeSwpcRows('xray', json, req), request, attempts, 'NOAA SWPC filtered recent X-ray backfill');
    if (xray) records.push(xray);
  }

  if (!records.length) return null;
  const merged = mergeNormalizedData(records);
  merged.sourceVersions = { ...merged.sourceVersions, ...SWPC_SOURCE_VERSIONS };
  merged.autoDownloaded = true;
  merged.downloadSources.push('NOAA SWPC filtered recent JSON backfill');
  merged.warnings.push('Auto-downloaded recent SWPC JSON backfill rows and filtered them to the archive cutoff. For long finalized archives, configure HISTORICAL_ARCHIVE_URL or add local archive rows.');
  return merged;
}

async function downloadArchiveRange(request, reason = 'missing-coverage') {
  archiveProgressStart(request, reason);
  throwIfArchiveCancelled();
  if (!AUTO_DOWNLOAD_ENABLED || request?.autoDownloadEnabled === false) {
    const disabledReason = !AUTO_DOWNLOAD_ENABLED ? 'auto-download-disabled' : 'auto-download-disabled-for-request';
    archiveProgressFinish('skipped', request?.autoDownloadEnabled === false ? 'Archive source downloads are disabled for this request.' : 'Archive auto-download is disabled.', { ok: false, skipped: true });
    return { ok: false, skipped: true, reason: disabledReason, attempts: [] };
  }

  const attempts = [];
  const records = [];
  let already = emptyNormalized();
  const remainingFromRecords = () => missingMetricsForRequest(already, request);

  if (AUTO_DOWNLOAD_URL) {
    try {
      const customRequest = { ...request, metrics: remainingFromRecords() };
      const data = customRequest.metrics.length ? await downloadCustomArchiveRange(customRequest) : null;
      if (data && hasRequestedRows(data, customRequest)) {
        records.push(data);
        already = mergeNormalizedData(records);
        attempts.push({ source: 'configured-url', ok: true, message: `downloaded ${data.loadedRows || 0} rows` });
      } else if (customRequest.metrics.length) {
        attempts.push({ source: 'configured-url', ok: false, message: 'configured URL returned no requested rows' });
      }
    } catch (error) {
      rethrowIfArchiveCancelled(error);
      attempts.push({ source: 'configured-url', ok: false, message: String(error?.message || error) });
    }
  }

  const gfzRemaining = remainingFromRecords().filter(metric => ['kp', 'kpNow', 'kp3h'].includes(metric));
  if (gfzRemaining.length) {
    try {
      const data = await downloadGfzKpRange({ ...request, metrics: ['kp'] });
      if (data && data.series.kp.length) {
        records.push(data);
        already = mergeNormalizedData(records);
        attempts.push({ source: 'gfz-kp-json-api', ok: true, message: `downloaded ${data.series.kp.length} Kp rows` });
      } else {
        attempts.push({ source: 'gfz-kp-json-api', ok: false, message: 'GFZ Kp source returned no Kp rows' });
      }
    } catch (error) {
      rethrowIfArchiveCancelled(error);
      attempts.push({ source: 'gfz-kp-json-api', ok: false, message: String(error?.message || error) });
    }
  }

  const omniRemaining = remainingFromRecords().filter(metric => ['bz', 'bt', 'speed', 'density'].includes(metric));
  if (omniRemaining.length) {
    try {
      const data = await downloadCdawebOmniRange({ ...request, metrics: omniRemaining });
      if (data && ['bz', 'bt', 'speed', 'density'].some(metric => data.series[metric].length)) {
        records.push(data);
        already = mergeNormalizedData(records);
        attempts.push({ source: 'nasa-cdaweb-omni-hapi', ok: true, message: `downloaded ${data.loadedRows || 0} OMNI rows` });
      } else {
        attempts.push({ source: 'nasa-cdaweb-omni-hapi', ok: false, message: 'CDAWeb OMNI returned no matching rows for this window' });
      }
    } catch (error) {
      rethrowIfArchiveCancelled(error);
      attempts.push({ source: 'nasa-cdaweb-omni-hapi', ok: false, message: String(error?.message || error) });
    }
  }

  const nceiSwpcRemaining = remainingFromRecords().filter(metric => ['bz', 'bt', 'speed', 'density'].includes(metric));
  if (nceiSwpcRemaining.length) {
    try {
      const data = await downloadNceiSwpcDailyRange({ ...request, metrics: nceiSwpcRemaining }, attempts);
      if (data && ['bz', 'bt', 'speed', 'density'].some(metric => data.series[metric].length)) {
        records.push(data);
        already = mergeNormalizedData(records);
      }
    } catch (error) {
      rethrowIfArchiveCancelled(error);
      attempts.push({ source: 'noaa-ncei-swpc-daily-rtsw', ok: false, message: String(error?.message || error) });
    }
  }

  const swpcRemaining = remainingFromRecords().filter(metric => ['bz', 'bt', 'speed', 'density', 'xray'].includes(metric));
  if (swpcRemaining.length) {
    try {
      const data = await downloadSwpcRecentRange({ ...request, metrics: swpcRemaining }, attempts);
      if (data && hasAnyRows(data)) {
        records.push(data);
        already = mergeNormalizedData(records);
        attempts.push({ source: 'noaa-swpc-filtered-recent-backfill', ok: true, message: `downloaded ${data.loadedRows || 0} recent rows` });
      } else {
        attempts.push({ source: 'noaa-swpc-filtered-recent-backfill', ok: false, message: 'SWPC recent backfill returned no matching rows' });
      }
    } catch (error) {
      rethrowIfArchiveCancelled(error);
      attempts.push({ source: 'noaa-swpc-filtered-recent-backfill', ok: false, message: String(error?.message || error) });
    }
  }

  if (records.length) {
    const merged = mergeNormalizedData(records);
    merged.autoDownloaded = true;
    merged.warnings.push(`Auto-download/backfill ran because ${reason}. Attempts: ${attempts.map(a => `${a.source}=${a.ok ? 'ok' : 'failed'}`).join(', ')}`);
    archiveProgressFinish('complete', 'Archive auto-download finished and produced rows.', { ok: true, attemptsCount: attempts.length });
    return { ok: true, source: merged.downloadSources.join(' + ') || 'auto-download', reason, data: merged, attempts };
  }

  archiveProgressFinish('complete', 'Archive auto-download finished with no new matching rows.', { ok: false, attemptsCount: attempts.length, warning: 'no-new-rows' });
  return { ok: false, skipped: false, reason, attempts };
}

function serializableArchiveContent(normalized) {
  return {
    schemaVersion: 'spaceWeatherHistoricalArchive.v3.autoDownload',
    ingestedAtUtc: new Date().toISOString(),
    archiveAsOfUtc: normalized.archiveAsOfUtc,
    sourceVersions: normalized.sourceVersions,
    series: normalized.series,
    autoDownloaded: Boolean(normalized.autoDownloaded),
    downloadSources: normalized.downloadSources || [],
    currentDataExcluded: true,
    futureRowsExcludedFromInputs: true,
    warnings: normalized.warnings || []
  };
}

function createArchiveStore(options = {}) {
  const getUserData = typeof options.getUserData === 'function'
    ? options.getUserData
    : () => process.cwd();
  configureArchiveProgress(options);
  let activeAutoDownloadPromise = null;

  const DEBUG_ARCHIVE_DOWNLOADS = ['1', 'true', 'yes', 'debug'].includes(String(process.env.SHIELD_DEBUG || process.env.HISTORICAL_ARCHIVE_DEBUG || '').toLowerCase());

function redactArchiveUrl(rawUrl) {
  return String(rawUrl || '').replace(/([?&](?:key|api_key|token|access_token|password|secret)=)[^&]+/gi, '$1<redacted>');
}

function archiveDebugLog(label, value = '') {
  if (!DEBUG_ARCHIVE_DOWNLOADS) return;
  const suffix = value === '' ? '' : ` ${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}`;
  console.log(`[archive:${label}]${suffix}`);
}

async function archiveDir() {
    const dir = path.join(getUserData(), 'historical-archive');
    await fs.mkdir(dir, { recursive: true });
    return dir;
  }

  async function archivePaths() {
    const dir = await archiveDir();
    return [
      path.join(dir, 'space-weather-archive.json'),
      path.join(process.cwd(), 'data', 'historical-archive.json'),
      path.resolve(__dirname, '..', 'data', 'historical-archive.json')
    ];
  }

  async function writableArchivePath() {
    return path.join(await archiveDir(), 'space-weather-archive.json');
  }

  async function load() {
    const items = [];
    for (const file of await archivePaths()) {
      const item = await readJsonIfExists(file);
      if (item) items.push(item);
    }
    if (!items.length) {
      const empty = emptyNormalized();
      empty.paths = [await writableArchivePath()];
      return empty;
    }
    return mergeArchiveData(items);
  }

  async function persistDownloadedArchive(downloaded) {
    if (!downloaded || !hasAnyRows(downloaded)) return null;
    const existingFile = await readJsonIfExists(await writableArchivePath());
    const existing = existingFile ? normalizeArchiveData(existingFile.data) : emptyNormalized();
    if (existingFile) existing.paths = [existingFile.path];
    const merged = mergeNormalizedData([existing, downloaded]);
    merged.autoDownloaded = true;
    const file = await writableArchivePath();
    await fs.writeFile(file, JSON.stringify(serializableArchiveContent(merged), null, 2), 'utf8');
    return file;
  }

  async function autoDownloadAndPersist(request, reason) {
    if (activeAutoDownloadPromise) {
      archiveProgressEmit({
        phase: 'waiting',
        status: 'running',
        reason,
        message: 'Waiting for the active archive download to finish instead of starting a duplicate download.'
      });
      return activeAutoDownloadPromise;
    }

    activeAutoDownloadPromise = (async () => {
      const result = await downloadArchiveRange(request, reason);
      if (result.ok && result.data) {
        archiveProgressEmit({ phase: 'persist-start', status: 'running', message: 'Writing downloaded archive rows to local archive file…' });
        result.writableArchivePath = await persistDownloadedArchive(result.data);
        archiveProgressEmit({ phase: 'persist-complete', status: 'running', message: 'Local archive file updated.' });
      }
      return result;
    })();

    try {
      return await activeAutoDownloadPromise;
    } finally {
      activeAutoDownloadPromise = null;
    }
  }

  async function ensureCoverageForRequest(request) {
    // Patched by 2026-09-01.archive-controls-charts-v1: per-request download controls and force backfill.
    let data = await load();
    const missing = missingMetricsForRequest(data, request);
    const autoAllowed = AUTO_DOWNLOAD_ENABLED && request.autoDownloadEnabled !== false;
    const force = Boolean(request.forceAutoDownload);
    const downloadMetrics = [...new Set((force ? request.metrics.filter(metric => metric !== 'alerts') : missing)
      .filter(metric => METRICS.includes(metric) && metric !== 'alerts'))];
    const initialReason = !autoAllowed
      ? 'auto-download-disabled-for-request'
      : force
        ? 'forced-by-user'
        : missing.length
          ? 'missing-requested-metrics'
          : 'coverage-present';
    let autoDownload = {
      enabled: AUTO_DOWNLOAD_ENABLED,
      requestEnabled: request.autoDownloadEnabled !== false,
      forceAutoDownload: force,
      ok: false,
      skipped: !autoAllowed || !downloadMetrics.length,
      reason: initialReason,
      missingMetrics: missing,
      requestedDownloadMetrics: downloadMetrics,
      nceiSwpcDailyMaxDays: request.nceiSwpcDailyMaxDays,
      attempts: []
    };

    if (downloadMetrics.length && autoAllowed) {
      const downloadRequest = { ...request, metrics: downloadMetrics };
      autoDownload = await autoDownloadAndPersist(downloadRequest, initialReason);
      autoDownload.enabled = AUTO_DOWNLOAD_ENABLED;
      autoDownload.requestEnabled = request.autoDownloadEnabled !== false;
      autoDownload.forceAutoDownload = force;
      autoDownload.missingMetrics = missingMetricsForRequest(await load(), request);
      autoDownload.requestedDownloadMetrics = downloadMetrics;
      autoDownload.nceiSwpcDailyMaxDays = request.nceiSwpcDailyMaxDays;
      data = await load();

      // One extra pass catches the common case where GFZ filled Kp first and
      // remaining Bz/speed/density had to use CDAWeb/SWPC after the file reload.
      const stillMissing = missingMetricsForRequest(data, request);
      const newlyCovered = missing.filter(metric => !stillMissing.includes(metric));
      if (!force && stillMissing.length && newlyCovered.length && autoAllowed) {
        const second = await autoDownloadAndPersist({ ...request, metrics: stillMissing }, 'second-pass-missing-requested-metrics');
        autoDownload.secondPass = second;
        data = await load();
      }
    }

    return { data, autoDownload };
  }

  async function status(payload = {}) {
    // Patched by 2026-09-01.archive-controls-charts-v1: status is read-only unless autoBootstrap=true.
    const statusOptions = payload && typeof payload === 'object' ? payload : {};
    let data = await load();
    let autoDownload = {
      enabled: AUTO_DOWNLOAD_ENABLED,
      requestEnabled: statusOptions.autoDownloadEnabled !== false,
      ok: false,
      skipped: true,
      reason: hasAnyRows(data) ? 'archive-present' : 'archive-missing',
      attempts: []
    };

    const endMs = noCurrentCutoffMs();
    const bootstrapRequest = validateHistoricalQuery({
      startUtc: new Date(endMs - 30 * 86400000).toISOString(),
      endUtc: new Date(endMs).toISOString(),
      intervalPreset: '1h',
      aggregationMode: 'metricDefault',
      metrics: METRICS,
      maxRows: 12000,
      autoDownloadEnabled: statusOptions.autoDownloadEnabled !== false,
      forceAutoDownload: Boolean(statusOptions.forceAutoDownload),
      nceiSwpcDailyMaxDays: statusOptions.nceiSwpcDailyMaxDays
    });

    const allowBootstrap = Boolean(statusOptions.autoBootstrap)
      || ['1', 'true', 'yes'].includes(String(process.env.HISTORICAL_ARCHIVE_STATUS_BOOTSTRAP || '').toLowerCase());

    if (AUTO_DOWNLOAD_ENABLED && statusOptions.autoDownloadEnabled !== false && allowBootstrap && (!hasAnyRows(data) || missingMetricsForRequest(data, bootstrapRequest).length || statusOptions.forceAutoDownload)) {
      autoDownload = await autoDownloadAndPersist(bootstrapRequest, hasAnyRows(data) ? 'status-bootstrap-incomplete-archive' : 'status-bootstrap-missing-archive');
      autoDownload.enabled = AUTO_DOWNLOAD_ENABLED;
      autoDownload.requestEnabled = statusOptions.autoDownloadEnabled !== false;
      data = await load();
    }

    const coverage = {};
    const archiveMs = Math.min(Math.max(Date.parse(data.archiveAsOfUtc) || endMs, endMs), noCurrentCutoffMs());
    const request = {
      startUtc: new Date(endMs - 30 * 86400000).toISOString(),
      endUtc: new Date(endMs).toISOString(),
      startMs: endMs - 30 * 86400000,
      endMs,
      intervalPreset: '1h'
    };
    for (const metric of METRICS) {
      const points = (data.series[metric] || []).filter(point => point.x >= request.startMs && point.x <= request.endMs && point.x <= archiveMs);
      const extraWarnings = [];
      if (autoDownload && autoDownload.attempts?.length) {
        const failed = autoDownload.attempts.filter(a => !a.ok).map(a => `${a.source}: ${a.message}`).slice(0, 3);
        if (failed.length && !points.length) extraWarnings.push(`Auto-download attempts did not fill this metric: ${failed.join('; ')}`);
      }
      coverage[metric] = coverageForMetric(metric, points, request, data.sourceVersions, new Date(archiveMs).toISOString(), extraWarnings);
    }
    const hasRows = hasAnyRows(data);
    return {
      ok: true,
      status: hasRows ? 'ready' : 'missing',
      historicalOnly: true,
      archiveAsOfUtc: new Date(endMs).toISOString(),
      finalizationLagHours: DEFAULT_FINALIZATION_LAG_HOURS,
      currentDataExcluded: true,
      futureRowsExcludedFromInputs: true,
      autoDownload: {
        enabled: AUTO_DOWNLOAD_ENABLED,
        requestEnabled: statusOptions.autoDownloadEnabled !== false,
        statusBootstrapAllowed: allowBootstrap,
        defaultGfzKpEnabled: DEFAULT_GFZ_DOWNLOAD_ENABLED,
        defaultCdawebOmniEnabled: DEFAULT_CDAWEB_OMNI_ENABLED,
        defaultSwpcRecentEnabled: DEFAULT_SWPC_RECENT_ENABLED,
        configuredUrl: Boolean(AUTO_DOWNLOAD_URL),
        ...autoDownload
      },
      sourceVersions: data.sourceVersions,
      coverage,
      storePaths: data.paths,
      writableArchivePath: await writableArchivePath(),
      loadedRows: data.loadedRows,
      message: hasRows
        ? (autoDownload?.ok ? `Historical archive is available; missing rows were auto-downloaded/backfilled from ${autoDownload.source}.` : 'Historical archive rows are available.')
        : 'No historical archive rows were found. Load an archive window or enable status bootstrap to download rows.'
    };
  }

  async function queryWindow(payload) {
    const request = validateHistoricalQuery(payload);
    const { data, autoDownload } = await ensureCoverageForRequest(request);
    const archiveAsOfMs = Math.min(Math.max(Date.parse(data.archiveAsOfUtc) || request.endMs, request.endMs), noCurrentCutoffMs());
    const archiveAsOfUtc = new Date(archiveAsOfMs).toISOString();

    const output = emptySeries();
    const coverage = {};
    for (const metric of request.metrics) {
      const selected = (data.series[metric] || [])
        .filter(point => point.x >= request.startMs && point.x <= request.endMs && point.x <= archiveAsOfMs);
      output[metric] = bucketSeries(selected, metric, INTERVALS[request.intervalPreset], request.aggregationMode);
      const extraWarnings = [];
      if (autoDownload && autoDownload.attempts?.length && !output[metric].length) {
        const failed = autoDownload.attempts.filter(a => !a.ok).map(a => `${a.source}: ${a.message}`).slice(0, 4);
        if (failed.length) extraWarnings.push(`Auto-download attempted but did not fill this metric: ${failed.join('; ')}`);
      }
      if (autoDownload && autoDownload.ok) {
        extraWarnings.push(`Auto-download/backfill used: ${autoDownload.source}.`);
      }
      coverage[metric] = coverageForMetric(metric, output[metric], request, data.sourceVersions, archiveAsOfUtc, extraWarnings);
    }
    if (output.kp.length) {
      output.kp3h = output.kp.slice();
      output.kpNow = output.kp.slice();
    }

    const decimated = decimateSeries(output, request.maxRows);
    return {
      ok: true,
      status: Object.values(decimated).some(points => Array.isArray(points) && points.length) ? 'ok' : 'missing',
      historicalOnly: true,
      archiveAsOfUtc,
      analysisAsOfUtc: request.endUtc,
      currentDataExcluded: true,
      futureRowsExcludedFromInputs: true,
      autoDownload: {
        enabled: AUTO_DOWNLOAD_ENABLED,
        defaultGfzKpEnabled: DEFAULT_GFZ_DOWNLOAD_ENABLED,
        defaultCdawebOmniEnabled: DEFAULT_CDAWEB_OMNI_ENABLED,
        defaultSwpcRecentEnabled: DEFAULT_SWPC_RECENT_ENABLED,
        configuredUrl: Boolean(AUTO_DOWNLOAD_URL),
        ...autoDownload
      },
      sourceVersions: data.sourceVersions,
      coverage,
      series: decimated,
      request: {
        startUtc: request.startUtc,
        endUtc: request.endUtc,
        metrics: request.metrics,
        intervalPreset: request.intervalPreset,
        aggregationMode: request.aggregationMode,
        maxRows: request.maxRows
      },
      provenance: {
        storePaths: data.paths,
        loadedRows: data.loadedRows,
        finalizationLagHours: DEFAULT_FINALIZATION_LAG_HOURS,
        cutoffPolicy: 'Relative windows end at archiveAsOfUtc; rows after archiveAsOfUtc/current cutoff are excluded.',
        autoDownload
      }
    };
  }

  async function ingestRange(payload = {}) {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid archive ingest payload.');
    if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > MAX_ARCHIVE_BYTES) throw new Error('Archive ingest payload too large.');
    const normalized = normalizeArchiveData(payload);
    const mergedPath = await persistDownloadedArchive({
      ...normalized,
      autoDownloaded: Boolean(payload.autoDownloaded),
      downloadSources: payload.downloadSources || []
    });
    return {
      ok: true,
      status: 'ingested',
      archiveAsOfUtc: normalized.archiveAsOfUtc,
      sourceVersions: normalized.sourceVersions,
      writableArchivePath: mergedPath || await writableArchivePath(),
      loadedRows: normalized.loadedRows
    };
  }

  return { status, queryWindow, ingestRange, validateHistoricalQuery };
}

module.exports = {
  createArchiveStore,
  validateHistoricalQuery,
  METRICS,
  INTERVALS,
  DEFAULT_SOURCE_VERSIONS,
  _internals: {
    normalizeArchiveData,
    normalizeGfzKpJson,
    normalizeHapiOmniJson,
    normalizeSwpcRows,
    parseKpValue,
    renderTemplateUrl,
    missingMetricsForRequest,
    downloadArchiveRange
  }
};
