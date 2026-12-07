/* Space Weather Historical Shield Lite — historical-only archive conversion.
   Dependency-free renderer. Computed brief text is built from local archive evidence only. */

(() => {
  "use strict";

  const EDU_SCOPE_NOTE = "Educational estimate only. Verify real forecasts, alerts, crew-safety questions, and mission decisions with NOAA SWPC, authorized agencies, and official mission procedures.";
  const HARD_LIMITS = [
    "No radiation dosage assessment.",
    "No shielding calculations.",
    "No single-event effects determination.",
    "No crew-safety clearance.",
    "No spacecraft command authority."
  ];

  const STORE_VERSION = "3.0.0-historical-only";
  const MODEL_VERSION = "Historical Shield Lite archive geomagnetic heuristic v3.0.0";
  const DATA_DEFINITION_SCHEMA_VERSION = "dataDefinition.v3.historical";
  const CLOUDML_FORECAST_SCHEMA_VERSION = "cloudmlForecast.v1";
  const CLOUDML_MODULE_VERSION = "cloudmlGemini.v1";
  const GEMINI_PROVIDER_ML_MODULE_VERSION = "geminiProviderMl.v1";
  const GEMINI_PROVIDER_ML_PROMPT_TEMPLATE_VERSION = "mission-shield-gemini-provider-ml-v1";
  const LOCAL_ML_MODULE_VERSION = "localMlLogistic.v1";
  const CLOUDML_PROMPT_TEMPLATE_VERSION = "mission-shield-historical-backtest-prompt-v1";
  const CLOUDML_MANDATORY_LIMIT = "Educational historical archive/backtest explanation only. Current/live data is excluded; verify official NOAA SWPC/authorized products and mission procedures before real decisions.";
  const SERIES_FIELDS = ["kp", "kpNow", "kp3h", "bz", "bt", "speed", "density", "xray", "alerts"];
  const VIEW_ZOOM_PRESETS = [0.5, 0.67, 0.75, 0.85, 0.9, 1, 1.1, 1.25, 1.5];
  const VIEW_ZOOM_MIN = 0.5;
  const VIEW_ZOOM_MAX = 1.5;
  const VIEW_ZOOM_STEP = 0.05;
  const HEADER_PIN_MIGRATION_KEY = "shield.headerPinnedDefaultCleared.v2_1_1";
  const CLOUDML_RENDERER_TIMEOUT_MS = 60000;
  const KEY_HELP_TERMS = new Set([
    "educationalOnly",
    "officialVerification",
    "dataCoverage",
    "pastRange",
    "dataInterval",
    "aggregation",
    "featureWindow",
    "educationalOutlook",
    "forecaster",
    "cloudmlGemini",
    "geminiProviderMl",
    "localMlClassifier",
    "probabilityBand",
    "modelConfidence",
    "modelAgreement",
    "provenance",
    "simulatedData",
    "replayMode",
    "replayFrame",
    "scenarioToken",
    "auditTrail",
    "archiveCoverage"
  ]);
  const HELP_OPEN_DELAY_MS = 800;
  const HELP_CLOSE_DELAY_MS = 180;

  const TIME_RANGE_PRESETS = {
    "30d": { label: "Last 30 days", days: 30, minutes: 30 * 1440, tier: "historical" },
    "60d": { label: "Last 60 days", days: 60, minutes: 60 * 1440, tier: "historical" },
    "69d": { label: "Last 69 days", days: 69, minutes: 69 * 1440, tier: "historical" },
    "90d": { label: "Last 90 days", days: 90, minutes: 90 * 1440, tier: "historical" },
    "180d": { label: "Last 180 days", days: 180, minutes: 180 * 1440, tier: "historical" },
    "1y":  { label: "Last 1 year", days: 365, minutes: 365 * 1440, tier: "historical" },
    "custom": { label: "Custom historical range", days: null, minutes: 0, tier: "historical" }
  };

  const HISTORICAL_RANGE_PRESET_ORDER = ["30d", "60d", "69d", "90d", "180d", "1y", "custom"];
  const UNSUPPORTED_ARCHIVE_RANGE_PRESETS = new Set();
  const ARCHIVE_FINALIZATION_LAG_HOURS = 48;
  const ARCHIVE_MAX_CUSTOM_DAYS = 370;

  const DATA_INTERVAL_PRESETS = {
    native: { label: "Archive native", bucketMs: null },
    "1m":  { label: "1 min", bucketMs: 60_000 },
    "5m":  { label: "5 min", bucketMs: 5 * 60_000 },
    "15m": { label: "15 min", bucketMs: 15 * 60_000 },
    "30m": { label: "30 min", bucketMs: 30 * 60_000 },
    "1h":  { label: "1 hour", bucketMs: 60 * 60_000 },
    "3h":  { label: "3 hours", bucketMs: 3 * 60 * 60_000 },
    "6h":  { label: "6 hours", bucketMs: 6 * 60 * 60_000 },
    "1d":  { label: "1 day", bucketMs: 24 * 60 * 60_000 }
  };

  const METRIC_DEFAULT_AGGREGATION = {
    kp: "max",
    kpNow: "max",
    kp3h: "max",
    bz: "min",
    bt: "max",
    speed: "mean",
    density: "median",
    xray: "peak",
    alerts: "count"
  };

  const ANALYSIS_DEFAULTS = {
    timeRangePreset: "30d",
    dataIntervalPreset: "1h",
    aggregationMode: "metricDefault",
    featureWindowPreset: "auto",
    outlookHorizonHours: 0,
    analysisMode: "ensemble",
    cloudMlEnabled: false,
    customStartUtc: "",
    customEndUtc: "",
    archiveDownloadDays: 35,
    archiveAutoDownload: true,
    forceArchiveBackfill: false,
    chartCompactMode: true
  };
  const ROUTE_ALIASES = {
    dashboard: "dashboard",
    archive: "dashboard",
    fusion: "dashboard",
    twin: "mission",
    mission: "mission",
    ledger: "dashboard",
    history: "dashboard",
    replay: "replay",
    scribe: "briefs",
    briefs: "briefs"
  };

  const MANUAL_PRESETS = {
    quiet: {
      label: "Quiet",
      kp: 1.8,
      speed: 365,
      density: 4.5,
      bzMin: -1.0,
      bzDuration: 5,
      btMax: 6.0,
      xrayFlux: 8e-7,
      recentShock: false
    },
    watch: {
      label: "Watch rehearsal",
      kp: 4.7,
      speed: 560,
      density: 9.0,
      bzMin: -6.0,
      bzDuration: 35,
      btMax: 12.0,
      xrayFlux: 1.2e-6,
      recentShock: false
    },
    storm: {
      label: "Storm rehearsal",
      kp: 6.8,
      speed: 720,
      density: 18.0,
      bzMin: -13.0,
      bzDuration: 85,
      btMax: 24.0,
      xrayFlux: 2e-6,
      recentShock: true
    }
  };

  const URLS = Object.freeze({});
  const ARCHIVE_SOURCES = Object.freeze({
    kp: { label: "Historical Kp archive", cadenceMinutes: 180, units: "Kp", role: "Critical", sourceVersion: "local-archive" },
    bz: { label: "Historical IMF Bz archive", cadenceMinutes: 1, units: "nT", role: "Critical", sourceVersion: "local-archive" },
    bt: { label: "Historical IMF Bt archive", cadenceMinutes: 1, units: "nT", role: "Context", sourceVersion: "local-archive" },
    speed: { label: "Historical solar-wind speed archive", cadenceMinutes: 1, units: "km/s", role: "Critical", sourceVersion: "local-archive" },
    density: { label: "Historical proton density archive", cadenceMinutes: 1, units: "cm⁻³", role: "Context", sourceVersion: "local-archive" },
    xray: { label: "Historical GOES X-ray archive", cadenceMinutes: 1, units: "W/m²", role: "Context", sourceVersion: "local-archive" },
    alerts: { label: "Historical alert/event archive", cadenceMinutes: null, units: "events", role: "Context", sourceVersion: "local-archive" }
  });

  const FEED_CADENCE = {
    kpNow:  { freshMin: 5,   delayedMin: 15,  staleMin: 30,  label: "Estimated Kp now", role: "Critical" },
    kp3h:   { freshMin: 210, delayedMin: 270, staleMin: 360, label: "Observed 3-hour Kp", role: "Context" },
    mag:    { freshMin: 5,   delayedMin: 15,  staleMin: 30,  label: "RTSW magnetic field", role: "Critical" },
    wind:   { freshMin: 5,   delayedMin: 15,  staleMin: 30,  label: "RTSW solar wind", role: "Critical" },
    xray:   { freshMin: 5,   delayedMin: 15,  staleMin: 30,  label: "GOES X-ray context", role: "Context only" },
    alerts: { freshMin: 30,  delayedMin: 90,  staleMin: 180, label: "SWPC alerts/watches/warnings", role: "Official context" }
  };

  const GLOSSARY = {
    kp: {
      label: "Kp index",
      short: "A 0–9 planetary measure of geomagnetic disturbance.",
      detail: "Useful for broad storm context; this app keeps Kp-derived G-scale context separate from its educational model label."
    },
    noaaGScale: {
      label: "NOAA G-scale",
      short: "NOAA's geomagnetic storm scale, commonly G1 through G5.",
      detail: "The app may derive simple Kp context, but official watches/warnings/alerts must come from SWPC products."
    },
    bz: {
      label: "Southward magnetic field (Bz)",
      short: "The north/south component of the interplanetary magnetic field.",
      detail: "Negative/southward Bz can couple more strongly with Earth’s magnetic field in simplified geomagnetic-risk heuristics."
    },
    bzDuration: {
      label: "Southward Bz duration",
      short: "How long the latest Bz samples stayed at or below the southward threshold.",
      detail: "Large data gaps break continuity and lower confidence."
    },
    bt: {
      label: "Bt magnetic field",
      short: "The total magnetic-field strength in the solar wind.",
      detail: "Large Bt can indicate stronger field context, but it is not a mission-specific risk score by itself."
    },
    solarWindSpeed: {
      label: "Solar-wind speed",
      short: "Bulk plasma speed measured upstream of Earth.",
      detail: "Fast solar wind can increase geomagnetic response when other coupling conditions are favorable."
    },
    density: {
      label: "Density / pressure proxy",
      short: "Solar-wind proton density used here as compression context.",
      detail: "The app labels its simple pressure term as a normalized proxy unless a physical pressure estimate is explicitly shown."
    },
    goesXray: {
      label: "GOES X-ray / flare class",
      short: "Solar X-ray flux context used to classify flare intensity.",
      detail: "M/X flare classes can indicate radio-blackout context but do not automatically imply geomagnetic storm impact."
    },
    radioBlackout: {
      label: "Radio blackout / R-scale",
      short: "NOAA's R-scale describes solar-flare radio blackout intensity.",
      detail: "This app shows X-ray context only and points users to official radio products for real impacts."
    },
    cmeShock: {
      label: "CME / shock arrival",
      short: "A recent solar-wind shock or CME-arrival context can make geomagnetic response more likely.",
      detail: "In live mode, this flag is used only when an official/public alert source supports it."
    },
    liveMode: {
      label: "Historical archive",
      short: "Values fetched from public live data sources.",
      detail: "Live panels show source URL, fetch time, latest sample time, parser status, and data age."
    },
    manualMode: {
      label: "Demo/manual simulation",
      short: "User-selected values for education or what-if training.",
      detail: "Manual values and synthetic charts are watermarked as simulated and are not observed NOAA data."
    },
    replayMode: {
      label: "Replay frame",
      short: "A frame from a built-in training scenario.",
      detail: "Replay values are educational scenario data, not live observations or forecasts."
    },
    dataCoverage: {
      label: "Data coverage",
      short: "How old the latest parsed sample is relative to that feed’s expected cadence.",
      detail: "Kp, solar-wind, X-ray, and alerts use different coverage thresholds."
    },
    modelConfidence: {
      label: "Model confidence",
      short: "A plain-language confidence cue based on source mode, coverage, gaps, and missing values.",
      detail: "It is not a statistically calibrated probability."
    },
    scopeLock: {
      label: "Scope lock",
      short: "A warning that the app does not assess this hazard.",
      detail: "Used for radiation dose, shielding, single-event effects, crew/EVA safety, and GO/NO-GO authority."
    },
    missionFit: {
      label: "Mission fit",
      short: "A coverage summary showing supported, partial, and locked hazard areas for the selected mission.",
      detail: "It is based on hand-authored relevance heuristics, not operational probability coefficients."
    },
    orbit: {
      label: "LEO / MEO / GEO",
      short: "Orbit classes with different space-weather relevance.",
      detail: "For example, LEO drag proxy is not applied to GEO/MEO in the same way."
    },
    officialVerification: {
      label: "Official verification",
      short: "Checking NOAA SWPC or authorized mission procedures before real decisions.",
      detail: "The app is educational and must not be treated as an official forecast or flight-rule engine."
    }
  };


  // SpaceWeatherMissionShieldLite audit patch v2.1.0: minimum contextual help coverage.
  Object.assign(GLOSSARY, {
    archiveTab: {
      label: "Historical Archive tab",
      short: "The main dashboard for current live, demo, or replay-applied space-weather context.",
      detail: "Use it to review metrics, risk labels, deterministic cards, optional CloudML output, and provenance."
    },
    missionTab: {
      label: "Mission tab",
      short: "Maps the current educational space-weather context to the selected mission profile.",
      detail: "It highlights supported, partial, and locked hazard coverage rather than issuing flight rules."
    },
    replayTab: {
      label: "Replay tab",
      short: "A guided training scenario where you can step through a storm story frame by frame.",
      detail: "Replay data is simulated scenario evidence and is not a live observation or forecast."
    },
    briefsTab: {
      label: "Briefs tab",
      short: "Generates a scoped mission brief from the currently visible evidence and limits.",
      detail: "Exports keep the educational-only and official-verification language attached."
    },
    advancedTab: {
      label: "Advanced drawer",
      short: "Contains deeper source controls, manual simulation values, rules, exports, settings, and provenance.",
      detail: "It is separated from the main workflow so everyday archiveing stays compact."
    },
    historyTab: {
      label: "History",
      short: "Local notes, audit events, exports, and provenance created on this device.",
      detail: "Use it to understand what changed, when analysis ran, and which settings were active."
    },
    pastRange: {
      label: "Past range",
      short: "How far back the analysis looks when building its evidence window.",
      detail: "A short range reacts faster; a longer range gives more context but can smooth recent changes."
    },
    dataInterval: {
      label: "Data interval",
      short: "The bucket size used to resample selected time-series points.",
      detail: "Native feed keeps source cadence; larger intervals give an overview but can hide short spikes."
    },
    aggregation: {
      label: "Aggregation",
      short: "How values inside each interval bucket are summarized.",
      detail: "Metric default preserves important extremes such as Kp maximum, Bz minimum, and X-ray peak."
    },
    featureWindow: {
      label: "Feature window",
      short: "The recent sample window used to calculate trend and persistence features.",
      detail: "This affects how recent Bz, speed, density, Kp, and X-ray behavior influence the model cards."
    },
    educationalOutlook: {
      label: "Retrospective/backtest summary",
      short: "The forward-looking training horizon for optional forecast output.",
      detail: "When it is Off, deterministic analysis still runs but CloudML forecasting is not started."
    },
    forecaster: {
      label: "Forecaster",
      short: "Selects which analysis path is used: deterministic rules, trends, analogs, CloudML, or ensemble.",
      detail: "For release UX, deterministic results render even if CloudML is unavailable."
    },
    runAnalysis: {
      label: "Run historical analysis",
      short: "Fetches source observations when needed, then recalculates historical evidence, timeline, deterministic models, mission impact, briefs, and optional AI explanation from one context.",
      detail: "If Retrospective/backtest summary is Off or AI is unavailable, deterministic baselines still answer the same question."
    },
    runCloudMlForecast: {
      label: "AI explanation",
      short: "Gemini is an optional method inside Run historical analysis, not a separate forecast button.",
      detail: "Provider failures, timeouts, or missing configuration are shown as fallback rather than hiding deterministic results."
    },
    deterministicModel: {
      label: "Deterministic model",
      short: "A transparent rules, trend, or analog calculation that runs locally from the selected evidence.",
      detail: "It provides a baseline that remains available when CloudML is off or unavailable."
    },
    ensemble: {
      label: "Ensemble",
      short: "A reconciled view that compares multiple model paths instead of relying on one output.",
      detail: "Agreement and disagreement between rules, trend, analog, and CloudML paths should stay visible."
    },
    cloudmlGemini: {
      label: "CloudML / Gemini",
      short: "The optional Gemini-backed educational forecast module called through the app backend.",
      detail: "Secrets stay outside renderer code, and output must pass schema validation before display."
    },
    localMlClassifier: {
      label: "Local ML classifier",
      short: "A real in-app logistic-regression model trained from the selected historical archive rows.",
      detail: "It is an alternative educational ML signal to the transparent deterministic model. It uses no provider API key and sends no rows to an external service."
    },
    probabilityBand: {
      label: "Probability band",
      short: "A coarse lower, medium, higher, or unknown likelihood label for retrospective/backtest summary events.",
      detail: "It is not a calibrated operational probability."
    },
    provenance: {
      label: "Provenance",
      short: "A record of source, model, schema, route, range, and run identifiers for an output.",
      detail: "Use it to confirm which settings and backend path produced a displayed result."
    },
    fallback: {
      label: "Fallback",
      short: "The safe deterministic display shown when CloudML is off, unconfigured, timed out, or invalid.",
      detail: "Fallback is expected behavior and does not mean the local rules/trend/analog cards failed."
    },
    modelAgreement: {
      label: "Model agreement",
      short: "A comparison of whether model paths point in the same general direction.",
      detail: "Disagreement should lower confidence and stay visible to users."
    },
    educationalOnly: {
      label: "Educational only",
      short: "The app supports learning, rehearsal, and scoped triage conversations only.",
      detail: "It is not an official forecast, safety clearance, or command authority."
    },
    goNoGoAuthority: {
      label: "Not GO/NO-GO authority",
      short: "The app must not approve, reject, or command real mission operations.",
      detail: "Real decisions require official forecasts, mission procedures, and authorized personnel."
    },
    officialSwpcAlert: {
      label: "Official SWPC alert",
      short: "A public NOAA SWPC watch, warning, alert, or product used as official context.",
      detail: "The app can point to official context but does not replace SWPC products."
    },
    officialVerification: {
      label: "Official verification",
      short: "Checking NOAA SWPC or authorized mission procedures before real decisions.",
      detail: "Use this app as a training aid, then verify with official sources."
    },
    simulatedData: {
      label: "Simulated/demo data",
      short: "Values generated for education, what-if training, or replay instead of live measurement.",
      detail: "Simulated charts are dashed or watermarked so they are not mistaken for observations."
    },
    replayFrame: {
      label: "Replay frame",
      short: "One time step from a guided training scenario.",
      detail: "Applying a frame moves simulated scenario values into Historical Archive while keeping replay provenance visible."
    },
    scenarioToken: {
      label: "Scenario token",
      short: "A compact shared JSON/token snapshot of local demo, mission, alert, or replay settings.",
      detail: "Imported scenarios are validated before replacing current state."
    },
    missionBrief: {
      label: "Mission brief",
      short: "A generated report summarizing historical evidence, mission impact, actions, and limits.",
      detail: "Brief exports should include the educational disclaimer and provenance context."
    },
    auditTrail: {
      label: "Audit trail",
      short: "A local record of app events such as refreshes, setting changes, notes, and exports.",
      detail: "It helps reconstruct what happened during a training or review session."
    },
    exportJson: {
      label: "Export JSON",
      short: "Saves historical evidence/history as structured local data for review or handoff.",
      detail: "Exports are local files and should retain scope and provenance cues."
    },
    sharedScenario: {
      label: "Shared scenario",
      short: "A copied or imported training setup that another user can preview before applying.",
      detail: "Sharing does not transmit data unless you copy or export it yourself."
    },
    overviewZoom: {
      label: "Overview zoom",
      short: "Scales the app to show more panels at once without changing OS display settings.",
      detail: "Charts are resized after zoom changes so the overview remains readable."
    },
    pinHeader: {
      label: "Pin header",
      short: "Keeps only the top command bar visible while scrolling.",
      detail: "The large analysis-control toolbar always scrolls away so it does not block the Historical Archive view."
    }
  });

  const PAGE_META = {
    dashboard: {
      title: "Historical archive analysis",
      subtitle: "Load a finalized historical archive window, inspect coverage and gaps, then run a retrospective or backtest-safe educational analysis."
    },
    mission: {
      title: "Mission impact",
      subtitle: "Map the historical window-end label to a mission profile and see the most relevant subsystem impacts."
    },
    replay: {
      title: "Training replay sandbox",
      subtitle: "Play a training scenario without applying simulated frames as historical archive evidence."
    },
    briefs: {
      title: "Briefs",
      subtitle: "Generate, edit, preview, copy, and export a scoped retrospective brief from historical archive evidence."
    }
  };

  const DEFAULT_MANUAL = {
    kp: 3.0,
    speed: 450,
    density: 6.0,
    bzMin: -3.0,
    bzDuration: 15,
    btMax: 8.0,
    xrayFlux: 0.000001,
    recentShock: false,
    timestamp: new Date().toISOString()
  };

  const ALERT_DEFAULTS = {
    kpThreshold: 5,
    bzThreshold: -5,
    bzDurationThreshold: 30,
    speedThreshold: 550,
    staleMinutes: 30,
    dedupMinutes: 20
  };

  const MISSION_PRESETS = {
    "LEO CubeSat Demo": {
      missionName: "LEO CubeSat Demo",
      missionType: "LEO CubeSat",
      orbitClass: "LEO",
      altitudeKm: 500,
      communications: "UHF, S-band",
      criticalOps: "downlink, imaging",
      subsystemFocus: "All subsystems",
      missionNotes: "Training profile for mission-impact discussion."
    },
    "Polar EO Satellite": {
      missionName: "Polar EO Satellite",
      missionType: "Polar-Orbiting Satellite",
      orbitClass: "Polar LEO",
      altitudeKm: 760,
      communications: "S-band, X-band",
      criticalOps: "downlink, imaging",
      subsystemFocus: "All subsystems",
      missionNotes: "Sun-synchronous / polar training profile with drag and contact-plan awareness."
    },
    "GEO Relay Demo": {
      missionName: "GEO Relay Demo",
      missionType: "GEO Satellite",
      orbitClass: "GEO",
      altitudeKm: 35786,
      communications: "C-band, Ku-band, Ka-band",
      criticalOps: "uplink, downlink",
      subsystemFocus: "Communications",
      missionNotes: "GEO relay profile. Radiation and charging hazards are important but not modeled here."
    },
    "MEO Navigation Demo": {
      missionName: "MEO Navigation Demo",
      missionType: "MEO Satellite",
      orbitClass: "MEO",
      altitudeKm: 20200,
      communications: "S-band, L-band",
      criticalOps: "navigation service archiveing, downlink",
      subsystemFocus: "Navigation / GNSS",
      missionNotes: "MEO training profile. This app does not model GNSS performance or radiation/charging hazards."
    },
    "Unknown Mission": {
      missionName: "Unknown Mission",
      missionType: "Unknown Mission",
      orbitClass: "Unknown",
      altitudeKm: "",
      communications: "Unknown",
      criticalOps: "unknown",
      subsystemFocus: "All subsystems",
      missionNotes: "Use when the orbit or mission context is incomplete; relevance defaults are intentionally conservative."
    },
    "Ground Station Demo": {
      missionName: "Ground Station Demo",
      missionType: "Ground Station",
      orbitClass: "Ground",
      altitudeKm: 0,
      communications: "VHF, UHF, S-band",
      criticalOps: "pass support, downlink",
      subsystemFocus: "Communications",
      missionNotes: "Ground-link training profile. No local ionosphere model is implemented."
    },
    "Lunar Concept Rehearsal": {
      missionName: "Lunar Concept Rehearsal",
      missionType: "Lunar Mission Concept",
      orbitClass: "Lunar",
      altitudeKm: "",
      communications: "S-band, X-band",
      criticalOps: "maneuver, downlink",
      subsystemFocus: "Radiation / human safety",
      missionNotes: "Exploration rehearsal. SEP radiation and human-safety hazards are explicitly outside scope."
    },
    "Mars Concept Rehearsal": {
      missionName: "Mars Concept Rehearsal",
      missionType: "Mars Mission Concept",
      orbitClass: "Interplanetary",
      altitudeKm: "",
      communications: "X-band, Ka-band",
      criticalOps: "critical downlink",
      subsystemFocus: "Radiation / human safety",
      missionNotes: "Interplanetary rehearsal. Communications context only; no deep-space radiation model."
    },
    "Human EVA Scenario": {
      missionName: "Human EVA Scenario",
      missionType: "Human EVA Scenario",
      orbitClass: "Human EVA",
      altitudeKm: "",
      communications: "EVA voice/data relay",
      criticalOps: "crew activity",
      subsystemFocus: "Radiation / human safety",
      missionNotes: "Human-safety scenario included only to demonstrate scope blocking and official-source verification habits."
    }
  };

  const HAZARD_RELEVANCE = {
    "LEO CubeSat": {
      geomagnetic: 0.9,
      drag: 0.9,
      flareRadio: 0.45,
      radiation: 0.55,
      humanSafety: 0.0
    },
    "Polar-Orbiting Satellite": {
      geomagnetic: 0.9,
      drag: 0.85,
      flareRadio: 0.45,
      radiation: 0.65,
      humanSafety: 0.0
    },
    "GEO Satellite": {
      geomagnetic: 0.65,
      drag: 0.05,
      flareRadio: 0.6,
      radiation: 0.85,
      humanSafety: 0.0
    },
    "MEO Satellite": {
      geomagnetic: 0.45,
      drag: 0.0,
      flareRadio: 0.55,
      radiation: 0.80,
      humanSafety: 0.0
    },
    "Unknown Mission": {
      geomagnetic: 0.50,
      drag: 0.0,
      flareRadio: 0.50,
      radiation: 0.50,
      humanSafety: 0.0
    },
    "Ground Station": {
      geomagnetic: 0.6,
      drag: 0.0,
      flareRadio: 0.75,
      radiation: 0.2,
      humanSafety: 0.0
    },
    "Lunar Mission Concept": {
      geomagnetic: 0.45,
      drag: 0.0,
      flareRadio: 0.55,
      radiation: 0.95,
      humanSafety: 0.5
    },
    "Mars Mission Concept": {
      geomagnetic: 0.35,
      drag: 0.0,
      flareRadio: 0.55,
      radiation: 0.95,
      humanSafety: 0.5
    },
    "Human EVA Scenario": {
      geomagnetic: 0.35,
      drag: 0.0,
      flareRadio: 0.5,
      radiation: 1.0,
      humanSafety: 1.0
    }
  };

  const SCENARIOS = {
    "Quiet baseline": {
      description: "Low Kp, small Bz excursions, nominal high-level educational archiveing.",
      learningGoals: ["Recognize quiet baseline metrics.", "See how low Kp and weak Bz keep the model calm."],
      markerHints: [
        [10, "Stable quiet interval"],
        [54, "Minor Bz dip stays below training alert"]
      ]
    },
    "CME arrival training storm": {
      description: "Density compression, speed jump, sustained southward Bz, and Kp storm response.",
      learningGoals: ["Watch for shock/CME context.", "Connect sustained southward Bz with rising model score.", "Compare model labels with official verification language."],
      markerHints: [
        [18, "Solar-wind compression begins"],
        [29, "Southward Bz becomes sustained"],
        [44, "Peak geomagnetic response"],
        [76, "Recovery discussion"]
      ]
    },
    "High-speed stream rehearsal": {
      description: "Coronal-hole style speed ramp with educational watch/elevated Kp and intermittent southward Bz.",
      learningGoals: ["Separate high speed from full storm impact.", "Notice intermittent Bz recovery."],
      markerHints: [
        [22, "Speed ramp starts"],
        [42, "Watch-level Kp interval"],
        [68, "Intermittent Bz recovery"]
      ]
    },
    "Data gap drill": {
      description: "Manual data-quality training case with a short artificial gap and stale-feed decision discussion.",
      learningGoals: ["Identify data gaps.", "See how gaps reduce confidence and should be documented."],
      markerHints: [
        [30, "Synthetic feed gap"],
        [52, "Coverage recovers"]
      ]
    }
  };

  const state = {
    page: canonicalPage(readStore("shield.page", "dashboard")),
    mode: "historical",
    manual: { ...DEFAULT_MANUAL, ...storedObject(readStore("shield.manual", {})) },
    liveFeatures: readStore("shield.lastGoodLiveFeatures", null),
    feedQuality: readStore("shield.feedQuality", null),
    archiveStatus: storedObject(readStore("shield.archiveStatus", {})),
    archiveCoverage: storedObject(readStore("shield.archiveCoverage", {})),
    archiveAsOfUtc: readStore("shield.archiveAsOfUtc", null),
    sourceVersions: storedObject(readStore("shield.sourceVersions", {})),
    historicalSeries: storedObject(readStore("shield.historicalSeries", {})),
    historicalQuery: storedObject(readStore("shield.historicalQuery", {})),
    hasAttemptedLive: Boolean(readStore("shield.hasAttemptedLive", false)),
    lastGoodLiveFeatures: readStore("shield.lastGoodLiveFeatures", null),
    manualConfirmed: Boolean(readStore("shield.manualConfirmed", false)),
    loading: { live: false, archive: false, export: false, analysis: false, stage: "" },
    refresh: {
      lastAttempt: Number(readStore("shield.lastRefreshAttempt", 0)) || 0,
      nextAllowedAt: Number(readStore("shield.nextAllowedRefreshAt", 0)) || 0,
      failureCount: Number(readStore("shield.refreshFailureCount", 0)) || 0
    },
    reduceMotion: readStore("shield.reduceMotion", true) !== false,
    auditFilter: readStore("shield.auditFilter", "all"),
    analysisSettings: normalizeAnalysisSettings(storedObject(readStore("shield.analysisSettings", {}))),
    cloudMlStatus: storedObject(readStore("shield.cloudMlStatus", { status: "not-checked", label: "Gemini service: not checked" })),
    cloudMlForecast: readStore("shield.cloudMlForecast", null),
    providerMlForecast: readStore("shield.providerMlForecast", null),
    lastDataDefinition: readStore("shield.lastDataDefinition", null),
    lastDeterministicModels: readStore("shield.lastDeterministicModels", null),
    analysisDirty: readStore("shield.analysisDirty", false) === true,
    analysisContext: readStore("shield.analysisContext", null),
    shockContext: readStore("shield.shockContext", null),
    swpcAlerts: storedArray(readStore("shield.swpcAlerts", [])),
    lastAnalysisRun: readStore("shield.lastAnalysisRun", null),
    viewZoom: normalizeViewZoom(readStore("shield.viewZoom", 1)),
    headerPinned: readStore(HEADER_PIN_MIGRATION_KEY, false) === true && readStore("shield.headerPinned", false) === true,
    analysisRunToken: 0,
    pendingScenario: null,
    series: {},
    current: null,
    mission: { ...MISSION_PRESETS["LEO CubeSat Demo"], ...storedObject(readStore("shield.mission", {})) },
    alertRules: { ...ALERT_DEFAULTS, ...storedObject(readStore("shield.alertRules", {})) },
    alertHistory: storedArray(readStore("shield.alertHistory", [])),
    auditTrail: storedArray(readStore("shield.auditTrail", [])),
    lastExport: readStore("shield.lastExport", null),
    replay: {
      scenarioName: readStore("shield.replayScenario", "CME arrival training storm"),
      index: 0,
      playing: false,
      timer: null,
      intervalMs: 700,
      modifiers: { kpOffset: 0, bzOffset: 0, speedPct: 0, forceShock: false }
    }
  };

  if (readStore(HEADER_PIN_MIGRATION_KEY, false) !== true) {
    writeStore("shield.headerPinned", false);
    writeStore(HEADER_PIN_MIGRATION_KEY, true);
  }

  state.page = canonicalPage(state.page);
  state.mode = "historical";
  writeStore("shield.mode", "historical");
  if (!MISSION_PRESETS[state.mission.missionName] && state.mission.orbitClass) {
    state.mission.missionType = missionTypeFromOrbit(state.mission.orbitClass, state.mission.missionName);
  }

  const charts = {};

  function $(selector, root = document) {
    return root.querySelector(selector);
  }

  function $$(selector, root = document) {
    return Array.from(root.querySelectorAll(selector));
  }
  function readStore(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && Object.prototype.hasOwnProperty.call(parsed, "data")) {
        return parsed.data ?? fallback;
      }
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  }
  function writeStore(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify({ version: STORE_VERSION, data: value }));
    } catch {
      /* localStorage can fail in very restricted contexts; the app keeps running. */
    }
  }

  function rendererDebugEnabled() {
    try {
      const value = localStorage.getItem("shield.debug")
        || localStorage.getItem("shield.rendererDebug")
        || localStorage.getItem("shield.archiveDebug")
        || "";
      return ["1", "true", "yes", "debug", "on"].includes(String(value).trim().toLowerCase());
    } catch {
      return false;
    }
  }

  function storedObject(value, fallback = {}) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : fallback;
  }

  function storedArray(value, fallback = []) {
    return Array.isArray(value) ? value : fallback;
  }

  function canonicalPage(page) {
    return ROUTE_ALIASES[String(page || "").toLowerCase()] || "dashboard";
  }

  function resetAppState() {
    [
      "shield.page",
      "shield.mode",
      "shield.manual",
      "shield.mission",
      "shield.alertRules",
      "shield.alertHistory",
      "shield.auditTrail",
      "shield.lastExport",
      "shield.replayScenario",
      "shield.hasAttemptedLive",
      "shield.lastGoodLiveFeatures",
      "shield.feedQuality",
      "shield.archiveStatus",
      "shield.archiveCoverage",
      "shield.archiveAsOfUtc",
      "shield.sourceVersions",
      "shield.historicalSeries",
      "shield.historicalQuery",
      "shield.manualConfirmed",
      "shield.lastRefreshAttempt",
      "shield.nextAllowedRefreshAt",
      "shield.refreshFailureCount",
      "shield.reduceMotion",
      "shield.auditFilter",
      "shield.analysisSettings",
      "shield.cloudMlStatus",
      "shield.cloudMlForecast",
      "shield.providerMlForecast",
      "shield.lastDataDefinition",
      "shield.lastDeterministicModels",
      "shield.analysisDirty",
      "shield.analysisContext",
      "shield.shockContext",
      "shield.swpcAlerts",
      "shield.lastAnalysisRun",
      "shield.viewZoom",
      "shield.headerPinned"
    ].forEach(key => localStorage.removeItem(key));
    showToast("App state reset. Reloading default demo profile…");
    setTimeout(() => window.location.reload(), 450);
  }


  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }


  function normalizeViewZoom(value) {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return 1;
    return Math.round(clamp(raw, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX) * 100) / 100;
  }

  function formatZoomPercent(value = state.viewZoom) {
    return `${Math.round(normalizeViewZoom(value) * 100)}%`;
  }

  function syncZoomSelect() {
    const select = $("#appZoomSelect");
    if (!select) return;
    const normalized = normalizeViewZoom(state.viewZoom);
    let option = Array.from(select.options).find(item => Number(item.value) === normalized);

    Array.from(select.options)
      .filter(item => item.dataset.customZoom === "true")
      .forEach(item => item.remove());

    option = Array.from(select.options).find(item => Number(item.value) === normalized);
    if (!option) {
      option = new Option(`${formatZoomPercent(normalized)} custom`, String(normalized));
      option.dataset.customZoom = "true";
      select.add(option, 0);
    }
    select.value = String(normalized);
  }

  function setAppZoom(value, source = "control") {
    const next = normalizeViewZoom(value);
    if (next === state.viewZoom && source !== "startup") {
      syncZoomSelect();
      return;
    }

    state.viewZoom = next;
    writeStore("shield.viewZoom", state.viewZoom);
    applyViewPreferences();
    updateCharts();
    showToast(`Zoom ${formatZoomPercent(state.viewZoom)}`);
  }

  function adjustAppZoom(direction) {
    const next = normalizeViewZoom(state.viewZoom + Math.sign(direction || 0) * VIEW_ZOOM_STEP);
    setAppZoom(next, "shortcut");
  }

  function initializeZoomShortcuts() {
    if (initializeZoomShortcuts._initialized) return;
    initializeZoomShortcuts._initialized = true;

    window.addEventListener("wheel", event => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      adjustAppZoom(event.deltaY < 0 ? 1 : -1);
    }, { passive: false });

    window.addEventListener("keydown", event => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        adjustAppZoom(1);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        adjustAppZoom(-1);
      } else if (event.key === "0") {
        event.preventDefault();
        setAppZoom(1, "shortcut");
      }
    });
  }


  function safeNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function round(value, digits = 1) {
    const n = safeNumber(value);
    if (n === null) return "—";
    return n.toFixed(digits);
  }


  function normalizeAnalysisSettings(raw = {}) {
    const settings = { ...ANALYSIS_DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
    if (settings.timeRangePreset !== "custom" && !TIME_RANGE_PRESETS[settings.timeRangePreset]) {
      settings.timeRangePreset = ANALYSIS_DEFAULTS.timeRangePreset;
    }
    if (UNSUPPORTED_ARCHIVE_RANGE_PRESETS.has(settings.timeRangePreset)) {
      settings.timeRangePreset = "1d";
      settings.archiveRangeBlocked = true;
    } else {
      settings.archiveRangeBlocked = false;
    }
    if (!DATA_INTERVAL_PRESETS[settings.dataIntervalPreset]) {
      settings.dataIntervalPreset = ANALYSIS_DEFAULTS.dataIntervalPreset;
    }
    if (!["metricDefault", "latest", "mean", "median", "min", "max", "peak"].includes(settings.aggregationMode)) {
      settings.aggregationMode = ANALYSIS_DEFAULTS.aggregationMode;
    }
    if (settings.featureWindowPreset !== "auto") {
      const minutes = Number(settings.featureWindowPreset);
      settings.featureWindowPreset = Number.isFinite(minutes) && minutes > 0 ? String(minutes) : "auto";
    }
    const horizon = Number(settings.outlookHorizonHours ?? settings.outlookHorizon ?? 0);
    settings.outlookHorizonHours = Number.isFinite(horizon) ? clamp(horizon, 0, 168) : 0;
    if (!["rules", "trend", "analog", "localMl", "cloudmlGemini", "ensemble", "aiNarrative"].includes(settings.analysisMode)) {
      settings.analysisMode = ANALYSIS_DEFAULTS.analysisMode;
    }
    settings.cloudMlEnabled = settings.cloudMlEnabled !== false;
    settings.customStartUtc = typeof settings.customStartUtc === "string" ? settings.customStartUtc : "";
    settings.customEndUtc = typeof settings.customEndUtc === "string" ? settings.customEndUtc : "";
    const archiveDays = Number(settings.archiveDownloadDays ?? ANALYSIS_DEFAULTS.archiveDownloadDays);
    settings.archiveDownloadDays = Number.isFinite(archiveDays) ? clamp(Math.round(archiveDays), 1, 120) : ANALYSIS_DEFAULTS.archiveDownloadDays;
    settings.archiveAutoDownload = settings.archiveAutoDownload !== false;
    settings.forceArchiveBackfill = Boolean(settings.forceArchiveBackfill);
    settings.chartCompactMode = settings.chartCompactMode !== false;
    return settings;
  }

  function parseUtcInput(value) {
    const text = String(value || "").trim();
    if (!text) return NaN;
    const normalized = /z$|[+-]\d{2}:?\d{2}$/i.test(text)
      ? text
      : `${text.length === 16 ? `${text}:00` : text}Z`;
    return Date.parse(normalized);
  }

  function datetimeLocalFromUtc(value) {
    const d = parseTime(value);
    if (!d) return "";
    return d.toISOString().slice(0, 16);
  }

  function outlookHorizonLabel(hours, options = {}) {
    const h = Number(hours) || 0;
    if (h <= 0) return options.fallback || "off";
    if (h < 1) return `next ${Math.round(h * 60)} min`;
    if (h === 1) return "next 1 hour";
    if (h < 24) return `next ${round(h, h % 1 ? 2 : 0)} hours`;
    const days = h / 24;
    if (days === 1) return "next 1 day";
    return `next ${round(days, days % 1 ? 1 : 0)} days`;
  }

  function analysisModeLabel(mode) {
    return ({
      rules: "clear rules only",
      trend: "rules + trend",
      analog: "rules + pattern match",
      localMl: "local ML classifier (trained in-app, no key)",
      geminiProviderMl: "Gemini provider ML classifier",
      cloudmlGemini: "AI explanation (Gemini)",
      ensemble: "deterministic + local ML + optional Gemini ensemble",
      aiNarrative: "AI explanation only"
    })[mode] || "deterministic + optional AI ensemble";
  }

  function pointTimeMs(point) {
    if (!point || typeof point !== "object") return null;
    if (Number.isFinite(point.x)) return point.x;
    const parsed = Date.parse(point.t || point.time || point.time_tag || point.timestamp || "");
    return Number.isFinite(parsed) ? parsed : null;
  }

  function coercePoint(point) {
    const x = pointTimeMs(point);
    const v = safeNumber(point?.v ?? point?.value ?? point?.kp ?? point?.bz ?? point?.speed ?? point?.density ?? point?.flux);
    if (!Number.isFinite(x) || v === null) return null;
    return { ...point, x, t: point.t || new Date(x).toISOString(), v };
  }

  function isoNow() {
    return new Date().toISOString();
  }

  function parseTime(value) {
    if (!value) return null;
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null;
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d : null;
  }

  function formatTime(value) {
    const d = parseTime(value);
    if (!d) return "—";
    return d.toLocaleString(undefined, {
      year: "numeric", month: "short", day: "2-digit",
      hour: "2-digit", minute: "2-digit"
    });
  }

  function formatClock(value) {
    const d = parseTime(value);
    if (!d) return "—";
    return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }

  function formatUtcTime(value) {
    const d = parseTime(value);
    if (!d) return "—";
    const pad2 = n => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
  }


  // Patched by 2026-09-01.archive-controls-charts-v1: chart controls and better date/hover labels.
  function formatChartAxisTime(value, minX = null, maxX = null) {
    const d = parseTime(value);
    if (!d) return "—";
    const pad2 = n => String(n).padStart(2, "0");
    const span = Number.isFinite(minX) && Number.isFinite(maxX) ? Math.abs(maxX - minX) : 0;
    if (span >= 2 * 86400000) {
      return `${d.getUTCMonth() + 1}/${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
    }
    return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
  }

  function ensureChartToolbar(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const panel = canvas.closest(".panel") || canvas.parentElement;
    let toolbar = panel?.querySelector(`.chart-toolbar[data-chart-toolbar="${canvasId}"], .chart-toolbar`);
    if (!toolbar && panel) {
      toolbar = document.createElement("div");
      toolbar.className = "chart-toolbar";
      canvas.insertAdjacentElement("afterend", toolbar);
    }
    if (!toolbar || toolbar.dataset.controlsEnhanced === "true") return;
    toolbar.dataset.controlsEnhanced = "true";
    toolbar.dataset.chartToolbar = canvasId;
    toolbar.innerHTML = `
      <button class="btn ghost chart-control" type="button" data-chart-control="zoomOut" data-chart-id="${canvasId}" title="Zoom out">Zoom −</button>
      <button class="btn ghost chart-control" type="button" data-chart-control="zoomIn" data-chart-id="${canvasId}" title="Zoom in">Zoom +</button>
      <button class="btn ghost chart-control chart-reset" type="button" data-chart-control="reset" data-reset-chart="${canvasId}" data-chart-id="${canvasId}" title="Fit full time range">Fit</button>
      <button class="btn ghost chart-control" type="button" data-chart-control="wide" data-chart-id="${canvasId}" title="Toggle wide chart">Wide</button>
    `;
  }

  function zoomChartBy(canvasId, direction) {
    const chart = charts[canvasId];
    if (!chart?.canvas) return;
    const rect = chart.canvas.getBoundingClientRect();
    zoomChart(chart, {
      clientX: rect.left + rect.width / 2,
      deltaY: direction === "in" ? -1 : 1
    });
    scheduleDrawChart(chart);
  }

  function toggleChartWide(canvasId) {
    const canvas = document.getElementById(canvasId);
    const panel = canvas?.closest(".panel");
    if (!panel) return;
    panel.classList.toggle("chart-panel-wide");
    requestAnimationFrame(() => {
      updateCharts();
      const chart = charts[canvasId];
      if (chart) scheduleDrawChart(chart);
    });
  }

  function handleChartControl(event) {
    const btn = event.target.closest?.("[data-chart-control]");
    if (!btn) return;
    const canvasId = btn.dataset.chartId || btn.dataset.resetChart;
    if (!canvasId) return;
    event.preventDefault();
    const action = btn.dataset.chartControl;
    if (action === "zoomIn") zoomChartBy(canvasId, "in");
    else if (action === "zoomOut") zoomChartBy(canvasId, "out");
    else if (action === "wide") toggleChartWide(canvasId);
    else resetChart(canvasId);
  }


  function formatLocalTime(value) {
    const d = parseTime(value);
    if (!d) return "—";
    return d.toLocaleString(undefined, {
      year: "numeric", month: "short", day: "2-digit",
      hour: "2-digit", minute: "2-digit"
    });
  }

  function ageLabel(value, nowMs = Date.now()) {
    const d = parseTime(value);
    if (!d) return "age unknown";
    const diff = Math.max(0, nowMs - d.getTime()) / 60000;
    if (diff < 1) return "just now";
    if (diff < 90) return `${Math.round(diff)} min ago`;
    if (diff < 48 * 60) return `${(diff / 60).toFixed(1)} h ago`;
    return `${Math.round(diff / 1440)} d ago`;
  }

  function formatEvidenceTime(value) {
    const d = parseTime(value);
    if (!d) return "—";
    return `${formatUtcTime(d)} · ${formatClock(d)} local · ${ageLabel(d)}`;
  }

  function latencyLabel(minutes) {
    const n = safeNumber(minutes);
    if (n === null) return "—";
    if (n < 1) return "<1 min";
    if (n < 90) return `${Math.round(n)} min`;
    return `${(n / 60).toFixed(1)} h`;
  }

  function humanFileTime() {
    const d = new Date();
    return d.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  }

  function showToast(message) {
    const toast = $("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toast.classList.remove("show"), 3400);
  }

  function addAudit(type, message, details = {}, opts = {}) {
    const entry = {
      id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      time: isoNow(),
      type,
      message,
      details
    };
    state.auditTrail.unshift(entry);
    state.auditTrail = state.auditTrail.slice(0, 150);
    writeStore("shield.auditTrail", state.auditTrail);
    if (!opts.silent) renderLedger();
    return entry;
  }

  function confidencePercent(confidence) {
    const label = String(confidence || "").toLowerCase();
    if (label.includes("high")) return 88;
    if (label.includes("medium-low")) return 54;
    if (label.includes("low-medium")) return 48;
    if (label.includes("medium")) return 68;
    if (label.includes("manual") || label.includes("educational") || label.includes("replay")) return 58;
    if (label.includes("low")) return 34;
    return 55;
  }
  function sourceLabel(mode = state.mode) {
    if (mode === "live") return "Historical archive";
    if (mode === "replay") return "Replay frame";
    return "Demo/manual simulation";
  }


  function riskClass(label) {
    const l = String(label || "").toUpperCase();
    if (l === "STORM") return "risk-storm";
    if (l === "ELEVATED") return "risk-elevated";
    if (l === "WATCH") return "risk-watch";
    return "risk-calm";
  }
  function riskCaption(label) {
    const l = String(label || "").toUpperCase();
    if (l === "STORM") return "Storm-level training awareness";
    if (l === "ELEVATED") return "Elevated geomagnetic awareness";
    if (l === "WATCH") return "Educational watch conditions";
    return "Quiet in this model";
  }


  function modelLabelText(label) {
    const l = String(label || "").toUpperCase();
    if (l === "STORM") return "Storm awareness";
    if (l === "ELEVATED") return "Elevated awareness";
    if (l === "WATCH") return "Educational Watch";
    return "Educational Calm";
  }

  function gScaleFromKp(kp) {
    const n = safeNumber(kp);
    if (n === null) return { code: "unknown", label: "Official/Kp context unknown", detail: "Kp unavailable." };
    if (n >= 9) return { code: "G5", label: "Kp context: G5 extreme", detail: "Kp-derived context only; verify official SWPC products." };
    if (n >= 8) return { code: "G4", label: "Kp context: G4 severe", detail: "Kp-derived context only; verify official SWPC products." };
    if (n >= 7) return { code: "G3", label: "Kp context: G3 strong", detail: "Kp-derived context only; verify official SWPC products." };
    if (n >= 6) return { code: "G2", label: "Kp context: G2 moderate", detail: "Kp-derived context only; verify official SWPC products." };
    if (n >= 5) return { code: "G1", label: "Kp context: G1 minor", detail: "Kp-derived context only; verify official SWPC products." };
    return { code: "none", label: "Kp context: below G1", detail: "Kp below the usual G1 threshold; official context may still need verification." };
  }

  function rScaleFromXrayFlux(flux) {
    const f = safeNumber(flux);
    if (f === null || f <= 0) return { code: "unknown", label: "R-scale context unknown" };
    if (f >= 2e-3) return { code: "R5", label: "X-ray context: R5 extreme" };
    if (f >= 1e-3) return { code: "R4", label: "X-ray context: R4 severe" };
    if (f >= 1e-4) return { code: "R3", label: "X-ray context: R3 strong" };
    if (f >= 5e-5) return { code: "R2", label: "X-ray context: R2 moderate" };
    if (f >= 1e-5) return { code: "R1", label: "X-ray context: R1 minor" };
    return { code: "none", label: "X-ray context: below R1" };
  }

  function severitySlug(severity) {
    return String(severity || "low").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function severityFromRisk(label, bump = 0) {
    const map = { CALM: 0, WATCH: 1, ELEVATED: 2, STORM: 3 };
    const value = clamp((map[String(label).toUpperCase()] ?? 0) + bump, 0, 3);
    return ["Low", "Educational Watch", "Elevated", "High"][value];
  }

  function dataQualityFromLatest(feedKey, latestDate, ok, meta = {}) {
    // Backward-compatible guard for any legacy call shape.
    if (feedKey instanceof Date || typeof feedKey !== "string") {
      meta = ok && typeof ok === "object" ? ok : meta;
      ok = Boolean(latestDate);
      latestDate = feedKey instanceof Date ? feedKey : parseTime(feedKey);
      feedKey = "kpNow";
    }

    const cfg = FEED_CADENCE[feedKey] || { freshMin: 20, delayedMin: 120, staleMin: 240, label: feedKey || "Feed", role: "Unknown" };
    const fetchedAt = meta.fetchedAt || null;
    const parserWarnings = Array.isArray(meta.parserWarnings) ? meta.parserWarnings : [];
    const rowCount = Number.isFinite(meta.rowCount) ? meta.rowCount : null;
    const httpStatus = meta.httpStatus ?? null;
    const url = meta.url || cfg.url || null;

    if (!ok || !latestDate) {
      return {
        feedKey,
        status: "missing",
        label: `${cfg.label}: missing`,
        shortLabel: "Missing",
        cadenceLabel: cfg.label,
        role: cfg.role,
        latencyMin: null,
        latest: null,
        fetchedAt,
        httpStatus,
        rowCount,
        url,
        parserWarnings,
        message: `${cfg.label} failed to load or parse; use demo/manual or replay mode and verify official products.`
      };
    }

    const latencyMin = (Date.now() - latestDate.getTime()) / 60000;
    const base = {
      feedKey,
      cadenceLabel: cfg.label,
      role: cfg.role,
      latencyMin,
      latest: latestDate.toISOString(),
      fetchedAt,
      httpStatus,
      rowCount,
      url,
      parserWarnings
    };

    if (latencyMin <= cfg.freshMin) {
      return {
        ...base,
        status: "fresh",
        label: `${cfg.label}: fresh`,
        shortLabel: "Fresh",
        message: `${cfg.label} is fresh for its expected cadence.`
      };
    }
    if (latencyMin <= cfg.delayedMin) {
      return {
        ...base,
        status: "delayed",
        label: `${cfg.label}: delayed`,
        shortLabel: "Delayed",
        message: `${cfg.label} is delayed for its expected cadence; confidence is reduced.`
      };
    }
    return {
      ...base,
      status: "stale",
      label: `${cfg.label}: stale`,
      shortLabel: "Stale",
      message: `${cfg.label} is stale for its expected cadence; verify official sources before using this as evidence.`
    };
  }


  function latestDateFrom(points) {
    const point = latest(points || []);
    return point ? new Date(point.x) : null;
  }

  function latestDateFromMany(...groups) {
    const dates = groups.map(latestDateFrom).filter(Boolean);
    return dates.length ? new Date(Math.max(...dates.map(d => d.getTime()))) : null;
  }


  function resolveTimeRange(settings = state.analysisSettings, anchorMs = Date.now()) {
    const normalized = normalizeAnalysisSettings(settings);
    if (normalized.timeRangePreset === "custom") {
      const startMs = parseUtcInput(normalized.customStartUtc);
      const endMs = parseUtcInput(normalized.customEndUtc) || anchorMs;
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
        return {
          preset: "custom",
          label: "Custom range",
          startMs,
          endMs,
          minutes: Math.max(1, Math.round((endMs - startMs) / 60000)),
          tier: "custom"
        };
      }
    }

    const presetKey = TIME_RANGE_PRESETS[normalized.timeRangePreset] ? normalized.timeRangePreset : "6h";
    const preset = TIME_RANGE_PRESETS[presetKey];
    const endMs = Number.isFinite(anchorMs) ? anchorMs : Date.now();
    const startMs = endMs - preset.minutes * 60000;
    return { preset: presetKey, ...preset, startMs, endMs };
  }

  function resolveDataInterval(settings = state.analysisSettings) {
    const normalized = normalizeAnalysisSettings(settings);
    return DATA_INTERVAL_PRESETS[normalized.dataIntervalPreset] || DATA_INTERVAL_PRESETS.native;
  }

  function resolveAggregation(metric, settings = state.analysisSettings) {
    const normalized = normalizeAnalysisSettings(settings);
    if (normalized.aggregationMode && normalized.aggregationMode !== "metricDefault") {
      return normalized.aggregationMode;
    }
    return METRIC_DEFAULT_AGGREGATION[metric] || "latest";
  }

  function featureWindowDetailsForRange(range, settings = state.analysisSettings) {
    const rangeMinutes = Math.max(1, Number(range?.minutes) || TIME_RANGE_PRESETS["6h"].minutes);
    let requested = settings?.featureWindowPreset || "auto";
    let recommended;
    if (rangeMinutes <= 30) recommended = rangeMinutes;
    else if (rangeMinutes <= 180) recommended = 60;
    else if (rangeMinutes <= 720) recommended = 120;
    else if (rangeMinutes <= 4320) recommended = 360;
    else recommended = 1440;

    let requestedMinutes = requested === "auto" ? recommended : Number(requested);
    if (!Number.isFinite(requestedMinutes) || requestedMinutes <= 0) {
      requested = "auto";
      requestedMinutes = recommended;
    }

    const effectiveMinutes = Math.max(1, Math.min(rangeMinutes, requestedMinutes));
    return {
      preset: requested,
      recommendedMinutes: Math.round(recommended),
      requestedMinutes: Math.round(requestedMinutes),
      minutes: Math.round(effectiveMinutes),
      clamped: effectiveMinutes < requestedMinutes,
      warning: effectiveMinutes < requestedMinutes
        ? `Feature window clamped to ${Math.round(effectiveMinutes)} min because it cannot exceed the selected past range.`
        : ""
    };
  }

  function featureWindowMinutesForRange(range, settings = state.analysisSettings) {
    return featureWindowDetailsForRange(range, settings).minutes;
  }

  function rangeCoverage(points, range) {
    const all = (Array.isArray(points) ? points : []).map(coercePoint).filter(Boolean).sort((a, b) => a.x - b.x);
    const startMs = Number(range?.startMs);
    const endMs = Number(range?.endMs);
    const rangeMs = Math.max(1, endMs - startMs);
    const selected = all.filter(point => point.x >= startMs && point.x <= endMs);
    const oldest = all[0]?.x || null;
    const newest = all[all.length - 1]?.x || null;
    const firstSelected = selected[0]?.x || null;
    const lastSelected = selected[selected.length - 1]?.x || null;
    const selectedSpanMs = selected.length > 1 ? Math.max(0, lastSelected - firstSelected) : 0;
    const coveragePct = selected.length ? Math.min(100, Math.max(1, Math.round((selectedSpanMs / rangeMs) * 100))) : 0;

    let status = "missing";
    if (coveragePct >= 90) status = "full";
    else if (coveragePct >= 50) status = "partial";
    else if (selected.length) status = "thin";

    const warnings = [];
    if (!selected.length) {
      warnings.push("No points are available inside the selected semantic range.");
    } else if (status !== "full") {
      warnings.push("Only partial/thin point coverage is available for the selected semantic range.");
    }
    if (range?.tier && !["live", "custom"].includes(range.tier) && status !== "full") {
      warnings.push("Selected range exceeds typical live feed windows; cache/archive backfill is required for full coverage.");
    }

    return {
      status,
      selectedPointCount: selected.length,
      availablePointCount: all.length,
      coveragePct,
      availableStartUtc: oldest ? new Date(oldest).toISOString() : null,
      availableEndUtc: newest ? new Date(newest).toISOString() : null,
      selectedStartUtc: firstSelected ? new Date(firstSelected).toISOString() : null,
      selectedEndUtc: lastSelected ? new Date(lastSelected).toISOString() : null,
      warnings
    };
  }

  function coverageWarningsFromDataDefinition(dataDefinition) {
    const warnings = [];
    const tier = dataDefinition?.timeRange?.availabilityTier;
    if (tier && !["live", "custom"].includes(tier)) {
      warnings.push(`Past range tier ${tier} requires cache/archive support for complete coverage; the current run reports actual available points and may be partial.`);
    }
    Object.entries(dataDefinition?.sourceCoverage || {}).forEach(([field, coverage]) => {
      if (["partial", "thin", "missing"].includes(coverage.status)) {
        warnings.push(`${field} coverage is ${coverage.status} (${coverage.selectedPointCount || 0}/${coverage.availablePointCount || 0} available points selected).`);
      }
      (coverage.warnings || []).slice(0, 1).forEach(warning => warnings.push(`${field}: ${warning}`));
    });
    if (dataDefinition?.featureWindow?.clamped) {
      warnings.push(dataDefinition.featureWindow.warning);
    }
    return [...new Set(warnings)].slice(0, 12);
  }

  function buildDataDefinition(series, settings = state.analysisSettings) {
    const fieldArrays = SERIES_FIELDS.map(field => Array.isArray(series?.[field]) ? series[field] : []);
    const anchor = latestDateFromMany(...fieldArrays) || parseTime(state.current?.features?.timestamp) || new Date();
    const range = resolveTimeRange(settings, anchor.getTime());
    const interval = resolveDataInterval(settings);
    const featureWindow = featureWindowDetailsForRange(range, settings);
    const sourceCoverage = {};
    SERIES_FIELDS.forEach(field => {
      if (Array.isArray(series?.[field])) {
        sourceCoverage[field] = rangeCoverage(series[field], range);
      }
    });

    const dataDefinition = {
      schemaVersion: DATA_DEFINITION_SCHEMA_VERSION,
      generatedAtUtc: isoNow(),
      timeRange: {
        preset: range.preset,
        label: range.label,
        startUtc: new Date(range.startMs).toISOString(),
        endUtc: new Date(range.endMs).toISOString(),
        durationMinutes: range.minutes,
        availabilityTier: range.tier
      },
      dataInterval: {
        preset: settings.dataIntervalPreset,
        label: interval.label,
        requestedPreset: settings.dataIntervalPreset,
        requestedLabel: interval.label,
        actualLabel: interval.bucketMs ? interval.label : "Native feed",
        bucketMs: interval.bucketMs,
        aggregationMode: settings.aggregationMode || "metricDefault",
        metricDefaults: METRIC_DEFAULT_AGGREGATION
      },
      aggregation: {
        mode: settings.aggregationMode || "metricDefault",
        metricDefaults: METRIC_DEFAULT_AGGREGATION
      },
      featureWindow: {
        preset: featureWindow.preset,
        requestedMinutes: featureWindow.requestedMinutes,
        recommendedMinutes: featureWindow.recommendedMinutes,
        effectiveMinutes: featureWindow.minutes,
        minutes: featureWindow.minutes,
        clamped: featureWindow.clamped,
        warning: featureWindow.warning
      },
      outlook: {
        horizonHours: Number(settings.outlookHorizonHours) || 0,
        label: outlookHorizonLabel(settings.outlookHorizonHours)
      },
      sourceMode: {
        mode: state.mode,
        sourceType: series?._sourceType || state.mode,
        sourceLabel: series?._sourceLabel || sourceLabel()
      },
      sourceCoverage,
      cacheArchive: {
        required: !["live", "custom"].includes(range.tier),
        status: ["live", "custom"].includes(range.tier)
          ? "live/session coverage may be sufficient"
          : "cache/historical archive enabled for complete long-range coverage",
        note: "This app does not fake full coverage. Missing/partial ranges remain visible in sourceCoverage."
      }
    };

    dataDefinition.coverageWarnings = coverageWarningsFromDataDefinition(dataDefinition);
    return dataDefinition;
  }

  function aggregateValues(values, mode) {
    const nums = values.filter(Number.isFinite);
    if (!nums.length) return null;
    if (mode === "count") return nums.length;
    if (mode === "min") return Math.min(...nums);
    if (mode === "max") return Math.max(...nums);
    if (mode === "peak") return nums.reduce((best, v) => Math.abs(v) > Math.abs(best) ? v : best, nums[0]);
    if (mode === "mean") return nums.reduce((a, b) => a + b, 0) / nums.length;
    if (mode === "median") {
      const sorted = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }
    return nums[nums.length - 1];
  }

  function bucketSeries(points, bucketMs, aggregationMode) {
    const normalized = (Array.isArray(points) ? points : []).map(coercePoint).filter(Boolean).sort((a, b) => a.x - b.x);
    if (!bucketMs) return normalized;
    const buckets = new Map();

    normalized.forEach(point => {
      const bucketStart = Math.floor(point.x / bucketMs) * bucketMs;
      if (!buckets.has(bucketStart)) buckets.set(bucketStart, []);
      buckets.get(bucketStart).push(point.v);
    });

    return [...buckets.entries()]
      .sort(([a], [b]) => a - b)
      .map(([bucketStart, values]) => ({
        x: bucketStart,
        t: new Date(bucketStart).toISOString(),
        v: aggregateValues(values, aggregationMode)
      }))
      .filter(point => point.v !== null);
  }

  function applyDataDefinitionToSeries(series, dataDefinition, settings = state.analysisSettings) {
    const startMs = Date.parse(dataDefinition.timeRange.startUtc);
    const endMs = Date.parse(dataDefinition.timeRange.endUtc);
    const bucketMs = dataDefinition.dataInterval.bucketMs;
    const selected = {
      _sourceType: series?._sourceType || state.mode,
      _sourceLabel: series?._sourceLabel || sourceLabel(),
      _kpSource: series?._kpSource || null,
      _dataQuality: series?._dataQuality || null,
      _feedQuality: series?._feedQuality || state.feedQuality || null,
      _shockContext: series?._shockContext || state.shockContext || null,
      _swpcAlerts: series?._swpcAlerts || state.swpcAlerts || [],
      _dataDefinition: dataDefinition
    };

    SERIES_FIELDS.forEach(field => {
      if (!Array.isArray(series?.[field])) return;
      const normalized = series[field].map(coercePoint).filter(Boolean);
      const filtered = normalized.filter(point => point.x >= startMs && point.x <= endMs);
      selected[field] = bucketSeries(filtered, bucketMs, resolveAggregation(field, settings));
    });

    return selected;
  }

  function buildCurrentAnalysisBundle(settings = state.analysisSettings) {
    const normalized = normalizeAnalysisSettings(settings);
    const rawSeries = currentSeries();
    const dataDefinition = buildDataDefinition(rawSeries, normalized);
    const selectedSeries = applyDataDefinitionToSeries(rawSeries, dataDefinition, normalized);
    return { rawSeries, selectedSeries, dataDefinition, settings: normalized };
  }

  function captureAnalysisBundle(settings = state.analysisSettings, options = {}) {
    const bundle = buildCurrentAnalysisBundle(settings);
    const shouldPersist = options.persist !== false;
    if (shouldPersist) {
      state.lastDataDefinition = bundle.dataDefinition;
      writeStore("shield.analysisSettings", bundle.settings);
      writeStore("shield.lastDataDefinition", bundle.dataDefinition);
    }
    return bundle;
  }

  function currentAnalysisSeries(settings = state.analysisSettings) {
    return buildCurrentAnalysisBundle(settings).selectedSeries;
  }

  function seriesDigest(points) {
    const normalized = (Array.isArray(points) ? points : [])
      .map(coercePoint)
      .filter(Boolean);
    if (!normalized.length) {
      return { count: 0, firstUtc: null, lastUtc: null, firstValue: null, lastValue: null, min: null, max: null };
    }
    const values = normalized.map(point => point.v).filter(Number.isFinite);
    const first = normalized[0];
    const last = normalized[normalized.length - 1];
    return {
      count: normalized.length,
      firstUtc: first?.t || (Number.isFinite(first?.x) ? new Date(first.x).toISOString() : null),
      lastUtc: last?.t || (Number.isFinite(last?.x) ? new Date(last.x).toISOString() : null),
      firstValue: Number.isFinite(first?.v) ? Number(first.v.toFixed(6)) : null,
      lastValue: Number.isFinite(last?.v) ? Number(last.v.toFixed(6)) : null,
      min: values.length ? Number(Math.min(...values).toFixed(6)) : null,
      max: values.length ? Number(Math.max(...values).toFixed(6)) : null
    };
  }

  function selectedSeriesDigest(series = {}) {
    return Object.fromEntries(
      SERIES_FIELDS
        .filter(field => Array.isArray(series?.[field]))
        .map(field => [field, seriesDigest(series[field])])
    );
  }

  function stableStringify(value) {
    const seen = new WeakSet();
    return JSON.stringify(value, (key, item) => {
      if (!item || typeof item !== "object") return item;
      if (seen.has(item)) return "[Circular]";
      seen.add(item);
      if (Array.isArray(item)) return item;
      return Object.keys(item)
        .sort()
        .reduce((ordered, itemKey) => {
          ordered[itemKey] = item[itemKey];
          return ordered;
        }, {});
    });
  }

  function hashString(value) {
    const text = String(value || "");
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return `fnv1a-${hash.toString(16).padStart(8, "0")}`;
  }

  function analysisEvidenceHash(bundle) {
    return hashString(stableStringify({
      settings: bundle?.settings || state.analysisSettings,
      sourceMode: bundle?.dataDefinition?.sourceMode || null,
      sourceCoverage: bundle?.dataDefinition?.sourceCoverage || null,
      selectedSeries: selectedSeriesDigest(bundle?.selectedSeries || {})
    }));
  }

  function updateAnalysisDirtyUi(message = "") {
    const dirty = Boolean(state.analysisDirty);
    document.body.classList.toggle("analysis-stale", dirty);
    const msg = message || (dirty
      ? "Inputs changed — update needed for the full Historical archive analysis run."
      : state.lastAnalysisRun
        ? `Historical archive analysis current · Run ${formatUtcTime(state.lastAnalysisRun.runAtUtc)}.`
        : "Settings ready. Run historical analysis to create the first unified run.");

    const status = $("#analysisDirtyMessage");
    if (status) {
      status.textContent = msg;
      status.dataset.state = dirty ? "stale" : state.lastAnalysisRun ? "current" : "ready";
    }

    const toolbar = $(".analysis-toolbar");
    if (toolbar) toolbar.dataset.analysisDirty = String(dirty);

    const resultPanel = $("#cloudMlForecasterPanel");
    if (resultPanel) resultPanel.dataset.analysisDirty = String(dirty);

    const cards = $("#cloudMlForecastCards");
    if (cards) {
      cards.dataset.stale = String(dirty);
      if (dirty) cards.setAttribute("aria-busy", "false");
    }
  }

  function recordAnalysisRun(bundle, models, context = null) {
    const record = {
      runId: context?.runId || makeRunId("analysis"),
      runAtUtc: context?.runAtUtc || isoNow(),
      settings: { ...(bundle?.settings || state.analysisSettings) },
      dataDefinition: bundle?.dataDefinition || context?.dataDefinition || null,
      sourceEvidenceHash: context?.sourceEvidenceHash || analysisEvidenceHash(bundle),
      analysisContextSchemaVersion: context?.schemaVersion || "analysisContext.v1",
      modelRunIds: models
        ? Object.fromEntries(Object.entries(models).map(([key, model]) => [key, model?.modelRunId || "not-run"]))
        : {}
    };
    state.lastAnalysisRun = record;
    state.lastDataDefinition = bundle?.dataDefinition || context?.dataDefinition || state.lastDataDefinition;
    if (context) {
      context.runId = record.runId;
      context.runAtUtc = record.runAtUtc;
      context.sourceEvidenceHash = record.sourceEvidenceHash;
      context.deterministicModels = models || context.deterministicModels || null;
      context.aiForecast = state.cloudMlForecast || context.aiForecast || null;
      context.uiState = { ...(context.uiState || {}), stale: false, loading: false, error: null };
      state.analysisContext = context;
      writeStore("shield.analysisContext", context);
    }
    state.analysisDirty = false;
    writeStore("shield.lastAnalysisRun", record);
    writeStore("shield.lastDataDefinition", state.lastDataDefinition);
    writeStore("shield.analysisDirty", false);
    updateAnalysisDirtyUi();
    return record;
  }

  function analysisRunStampHtml(dataDefinition = state.lastDataDefinition, settings = state.lastAnalysisRun?.settings || state.analysisSettings, runRecord = state.lastAnalysisRun) {
    const dd = dataDefinition || state.analysisContext?.dataDefinition || buildCurrentAnalysisBundle(settings).dataDefinition;
    const runTime = runRecord?.runAtUtc || state.analysisContext?.runAtUtc ? formatUtcTime(runRecord?.runAtUtc || state.analysisContext?.runAtUtc) : "not run yet";
    const runId = runRecord?.runId || state.analysisContext?.runId || "pending";
    const evidenceHash = runRecord?.sourceEvidenceHash || state.analysisContext?.sourceEvidenceHash || "pending";
    return `
        <div class="analysis-card run-stamp-card">
          <strong>Historical evidence &amp; outlook run stamp</strong>
          <small>Run ID: ${escapeHtml(runId)} · Range: ${escapeHtml(dd.timeRange.label)} · Interval: ${escapeHtml(dd.dataInterval.label)} · Method: ${escapeHtml(analysisModeLabel(settings.analysisMode))} · Updated: ${escapeHtml(runTime)}</small>
          <p>Aggregation: ${escapeHtml(dd.aggregation.mode)} · Feature window: ${escapeHtml(String(dd.featureWindow.effectiveMinutes))} min · Outlook: ${escapeHtml(dd.outlook.label)} · Evidence hash: ${escapeHtml(evidenceHash)}</p>
        </div>`;
  }

  function feedQualityLabelClass(status) {
    if (status === "fresh") return "good";
    if (status === "delayed" || status === "partial") return "warn";
    if (status === "stale" || status === "missing") return "danger";
    return "info";
  }

  function overallCriticalFeedQuality(feedQuality) {
    const critical = ["kp", "mag", "wind"].map(key => feedQuality?.[key] || { status: "missing", label: "Missing" });
    const present = critical.filter(q => q.status !== "missing");
    const latestDates = critical.map(q => parseTime(q.latest)).filter(Boolean);
    const latest = latestDates.length ? new Date(Math.max(...latestDates.map(d => d.getTime()))).toISOString() : null;

    if (!present.length) {
      return {
        status: "missing",
        label: "Missing",
        latencyMin: null,
        latest,
        message: "Critical live feeds are missing; the app is in demo/manual fallback."
      };
    }

    if (present.length < critical.length) {
      return {
        status: "partial",
        label: "Partial",
        latencyMin: latest ? (Date.now() - Date.parse(latest)) / 60000 : null,
        latest,
        message: "At least one critical live feed is missing; confidence is reduced."
      };
    }

    if (critical.some(q => q.status === "stale")) {
      const stale = critical.find(q => q.status === "stale");
      return { ...stale, status: "stale", label: "Stale", message: "One or more critical live feeds are stale." };
    }

    if (critical.some(q => q.status === "delayed")) {
      const delayed = critical.find(q => q.status === "delayed");
      return { ...delayed, status: "delayed", label: "Delayed", message: "One or more critical live feeds are delayed." };
    }

    return {
      status: "fresh",
      label: "Fresh",
      latencyMin: latest ? (Date.now() - Date.parse(latest)) / 60000 : 0,
      latest,
      message: "Critical estimated Kp, magnetic-field, and solar-wind feeds are fresh."
    };
  }

  function renderLimitCue(context = "short") {
    if (context === "full") {
      return `${EDU_SCOPE_NOTE}\n\nHard limits:\n- ${HARD_LIMITS.join("\n- ")}`;
    }
    return "Educational, not official. Verify official sources for real decisions.";
  }

  function needsContextLimit(features = {}, mission = state.mission) {
    const text = `${mission?.missionName || ""} ${mission?.orbitClass || ""} ${mission?.subsystemFocus || ""}`.toLowerCase();
    const dq = features.dataQuality || {};
    return /human|eva|lunar|mars|interplanetary|radiation|safety/.test(text) || ["missing", "stale", "partial"].includes(dq.status);
  }

  function setLiveLoading(isLoading) {
    state.loading.live = Boolean(isLoading);
    document.body.classList.toggle("is-refreshing", Boolean(isLoading));
    const cooldownActive = !isLoading && state.refresh.nextAllowedAt && Date.now() < state.refresh.nextAllowedAt;
    const waitSec = cooldownActive ? Math.ceil((state.refresh.nextAllowedAt - Date.now()) / 1000) : 0;
    const label = isLoading ? "Fetching…" : cooldownActive ? `Refresh in ${waitSec}s` : "Refresh source only";
    clearTimeout(setLiveLoading._cooldownTimer);
    if (cooldownActive) setLiveLoading._cooldownTimer = setTimeout(() => setLiveLoading(false), Math.min(waitSec, 60) * 1000 + 50);
    $$("#refreshLiveBtn, [data-action='refresh']").forEach(btn => {
      btn.disabled = Boolean(isLoading || cooldownActive);
      btn.textContent = label;
    });
    const forceBtn = $("#advancedForceRefreshBtn");
    if (forceBtn) {
      forceBtn.disabled = Boolean(isLoading);
      forceBtn.textContent = isLoading ? "Refreshing…" : "Force refresh historical archive";
    }
    const line = $("#liveStatusLine");
    if (line) {
      if (isLoading) {
        line.textContent = state.loading.stage === "parsing" ? "Parsing NOAA/SWPC responses…" : "Trying NOAA/SWPC public feeds…";
      } else if (cooldownActive) {
        line.textContent = `Refresh cooldown active. Next normal refresh in ${waitSec}s.`;
      } else if (state.current?.features?.dataQuality) {
        const dq = state.current.features.dataQuality;
        line.textContent = `${dq.label || "Data"} · ${dq.message || "Ready."}`;
      } else {
        line.textContent = "Ready to update historical evidence & outlook.";
      }
    }
  }

  function setExportLoading(isLoading) {
    state.loading.export = Boolean(isLoading);
    $$("#quickBriefBtn, #exportBriefMarkdownBtn, #exportBriefHtmlBtn, #exportJsonBtn, #exportCsvBtn").forEach(btn => {
      btn.disabled = Boolean(isLoading);
    });
  }
  function manualDataQuality() {
    return {
      status: "manual",
      label: "Demo/manual simulation",
      shortLabel: "Simulation",
      latencyMin: 0,
      latest: state.manual.timestamp || isoNow(),
      message: "Editable demo/manual input. This is simulated training input, not historical archive."
    };
  }
  function replayDataQuality(frame) {
    return {
      status: frame?.gap ? "partial" : "replay",
      label: frame?.gap ? "Replay gap frame" : "Replay frame",
      shortLabel: frame?.gap ? "Replay gap" : "Replay",
      latencyMin: 0,
      latest: frame?.t || isoNow(),
      message: frame?.gap ? "Replay scenario frame inside a synthetic data gap; training confidence is reduced." : "Replay scenario frame. Values are training inputs, not forecasts."
    };
  }

  function manualBaseFeatures() {
    const timestamp = state.manual.timestamp || isoNow();
    return {
      ...state.manual,
      timestamp,
      mode: "manual",
      xrayClass: xrayClass(state.manual.xrayFlux),
      dataQuality: manualDataQuality(),
      feedQuality: state.feedQuality,
      officialSwpcScale: gScaleFromKp(state.manual.kp),
      radioBlackoutContext: rScaleFromXrayFlux(state.manual.xrayFlux),
      modelVersion: MODEL_VERSION
    };
  }


  function xrayClass(flux) {
    const f = safeNumber(flux);
    if (f === null || f <= 0) return "Unknown";
    if (f >= 1e-4) return `X${(f / 1e-4).toFixed(1)}`;
    if (f >= 1e-5) return `M${(f / 1e-5).toFixed(1)}`;
    if (f >= 1e-6) return `C${(f / 1e-6).toFixed(1)}`;
    if (f >= 1e-7) return `B${(f / 1e-7).toFixed(1)}`;
    return `A${(f / 1e-8).toFixed(1)}`;
  }

  async function fetchJsonWithTimeout(url, timeoutMs = 10000) {
    const requestedAt = isoNow();
    if (window.shieldAPI?.fetchJson) {
      try {
        const data = await window.shieldAPI.fetchJson(url, timeoutMs);
        return { ok: true, data, url, fetchedAt: isoNow(), requestedAt, httpStatus: 200 };
      } catch (error) {
        return { ok: false, data: null, url, fetchedAt: isoNow(), requestedAt, httpStatus: null, error: String(error?.message || error) };
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { cache: "no-store", signal: controller.signal });
      const text = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return { ok: true, data: JSON.parse(text), url, fetchedAt: isoNow(), requestedAt, httpStatus: response.status };
    } catch (error) {
      return {
        ok: false,
        data: null,
        url,
        fetchedAt: isoNow(),
        requestedAt,
        httpStatus: null,
        error: error?.name === "AbortError" ? "timeout" : String(error?.message || error)
      };
    } finally {
      clearTimeout(timer);
    }
  }

  function fetchJson(url) {
    return fetchJsonWithTimeout(url).then(result => {
      if (!result.ok) throw new Error(result.error || "Fetch failed");
      return result.data;
    });
  }

  function rawRowCount(raw) {
    if (Array.isArray(raw)) return Math.max(0, Array.isArray(raw[0]) ? raw.length - 1 : raw.length);
    if (raw && Array.isArray(raw.data)) return raw.data.length;
    return raw && typeof raw === "object" ? Object.keys(raw).length : 0;
  }

  function normalizeRows(raw) {
    let rows = raw;
    if (raw && !Array.isArray(raw) && Array.isArray(raw.data)) rows = raw.data;
    if (!Array.isArray(rows)) return [];
    if (Array.isArray(rows[0])) {
      const headers = rows[0].map(h => String(h).trim());
      return rows.slice(1).map(row => {
        const obj = {};
        headers.forEach((h, i) => { obj[h] = row[i]; });
        return obj;
      });
    }
    return rows.filter(item => item && typeof item === "object");
  }

  function pick(obj, keys) {
    for (const key of keys) {
      if (obj && Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
    }
    const lower = {};
    Object.keys(obj || {}).forEach(k => { lower[k.toLowerCase()] = obj[k]; });
    for (const key of keys) {
      const found = lower[String(key).toLowerCase()];
      if (found !== undefined) return found;
    }
    return undefined;
  }

  function rowTime(row) {
    return parseTime(pick(row, ["time_tag", "time", "timestamp", "time_tag_UTC", "datetime", "date"]));
  }

  function numericPoint(row, valueKeys) {
    const t = rowTime(row);
    const v = safeNumber(pick(row, valueKeys));
    if (!t || v === null) return null;
    return { x: t.getTime(), t: t.toISOString(), v };
  }

  function parseKp(raw) {
    return normalizeRows(raw)
      .map(row => numericPoint(row, ["kp_index", "estimated_kp", "kp", "Kp", "k_index", "planetary_k_index"]))
      .filter(Boolean)
      .sort((a, b) => a.x - b.x);
  }

  function parseMag(raw) {
    const rows = normalizeRows(raw);
    const bz = [];
    const bt = [];
    rows.forEach(row => {
      const pBz = numericPoint(row, ["bz_gsm", "bz", "bz_gse", "Bz"]);
      const pBt = numericPoint(row, ["bt", "bt_total", "Bt", "b_total"]);
      if (pBz) bz.push(pBz);
      if (pBt) bt.push(pBt);
    });
    bz.sort((a, b) => a.x - b.x);
    bt.sort((a, b) => a.x - b.x);
    return { bz, bt };
  }

  function parseWind(raw) {
    const rows = normalizeRows(raw);
    const speed = [];
    const density = [];
    rows.forEach(row => {
      const pSpeed = numericPoint(row, ["speed", "proton_speed", "bulk_speed", "vp", "V"]);
      const pDensity = numericPoint(row, ["density", "proton_density", "n", "np"]);
      if (pSpeed) speed.push(pSpeed);
      if (pDensity) density.push(pDensity);
    });
    speed.sort((a, b) => a.x - b.x);
    density.sort((a, b) => a.x - b.x);
    return { speed, density };
  }

  function parseXray(raw) {
    return normalizeRows(raw)
      .filter(row => {
        const energy = String(pick(row, ["energy", "channel", "wavelength"]) || "").toLowerCase();
        return !energy || energy.includes("0.1-0.8") || energy.includes("long") || energy.includes("xrsa") || energy.includes("xrays");
      })
      .map(row => numericPoint(row, ["flux", "observed_flux", "xray_flux"]))
      .filter(Boolean)
      .sort((a, b) => a.x - b.x);
  }

  function parseAlerts(raw) {
    return normalizeRows(raw).map(row => {
      const issued = rowTime(row) || parseTime(pick(row, ["issue_datetime", "issue_time", "message_issue_time", "begin_time", "valid_time"]));
      const title = pick(row, ["product_id", "product", "message_id", "title", "alert", "summary"]) || "SWPC product";
      const body = pick(row, ["message", "body", "description", "text", "summary"]) || "";
      return {
        time: issued ? issued.toISOString() : null,
        title: String(title || "SWPC product"),
        message: String(body || ""),
        raw: row
      };
    }).filter(item => item.time || item.message || item.title)
      .sort((a, b) => (Date.parse(a.time || 0) || 0) - (Date.parse(b.time || 0) || 0));
  }

  function deriveRecentShockContext(alerts, hours = 72) {
    const cutoff = Date.now() - hours * 3600000;
    const relevant = (alerts || []).filter(item => {
      const t = Date.parse(item.time || "");
      if (!Number.isFinite(t) || t < cutoff) return false;
      const text = `${item.title} ${item.message}`.toLowerCase();
      return /shock|sudden impulse|sudden commencement|cme|coronal mass ejection|ips|interplanetary shock/.test(text);
    });
    const latest = relevant[relevant.length - 1];
    return latest ? {
      active: true,
      source: "SWPC alerts/watches/warnings",
      time: latest.time,
      title: latest.title,
      snippet: `${latest.title}${latest.message ? ` — ${latest.message}` : ""}`.slice(0, 220)
    } : { active: false, source: "SWPC alerts/watches/warnings", time: null, title: "", snippet: "No recent shock/CME-arrival context found in the parsed SWPC alerts feed." };
  }

  function latest(points) {
    return points && points.length ? points[points.length - 1] : null;
  }

  function latestValue(points) {
    return latest(points)?.v ?? null;
  }

  function pointsWithin(points, endX, minutes) {
    const span = minutes * 60000;
    return (points || []).filter(p => p.x >= endX - span && p.x <= endX);
  }

  function minValue(points) {
    const vals = (points || []).map(p => p.v).filter(Number.isFinite);
    return vals.length ? Math.min(...vals) : null;
  }

  function maxValue(points) {
    const vals = (points || []).map(p => p.v).filter(Number.isFinite);
    return vals.length ? Math.max(...vals) : null;
  }

  function southwardDuration(points, threshold = -5, maxGapMin = 8, detailed = false) {
    if (!points || !points.length) return detailed ? { minutes: 0, gapCount: 0, confidence: "None" } : 0;
    const sorted = [...points].sort((a, b) => a.x - b.x);
    let duration = 0;
    let last = null;
    let gapCount = 0;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i];
      if (!Number.isFinite(p.v) || p.v > threshold) break;
      if (last) {
        const gap = Math.abs(last.x - p.x) / 60000;
        if (gap > maxGapMin) {
          gapCount += 1;
          break;
        }
        duration += gap;
      } else if (sorted[i - 1]) {
        const gap = Math.abs(p.x - sorted[i - 1].x) / 60000 || 1;
        duration += Math.min(maxGapMin, gap);
      }
      last = p;
    }
    const minutes = Math.round(duration);
    if (!detailed) return minutes;
    return {
      minutes,
      gapCount,
      confidence: gapCount ? "Reduced by data gap" : "Cadence continuous"
    };
  }
  async function refreshLive(options = {}) {
    state.mode = "historical";
    writeStore("shield.mode", "historical");
    if (!options.silent) showToast("Live/current fetches are disabled in this historical-only build.");
    return { ok: false, status: "live-disabled", historicalOnly: true, currentDataExcluded: true };
  }

  function applyConfiguredFeatureWindow(features, series) {
    const base = { ...(features || {}) };
    const anchor = parseTime(base.timestamp || base.dataQuality?.latest)
      || latestDateFromMany(series?.kp, series?.bz, series?.bt, series?.speed, series?.density, series?.xray)
      || new Date();
    const range = resolveTimeRange(state.analysisSettings, anchor.getTime());
    const featureWindow = featureWindowDetailsForRange(range, state.analysisSettings);
    const recentBz = pointsWithin(series?.bz || [], anchor.getTime(), featureWindow.minutes);
    const recentBt = pointsWithin(series?.bt || [], anchor.getTime(), featureWindow.minutes);

    if (recentBz.length) {
      const continuity = southwardDuration(recentBz, -5, 8, true);
      base.bzMin = minValue(recentBz);
      base.bzDuration = continuity.minutes;
      base.bzGapCount = continuity.gapCount;
    }
    if (recentBt.length) {
      base.btMax = maxValue(recentBt);
    }

    base.featureWindowMinutes = featureWindow.minutes;
    base.featureWindowPreset = featureWindow.preset;
    base.featureWindowClamped = featureWindow.clamped;
    return base;
  }

  function currentFeatures() {
    if (state.analysisContext?.features && !state.analysisDirty) {
      return state.analysisContext.features;
    }
    const bundle = buildCurrentAnalysisBundle(state.analysisSettings);
    return selectedRangeFeatures(bundle);
  }

  function classifyGeomagnetic(features) {
    let score = 0;
    const evidence = [];
    const rules = new Set();
    const missing = [];

    const get = key => {
      const value = features[key];
      if (value === null || value === undefined || value === "") missing.push(key);
      return value;
    };

    const add = (points, rule, message) => {
      score += points;
      rules.add(rule);
      evidence.push({ rule, message, points });
    };

    const kp = safeNumber(get("kp"));
    const bz = safeNumber(get("bzMin"));
    const dur = safeNumber(get("bzDuration"));
    const speed = safeNumber(get("speed"));
    const density = safeNumber(get("density"));
    const bt = safeNumber(get("btMax"));
    const shock = Boolean(features.recentShock);

    if (kp !== null) {
      if (kp >= 7) add(4, "R-KP-007", `Latest Kp ${kp.toFixed(1)} ≥ 7.`);
      else if (kp >= 6) add(3, "R-KP-006", `Latest Kp ${kp.toFixed(1)} ≥ 6.`);
      else if (kp >= 5) add(2, "R-KP-005", `Latest Kp ${kp.toFixed(1)} ≥ 5.`);
      else if (kp >= 4) add(1, "R-KP-004", `Latest Kp ${kp.toFixed(1)} ≥ 4.`);
      else evidence.push({ rule: "Kp evidence", message: `Latest Kp ${kp.toFixed(1)} is below watch threshold 4.`, points: 0 });
    }

    if (bz !== null) {
      if (bz <= -10) add(2, "R-BZ-010", `Bz minimum ${bz.toFixed(1)} nT ≤ -10 nT.`);
      else if (bz <= -5) add(1, "R-BZ-005", `Bz minimum ${bz.toFixed(1)} nT ≤ -5 nT.`);
      else evidence.push({ rule: "Bz evidence", message: `Bz minimum ${bz.toFixed(1)} nT is not strongly southward.`, points: 0 });
    }

    if (dur !== null) {
      if (dur >= 60) add(2, "R-BZDUR-060", `Southward Bz persisted about ${dur.toFixed(0)} min ≥ 60 min.`);
      else if (dur >= 30) add(1, "R-BZDUR-030", `Southward Bz persisted about ${dur.toFixed(0)} min ≥ 30 min.`);
      else evidence.push({ rule: "Bz duration", message: `Southward interval about ${dur.toFixed(0)} min.`, points: 0 });
    }

    if (speed !== null) {
      if (speed >= 700) add(2, "R-V-700", `Solar-wind speed ${speed.toFixed(0)} km/s ≥ 700 km/s.`);
      else if (speed >= 500) add(1, "R-V-500", `Solar-wind speed ${speed.toFixed(0)} km/s ≥ 500 km/s.`);
      else evidence.push({ rule: "Speed evidence", message: `${speed.toFixed(0)} km/s below 500 km/s watch threshold.`, points: 0 });
    }

    if (density !== null) {
      if (density >= 15) add(1, "R-DENS-015", `Plasma density ${density.toFixed(1)} cm⁻³ ≥ 15 cm⁻³.`);
      else evidence.push({ rule: "Density evidence", message: `${density.toFixed(1)} cm⁻³ below compression threshold.`, points: 0 });
    }

    let pressureProxy = null;
    if (density !== null && speed !== null) {
      pressureProxy = density * Math.pow(speed / 400, 2);
      if (pressureProxy >= 18) add(1, "R-PDYN-018", `Normalized pressure proxy ${pressureProxy.toFixed(1)} ≥ 18.`);
      else evidence.push({ rule: "Pressure proxy", message: `Normalized pressure proxy ${pressureProxy.toFixed(1)}.`, points: 0 });
    }

    if (bt !== null) {
      if (bt >= 20) add(2, "R-BT-020", `Bt maximum ${bt.toFixed(1)} nT ≥ 20 nT.`);
      else if (bt >= 12) add(1, "R-BT-012", `Bt maximum ${bt.toFixed(1)} nT ≥ 12 nT.`);
      else evidence.push({ rule: "Bt evidence", message: `Bt maximum ${bt.toFixed(1)} nT below 12 nT context threshold.`, points: 0 });
    }

    if (shock) {
      const context = features.shockContext || {};
      if (features.mode === "live" && !context.active) {
        evidence.push({ rule: "Shock context", message: "No official/public recent shock source supports live shock scoring.", points: 0 });
      } else {
        const source = features.mode === "live" ? ` Source: ${context.source || "official/public alert source"}${context.time ? ` at ${formatUtcTime(context.time)}` : ""}.` : " Simulated/replay context flag.";
        add(2, "R-SHOCK-001", `Recent shock / CME-arrival context flag is present.${source}`);
      }
    } else {
      evidence.push({ rule: "Shock context", message: "No recent shock context flag in current feature state.", points: 0 });
    }

    const dq = features.dataQuality || {};
    if (["missing", "stale", "delayed", "partial"].includes(dq.status)) {
      rules.add("R-DATA-001");
      evidence.push({ rule: "R-DATA-001", message: `Data quality is ${dq.status}; confidence is reduced.`, points: 0 });
    }
    if (missing.length) {
      rules.add("R-DATA-001");
      evidence.push({ rule: "R-DATA-001", message: `Missing features: ${[...new Set(missing)].join(", ")}.`, points: 0 });
    }

    const riskLabel = score >= 7 ? "STORM" : score >= 4 ? "ELEVATED" : score >= 2 ? "WATCH" : "CALM";
    const probabilityKp5 = clamp(1 / (1 + Math.exp(-(score - 3.7) / 1.35)), 0.01, 0.99);

    let confidence = "Medium";
    if (dq.status === "fresh") confidence = "Medium-High";
    if (dq.status === "manual") confidence = "Demo/manual";
    if (dq.status === "replay") confidence = "Replay / Educational";
    if (dq.status === "delayed" || dq.status === "partial") confidence = "Medium-Low";
    if (missing.length) confidence = "Low-Medium";
    if (["missing", "stale"].includes(dq.status)) confidence = "Low";

    return {
      riskLabel,
      displayLabel: modelLabelText(riskLabel),
      riskScore: Number(score.toFixed(1)),
      scoreIndex: Number(score.toFixed(1)),
      probabilityKp5,
      confidence,
      evidence,
      rules: [...rules].sort(),
      pressureProxy,
      missingFeatures: [...new Set(missing)]
    };
  }

  function buildHazardState(features, risk) {
    const xray = xrayClass(features.xrayFlux);
    const rScale = rScaleFromXrayFlux(features.xrayFlux);
    const flareLevel = xray === "Unknown"
      ? "Unknown X-ray context"
      : /^[MX]/.test(xray)
        ? `${xray} flare-class context · ${rScale.label}`
        : /^[C]/.test(xray)
          ? `${xray} moderate X-ray activity · ${rScale.label}`
          : `${xray} low X-ray activity · ${rScale.label}`;

    return {
      geomagnetic: {
        coverage: "modeled",
        level: risk.riskLabel,
        confidence: risk.confidence,
        evidence: risk.evidence.map(item => `${item.rule}: ${item.message}`)
      },
      flareRadio: {
        coverage: "archiveed",
        level: flareLevel,
        confidence: "Low-Medium",
        evidence: ["GOES X-ray flux is archiveed when available.", "No regional radio-propagation model is implemented."]
      },
      radiation: {
        coverage: "not assessed",
        level: "Not assessed",
        confidence: "None",
        evidence: ["No SEP proton flux, dose, shielding, electronics upset, or human safety model is implemented."]
      },
      drag: {
        coverage: "proxy only",
        level: "Geomagnetic proxy for LEO drag relevance",
        confidence: "Low-Medium",
        evidence: ["No atmosphere model or orbit propagator is implemented."]
      },
      humanSafety: {
        coverage: "not assessed",
        level: "Not assessed",
        confidence: "None",
        evidence: ["Human safety and EVA radiation are outside scope."]
      }
    };
  }
  function missionType(mission = state.mission) {
    if (mission?.missionType) return mission.missionType;
    const preset = Object.values(MISSION_PRESETS).find(p => p.missionName === mission?.missionName);
    if (preset?.missionType) return preset.missionType;
    return missionTypeFromOrbit(mission?.orbitClass, mission?.missionName);
  }
  function coverageCheck(mission, hazardState) {
    const type = missionType(mission);
    const relevance = HAZARD_RELEVANCE[type] || HAZARD_RELEVANCE["Unknown Mission"];
    const rows = [];
    const supported = [];
    const partial = [];
    const unsupportedCritical = [];

    const labels = {
      geomagnetic: "Geomagnetic impact proxy",
      drag: "LEO drag relevance",
      flareRadio: "Flare / radio awareness",
      radiation: "SEP radiation / particles",
      humanSafety: "Human safety / EVA"
    };

    Object.keys(labels).forEach(key => {
      const rel = relevance[key] ?? 0;
      const stateForHazard = hazardState[key] || { coverage: "not available", confidence: "None" };
      let status = "Low relevance";
      if (rel >= 0.5 && stateForHazard.coverage === "modeled") {
        status = "Supported";
        supported.push(labels[key]);
      } else if (rel >= 0.5 && ["archiveed", "proxy only"].includes(stateForHazard.coverage)) {
        status = "Partial / context";
        partial.push(labels[key]);
      } else if (rel >= 0.5 && ["not assessed", "not available"].includes(stateForHazard.coverage)) {
        if (rel >= 0.75) {
          status = "Unsupported critical";
          unsupportedCritical.push(labels[key]);
        } else {
          status = "Partial / out of scope";
          partial.push(labels[key]);
        }
      }

      rows.push({
        hazard: labels[key],
        relevance: rel,
        coverage: stateForHazard.coverage,
        confidence: stateForHazard.confidence,
        status
      });
    });

    return {
      supportedHazards: supported,
      partialHazards: partial,
      unsupportedCriticalHazards: unsupportedCritical,
      table: rows,
      confidence: unsupportedCritical.length ? "Low" : supported.length ? "Medium" : "Medium-Low",
      conclusion: unsupportedCritical.length
        ? "Assessment incomplete for mission-critical hazards."
        : supported.length
          ? "Mission impact summary available."
          : "Limited mission-impact summary available."
    };
  }


  function buildImpacts(mission, risk, coverage) {
    const rows = [];
    const type = missionType(mission);
    const orbit = String(mission.orbitClass || "").toUpperCase();
    const altitude = safeNumber(mission.altitudeKm);
    const critical = String(mission.criticalOps || "").toLowerCase();
    const focus = String(mission.subsystemFocus || "All subsystems").toLowerCase();

    const focusMatches = subsystem => {
      const sub = subsystem.toLowerCase();
      if (focus === "all subsystems") return true;
      if (focus.includes("communications")) return sub.includes("communications");
      if (focus.includes("navigation")) return sub.includes("navigation") || sub.includes("gnss");
      if (focus.includes("orbit")) return sub.includes("orbit") || sub.includes("drag");
      if (focus.includes("adcs")) return sub.includes("adcs") || sub.includes("gnc");
      if (focus.includes("payload")) return sub.includes("payload");
      if (focus.includes("radiation")) return sub.includes("radiation") || sub.includes("human");
      return true;
    };

    const add = (subsystem, hazard, severity, confidence, interpretation, scopeNote) => {
      if (!focusMatches(subsystem)) return;
      rows.push({ subsystem, hazard, severity, confidence, interpretation, scopeNote });
    };

    const leo = orbit.includes("LEO") || type.includes("LEO") || type.includes("Polar");
    if (leo) {
      const bump = altitude !== null && altitude <= 600 && ["ELEVATED", "STORM"].includes(risk.riskLabel) ? 1 : 0;
      add(
        "Orbit / drag",
        "Geomagnetic drag proxy",
        severityFromRisk(risk.riskLabel, bump),
        "Low-Medium",
        "Discuss orbit-determination cadence and compare with official density/orbit tools for real operations.",
        "Proxy only: no orbit propagation."
      );
    } else {
      add(
        "Orbit / drag",
        "Geomagnetic drag proxy",
        orbit.includes("LUNAR") || orbit.includes("INTERPLANETARY") || orbit.includes("GROUND") ? "Not applicable" : "Low",
        "Low",
        "No LEO drag interpretation is made for this orbit regime.",
        "Drag proxy only and mostly LEO-relevant."
      );
    }

    add(
      "Communications",
      "Geomagnetic / flare-radio awareness",
      severityFromRisk(risk.riskLabel, /uplink|downlink|pass|relay|voice|data/.test(critical) ? 1 : 0),
      "Low-Medium",
      `Review contact-plan assumptions for ${mission.communications || "unknown bands"}; use official radio/ionosphere products for real decisions.`,
      "Awareness only: no link budget or regional propagation model."
    );

    add(
      "Navigation / GNSS",
      "Ionospheric disturbance awareness",
      severityFromRisk(risk.riskLabel, /gnss|navigation|maneuver/.test(critical) ? 1 : 0),
      "Low-Medium",
      "Flag GNSS-reliant activities for discussion; official ionosphere/GNSS products are required for real procedures.",
      "No GNSS error model."
    );

    add(
      "ADCS / GNC",
      "Geomagnetic disturbance context",
      severityFromRisk(risk.riskLabel, ["ELEVATED", "STORM"].includes(risk.riskLabel) ? 0 : 0),
      "Medium",
      "Tag attitude-control discussions with current risk label and fired rules.",
      "Hardware-specific anomaly probability not modeled."
    );

    add(
      "Payload schedule",
      "Mission-context exposure",
      severityFromRisk(risk.riskLabel),
      coverage.confidence,
      "Use the current state to frame training tradeoffs around observations, maneuvers, and downlinks.",
      "Educational mission-impact translation only."
    );

    const radRel = (HAZARD_RELEVANCE[type] || {}).radiation ?? 0.5;
    add(
      "Radiation / particles",
      "SEP radiation storm",
      radRel >= 0.75 ? "Unsupported critical" : "Not assessed",
      "None",
      "Do not infer radiation safety, dose, shielding, or electronics upset risk from this app.",
      "Not assessed."
    );

    if (type === "Human EVA Scenario" || orbit.includes("HUMAN")) {
      add(
        "Human safety",
        "EVA / crew radiation",
        "Unsupported critical",
        "None",
        "Use official human-spaceflight safety authorities only.",
        "Not assessed; training gate blocks complete assessment."
      );
    }

    return rows.length ? rows : [{
      subsystem: "Selected focus",
      hazard: "No row matched",
      severity: "Not applicable",
      confidence: "None",
      interpretation: "Choose All subsystems or another focus to view the matrix.",
      scopeNote: "Filter only."
    }];
  }
  function recommendedActions(mission, risk, coverage, features) {
    const actions = [
      "Verify official NOAA SWPC products and mission-authorized procedures before any real decision."
    ];

    const dq = features.dataQuality || {};
    if (["missing", "stale"].includes(dq.status)) actions.push("Resolve missing or stale live data before treating this snapshot as evidence.");
    if (dq.status === "partial") actions.push("A critical feed is missing; use the per-feed details before sharing a brief.");
    if (dq.status === "delayed") actions.push("Treat delayed data as reduced confidence and check for a fresher official source.");
    if (risk.riskLabel === "CALM") actions.push("Maintain normal educational archiveing and keep threshold rules ready.");
    if (risk.riskLabel === "WATCH") actions.push("Increase trend archiveing for Kp, Bz, solar-wind speed, and shock context.");
    if (risk.riskLabel === "ELEVATED") {
      actions.push("Document fired rules in History and compare the current window with a lower-risk replay frame.");
      actions.push("Create a brief if this is part of a training handoff.");
    }
    if (risk.riskLabel === "STORM") {
      actions.push("Escalate the discussion to official sources and authorized mission personnel.");
      actions.push("Pause high-consequence simulated steps and explain which threshold rules fired.");
    }

    const type = missionType(mission);
    if (/LEO|Polar/i.test(type)) actions.push("LEO/polar note: drag is a proxy only; compare with official density/orbit tools for real orbit decisions.");
    if (/MEO/i.test(type)) actions.push("MEO note: do not apply LEO drag assumptions; focus on navigation, communications, and out-of-scope particle/radiation context.");
    if (/GEO/i.test(type)) actions.push("GEO note: radiation and charging may be important but are not modeled here.");
    if (/Lunar|Mars|EVA/i.test(type)) actions.push("Exploration/human note: SEP radiation and human safety are unsupported critical hazards in this app.");
    if (/Unknown/i.test(type)) actions.push("Unknown mission note: confirm orbit and mission class before interpreting impact relevance.");
    if (coverage.unsupportedCriticalHazards.length) actions.push(`Scope block: unsupported critical hazards — ${coverage.unsupportedCriticalHazards.join(", ")} — require other tools and official sources.`);

    return actions;
  }
  function trainingGate(risk, coverage, mission, features) {
    let status = "GREEN — educational watch";
    const reasons = [];
    const ruleIds = new Set();
    const dq = features.dataQuality || {};

    if (["missing", "stale"].includes(dq.status)) {
      status = "BLUE-LOCK — incomplete data; verify official sources";
      reasons.push("Live data are missing or stale.");
      ruleIds.add("R-DATA-001");
    } else if (dq.status === "partial") {
      status = "AMBER — partial live data; confidence reduced";
      reasons.push("At least one critical live feed is missing.");
      ruleIds.add("R-DATA-001");
    } else if (dq.status === "delayed") {
      status = "AMBER — delayed data; confidence reduced";
      reasons.push("Live data are delayed.");
      ruleIds.add("R-DATA-001");
    }

    if (coverage.unsupportedCriticalHazards.length) {
      status = "BLUE-LOCK — scope blocked for critical hazards";
      reasons.push(`Mission-critical hazards are outside scope: ${coverage.unsupportedCriticalHazards.join(", ")}.`);
      ruleIds.add("R-SCOPE-001");
    }

    if (!status.includes("BLUE-LOCK")) {
      if (risk.riskLabel === "STORM") {
        status = "AMBER — storm-level training awareness";
        reasons.push("The rule engine indicates STORM-level geomagnetic awareness.");
        risk.rules.forEach(r => ruleIds.add(r));
      } else if (risk.riskLabel === "ELEVATED") {
        status = "AMBER — elevated training awareness";
        reasons.push("The rule engine indicates ELEVATED geomagnetic awareness.");
        risk.rules.forEach(r => ruleIds.add(r));
      } else if (risk.riskLabel === "WATCH") {
        status = "AMBER — educational watch conditions";
        reasons.push("The rule engine indicates Educational Watch conditions.");
        risk.rules.forEach(r => ruleIds.add(r));
      } else {
        reasons.push("The rule engine indicates CALM geomagnetic conditions within this educational model.");
      }
    }

    if (mission.criticalOps && !/unknown|none/i.test(mission.criticalOps)) {
      const outlookWindow = outlookHorizonLabel(state.analysisSettings.outlookHorizonHours, { fallback: "the selected outlook window" });
      reasons.push(`Mission profile lists critical operations during ${outlookWindow}: ${mission.criticalOps}.`);
    }

    return {
      status,
      reasons,
      ruleIds: [...ruleIds].sort(),
      note: "Educational training gate only — not operational GO/NO-GO authority."
    };
  }
  function recompute(opts = {}) {
    const { context } = buildAnalysisContext(state.analysisSettings, {
      runId: state.analysisContext?.runId || makeRunId("analysis-preview"),
      runAtUtc: state.analysisContext?.runAtUtc || isoNow(),
      deterministicModels: state.lastDeterministicModels,
      aiForecast: state.analysisDirty ? null : state.cloudMlForecast
    });
    context.uiState.stale = Boolean(state.analysisDirty);
    applyAnalysisContext(context, { persist: false });

    if (opts.audit) {
      addAudit("STATE", "Historical evidence context recomputed from the selected window.", {
        runId: context.runId,
        riskLabel: context.risk.riskLabel,
        riskScore: context.risk.riskScore,
        mode: sourceLabel(),
        stale: context.uiState.stale
      }, { silent: true });
    }

    writeStore("shield.manual", state.manual);
    writeStore("shield.mission", state.mission);
    writeStore("shield.alertRules", state.alertRules);
    writeStore("shield.mode", state.mode);
    writeStore("shield.page", state.page);

    renderAll();
  }

  function renderAll() {
    renderShell();
    renderAnalysisToolbar();
    renderDashboard();
    renderFusion();
    renderTwin();
    renderLedger();
    renderReplay();
    renderScribe(false);
    renderCloudMlForecast(state.cloudMlForecast, { preserveEmpty: true });
    initializeGlossaryHelp();
    requestAnimationFrame(measureStickyOffsets);
    updateCharts();
  }
  function renderShell() {
    state.page = canonicalPage(state.page);
    const meta = PAGE_META[state.page] || PAGE_META.dashboard;
    $("#pageTitle").textContent = meta.title;
    $("#pageSubtitle").textContent = meta.subtitle;
    document.body.classList.toggle("reduce-motion", Boolean(state.reduceMotion));

    $$(".nav-item, .bottom-nav-item[data-page]").forEach(btn => {
      const active = canonicalPage(btn.dataset.page) === state.page;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-current", active ? "page" : "false");
    });

    $$(".page").forEach(section => {
      const active = section.id === state.page;
      section.classList.toggle("active", active);
      section.setAttribute("aria-hidden", active ? "false" : "true");
    });

    const { features, risk, gate } = state.current || { features: currentFeatures(), risk: { riskLabel: "CALM", displayLabel: "Educational Calm" }, gate: { status: "calculating" } };
    const dq = features.dataQuality || {};
    const official = features.officialSwpcScale || gScaleFromKp(features.kp);

    $("#modeChip") && ($("#modeChip").textContent = sourceLabel());
    $("#coverageChip") && ($("#coverageChip").textContent = `Data: ${dq.shortLabel || dq.label || "—"}`);
    $("#coverageChip") && ($("#coverageChip").className = `chip ${feedQualityLabelClass(dq.status)}`);
    $("#riskChip") && ($("#riskChip").textContent = `Model: ${modelLabelText(risk.riskLabel)}`);
    $("#riskChip") && ($("#riskChip").className = `chip ${risk.riskLabel === "STORM" ? "danger" : risk.riskLabel === "ELEVATED" || risk.riskLabel === "WATCH" ? "warn" : "good"}`);
    $("#officialChip") && ($("#officialChip").textContent = `Official/Kp: ${official.code || "unknown"}`);
    $("#officialChip") && ($("#officialChip").className = `chip ${official.code && official.code !== "none" && official.code !== "unknown" ? "warn" : "info"}`);

    const statusText = state.mode === "manual"
      ? "Demo simulation"
      : state.mode === "replay"
        ? "Replay frame"
        : dq.status === "fresh"
          ? "Live fresh"
          : dq.status === "stale"
            ? "Live stale"
            : dq.status === "partial"
              ? "Live partial"
              : dq.status === "missing"
                ? "Offline / missing"
                : "Live delayed";
    $("#railStatusText") && ($("#railStatusText").textContent = statusText);
    $("#railStatus") && ($("#railStatus").className = `rail-status ${feedQualityLabelClass(dq.status)}`);

    const banner = $("#modeBanner");
    if (banner) {
      const shouldShow = state.mode !== "live" || ["missing", "stale", "partial", "delayed"].includes(dq.status);
      banner.hidden = !shouldShow;
      if (shouldShow) {
        const action = state.mode === "replay"
          ? `<button class="btn ghost" type="button" data-source-return="live">Return to live</button><button class="btn ghost" type="button" data-source-return="manual">Return to demo</button>`
          : state.mode === "manual"
            ? `<button class="btn ghost" type="button" data-source-return="live">Try historical archive</button>`
            : `<button class="btn ghost" type="button" data-source-return="live">Refresh live</button>`;
        banner.innerHTML = `<strong>${escapeHtml(statusText)}</strong><span>${escapeHtml(dq.message || gate?.status || "Source mode status.")}</span>${action}`;
        $$("[data-source-return]", banner).forEach(btn => btn.addEventListener("click", () => setSourceMode(btn.dataset.sourceReturn)));
      }
    }

    const refreshBtn = $("#refreshLiveBtn");
    const quickBtn = $("#quickBriefBtn");
    if (refreshBtn) {
      const cooldownActive = !state.loading.live && state.refresh.nextAllowedAt && Date.now() < state.refresh.nextAllowedAt;
      refreshBtn.classList.toggle("btn-primary", state.page === "dashboard");
      refreshBtn.disabled = Boolean(state.loading.live || cooldownActive);
      if (!state.loading.live) setButtonLabel(refreshBtn, cooldownActive ? `Refresh in ${Math.ceil((state.refresh.nextAllowedAt - Date.now()) / 1000)}s` : (state.page === "dashboard" ? "Run historical analysis" : "Update status"));
    }
    if (quickBtn) {
      quickBtn.classList.toggle("btn-primary", state.page === "briefs");
      quickBtn.textContent = state.page === "briefs" ? "Generate brief" : "Create brief";
    }

    const advancedOpen = document.body.classList.contains("advanced-open");
    const limitsOpen = document.body.classList.contains("drawer-open");
    $$("#advancedDrawerBtn, #advancedDrawerHeaderBtn, #bottomMoreBtn, [data-drawer='advanced']").forEach(btn => { btn.setAttribute("aria-expanded", String(advancedOpen)); btn.setAttribute("aria-controls", "advancedDrawer"); });
    $("#scopeDrawerBtn")?.setAttribute("aria-expanded", String(limitsOpen));
    const advancedDrawer = $("#advancedDrawer");
    const scopeDrawer = $("#scopeDrawer");
    if (advancedDrawer) {
      advancedDrawer.setAttribute("aria-hidden", String(!advancedOpen));
      advancedDrawer.toggleAttribute("inert", !advancedOpen);
    }
    if (scopeDrawer) {
      scopeDrawer.setAttribute("aria-hidden", String(!limitsOpen));
      scopeDrawer.toggleAttribute("inert", !limitsOpen);
    }
  }


  function cloudMlClassFromStatus(status) {
    if (["ready", "running", "ok"].includes(status)) return "ok";
    if (["not-configured", "fallback", "not-checked"].includes(status)) return "warn";
    if (["failed", "invalid"].includes(status)) return "fail";
    return "off";
  }

  function setCloudMlStatus(status, label, details = {}) {
    state.cloudMlStatus = {
      status,
      label: label || status,
      modelId: details.modelId || state.cloudMlStatus?.modelId || "",
      route: details.route || state.cloudMlStatus?.route || "/api/cloudml/forecast",
      updatedAtUtc: isoNow(),
      detail: details.detail || details.error || ""
    };
    writeStore("shield.cloudMlStatus", state.cloudMlStatus);
    if (rendererDebugEnabled()) {
      try {
        console.info("[AI/ML status]", state.cloudMlStatus);
      } catch {
        // Ignore console serialization issues.
      }
    }
    const chip = $("#cloudMlStatusChip");
    if (chip) {
      chip.textContent = state.cloudMlStatus.label;
      chip.className = `tiny-chip model-status ${cloudMlClassFromStatus(status)}`;
    }
  }

  // SpaceWeatherMissionShieldLite audit patch v2.1.0: view, status, stale-state, timeout, and validation helpers.
  function setButtonLabel(button, label) {
    if (!button) return;
    const labelNode = button.querySelector(".button-label");
    if (labelNode) {
      labelNode.textContent = label;
    } else {
      button.textContent = label;
    }
  }

  function setAnalysisStatus(message) {
    const node = $("#analysisRunStatus");
    if (node) node.textContent = message || "Ready.";
  }

  function setAnalysisLoading(isLoading, message = "") {
    if (!state.loading || typeof state.loading !== "object") state.loading = {};
    state.loading.analysis = Boolean(isLoading);

    const runBtn = $("#runAnalysisBtn");
    const cloudBtn = $("#runCloudMlBtn");

    if (runBtn) {
      runBtn.disabled = Boolean(isLoading);
      setButtonLabel(runBtn, isLoading ? "Updating…" : "Run historical analysis");
    }
    if (cloudBtn) {
      cloudBtn.disabled = true;
      setButtonLabel(cloudBtn, "AI runs with Update");
    }

    $("#cloudMlForecastCards")?.setAttribute("aria-busy", String(Boolean(isLoading)));
    if (message) setAnalysisStatus(message);
  }

  function withTimeout(promise, timeoutMs = CLOUDML_RENDERER_TIMEOUT_MS, message = "Operation timed out.") {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(message);
        error.name = "TimeoutError";
        reject(error);
      }, timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  function renderAnalysisError(error) {
    const message = String(error?.message || error || "Analysis failed.");
    setAnalysisStatus(`Analysis error: ${message}`);
    setCloudMlStatus("failed", "Gemini service: analysis error", { error: message, route: "/api/cloudml/forecast" });
    const target = $("#cloudMlForecastCards");
    if (target) {
      target.setAttribute("aria-busy", "false");
      target.innerHTML = `
        <div class="analysis-card forecast-band unknown">
          <strong>Analysis error</strong>
          <small>Deterministic or CloudML run did not complete</small>
          <p>${escapeHtml(message)}</p>
          <p>${escapeHtml(CLOUDML_MANDATORY_LIMIT)}</p>
        </div>`;
    }
    addAudit("ANALYSIS", "Analysis error displayed.", { message }, { silent: true });
    showToast("Analysis error. See the Historical Archive result panel.");
  }

  function markAnalysisInputsDirty(reason = "Inputs changed.") {
    state.analysisDirty = true;
    state.cloudMlForecast = null;
    if (state.analysisContext?.uiState) state.analysisContext.uiState.stale = true;
    if (state.current) {
      state.current.cloudMlForecast = null;
      if (state.current.analysisContext) state.current.analysisContext.stale = true;
    }
    writeStore("shield.analysisDirty", true);
    writeStore("shield.cloudMlForecast", null);
    setCloudMlStatus("not-checked", "AI explanation: rerun required", { detail: reason, route: "/api/cloudml/forecast" });

    const target = $("#cloudMlForecastCards");
    if (target) {
      target.innerHTML = `<div class="empty-state">${escapeHtml(reason)} Run historical analysis to refresh historical evidence, deterministic models, mission impact, briefs, and optional AI output.</div>`;
      target.setAttribute("aria-busy", "false");
      target.dataset.stale = "true";
    }
    updateAnalysisDirtyUi(`${reason} Run historical analysis to refresh the full run.`);
    setAnalysisStatus(`${reason} Run historical analysis to refresh the full run.`);
  }

  function setCustomRangeError(message = "") {
    const error = $("#customRangeError");
    if (error) error.textContent = message;
    const invalid = Boolean(message);
    ["rangeStartUtc", "rangeEndUtc"].forEach(id => {
      const el = $(`#${id}`);
      if (el) el.setAttribute("aria-invalid", String(invalid));
    });
  }

  function validateCustomRangeInputs() {
    const startInput = $("#rangeStartUtc");
    const endInput = $("#rangeEndUtc");
    const startValue = startInput?.value || "";
    const endValue = endInput?.value || "";

    let message = "";
    const startMs = parseUtcInput(startValue);
    const endMs = parseUtcInput(endValue);

    if (!startValue || !endValue) {
      message = "Choose both a start and an end UTC time before applying a custom range.";
    } else if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      message = "Enter valid UTC date/time values for the custom range.";
    } else if (endMs <= startMs) {
      message = "End UTC must be after Start UTC.";
    } else if ((endMs - startMs) < 60000) {
      message = "Custom range must cover at least one minute.";
    } else if (endMs > Date.now() + 5 * 60000) {
      message = "End UTC cannot be more than five minutes in the future.";
    }

    setCustomRangeError(message);
    return {
      valid: !message,
      startValue,
      endValue,
      startMs,
      endMs,
      message
    };
  }

  function measureStickyOffsets() {
    const command = $(".command-bar");
    const pinned = document.body.classList.contains("header-pinned");

    const commandHeight = pinned && command ? Math.ceil(command.getBoundingClientRect().height) : 0;
    const toolbarHeight = 0;
    const total = commandHeight + 24;

    document.documentElement.style.setProperty("--command-bar-height", `${commandHeight}px`);
    document.documentElement.style.setProperty("--analysis-toolbar-height", `${toolbarHeight}px`);
    document.documentElement.style.setProperty("--sticky-total-offset", `${total}px`);
  }

  function applyViewPreferences() {
    state.viewZoom = normalizeViewZoom(state.viewZoom);
    document.documentElement.style.setProperty("--app-zoom", String(state.viewZoom));
    document.body.classList.toggle("header-pinned", state.headerPinned === true);
    document.body.classList.toggle("app-zoomed", state.viewZoom !== 1);

    syncZoomSelect();

    const pinToggle = $("#pinHeaderToggle");
    if (pinToggle) pinToggle.checked = state.headerPinned === true;

    requestAnimationFrame(measureStickyOffsets);
  }

  function initializeLayoutGuards() {
    if (initializeLayoutGuards._initialized) {
      applyViewPreferences();
      return;
    }
    initializeLayoutGuards._initialized = true;

    const scheduleMeasure = () => requestAnimationFrame(measureStickyOffsets);
    applyViewPreferences();

    window.addEventListener("scroll", () => {
      document.body.classList.toggle("is-scrolled", window.scrollY > 18);
      scheduleMeasure();
    }, { passive: true });
    window.addEventListener("resize", scheduleMeasure);

    if (window.ResizeObserver) {
      const observer = new ResizeObserver(scheduleMeasure);
      const command = $(".command-bar");
      const toolbar = $(".analysis-toolbar");
      if (command) observer.observe(command);
      if (toolbar) observer.observe(toolbar);
      initializeLayoutGuards._observer = observer;
    }

    scheduleMeasure();
  }


  function syncAnalysisControls() {
    state.analysisSettings = normalizeAnalysisSettings(state.analysisSettings);
    const s = state.analysisSettings;
    const controls = {
      timeRangePreset: s.timeRangePreset,
      dataIntervalPreset: s.dataIntervalPreset,
      aggregationMode: s.aggregationMode,
      featureWindowPreset: s.featureWindowPreset,
      analysisMode: s.analysisMode,
      outlookHorizon: String(s.outlookHorizonHours)
    };
    Object.entries(controls).forEach(([id, value]) => {
      const el = $(`#${id}`);
      if (el && el.value !== String(value)) el.value = String(value);
    });

    const customDetails = $("#customTimeRange");
    if (customDetails) customDetails.open = s.timeRangePreset === "custom";
    const startInput = $("#rangeStartUtc");
    const endInput = $("#rangeEndUtc");
    if (startInput && !startInput.matches(":focus")) startInput.value = s.customStartUtc || "";
    if (endInput && !endInput.matches(":focus")) endInput.value = s.customEndUtc || "";
    const rangeSelect = $("#timeRangePreset");
    if (rangeSelect) {
      Array.from(rangeSelect.options || []).forEach(option => {
        const blocked = UNSUPPORTED_ARCHIVE_RANGE_PRESETS.has(option.value);
        option.disabled = blocked;
        if (blocked && !/historical archive enabled/i.test(option.textContent || "")) {
          option.textContent = `${option.textContent} — historical archive enabled`;
        }
      });
    }
    const archiveDays = $("#archiveDownloadDays");
    if (archiveDays && archiveDays.value !== String(s.archiveDownloadDays)) archiveDays.value = String(s.archiveDownloadDays);
    const autoDownload = $("#archiveAutoDownload");
    if (autoDownload) autoDownload.checked = s.archiveAutoDownload !== false;
    const forceBackfill = $("#forceArchiveBackfill");
    if (forceBackfill) forceBackfill.checked = Boolean(s.forceArchiveBackfill);
    if (s.timeRangePreset !== "custom") setCustomRangeError("");
  }

  function renderAnalysisToolbar() {
    syncAnalysisControls();
    const dataDefinition = state.current?.dataDefinition || buildCurrentAnalysisBundle().dataDefinition;
    const line = $("#rangeCoverageLine");
    if (line && dataDefinition) {
      const coverage = Object.values(dataDefinition.sourceCoverage || {});
      const full = coverage.filter(c => c.status === "full").length;
      const partial = coverage.filter(c => c.status === "partial").length;
      const thin = coverage.filter(c => c.status === "thin").length;
      const missing = coverage.filter(c => c.status === "missing").length;
      const coverageText = coverage.length
        ? `coverage full ${full}, partial ${partial}, thin ${thin}, missing ${missing}`
        : "coverage not yet measured";
      const featureText = dataDefinition.featureWindow.clamped
        ? `${dataDefinition.featureWindow.effectiveMinutes} min (clamped)`
        : dataDefinition.featureWindow.preset === "auto"
          ? `auto → ${dataDefinition.featureWindow.effectiveMinutes} min`
          : `${dataDefinition.featureWindow.effectiveMinutes} min`;
      const cloudText = state.cloudMlStatus?.label || "Gemini service: not checked";
      const archiveControlText = `Backfill cap: ${state.analysisSettings.archiveDownloadDays || 7} day-files · downloads ${state.analysisSettings.archiveAutoDownload === false ? "off" : "on"}${state.analysisSettings.forceArchiveBackfill ? " · force refresh next load" : ""}`;
      const dirtyText = state.analysisDirty ? " · INPUTS CHANGED — UPDATE NEEDED" : "";
      const runText = state.lastAnalysisRun?.runId ? ` · Run ID: ${state.lastAnalysisRun.runId}` : "";
      line.textContent = `Window: ${dataDefinition.timeRange.label} (${dataDefinition.timeRange.availabilityTier}; ${coverageText}) · Interval: ${dataDefinition.dataInterval.label} · Aggregation: ${dataDefinition.aggregation.mode} · Feature window: ${featureText} · Outlook: ${dataDefinition.outlook.label} · Method: ${analysisModeLabel(state.analysisSettings.analysisMode)} · ${archiveControlText} · ${cloudText}${runText}${dirtyText}`;
    }

    const chip = $("#cloudMlStatusChip");
    if (chip) {
      const status = state.cloudMlStatus?.status || "not-checked";
      chip.textContent = state.cloudMlStatus?.label || "Gemini service: not checked";
      chip.className = `tiny-chip model-status ${cloudMlClassFromStatus(status)}`;
    }

    updateAnalysisDirtyUi();
  }

  function renderDashboard() {
    if (!state.current) return;
    const { features, risk, coverage, actions, gate } = state.current;
    const dq = features.dataQuality || {};
    const official = features.officialSwpcScale || gScaleFromKp(features.kp);
    const modelLabel = modelLabelText(risk.riskLabel);

    const badge = $("#riskBadge");
    if (badge) {
      badge.className = `risk-badge ${riskClass(risk.riskLabel)}`;
      badge.querySelector(".risk-word").textContent = modelLabel;
      badge.querySelector(".risk-caption").textContent = `${riskCaption(risk.riskLabel)} · not an official SWPC watch/warning.`;
    }

    $("#modelLabelChip") && ($("#modelLabelChip").textContent = `Model: ${modelLabel}`);
    $("#modelLabelChip") && ($("#modelLabelChip").className = `tag ${risk.riskLabel === "STORM" ? "danger" : risk.riskLabel === "ELEVATED" || risk.riskLabel === "WATCH" ? "warn" : "good"}`);
    $("#officialScaleChip") && ($("#officialScaleChip").textContent = `Official/Kp context: ${official.code || "unknown"}`);
    $("#officialScaleChip") && ($("#officialScaleChip").className = `tag ${official.code && official.code !== "none" && official.code !== "unknown" ? "warn" : "info"}`);
    $("#gateChip") && ($("#gateChip").textContent = `Gate: ${gate.status.split("—")[0].trim()}`);
    $("#gateChip") && ($("#gateChip").className = `tag gate-chip ${gate.status.includes("BLUE-LOCK") ? "info" : gate.status.includes("AMBER") ? "warn" : "good"}`);

    $("#dashScore").textContent = round(features.kp, 1);
    $("#dashConfidence").textContent = `${round(features.bzMin, 1)} nT`;
    $("#dashDataState").textContent = `${round(features.speed, 0)} km/s`;
    $("#metricKpMeta") && ($("#metricKpMeta").textContent = `${features.kpSource || "Kp source"} · ${ageLabel(features.timestamp || dq.latest)}`);
    $("#metricBzMeta") && ($("#metricBzMeta").textContent = `${round(features.bzDuration, 0)} min southward${features.bzGapCount ? " · gap-adjusted" : ""}`);
    $("#metricWindMeta") && ($("#metricWindMeta").textContent = `${features.dataQuality?.shortLabel || features.dataQuality?.label || sourceLabel()} · ${sourceLabel()}`);
    $("#confidenceLabel") && ($("#confidenceLabel").textContent = risk.confidence);
    $("#confidenceFill").style.width = `${confidencePercent(risk.confidence)}%`;
    $("#dashTimestamp").textContent = `Updated: ${formatEvidenceTime(features.timestamp || dq.latest)}${state.lastAnalysisRun?.runId ? ` · Run ${state.lastAnalysisRun.runId}` : ""}${state.analysisDirty ? " · update needed" : ""}`;

    const series = state.analysisContext?.selectedSeries || currentAnalysisSeries();
    const kpPts = series.kp || [];
    const kpLast = kpPts[kpPts.length - 1]?.v;
    const kpPrev = kpPts[Math.max(0, kpPts.length - 8)]?.v;
    const kpDelta = Number.isFinite(kpLast) && Number.isFinite(kpPrev) ? kpLast - kpPrev : null;
    $("#evidenceKp") && ($("#evidenceKp").textContent = round(features.kp, 1));
    $("#evidenceKpTrend") && ($("#evidenceKpTrend").textContent = kpDelta === null ? `${features.kpSource || "Kp"} · trend unavailable` : `${features.kpSource || "Kp"} · ${kpDelta >= 0 ? "up" : "down"} ${Math.abs(kpDelta).toFixed(1)} over recent samples`);
    $("#evidenceBzWind") && ($("#evidenceBzWind").textContent = `${round(features.bzMin, 1)} nT · ${round(features.speed, 0)} km/s`);
    $("#evidenceBzNote") && ($("#evidenceBzNote").textContent = `${round(features.bzDuration, 0)} min southward · ${features.recentShock ? "recent shock/CME context present" : "no recent shock context"}`);
    const ring = $("#evidenceRiskRing");
    if (ring) {
      ring.className = `evidence-risk-ring ${riskClass(risk.riskLabel)}`;
      $("#evidenceRiskWord") && ($("#evidenceRiskWord").textContent = modelLabel);
    }
    $("#evidenceSourceChips") && ($("#evidenceSourceChips").innerHTML = renderFeedQualityChips(features.feedQuality || state.feedQuality, { compact: true }));

    const liveLine = $("#liveStatusLine");
    if (liveLine) {
      liveLine.textContent = state.loading.live
        ? (state.loading.stage === "parsing" ? "Parsing NOAA/SWPC responses…" : "Trying NOAA/SWPC public feeds…")
        : `${dq.label || "Data"} · ${dq.message || "Ready."}${state.analysisDirty ? " · Inputs changed — update needed." : ""}`;
    }

    const limitCue = $("#limitCue");
    if (limitCue) {
      const extra = state.mode === "manual"
        ? "Demo/manual values are simulated, not historical archive."
        : state.mode === "replay"
          ? "Replay frame is simulated training data, not historical archive."
          : "Verify official SWPC products before any real decision.";
      limitCue.innerHTML = needsContextLimit(features, state.mission)
        ? `<strong>Educational, not official.</strong> ${escapeHtml(extra)}`
        : `<strong>Educational, not official.</strong> ${escapeHtml(extra)}`;
    }

    $("#lastExportLabel").textContent = state.lastExport ? `${state.lastExport.type} · ${formatEvidenceTime(state.lastExport.time)}` : "None yet";
    $("#alertCountLabel").textContent = String(state.alertHistory.length);
    $("#auditCountLabel").textContent = String(state.auditTrail.length);

    const next = actions[1] || actions[0] || "Review historical evidence.";
    $("#nextActionTitle").textContent = risk.riskLabel === "CALM" ? "Maintain educational archiveing" :
      risk.riskLabel === "WATCH" ? "Increase trend archiveing" :
        risk.riskLabel === "ELEVATED" ? "Document fired rules" :
          "Escalate to official sources";
    $("#nextActionText").textContent = next;

    const buttons = $(".next-action-buttons");
    if (buttons) {
      buttons.innerHTML = `
        <button class="btn btn-primary" type="button" data-drawer="advanced">Why this label?</button>
        <button class="btn" type="button" data-page="mission">Mission fit</button>
        <button class="btn" type="button" data-page="briefs">Generate brief</button>`;
      $$("[data-page]", buttons).forEach(btn => btn.addEventListener("click", () => switchPage(btn.dataset.page)));
      $$("[data-drawer='advanced']", buttons).forEach(btn => btn.addEventListener("click", () => openDrawer("advanced", btn)));
    }

    const feedSummary = Object.entries(features.feedQuality || state.feedQuality || {}).filter(([key]) => ["kp", "mag", "wind", "xray", "alerts"].includes(key)).map(([key, q]) => `${q.cadenceLabel || key}: ${q.shortLabel || q.status || "—"}${q.latest ? ` (${ageLabel(q.latest)})` : ""}`);
    $("#qualityList").innerHTML = [
      `<strong>Source mode:</strong> ${sourceLabel()}${state.mode === "manual" ? " — simulated." : state.mode === "replay" ? " — replayed training frame." : " — public live feeds."}`,
      `<strong>Model vs official:</strong> ${modelLabel} is the app's educational label; ${official.label || "official context unknown"}.`,
      `<strong>Feed coverage:</strong> ${feedSummary.length ? feedSummary.join("; ") : "no live feed status yet"}.`,
      `<strong>Triggered rules:</strong> ${risk.rules.length ? risk.rules.join(", ") : "no threshold rules fired."}`
    ].map(item => `<li>${item}</li>`).join("");

    const recent = [...state.alertHistory.slice(0, 2), ...state.auditTrail.slice(0, 3)].slice(0, 4);
    $("#recentActivity").innerHTML = recent.length
      ? recent.map(item => `
        <div class="activity-item">
          <strong>${escapeHtml(item.rule || item.type || "Activity")}</strong>
          <small>${escapeHtml(item.message || item.action || "")}</small>
          <small>${formatEvidenceTime(item.time)}</small>
        </div>`).join("")
      : `<div class="empty-state">No local history yet. Refresh evidence, evaluate alerts, or create a brief.</div>`;

    if (coverage.unsupportedCriticalHazards.length && !$("#nextActionText").textContent.includes("Scope gap")) {
      $("#nextActionText").textContent += ` Scope gap visible: ${coverage.unsupportedCriticalHazards.join(", ")}.`;
    }
  }
  function renderFusion() {
    if (!state.current) return;
    syncSourceButtons();
    syncModePanels();
    const { features, risk, actions } = state.current;
    const dq = features.dataQuality || {};
    const modelLabel = modelLabelText(risk.riskLabel);

    $("#advancedModeLabel") && ($("#advancedModeLabel").textContent = sourceLabel());
    $("#advancedModelLabel") && ($("#advancedModelLabel").textContent = modelLabel);
    $("#advancedTimestampLabel") && ($("#advancedTimestampLabel").textContent = formatEvidenceTime(features.timestamp || dq.latest));

    const card = $("#fusionRiskCard");
    if (card) {
      card.className = `output-card ${riskClass(risk.riskLabel)}`;
      card.querySelector(".risk-word").textContent = modelLabel;
    }
    $("#fusionRiskNote") && ($("#fusionRiskNote").textContent = `${riskCaption(risk.riskLabel)} · educational model label.`);

    $("#fusionConfidence") && ($("#fusionConfidence").textContent = risk.confidence);
    $("#fusionProbability") && ($("#fusionProbability").textContent = risk.riskScore.toFixed(1));
    $("#fusionCoverage") && ($("#fusionCoverage").textContent = `${dq.shortLabel || dq.label || "—"} ${dq.latencyMin ? `(${latencyLabel(dq.latencyMin)})` : ""}`.trim());

    $("#feedQualityChips") && ($("#feedQualityChips").innerHTML = renderFeedQualityChips(features.feedQuality || state.feedQuality));

    const alertStrip = $("#liveAlertStrip");
    if (alertStrip) {
      const shock = features.shockContext;
      const alerts = features.swpcAlerts || [];
      alertStrip.innerHTML = `
        <strong>Official SWPC alert context:</strong>
        ${state.mode === "live" && shock ? escapeHtml(shock.active ? `Recent context found: ${shock.title || shock.snippet}` : shock.snippet) : "Refresh historical archive to parse SWPC alert context."}
        ${alerts.length ? `<div class="chip-list">${alerts.slice(-3).map(a => `<span class="tag info">${escapeHtml(a.title)}${a.time ? ` · ${formatUtcTime(a.time)}` : ""}</span>`).join("")}</div>` : ""}`;
    }

    const lastLive = $("#lastLiveCheck");
    if (lastLive) {
      const q = state.feedQuality?.kp || state.feedQuality?.kpNow || null;
      lastLive.innerHTML = `<strong>Last known live check:</strong> ${q ? `${escapeHtml(q.label)}${q.latest ? ` · ${formatEvidenceTime(q.latest)}` : ""}` : "Not checked yet."}`;
    }

    const replaySummary = $("#replayAppliedSummary");
    if (replaySummary) {
      const frame = scenarioWorkingData()[state.replay.index];
      replaySummary.innerHTML = frame ? `
        <div><span class="metric-label">Scenario</span><strong class="metric-value small">${escapeHtml(state.replay.scenarioName)}</strong></div>
        <div><span class="metric-label">Frame time</span><strong class="metric-value small">${formatEvidenceTime(frame.t)}</strong></div>
        <div><span class="metric-label">Kp / Bz / speed</span><strong class="metric-value small">${frame.kp.toFixed(1)} · ${frame.bz.toFixed(1)} nT · ${frame.speed.toFixed(0)} km/s</strong></div>
        <div class="helper-box"><strong>Replay watermark:</strong> this frame is training scenario data, not observed or forecast historical archive.</div>`
        : `<div class="empty-state">No replay frame selected.</div>`;
    }

    $("#firedRules") && ($("#firedRules").innerHTML = risk.rules.length
      ? risk.rules.map(rule => `<span class="tag ${rule.includes("DATA") ? "warn" : rule.includes("SCOPE") ? "info" : "info"}">${escapeHtml(rule)}</span>`).join("")
      : `<span class="tag good">No threshold rules fired</span>`);

    $("#fusionActions") && ($("#fusionActions").innerHTML = actions.slice(0, 6).map(action => `<li>${escapeHtml(action)}</li>`).join(""));
  }

  function syncModePanels() {
    $("[data-mode-panel='live']") && ($("[data-mode-panel='live']").hidden = state.mode !== "live");
    $("[data-mode-panel='manual']") && ($("[data-mode-panel='manual']").hidden = state.mode !== "manual");
    $("[data-mode-panel='replay']") && ($("[data-mode-panel='replay']").hidden = state.mode !== "replay");
    $$("[data-mode-panel]").forEach(panel => {
      const active = panel.dataset.modePanel === state.mode;
      panel.hidden = !active;
      panel.setAttribute("aria-hidden", String(!active));
    });
    const details = $("#manualAdvancedValues");
    if (details) details.open = state.mode === "manual";
  }

  function renderFeedQualityChips(feedQuality, options = {}) {
    const feeds = [
      ["kp", "Active Kp", "Critical"],
      ["kpNow", "Estimated Kp now", "Critical"],
      ["kp3h", "Observed 3-hour Kp", "Context"],
      ["mag", "RTSW Bz/Bt", "Critical"],
      ["wind", "RTSW solar wind", "Critical"],
      ["xray", "GOES X-ray", "Context only"],
      ["alerts", "SWPC alerts", "Official context"]
    ];
    const selected = options.compact ? feeds.filter(([key]) => ["kp", "mag", "wind", "alerts"].includes(key)) : feeds;
    return selected.map(([key, name, role]) => {
      const q = feedQuality?.[key] || { status: "missing", label: "Not loaded", latest: null };
      const short = q.shortLabel || q.label || q.status || "—";
      const time = q.latest ? (options.compact ? ageLabel(q.latest) : formatEvidenceTime(q.latest)) : "not loaded";
      const warnings = q.parserWarnings?.length ? ` · ${q.parserWarnings.length} warning(s)` : "";
      return `<span class="tag ${feedQualityLabelClass(q.status)}" title="${escapeHtml(q.message || "")}">${escapeHtml(name)} · ${escapeHtml(short)} · ${escapeHtml(role)} · ${escapeHtml(time)}${warnings}</span>`;
    }).join("");
  }

  function validateMission(mission = state.mission) {
    const warnings = [];
    const locks = [];
    const orbit = String(mission.orbitClass || "Unknown");
    const alt = safeNumber(mission.altitudeKm);
    const type = missionType(mission);

    if (/LEO/i.test(orbit) && alt === null) warnings.push("Altitude is required for LEO / Polar LEO drag relevance.");
    if (/LEO/i.test(orbit) && alt !== null && (alt < 120 || alt > 2000)) warnings.push("LEO altitude should usually be within roughly 120–2000 km for this training profile.");
    if (/GEO/i.test(orbit) && alt !== null && Math.abs(alt - 35786) > 5000) warnings.push("GEO profile altitude looks inconsistent with GEO altitude (~35,786 km).");
    if (/MEO/i.test(orbit) && alt !== null && (alt < 2000 || alt > 30000)) warnings.push("MEO profile altitude looks outside a broad 2,000–30,000 km range.");
    if (/Ground/i.test(orbit) && alt !== null && alt > 20) warnings.push("Ground profile altitude should normally be blank or near 0 km.");
    if (/Unknown/i.test(orbit)) warnings.push("Orbit class is unknown; mission relevance is conservative.");
    if (/Human|EVA|Lunar|Interplanetary/i.test(`${orbit} ${type} ${mission.subsystemFocus || ""}`)) locks.push("Human/exploration radiation and safety hazards are outside this app's scope.");
    if (!String(mission.communications || "").trim()) warnings.push("Communications field is blank; communications impact wording will be generic.");
    if (!String(mission.criticalOps || "").trim()) warnings.push("Critical operations field is blank; action queue will be less specific.");

    return { warnings, locks };
  }

  function renderTwin() {
    if (!state.current) return;
    const { features, risk, coverage, impacts } = state.current;
    const validation = validateMission(state.mission);
    const modelLabel = modelLabelText(risk.riskLabel);
    const official = features.officialSwpcScale || gScaleFromKp(features.kp);

    $("#missionFitTitle") && ($("#missionFitTitle").textContent = coverage.conclusion);
    $("#missionFitText") && ($("#missionFitText").textContent = `${state.mission.missionName || "Mission"} · ${missionType(state.mission)} · ${modelLabel} · coverage confidence ${coverage.confidence}.`);

    const laneClass = status => {
      const s = String(status || "").toLowerCase();
      if (s.includes("unsupported")) return "locked";
      if (s.includes("supported")) return "supported";
      if (s.includes("partial")) return "partial";
      return "low";
    };
    $("#missionFitVisual") && ($("#missionFitVisual").innerHTML = `
      <div class="mission-fit-score">
        <strong>${coverage.supportedHazards.length}</strong><span>supported</span>
        <strong>${coverage.partialHazards.length}</strong><span>partial</span>
        <strong>${coverage.unsupportedCriticalHazards.length}</strong><span>locked</span>
      </div>
      <div class="hazard-lanes">
        ${coverage.table.map(row => `
          <div class="hazard-lane ${laneClass(row.status)}">
            <span>${escapeHtml(row.hazard)}</span>
            <strong>${escapeHtml(row.status)}</strong>
            <small>${escapeHtml(row.coverage)} · relevance ${Math.round((row.relevance || 0) * 100)}%</small>
          </div>`).join("")}
      </div>`);

    const lockStrip = $("#missionLockStrip");
    if (lockStrip) {
      const hasLock = coverage.unsupportedCriticalHazards.length || validation.locks.length;
      lockStrip.hidden = !hasLock;
      lockStrip.innerHTML = `<strong>Scope lock${hasLock ? " active" : ""}</strong><span>${escapeHtml([...coverage.unsupportedCriticalHazards, ...validation.locks].slice(0, 3).join("; ") || "No active scope locks.")}</span>`;
    }

    const badges = [];
    badges.push(`<span class="tag good">Supported ${coverage.supportedHazards.length}/5</span>`);
    badges.push(`<span class="tag warn">Partial ${coverage.partialHazards.length}/5</span>`);
    badges.push(`<span class="tag info">Locked ${coverage.unsupportedCriticalHazards.length}/5</span>`);
    validation.warnings.slice(0, 2).forEach(w => badges.push(`<span class="tag warn">Profile: ${escapeHtml(w)}</span>`));
    $("#coverageBadges") && ($("#coverageBadges").innerHTML = badges.join("") || `<span class="tag warn">Limited coverage</span>`);

    const validationTarget = $("#missionValidation");
    if (validationTarget) {
      validationTarget.innerHTML = validation.warnings.length || validation.locks.length
        ? [...validation.warnings.map(w => `<div class="validation-item warn">${escapeHtml(w)}</div>`), ...validation.locks.map(w => `<div class="validation-item lock">${escapeHtml(w)}</div>`)].join("")
        : `<div class="validation-item good">Mission profile values are internally consistent for this educational fit check.</div>`;
    }

    const know = [
      `Model label: ${modelLabel} with rule score ${risk.riskScore.toFixed(1)}.`,
      `Official/Kp context: ${official.label || "unknown"}; official verification is still required.`,
      `Source mode: ${sourceLabel()} (${features.dataQuality?.label || "—"}).`,
      `Model version: ${MODEL_VERSION}.`,
      `Mission profile: ${state.mission.missionName || "Unnamed"} / ${missionType(state.mission)}.`,
      `Fired rules: ${risk.rules.length ? risk.rules.join(", ") : "none"}.`
    ];

    const dont = [
      "Radiation dose and shielding are not calculated.",
      "Single-event effects and spacecraft charging probabilities are not determined.",
      "Crew/EVA safety clearance is outside scope.",
      "No spacecraft command or operational GO/NO-GO authority is provided."
    ];
    validation.warnings.forEach(w => dont.unshift(`Mission profile warning: ${w}`));
    if (risk.missingFeatures.length) dont.unshift(`Missing feature values: ${risk.missingFeatures.join(", ")}.`);
    if (coverage.unsupportedCriticalHazards.length) dont.unshift(`Unsupported critical hazards: ${coverage.unsupportedCriticalHazards.join(", ")}.`);

    $("#whatWeKnow") && ($("#whatWeKnow").innerHTML = know.map(item => `<li>${escapeHtml(item)}</li>`).join(""));
    $("#whatWeDontKnow") && ($("#whatWeDontKnow").innerHTML = dont.map(item => `<li>${escapeHtml(item)}</li>`).join(""));

    const sortedImpacts = [...impacts].sort((a, b) => severityWeight(b.severity) - severityWeight(a.severity));
    $("#impactRows") && ($("#impactRows").innerHTML = sortedImpacts.map(row => `
      <tr>
        <td><strong>${escapeHtml(row.subsystem)}</strong></td>
        <td>${escapeHtml(row.hazard)}</td>
        <td><span class="severity ${severitySlug(row.severity)}">${escapeHtml(row.severity)}</span></td>
        <td>${escapeHtml(row.confidence)}</td>
        <td>${escapeHtml(row.interpretation)}</td>
        <td>${escapeHtml(row.scopeNote)}</td>
      </tr>
    `).join(""));

    $("#impactCards") && ($("#impactCards").innerHTML = sortedImpacts.map(row => `
      <article class="impact-card">
        <div class="impact-card-head">
          <strong>${escapeHtml(row.subsystem)}</strong>
          <span class="severity ${severitySlug(row.severity)}">${escapeHtml(row.severity)}</span>
        </div>
        <p>${escapeHtml(row.interpretation)}</p>
        <details>
          <summary>Details</summary>
          <p><strong>Hazard link:</strong> ${escapeHtml(row.hazard)}</p>
          <p><strong>Confidence:</strong> ${escapeHtml(row.confidence)}</p>
          <p><strong>Limit:</strong> ${escapeHtml(row.scopeNote)}</p>
        </details>
      </article>
    `).join(""));
  }

  function severityWeight(severity) {
    const slug = severitySlug(severity);
    if (slug === "unsupported-critical") return 5;
    if (slug === "high") return 4;
    if (slug === "elevated") return 3;
    if (slug === "watch") return 2;
    if (slug === "low") return 1;
    return 0;
  }
  function renderLedger() {
    syncAlertInputs();
    if (!state.current) return;
    const { features } = state.current;
    const alertTarget = $("#alertList");
    if (alertTarget) {
      alertTarget.innerHTML = state.alertHistory.length
        ? state.alertHistory.slice(0, 30).map(alert => `
          <div class="ledger-item">
            <strong>${escapeHtml(alert.rule)}${alert.riskLabel ? ` · ${escapeHtml(modelLabelText(alert.riskLabel))}` : ""}</strong>
            <span>${escapeHtml(alert.message)}</span>
            <div class="ledger-meta">
              <span class="tag warn">${escapeHtml(alert.value ?? "")}</span>
              <span class="tag info">${formatEvidenceTime(alert.time)}</span>
              <span class="tag info">${escapeHtml(alert.sourceMode || "")}</span>
            </div>
          </div>
        `).join("")
        : `<div class="empty-state">No local app alert rules have fired yet.</div>`;
    }

    $$("#auditFilterChips .filter-chip").forEach(btn => {
      const active = (btn.dataset.auditFilter || "all") === state.auditFilter;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    const auditTarget = $("#auditList");
    if (auditTarget) {
      const entries = state.auditFilter === "all" ? state.auditTrail : state.auditTrail.filter(entry => entry.type === state.auditFilter);
      auditTarget.innerHTML = entries.length
        ? entries.slice(0, 35).map(entry => `
          <div class="ledger-item">
            <strong>${escapeHtml(entry.type)} · ${formatEvidenceTime(entry.time)}</strong>
            <span>${escapeHtml(entry.message)}</span>
            <div class="ledger-meta">
              <span class="tag info">${escapeHtml(entry.id)}</span>
            </div>
          </div>
        `).join("")
        : `<div class="empty-state">No ${escapeHtml(state.auditFilter)} audit entries yet. Data stays local unless copied or exported.</div>`;
    }

    const feedQuality = features.feedQuality || state.feedQuality || {};
    const provenance = [
      { key: "kpNow", name: "Estimated Kp now", url: "kp", role: "Critical" },
      { key: "kp3h", name: "Observed 3-hour Kp", url: "kp3h", role: "Context" },
      { key: "mag", name: "NOAA RTSW Bz/Bt", url: "bz/bt", role: "Critical" },
      { key: "wind", name: "NOAA RTSW solar wind", url: "speed/density", role: "Critical" },
      { key: "xray", name: "GOES X-ray", url: "xray", role: "Context only" },
      { key: "alerts", name: "SWPC alerts/watches/warnings", url: "alerts", role: "Official context" }
    ];
    $("#provenanceCards") && ($("#provenanceCards").innerHTML = provenance.map(p => {
      const q = feedQuality[p.key] || { status: "missing", label: "Not loaded", latest: null, message: "Refresh live data to check this source.", rowCount: null, fetchedAt: null, parserWarnings: [] };
      return `
        <div class="provenance-card">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="tag ${feedQualityLabelClass(q.status)}">${escapeHtml(q.shortLabel || q.label)} · ${escapeHtml(p.role)}</span>
          <small>${q.latest ? `Latest sample: ${formatEvidenceTime(q.latest)}` : "Latest sample: —"}</small>
          <small>${q.fetchedAt ? `Fetched: ${formatEvidenceTime(q.fetchedAt)}` : "Fetched: —"} · rows: ${q.rowCount ?? "—"} · HTTP: ${q.httpStatus ?? "—"}</small>
          <details>
            <summary>Source details</summary>
            <p>${escapeHtml(q.message || "")}</p>
            ${q.parserWarnings?.length ? `<p><strong>Parser warnings:</strong> ${escapeHtml(q.parserWarnings.join("; "))}</p>` : ""}
            <code>${escapeHtml(p.url)}</code>
          </details>
        </div>`;
    }).join(""));

    const storageLabel = $("#storageUsageLabel");
    if (storageLabel) {
      let bytes = 0;
      try {
        Object.keys(localStorage).forEach(key => { if (key.startsWith("shield.")) bytes += key.length + (localStorage.getItem(key) || "").length; });
      } catch { /* ignore */ }
      storageLabel.textContent = `Storage use: ${(bytes / 1024).toFixed(1)} KB in local shield.* keys.`;
    }
    const reduce = $("#reduceMotionToggle");
    if (reduce && reduce.checked !== state.reduceMotion) reduce.checked = Boolean(state.reduceMotion);
  }

  function renderReplay() {
    const data = scenarioWorkingData();
    const frame = data[state.replay.index] || data[0];
    const scenario = SCENARIOS[state.replay.scenarioName] || SCENARIOS["CME arrival training storm"];
    const baseline = scenarioBaseData(state.replay.scenarioName);
    const baseFrame = baseline[state.replay.index] || baseline[0];
    $("#frameSlider") && ($("#frameSlider").max = String(data.length - 1));
    $("#frameSlider") && ($("#frameSlider").value = String(state.replay.index));
    const playBtn = $("#playReplayBtn");
    if (playBtn) {
      playBtn.textContent = state.replay.playing ? "Pause" : "Play";
      playBtn.setAttribute("aria-pressed", String(state.replay.playing));
    }

    $("#scenarioDescription") && ($("#scenarioDescription").innerHTML = `
      <strong>${escapeHtml(state.replay.scenarioName)}</strong>
      <p>${escapeHtml(scenario.description || "")}</p>
      ${scenario.learningGoals?.length ? `<ul>${scenario.learningGoals.map(goal => `<li>${escapeHtml(goal)}</li>`).join("")}</ul>` : ""}`);

    const deltaKp = frame && baseFrame ? frame.kp - baseFrame.kp : 0;
    const deltaBz = frame && baseFrame ? frame.bz - baseFrame.bz : 0;
    const deltaSpeed = frame && baseFrame ? frame.speed - baseFrame.speed : 0;
    const frameRisk = frame ? classifyGeomagnetic({
      kp: frame.kp,
      speed: frame.speed,
      density: frame.density,
      bzMin: frame.bz,
      bzDuration: frame.bz <= -5 ? 5 : 0,
      btMax: frame.bt,
      recentShock: frame.recentShock,
      dataQuality: { status: "replay", label: "Replay frame" }
    }) : null;

    $("#replayMetrics") && ($("#replayMetrics").innerHTML = frame ? `
      <div><span class="metric-label">Scenario time</span><strong class="metric-value small">${formatEvidenceTime(frame.t)}</strong></div>
      <div><span class="metric-label">Model label</span><strong class="metric-value small">${frameRisk ? modelLabelText(frameRisk.riskLabel) : "—"}</strong></div>
      <div><span class="metric-label">Kp / Bz / Speed</span><strong class="metric-value small">${frame.kp.toFixed(1)} · ${frame.bz.toFixed(1)} nT · ${frame.speed.toFixed(0)} km/s</strong></div>
      <div><span class="metric-label">Applied source</span><strong class="metric-value small">${state.mode === "replay" ? "Replay active" : "Preview only"}</strong></div>
      ${frame.gap ? `<div class="helper-box warn"><strong>Data gap drill:</strong> this frame is inside a synthetic gap; confidence should be reduced and documented.</div>` : ""}
    ` : `<div class="empty-state">No scenario frame.</div>`);

    $("#replayDelta") && ($("#replayDelta").innerHTML = `
      <strong>What-if delta:</strong>
      Kp ${deltaKp >= 0 ? "+" : ""}${deltaKp.toFixed(1)} ·
      Bz ${deltaBz >= 0 ? "+" : ""}${deltaBz.toFixed(1)} nT ·
      Speed ${deltaSpeed >= 0 ? "+" : ""}${deltaSpeed.toFixed(0)} km/s
    `);

    const markers = (scenario.markerHints || []).map(([idx, label]) => {
      const markerFrame = data[idx] || data[data.length - 1];
      return `<div class="marker-item">
        <div><strong>${escapeHtml(label)}</strong><small>Frame ${idx}</small></div>
        <span class="marker-time">${formatClock(markerFrame?.t)}</span>
      </div>`;
    }).join("");
    $("#replayMarkers") && ($("#replayMarkers").innerHTML = markers || `<div class="empty-state">No scenario markers.</div>`);
  }

  function renderScribe(forceGenerate = false) {
    if (!state.current) return;
    const textArea = $("#briefText");
    if (textArea && (forceGenerate || !textArea.value.trim())) {
      textArea.value = buildBriefMarkdown();
    }
    $("#briefPreview") && ($("#briefPreview").innerHTML = markdownPreview(textArea?.value || buildBriefMarkdown()));

    const { features, risk, coverage } = state.current;
    const dq = features.dataQuality || {};
    const official = features.officialSwpcScale || gScaleFromKp(features.kp);
    $("#briefEvidenceSummary") && ($("#briefEvidenceSummary").innerHTML = `
      <div><span class="metric-label">Model label</span><strong class="metric-value small">${escapeHtml(modelLabelText(risk.riskLabel))}</strong></div>
      <div><span class="metric-label">Official/Kp context</span><strong class="metric-value small">${escapeHtml(official.code || "unknown")}</strong></div>
      <div><span class="metric-label">Data state</span><strong class="metric-value small">${escapeHtml(dq.shortLabel || dq.label || "—")}</strong></div>
      <div><span class="metric-label">Source mode</span><strong class="metric-value small">${escapeHtml(sourceLabel())}</strong></div>
      <div><span class="metric-label">Mission</span><strong class="metric-value small">${escapeHtml(state.mission.missionName || "Unnamed")}</strong></div>
      <div><span class="metric-label">Coverage</span><strong class="metric-value small">${escapeHtml(coverage.conclusion)}</strong></div>
      <div><span class="metric-label">Range / interval</span><strong class="metric-value small">${escapeHtml((state.current?.dataDefinition?.timeRange?.label || "Range pending") + " / " + (state.current?.dataDefinition?.dataInterval?.label || "interval pending"))}</strong></div>
      <div><span class="metric-label">CloudML</span><strong class="metric-value small">${escapeHtml(state.cloudMlStatus?.label || "Gemini service: not checked")}</strong></div>
    `);
  }


  function markdownPreview(markdown) {
    const lines = markdown.split(/\n/);
    let html = "";
    let inList = false;
    for (const line of lines) {
      if (/^###\s+/.test(line)) {
        if (inList) { html += "</ul>"; inList = false; }
        html += `<h3>${escapeHtml(line.replace(/^###\s+/, ""))}</h3>`;
      } else if (/^##\s+/.test(line)) {
        if (inList) { html += "</ul>"; inList = false; }
        html += `<h2>${escapeHtml(line.replace(/^##\s+/, ""))}</h2>`;
      } else if (/^#\s+/.test(line)) {
        if (inList) { html += "</ul>"; inList = false; }
        html += `<h1>${escapeHtml(line.replace(/^#\s+/, ""))}</h1>`;
      } else if (/^-\s+/.test(line)) {
        if (!inList) { html += "<ul>"; inList = true; }
        html += `<li>${escapeHtml(line.replace(/^-\s+/, ""))}</li>`;
      } else if (line.trim()) {
        if (inList) { html += "</ul>"; inList = false; }
        html += `<p>${escapeHtml(line)}</p>`;
      }
    }
    if (inList) html += "</ul>";
    return html;
  }

  function makeRunId(prefix) {
    const random = (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2, 10)).replace(/-/g, "").slice(0, 12);
    return `${prefix}-${Date.now().toString(36)}-${random}`;
  }

  function latestNumeric(points) {
    const valid = (points || []).filter(p => Number.isFinite(p?.v));
    return valid.length ? valid[valid.length - 1].v : null;
  }

  function firstNumeric(points) {
    const valid = (points || []).filter(p => Number.isFinite(p?.v));
    return valid.length ? valid[0].v : null;
  }

  function metricTrend(points) {
    const valid = (points || []).filter(p => Number.isFinite(p?.v));
    if (valid.length < 2) return { status: "insufficient", first: null, last: latestNumeric(valid), delta: null, direction: "unknown" };
    const first = valid[Math.max(0, Math.floor(valid.length * 0.35) - 1)]?.v ?? valid[0].v;
    const last = valid[valid.length - 1].v;
    const delta = last - first;
    return {
      status: "ok",
      first,
      last,
      delta,
      direction: Math.abs(delta) < 0.05 ? "flat" : delta > 0 ? "rising" : "falling"
    };
  }

  function runRulesModel(features = currentFeatures()) {
    const risk = classifyGeomagnetic(features);
    return {
      schemaVersion: "rules.v1",
      modelRunId: makeRunId("rules"),
      generatedAtUtc: isoNow(),
      thresholdVersion: MODEL_VERSION,
      featureWindowMinutes: features.featureWindowMinutes || featureWindowMinutesForRange(resolveTimeRange(state.analysisSettings), state.analysisSettings),
      riskLabel: risk.riskLabel,
      displayLabel: modelLabelText(risk.riskLabel),
      riskScore: risk.riskScore,
      confidence: risk.confidence,
      firedRules: risk.rules,
      evidence: risk.evidence,
      limitations: [
        "Transparent threshold labels only; not calibrated as an official forecast.",
        "Inputs are limited to the source products shown in the data definition."
      ]
    };
  }

  function runTrendPersistenceModel(series, horizonHours = 0, dataDefinition = null) {
    const trends = {
      kp: metricTrend(series.kp || []),
      bz: metricTrend(series.bz || []),
      bt: metricTrend(series.bt || []),
      speed: metricTrend(series.speed || []),
      density: metricTrend(series.density || []),
      xray: metricTrend(series.xray || [])
    };
    const signals = [];
    if (trends.kp.last !== null) {
      signals.push(`Kp ${trends.kp.direction}${Number.isFinite(trends.kp.delta) ? ` (${trends.kp.delta >= 0 ? "+" : ""}${round(trends.kp.delta, 1)})` : ""}; latest bucket ${round(trends.kp.last, 1)}.`);
    }
    if (trends.bz.last !== null) {
      signals.push(`Bz ${trends.bz.direction}; latest bucket ${round(trends.bz.last, 1)} nT, with metric-default buckets preserving southward minima.`);
    }
    if (trends.speed.last !== null) {
      signals.push(`Solar-wind speed ${trends.speed.direction}; latest bucket ${round(trends.speed.last, 0)} km/s.`);
    }

    let outlook = "neutral";
    let probabilityBand = "unknown";
    if ((trends.kp.last || 0) >= 5 || (trends.bz.last || 0) <= -8 || (trends.speed.last || 0) >= 650) {
      outlook = "disturbed-persistence";
      probabilityBand = "medium";
    } else if (trends.kp.direction === "rising" || trends.speed.direction === "rising" || trends.bz.direction === "falling") {
      outlook = "watch-trend";
      probabilityBand = "lower";
    } else {
      outlook = "quiet-persistence";
      probabilityBand = "lower";
    }

    const horizonPenalty = horizonHours > 72 ? "low" : horizonHours > 24 ? "medium-low" : "medium";
    return {
      schemaVersion: "trendPersistence.v1",
      modelRunId: makeRunId("trend"),
      generatedAtUtc: isoNow(),
      trendWindow: dataDefinition?.timeRange || state.lastDataDefinition?.timeRange || null,
      horizonHours,
      confidence: horizonPenalty,
      outlook,
      probabilityBand,
      trends,
      evidence: signals.length ? signals : ["Insufficient bucketed data for a reliable trend; fallback keeps the forecast conservative."],
      limitations: [
        "Trend persistence is a simple baseline and degrades with longer horizons.",
        "It does not use hidden data or official forecast products outside the listed sources."
      ]
    };
  }

  function scenarioVectorDistance(frame, observed) {
    const terms = [
      [(frame.kp ?? 0) / 9, (observed.kp ?? 0) / 9],
      [(frame.bz ?? 0) / 30, (observed.bz ?? 0) / 30],
      [(frame.speed ?? 0) / 900, (observed.speed ?? 0) / 900],
      [(frame.density ?? 0) / 40, (observed.density ?? 0) / 40],
      [(frame.bt ?? 0) / 40, (observed.bt ?? 0) / 40]
    ];
    return Math.sqrt(terms.reduce((sum, [a, b]) => sum + Math.pow(a - b, 2), 0));
  }

  function runAnalogReplayModel(series, horizonHours = 0) {
    const observed = {
      kp: latestNumeric(series.kp || []),
      bz: latestNumeric(series.bz || []),
      speed: latestNumeric(series.speed || []),
      density: latestNumeric(series.density || []),
      bt: latestNumeric(series.bt || [])
    };

    let best = null;
    Object.keys(SCENARIOS).forEach(name => {
      scenarioBaseData(name).forEach((frame, index) => {
        const distance = scenarioVectorDistance(frame, observed);
        if (!best || distance < best.distance) {
          best = { scenarioName: name, frameIndex: index, distance, frame };
        }
      });
    });

    const probabilityBand = !best ? "unknown" : best.distance < 0.20 ? "medium" : best.distance < 0.38 ? "lower" : "unknown";
    return {
      schemaVersion: "analogReplay.v1",
      modelRunId: makeRunId("analog"),
      generatedAtUtc: isoNow(),
      analogLibraryVersion: "built-in-training-scenarios-v2.1",
      horizonHours,
      match: best ? {
        scenarioName: best.scenarioName,
        frameIndex: best.frameIndex,
        distance: Number(best.distance.toFixed(3)),
        matchedFrame: {
          kp: best.frame.kp,
          bz: best.frame.bz,
          speed: best.frame.speed,
          density: best.frame.density,
          bt: best.frame.bt,
          recentShock: best.frame.recentShock
        }
      } : null,
      probabilityBand,
      evidence: best ? [
        `Closest built-in analog is "${best.scenarioName}" frame ${best.frameIndex} with normalized distance ${best.distance.toFixed(3)}.`,
        "Analog library is small and educational; use it as a pattern comparison, not a forecast source."
      ] : ["No analog match could be computed from the available bucketed inputs."],
      limitations: [
        "Built-in analogs are training scenarios, not a calibrated historical archive.",
        "Long-horizon analog forecasts are experimental until backtested."
      ]
    };
  }


  // Patched by local-ml-logistic-v1: real in-app ML classifier.
  function localMlSigmoid(z) {
    if (z < -50) return 0;
    if (z > 50) return 1;
    return 1 / (1 + Math.exp(-z));
  }

  function localMlBand(probability) {
    if (!Number.isFinite(probability)) return "unknown";
    if (probability >= 0.66) return "higher";
    if (probability >= 0.38) return "medium";
    return "lower";
  }

  function localMlConfidence(trainingRows, validationAccuracy, classBalance, coveragePct = 0) {
    if (trainingRows < 24) return "low";
    let score = 0;
    if (trainingRows >= 240) score += 2;
    else if (trainingRows >= 96) score += 1;
    if (Number.isFinite(validationAccuracy)) {
      if (validationAccuracy >= 0.72) score += 2;
      else if (validationAccuracy >= 0.58) score += 1;
    }
    if (classBalance > 0.05 && classBalance < 0.95) score += 1;
    if (coveragePct >= 70) score += 1;
    else if (coveragePct >= 25) score += 0.5;
    if (score >= 5) return "medium-high";
    if (score >= 3) return "medium";
    if (score >= 1.5) return "medium-low";
    return "low";
  }

  function localMlNearestAtOrBefore(points, t, maxStaleMs = Infinity) {
    const arr = Array.isArray(points) ? points : [];
    let lo = 0;
    let hi = arr.length - 1;
    let best = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const x = Number(arr[mid]?.x);
      if (Number.isFinite(x) && x <= t) {
        best = arr[mid];
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (!best || !Number.isFinite(best.v)) return null;
    if (Number.isFinite(maxStaleMs) && Math.abs(t - best.x) > maxStaleMs) return null;
    return Number(best.v);
  }

  function localMlValuesBetween(points, startMs, endMs) {
    const arr = Array.isArray(points) ? points : [];
    const values = [];
    for (let i = 0; i < arr.length; i += 1) {
      const p = arr[i];
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.v)) continue;
      if (p.x > startMs && p.x <= endMs) values.push(Number(p.v));
    }
    return values;
  }

  function localMlFiniteMax(values) {
    let best = -Infinity;
    for (const value of values || []) if (Number.isFinite(value) && value > best) best = value;
    return Number.isFinite(best) ? best : null;
  }

  function localMlFiniteMin(values) {
    let best = Infinity;
    for (const value of values || []) if (Number.isFinite(value) && value < best) best = value;
    return Number.isFinite(best) ? best : null;
  }

  function localMlUnionTimes(series) {
    const set = new Set();
    ["kp", "kpNow", "kp3h", "bz", "bt", "speed", "density", "xray"].forEach(metric => {
      (series?.[metric] || []).forEach(point => {
        if (Number.isFinite(point?.x)) set.add(point.x);
      });
    });
    return [...set].sort((a, b) => a - b);
  }

  function localMlFeatureAt(series, t, maxStaleMs) {
    const kp = localMlNearestAtOrBefore(series.kp?.length ? series.kp : (series.kp3h || series.kpNow || []), t, maxStaleMs);
    const bz = localMlNearestAtOrBefore(series.bz || [], t, maxStaleMs);
    const bt = localMlNearestAtOrBefore(series.bt || [], t, maxStaleMs);
    const speed = localMlNearestAtOrBefore(series.speed || [], t, maxStaleMs);
    const density = localMlNearestAtOrBefore(series.density || [], t, maxStaleMs);
    const xray = localMlNearestAtOrBefore(series.xray || [], t, maxStaleMs);

    if (![kp, bz, bt, speed, density].every(Number.isFinite)) return null;
    const pressureProxy = Number.isFinite(density) && Number.isFinite(speed)
      ? density * Math.pow(speed / 400, 2)
      : 0;
    const logXray = Number.isFinite(xray) && xray > 0
      ? Math.max(0, Math.min(1, (Math.log10(xray) + 8) / 4))
      : 0;

    return {
      t,
      raw: { kp, bz, bt, speed, density, xray, pressureProxy },
      vector: [
        Math.max(0, Math.min(1, kp / 9)),
        Math.max(0, Math.min(1, Math.abs(Math.min(0, bz)) / 25)),
        Math.max(0, Math.min(1, bt / 35)),
        Math.max(0, Math.min(1, speed / 900)),
        Math.max(0, Math.min(1, density / 40)),
        Math.max(0, Math.min(1, pressureProxy / 100)),
        logXray,
        bz <= -5 ? 1 : 0,
        speed >= 550 ? 1 : 0
      ]
    };
  }

  function localMlLabelAfter(series, t, horizonMs) {
    const end = t + horizonMs;
    const futureKp = localMlValuesBetween(series.kp?.length ? series.kp : (series.kp3h || series.kpNow || []), t, end);
    const futureBz = localMlValuesBetween(series.bz || [], t, end);
    const futureSpeed = localMlValuesBetween(series.speed || [], t, end);
    const futureXray = localMlValuesBetween(series.xray || [], t, end);
    if (!futureKp.length && !futureBz.length && !futureSpeed.length && !futureXray.length) return null;

    const kpMax = localMlFiniteMax(futureKp);
    const bzMin = localMlFiniteMin(futureBz);
    const speedMax = localMlFiniteMax(futureSpeed);
    const xrayMax = localMlFiniteMax(futureXray);
    const positive = (Number(kpMax) >= 5) || (Number(bzMin) <= -8) || (Number(speedMax) >= 650) || (Number(xrayMax) >= 1e-5);
    return {
      y: positive ? 1 : 0,
      future: {
        kpMax: Number.isFinite(kpMax) ? kpMax : null,
        bzMin: Number.isFinite(bzMin) ? bzMin : null,
        speedMax: Number.isFinite(speedMax) ? speedMax : null,
        xrayMax: Number.isFinite(xrayMax) ? xrayMax : null
      }
    };
  }

  function localMlTrainLogistic(rows, epochs = 180, lr = 0.12, l2 = 0.015) {
    const featureCount = rows[0]?.x?.length || 0;
    const weights = new Array(featureCount + 1).fill(0);
    if (!featureCount || !rows.length) return weights;

    for (let epoch = 0; epoch < epochs; epoch += 1) {
      const rate = lr / (1 + epoch / 80);
      for (const row of rows) {
        let z = weights[0];
        for (let j = 0; j < featureCount; j += 1) z += weights[j + 1] * row.x[j];
        const p = localMlSigmoid(z);
        const err = p - row.y;
        weights[0] -= rate * err;
        for (let j = 0; j < featureCount; j += 1) {
          weights[j + 1] -= rate * (err * row.x[j] + l2 * weights[j + 1]);
        }
      }
    }
    return weights;
  }

  function localMlPredict(weights, vector) {
    if (!Array.isArray(weights) || !Array.isArray(vector) || weights.length < vector.length + 1) return null;
    let z = weights[0];
    for (let i = 0; i < vector.length; i += 1) z += weights[i + 1] * vector[i];
    return localMlSigmoid(z);
  }

  function localMlEvaluate(rows, weights) {
    if (!rows.length) return { validationRows: 0, validationAccuracy: null, validationBrier: null };
    let correct = 0;
    let brier = 0;
    rows.forEach(row => {
      const p = localMlPredict(weights, row.x);
      if (!Number.isFinite(p)) return;
      if ((p >= 0.5 ? 1 : 0) === row.y) correct += 1;
      brier += Math.pow(p - row.y, 2);
    });
    return {
      validationRows: rows.length,
      validationAccuracy: Number((correct / rows.length).toFixed(3)),
      validationBrier: Number((brier / rows.length).toFixed(3))
    };
  }

  function runLocalMlLogisticModel(series, horizonHours = 0, dataDefinition = null) {
    const effectiveHorizonHours = Number(horizonHours) > 0 ? Number(horizonHours) : 3;
    const horizonMs = Math.max(15 * 60000, effectiveHorizonHours * 3600000);
    const bucketMs = Number(dataDefinition?.dataInterval?.bucketMs) || 3600000;
    const maxStaleMs = Math.max(3 * bucketMs, 6 * 3600000);
    const times = localMlUnionTimes(series || {});
    const lastTime = times.length ? times[times.length - 1] : null;
    const coverageValues = Object.values(dataDefinition?.sourceCoverage || {})
      .map(item => Number(item?.coveragePct))
      .filter(Number.isFinite);
    const coveragePct = coverageValues.length
      ? Math.round(coverageValues.reduce((a, b) => a + b, 0) / coverageValues.length)
      : 0;

    const rows = [];
    for (const t of times) {
      if (!Number.isFinite(t) || (lastTime && t + horizonMs > lastTime)) continue;
      const feature = localMlFeatureAt(series, t, maxStaleMs);
      if (!feature) continue;
      const label = localMlLabelAfter(series, t, horizonMs);
      if (!label) continue;
      rows.push({ t, x: feature.vector, y: label.y, raw: feature.raw, future: label.future });
    }

    const latestFeature = lastTime ? localMlFeatureAt(series, lastTime, maxStaleMs) : null;
    const base = {
      schemaVersion: LOCAL_ML_MODULE_VERSION,
      modelRunId: makeRunId("localml"),
      generatedAtUtc: isoNow(),
      provider: "local-in-app",
      algorithm: "regularized-logistic-regression",
      role: "alternative-ml-model",
      target: "Disturbance proxy within horizon: Kp >= 5, Bz <= -8 nT, solar-wind speed >= 650 km/s, or GOES X-ray >= 1e-5 W/m².",
      horizonHours: effectiveHorizonHours,
      noExternalApiKey: true,
      keyExposure: "none; trained and executed locally from selected archive rows",
      limitations: [
        "Educational machine-learning classifier only; not calibrated for operational forecasting.",
        "Training labels are derived from the selected historical archive window and can be sparse when coverage is thin.",
        "No provider key is used and no source rows are sent to an AI service by this local model."
      ]
    };

    const positives = rows.filter(row => row.y === 1).length;
    const negatives = rows.length - positives;
    if (!latestFeature || rows.length < 24 || positives < 2 || negatives < 2) {
      return {
        ...base,
        status: "insufficient-training-data",
        probability: null,
        probabilityBand: "unknown",
        confidence: "low",
        training: { rows: rows.length, positives, negatives },
        validation: { validationRows: 0, validationAccuracy: null, validationBrier: null },
        latestFeature: latestFeature?.raw || null,
        evidence: [
          `Local ML needs at least 24 labelled training windows and both quiet/disturbed examples; available rows=${rows.length}, positives=${positives}, negatives=${negatives}.`,
          "Try a longer archive window, a larger NOAA/NCEI backfill cap, or a shorter backtest horizon."
        ]
      };
    }

    const split = Math.max(16, Math.floor(rows.length * 0.75));
    const trainRows = rows.slice(0, split);
    const validationRows = rows.slice(split);
    const evalWeights = localMlTrainLogistic(trainRows, 140, 0.12, 0.02);
    const validation = localMlEvaluate(validationRows, evalWeights);

    const finalWeights = localMlTrainLogistic(rows, 180, 0.10, 0.018);
    const probability = localMlPredict(finalWeights, latestFeature.vector);
    const band = localMlBand(probability);
    const classBalance = positives / Math.max(1, rows.length);
    const confidence = localMlConfidence(rows.length, validation.validationAccuracy, classBalance, coveragePct);

    const featureNames = ["kp", "southwardBzAbs", "bt", "speed", "density", "pressureProxy", "logXray", "bzBelowMinus5", "speedAbove550"];
    const coefficients = Object.fromEntries(featureNames.map((name, index) => [name, Number((finalWeights[index + 1] || 0).toFixed(4))]));
    return {
      ...base,
      status: "ok",
      probability: Number(probability.toFixed(3)),
      probabilityBand: band,
      confidence,
      training: {
        rows: rows.length,
        positives,
        negatives,
        positiveRate: Number(classBalance.toFixed(3)),
        firstTrainingUtc: new Date(rows[0].t).toISOString(),
        lastTrainingUtc: new Date(rows[rows.length - 1].t).toISOString()
      },
      validation,
      latestFeature: Object.fromEntries(Object.entries(latestFeature.raw).map(([key, value]) => [key, Number.isFinite(value) ? Number(value.toFixed(6)) : null])),
      coefficients,
      intercept: Number((finalWeights[0] || 0).toFixed(4)),
      evidence: [
        `Local logistic ML trained on ${rows.length} labelled historical windows (${positives} disturbed, ${negatives} quiet).`,
        `Latest local ML probability=${Math.round(probability * 100)}% (${band}); validation accuracy=${validation.validationAccuracy ?? "n/a"}, Brier=${validation.validationBrier ?? "n/a"}.`,
        "Model ran fully inside the app with no external API key and no provider request."
      ]
    };
  }


  function runAiNarrativeSupportModel(models) {
    const ruleLabel = models?.rules?.displayLabel || "unknown";
    const trend = models?.trend?.outlook || "neutral";
    const analog = models?.analog?.match?.scenarioName || "no analog";
    return {
      schemaVersion: "aiNarrative.v1",
      modelRunId: makeRunId("narrative"),
      generatedAtUtc: isoNow(),
      role: "support",
      output: [
        `Current deterministic label: ${ruleLabel}.`,
        `Trend baseline: ${trend}.`,
        `Analog context: ${analog}.`,
        "Narration summarizes validated model outputs only and is separate from the required CloudML Gemini forecaster."
      ],
      limitations: ["Plain-language explanation only; no new measurements or operational advice are introduced."]
    };
  }

  function modelAgreementValue(model, eventKind) {
    if (!model) return "not-run";
    if (model?.schemaVersion === LOCAL_ML_MODULE_VERSION) {
      if (model.status && model.status !== "ok") return "neutral";
      if (eventKind === "disturbed" && ["medium", "higher"].includes(model.probabilityBand)) return "supports";
      if (eventKind === "quiet" && ["lower"].includes(model.probabilityBand) && Number(model.probability) < 0.35) return "supports";
      return "neutral";
    }
    const text = JSON.stringify(model).toLowerCase();
    if (eventKind === "disturbed" && /storm|elevated|watch|disturbed|threshold|kp [5-9]|southward|high speed/.test(text)) return "supports";
    if (eventKind === "quiet" && /calm|quiet/.test(text)) return "supports";
    return "neutral";
  }

  function runEnsembleReconcilerModel(models, dataDefinition, aiForecast = null) {
    const eventKind = models?.rules?.riskLabel === "CALM" ? "quiet" : "disturbed";
    const cloudMlAgreement = aiForecast
      ? modelAgreementValue(aiForecast, eventKind)
      : models?.cloudmlGemini
        ? modelAgreementValue(models.cloudmlGemini, eventKind)
        : "not-run";
    const providerMlAgreement = models?.geminiProviderMl ? modelAgreementValue(models.geminiProviderMl, eventKind) : "not-run";
    const agreement = {
      "rules.v1": modelAgreementValue(models.rules, eventKind),
      "trendPersistence.v1": modelAgreementValue(models.trend, eventKind),
      "analogReplay.v1": modelAgreementValue(models.analog, eventKind),
      [GEMINI_PROVIDER_ML_MODULE_VERSION]: providerMlAgreement,
      [CLOUDML_MODULE_VERSION]: cloudMlAgreement
    };
    const supportCount = Object.values(agreement).filter(value => value === "supports").length;
    const finalBand = supportCount >= 4 ? "higher" : supportCount >= 2 ? "medium" : supportCount === 1 ? "lower" : "unknown";
    const includesProviderMl = Boolean(models?.geminiProviderMl);
    return {
      schemaVersion: "ensembleReconciler.v1",
      modelRunId: makeRunId("ensemble"),
      generatedAtUtc: isoNow(),
      mode: aiForecast ? "deterministic-plus-gemini-provider-ml-plus-ai-explanation" : includesProviderMl ? "deterministic-plus-gemini-provider-ml" : "deterministic-only",
      includesCloudMl: Boolean(aiForecast),
      includesProviderMl,
      weights: {
        "rules.v1": 0.24,
        "trendPersistence.v1": 0.18,
        "analogReplay.v1": 0.12,
        [GEMINI_PROVIDER_ML_MODULE_VERSION]: includesProviderMl ? 0.26 : 0,
        [CLOUDML_MODULE_VERSION]: aiForecast ? 0.20 : 0
      },
      agreement,
      finalEducationalOutlookBand: finalBand,
      disagreements: Object.entries(agreement).filter(([, value]) => value === "contradicts").map(([key]) => key),
      coverageWarnings: dataDefinition?.coverageWarnings || [],
      limitations: [
        "Educational ensemble only; long-horizon claims remain experimental until backtested/calibrated.",
        includesProviderMl
          ? "Gemini provider ML returned a backend structured classifier output; GEMINI_API_KEY stayed in the backend/main process."
          : "Gemini provider ML did not run.",
        aiForecast
          ? "Gemini AI explanation was schema-validated before this after-AI ensemble was computed."
          : "Narrative AI explanation is not included until a valid backend response returns."
      ]
    };
  }

  function selectedRangeFeatures(bundle) {
    const series = bundle?.selectedSeries || {};
    const rawSeries = bundle?.rawSeries || {};
    const dd = bundle?.dataDefinition || buildCurrentAnalysisBundle(bundle?.settings || state.analysisSettings).dataDefinition;
    const settings = bundle?.settings || state.analysisSettings;
    const windowMinutes = Number(dd.featureWindow?.effectiveMinutes || dd.featureWindow?.minutes) || featureWindowMinutesForRange(resolveTimeRange(settings), settings);

    const latestMs = (...groups) => {
      const times = groups
        .flatMap(group => (Array.isArray(group) ? group : []))
        .map(pointTimeMs)
        .filter(Number.isFinite);
      return times.length ? Math.max(...times) : null;
    };

    const evidenceEndMs = latestMs(series.kp, series.kpNow, series.kp3h, series.bz, series.bt, series.speed, series.density, series.xray)
      || Date.parse(dd.timeRange?.endUtc || "")
      || Date.now();
    const inWindow = points => {
      const windowed = pointsWithin(points || [], evidenceEndMs, windowMinutes);
      return windowed.length ? windowed : (points || []);
    };
    const seriesFor = (...names) => {
      for (const name of names) {
        if (Array.isArray(series[name]) && series[name].length) return series[name];
      }
      return [];
    };
    const meanOf = points => aggregateValues((points || []).map(p => p.v), "mean");
    const medianOf = points => aggregateValues((points || []).map(p => p.v), "median");

    const kpSeries = seriesFor("kp", "kpNow", "kp3h");
    const bzSeries = seriesFor("bz");
    const btSeries = seriesFor("bt");
    const speedSeries = seriesFor("speed");
    const densitySeries = seriesFor("density");
    const xraySeries = seriesFor("xray");

    const kpWindow = inWindow(kpSeries);
    const bzWindow = inWindow(bzSeries);
    const btWindow = inWindow(btSeries);
    const speedWindow = inWindow(speedSeries);
    const densityWindow = inWindow(densitySeries);
    const xrayWindow = inWindow(xraySeries);

    const kpLatest = latestNumeric(kpSeries);
    const kpMaxWindow = maxValue(kpWindow);
    const kpFirst = firstNumeric(kpWindow);
    const kpDelta = Number.isFinite(kpLatest) && Number.isFinite(kpFirst) ? kpLatest - kpFirst : null;

    const bzLatest = latestNumeric(bzSeries);
    const bzMinWindow = minValue(bzWindow);
    const bzContinuity = southwardDuration(bzWindow, -5, 8, true);

    const speedLatest = latestNumeric(speedSeries);
    const speedMeanWindow = meanOf(speedWindow);
    const speedFirst = firstNumeric(speedWindow);
    const speedDelta = Number.isFinite(speedLatest) && Number.isFinite(speedFirst) ? speedLatest - speedFirst : null;

    const densityLatest = latestNumeric(densitySeries);
    const densityMedianWindow = medianOf(densityWindow);
    const btLatest = latestNumeric(btSeries);
    const btMaxWindow = maxValue(btWindow);
    const xrayLatest = latestNumeric(xraySeries);
    const xrayPeakWindow = maxValue(xrayWindow);

    const sourceType = series._sourceType || rawSeries._sourceType || dd.sourceMode?.sourceType || state.mode;
    const sourceMode = dd.sourceMode?.mode || (sourceType === "simulation" ? "manual" : sourceType);
    const dataQuality = series._dataQuality || rawSeries._dataQuality || (
      sourceType === "live"
        ? overallCriticalFeedQuality(state.feedQuality)
        : sourceType === "replay"
          ? replayDataQuality(scenarioWorkingData()[state.replay.index])
          : manualDataQuality()
    );
    const feedQuality = series._feedQuality || rawSeries._feedQuality || state.feedQuality;
    const shockContext = series._shockContext || rawSeries._shockContext || state.shockContext || (
      sourceType === "live"
        ? deriveRecentShockContext(state.swpcAlerts || [])
        : { active: sourceType === "replay" ? Boolean(replayFeatures().recentShock) : Boolean(state.manual.recentShock), source: sourceType === "replay" ? "Replay training scenario" : "Demo/manual simulation", time: null, title: "", snippet: sourceType === "live" ? "No recent shock/CME-arrival context found." : "Simulated/replay context flag." }
    );

    const criticalCoverage = ["kp", "bz", "speed"].map(key => dd.sourceCoverage?.[key]).filter(Boolean);
    const allCoverage = Object.values(dd.sourceCoverage || {});
    const coveragePct = allCoverage.length
      ? Math.round(allCoverage.reduce((sum, c) => sum + (Number(c.coveragePct) || 0), 0) / allCoverage.length)
      : 0;
    const missingCriticalFeeds = criticalCoverage
      .filter(c => ["missing", "thin"].includes(c.status))
      .map(c => c.feedKey || c.field || "critical feed");
    const coverageStatus = allCoverage.some(c => c.status === "missing")
      ? "missing"
      : allCoverage.some(c => c.status === "thin")
        ? "thin"
        : allCoverage.some(c => c.status === "partial")
          ? "partial"
          : allCoverage.length
            ? "full"
            : "unknown";

    const timestampUtc = new Date(evidenceEndMs).toISOString();
    const pressureProxyLatest = Number.isFinite(densityLatest) && Number.isFinite(speedLatest)
      ? densityLatest * Math.pow(speedLatest / 400, 2)
      : null;
    const latestSample = {
      timestampUtc,
      kp: kpLatest,
      bz: bzLatest,
      speed: speedLatest,
      density: densityLatest,
      bt: btLatest,
      xrayFlux: xrayLatest
    };

    const featureVector = {
      schemaVersion: "featureVector.v2",
      kpLatest,
      kpMaxWindow,
      kpDelta,
      kpSlope: kpDelta === null ? null : kpDelta / Math.max(1, windowMinutes),
      bzLatest,
      bzMinWindow,
      bzSouthwardDurationMin: bzContinuity.minutes,
      bzGapCount: bzContinuity.gapCount,
      speedLatest,
      speedMeanWindow,
      speedDelta,
      densityLatest,
      densityMedianWindow,
      btLatest,
      btMaxWindow,
      xrayPeakWindow,
      xrayClass: xrayClass(xrayPeakWindow),
      pressureProxyLatest,
      coverageStatus: dataQuality?.status || "unknown",
      coverageStatus,
      coveragePct,
      missingCriticalFeeds,
      sourceMode,
      sourceType,
      featureWindowMinutes: windowMinutes,
      featureWindowClamped: Boolean(dd.featureWindow?.clamped)
    };

    return {
      kp: kpLatest,
      kpMaxWindow,
      kpSource: series._kpSource || rawSeries._kpSource || (sourceType === "live" ? "Selected-window live Kp" : "Selected-window Kp"),
      speed: speedLatest,
      speedMeanWindow,
      density: densityMedianWindow ?? densityLatest,
      densityLatest,
      bzMin: bzMinWindow ?? bzLatest,
      bzLatest,
      bzDuration: bzContinuity.minutes,
      bzGapCount: bzContinuity.gapCount,
      btMax: btMaxWindow ?? btLatest,
      btLatest,
      xrayFlux: xrayPeakWindow ?? xrayLatest,
      recentShock: Boolean(shockContext?.active),
      shockContext,
      swpcAlerts: rawSeries._swpcAlerts || series._swpcAlerts || state.swpcAlerts || [],
      timestamp: timestampUtc,
      mode: sourceMode,
      dataQuality,
      feedQuality,
      officialSwpcScale: gScaleFromKp(kpLatest),
      radioBlackoutContext: rScaleFromXrayFlux(xrayPeakWindow ?? xrayLatest),
      modelVersion: MODEL_VERSION,
      featureWindowMinutes: windowMinutes,
      featureWindowPreset: dd.featureWindow?.preset || "auto",
      featureWindowClamped: Boolean(dd.featureWindow?.clamped),
      latestSample,
      featureVector
    };
  }

  function buildAnalysisContext(settings = state.analysisSettings, options = {}) {
    const normalized = normalizeAnalysisSettings(settings);
    const bundle = buildCurrentAnalysisBundle(normalized);
    const features = selectedRangeFeatures(bundle);
    const risk = classifyGeomagnetic(features);
    const hazards = buildHazardState(features, risk);
    const coverage = coverageCheck(state.mission, hazards);
    const impacts = buildImpacts(state.mission, risk, coverage);
    const actions = recommendedActions(state.mission, risk, coverage, features);
    const gate = trainingGate(risk, coverage, state.mission, features);
    const runAtUtc = options.runAtUtc || isoNow();
    const runId = options.runId || state.analysisContext?.runId || makeRunId("analysis");
    const context = {
      schemaVersion: "analysisContext.v1",
      runId,
      runAtUtc,
      sourceMode: state.mode,
      sourceLabel: sourceLabel(),
      dataDefinition: bundle.dataDefinition,
      selectedSeries: bundle.selectedSeries,
      latestSample: features.latestSample || {
        timestampUtc: features.timestamp,
        kp: features.kp ?? null,
        bz: features.bzLatest ?? features.bzMin ?? null,
        speed: features.speed ?? null,
        density: features.densityLatest ?? features.density ?? null,
        bt: features.btLatest ?? features.btMax ?? null,
        xrayFlux: features.xrayFlux ?? null
      },
      featureVector: features.featureVector || {},
      features,
      deterministicModels: options.deterministicModels || state.lastDeterministicModels || null,
      aiForecast: options.aiForecast === undefined ? (state.analysisDirty ? null : state.cloudMlForecast || null) : options.aiForecast,
      risk,
      hazards,
      coverage,
      impacts,
      actions,
      gate,
      settings: normalized,
      sourceEvidenceHash: analysisEvidenceHash(bundle),
      uiState: {
        stale: Boolean(state.analysisDirty),
        loading: Boolean(state.loading?.analysis),
        error: null
      }
    };
    return { context, bundle };
  }

  function applyAnalysisContext(context, options = {}) {
    if (!context) return null;
    context.uiState = {
      stale: Boolean(state.analysisDirty),
      loading: Boolean(state.loading?.analysis),
      error: null,
      ...(context.uiState || {})
    };
    state.analysisContext = context;
    state.current = {
      features: context.features,
      risk: context.risk,
      hazards: context.hazards,
      coverage: context.coverage,
      impacts: context.impacts,
      actions: context.actions,
      gate: context.gate,
      dataDefinition: context.dataDefinition,
      deterministicModels: context.deterministicModels || null,
      cloudMlForecast: context.aiForecast || null,
      analysisContext: {
        schemaVersion: context.schemaVersion,
        runId: context.runId,
        runAtUtc: context.runAtUtc,
        sourceEvidenceHash: context.sourceEvidenceHash,
        stale: Boolean(context.uiState?.stale)
      }
    };
    if (options.persist) {
      writeStore("shield.analysisContext", context);
    }
    return state.current;
  }

  function persistAnalysisContext(context) {
    if (!context) return;
    state.analysisContext = context;
    writeStore("shield.analysisContext", context);
  }

  function buildDeterministicModels(bundle, context = null) {
    const horizonHours = Number(bundle?.settings?.outlookHorizonHours) || 0;
    const features = context?.features || selectedRangeFeatures(bundle);
    const models = {
      rules: runRulesModel(features),
      trend: runTrendPersistenceModel(bundle.selectedSeries, horizonHours, bundle.dataDefinition),
      analog: runAnalogReplayModel(bundle.selectedSeries, horizonHours),
      localMl: runLocalMlLogisticModel(bundle.selectedSeries, horizonHours, bundle.dataDefinition)
    };
    models.ensemble = runEnsembleReconcilerModel(models, bundle.dataDefinition, null);
    models.aiNarrative = runAiNarrativeSupportModel(models);
    state.lastDeterministicModels = models;
    writeStore("shield.lastDeterministicModels", models);
    return models;
  }

  function providerMlNotRunReason() {
    const horizonHours = Number(state.analysisSettings?.outlookHorizonHours || 0);
    const mode = state.analysisSettings?.analysisMode || "ensemble";
    const status = state.cloudMlStatus?.status || "not-checked";
    if (horizonHours <= 0 && (mode === "geminiProviderMl" || mode === "ensemble" || mode === "cloudmlGemini")) {
      return "Not started — backtest horizon is off";
    }
    if (status === "not-configured") return "Not configured — GEMINI_API_KEY missing";
    if (status === "failed") return "Not run — service/status check failed";
    if (mode === "localMl") return "Not requested — local ML mode selected";
    if (!["geminiProviderMl", "ensemble"].includes(mode)) return "Not requested by selected method";
    return "Not run yet";
  }

  function providerMlNotRunHint() {
    const horizonHours = Number(state.analysisSettings?.outlookHorizonHours || 0);
    const mode = state.analysisSettings?.analysisMode || "ensemble";
    const detail = state.cloudMlStatus?.detail || state.cloudMlStatus?.error || "";
    if (detail) return String(detail);
    if (horizonHours <= 0) return "Choose a backtest horizon such as 3h, 6h, or 24h, then run historical analysis to start Gemini provider ML.";
    if (!["geminiProviderMl", "ensemble"].includes(mode)) return "Select Gemini provider ML or ensemble mode to request this provider-backed classifier.";
    if (state.cloudMlStatus?.status === "not-configured") return "Set GEMINI_API_KEY in the Electron main-process environment before launching the app.";
    return "Click Run historical analysis after loading archive coverage; provider ML returns probability, band, confidence, contributors, rationale, and uncertainty.";
  }

  function deterministicCardsHtml(bundle, models) {
    const dd = bundle?.dataDefinition || state.analysisContext?.dataDefinition || state.lastDataDefinition || buildCurrentAnalysisBundle().dataDefinition;
    const ensembleMode = models?.ensemble?.includesCloudMl ? "after AI reconciliation" : models?.ensemble?.includesProviderMl ? "deterministic + Gemini provider ML" : "deterministic ensemble only";
    return [
      `<div class="analysis-card">
        <strong>dataDefinition.v2</strong>
        <small>${escapeHtml(dd.timeRange.label)} · ${escapeHtml(dd.dataInterval.label)} · feature ${escapeHtml(String(dd.featureWindow.effectiveMinutes))} min</small>
        <p>${escapeHtml((dd.coverageWarnings || [])[0] || "Selected evidence window, interval, feature window, coverage, and horizon captured for this run.")}</p>
      </div>`,
      `<div class="analysis-card">
        <strong>rules.v1</strong>
        <small>${escapeHtml(models?.rules?.displayLabel || "Rules pending")} · score ${escapeHtml(round(models?.rules?.riskScore, 1))}</small>
        <p>${escapeHtml(models?.rules?.firedRules?.length ? models.rules.firedRules.join("; ") : "No threshold rules fired.")}</p>
      </div>`,
      `<div class="analysis-card">
        <strong>trendPersistence.v1</strong>
        <small>${escapeHtml(models?.trend?.outlook || "trend pending")} · band ${escapeHtml(models?.trend?.probabilityBand || "unknown")}</small>
        <p>${escapeHtml((models?.trend?.evidence || [])[0] || "Trend baseline ready.")}</p>
      </div>`,
      `<div class="analysis-card">
        <strong>analogReplay.v1</strong>
        <small>${models?.analog?.match ? escapeHtml(models.analog.match.scenarioName) : "No match"} · band ${escapeHtml(models?.analog?.probabilityBand || "unknown")}</small>
        <p>${escapeHtml((models?.analog?.evidence || [])[0] || "Analog baseline ready.")}</p>
      </div>`,
      `<div class="analysis-card forecast-band ${escapeHtml(models?.localMl?.probabilityBand || "unknown")}">
        <strong>localMlLogistic.v1</strong>
        <small>${models?.localMl?.status === "ok" ? `p=${Math.round(Number(models.localMl.probability || 0) * 100)}% · band ${escapeHtml(models.localMl.probabilityBand || "unknown")} · confidence ${escapeHtml(models.localMl.confidence || "low")}` : escapeHtml(models?.localMl?.status || "not run")}</small>
        <p>${escapeHtml((models?.localMl?.evidence || ["Local ML trains in-app from the selected historical archive rows; no provider key or network call is used."])[0])}</p>
        <p class="tiny-note">Runs fully in-app; no Gemini/API key required.</p>
      </div>`,
      `<div class="analysis-card forecast-band ${escapeHtml(models?.geminiProviderMl?.probabilityBand || "unknown")}">
        <strong>geminiProviderMl.v1</strong>
        <small>${models?.geminiProviderMl ? `p=${Math.round((models.geminiProviderMl.probability || 0) * 100)}% · band ${escapeHtml(models.geminiProviderMl.probabilityBand || "unknown")} · confidence ${escapeHtml(models.geminiProviderMl.confidence || "low")}` : escapeHtml(providerMlNotRunReason())}</small>
        <p>${escapeHtml((models?.geminiProviderMl?.topContributors || models?.geminiProviderMl?.evidence || [providerMlNotRunHint()])[0])}</p>
        <p class="tiny-note">Provider call is backend/main-process only; renderer never receives GEMINI_API_KEY.</p>
      </div>`,
      `<div class="analysis-card forecast-band ${escapeHtml(models?.ensemble?.finalEducationalOutlookBand || "unknown")}">
        <strong>ensembleReconciler.v1</strong>
        <small>${escapeHtml(ensembleMode)} · educational band ${escapeHtml(models?.ensemble?.finalEducationalOutlookBand || "unknown")}</small>
        <p>${escapeHtml((models?.ensemble?.limitations || [CLOUDML_MANDATORY_LIMIT])[1] || CLOUDML_MANDATORY_LIMIT)}</p>
      </div>`
    ].join("");
  }

  function cloudMlForecastCardsHtml(forecast) {
    if (!forecast) {
      return `<div class="analysis-card forecast-band unknown">
        <strong>AI explanation</strong>
        <small>${escapeHtml(state.cloudMlStatus?.label || "Off / not configured / not run")}</small>
        <p>Gemini explanation is optional. To run it, select “AI explanation / backtest note”, choose a non-zero backtest horizon, and run historical analysis. Local ML and deterministic cards remain visible when the provider explanation is off or unavailable.</p>
      </div>`;
    }
    const eventsHtml = forecast.possibleEvents.length
      ? forecast.possibleEvents.map(event => `
        <div class="analysis-card forecast-band ${escapeHtml(event.probabilityBand)}">
          <strong>${escapeHtml(event.eventType)}</strong>
          <small>${escapeHtml(event.probabilityBand)} · confidence in available evidence ${escapeHtml(event.confidence)}</small>
          <p>${escapeHtml(event.plainLanguage)}</p>
          <ul>${(event.evidence || []).map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
        </div>
      `).join("")
      : `<div class="empty-state">Gemini returned no threshold-relevant possible events for the selected horizon.</div>`;

    const uncertaintyHtml = `
      <div class="analysis-card forecast-band unknown">
        <strong>AI uncertainty and limits</strong>
        <small>${escapeHtml(forecast.inputSummary?.timeRangeLabel || state.lastDataDefinition?.timeRange?.label || "Selected range")} · horizon ${escapeHtml(outlookHorizonLabel(forecast.forecastHorizonHours))}</small>
        <ul>${(forecast.uncertainty || []).concat([forecast.mandatoryLimit]).map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>`;
    return eventsHtml + uncertaintyHtml;
  }

  function renderDeterministicAnalysis(bundle, models, context = state.analysisContext) {
    const target = $("#cloudMlForecastCards");
    if (target) {
      const dd = bundle?.dataDefinition || context?.dataDefinition || state.lastDataDefinition || buildCurrentAnalysisBundle().dataDefinition;
      target.dataset.stale = String(Boolean(state.analysisDirty));
      target.innerHTML = [
        analysisRunStampHtml(dd, bundle?.settings || context?.settings || state.analysisSettings, state.lastAnalysisRun),
        deterministicCardsHtml({ dataDefinition: dd }, models),
        cloudMlForecastCardsHtml(context?.aiForecast || state.cloudMlForecast || null)
      ].join("");
    }
    renderCloudMlProvenance(context?.aiForecast || state.cloudMlForecast, bundle?.dataDefinition || context?.dataDefinition, models);
    renderAnalysisToolbar();
  }

  async function updateNowAndOutlook(options = {}) {
    // Patched by 2026-09-01.gemini-provider-ml-v1: deterministic + Gemini provider ML + optional AI explanation.
    if (state.loading?.analysis) {
      showToast("Historical archive analysis is already running.");
      return state.lastDeterministicModels || null;
    }

    const runToken = ++state.analysisRunToken;
    setAnalysisLoading(true, "Loading archive window, then running historical analysis…");

    try {
      if (options.revealResults !== false && state.page !== "dashboard") switchPage("dashboard");
      await loadHistoricalWindow({ silent: true, markDirty: false, recompute: false });

      state.cloudMlForecast = null;
      state.providerMlForecast = null;
      if (state.current) {
        state.current.cloudMlForecast = null;
        state.current.providerMlForecast = null;
      }
      writeStore("shield.cloudMlForecast", null);
      writeStore("shield.providerMlForecast", null);

      const runAtUtc = isoNow();
      const { context, bundle } = buildAnalysisContext(state.analysisSettings, {
        runId: makeRunId("analysis"),
        runAtUtc,
        aiForecast: null,
        providerMlForecast: null
      });
      context.uiState.loading = true;
      context.uiState.stale = false;
      applyAnalysisContext(context, { persist: false });

      const models = buildDeterministicModels(bundle, context);
      let activeModels = models;
      context.deterministicModels = activeModels;
      context.uiState.loading = false;
      context.uiState.stale = false;
      applyAnalysisContext(context, { persist: true });

      const runRecord = recordAnalysisRun(bundle, activeModels, context);
      renderAll();
      renderDeterministicAnalysis(bundle, activeModels, context);
      addAudit("ANALYSIS", "Historical archive analysis completed.", {
        runId: runRecord.runId,
        dataDefinition: bundle.dataDefinition,
        sourceEvidenceHash: runRecord.sourceEvidenceHash,
        settings: runRecord.settings,
        modelRunIds: runRecord.modelRunIds,
        analysisAsOfUtc: context.analysisAsOfUtc,
        archiveAsOfUtc: context.archiveAsOfUtc,
        futureRowsExcludedFromInputs: true,
        currentDataExcluded: true
      }, { silent: true });

      requestAnimationFrame(() => {
        $("#cloudMlForecasterPanel")?.scrollIntoView({ block: "start", behavior: options.instantScroll ? "auto" : "smooth" });
      });

      const mode = state.analysisSettings.analysisMode;
      const wantsProviderMl = Boolean(options.forceProviderMl || mode === "geminiProviderMl" || mode === "ensemble");
      const wantsCloudMlExplanation = Boolean(state.analysisSettings.cloudMlEnabled || options.forceCloudMl || mode === "cloudmlGemini" || mode === "aiNarrative");

      if (!bundle.dataDefinition.outlook.horizonHours && (wantsProviderMl || wantsCloudMlExplanation) && mode !== "aiNarrative") {
        setCloudMlStatus("fallback", "Gemini AI: not started · backtest horizon off", { route: "/api/provider-ml/forecast" });
        renderDeterministicAnalysis(bundle, activeModels, context);
        setAnalysisStatus("Historical archive analysis updated; choose a backtest horizon for Gemini provider ML / AI explanation.");
        showToast("Historical analysis updated. Backtest horizon is off, so Gemini provider AI was not started.");
        return activeModels;
      }

      if (wantsProviderMl) {
        try {
          const providerMl = await runGeminiProviderMlForecast(bundle, activeModels, { runToken, context });
          if (providerMl && runToken === state.analysisRunToken) {
            activeModels = state.lastDeterministicModels || activeModels;
            context.providerMlForecast = providerMl;
            context.deterministicModels = activeModels;
            context.uiState.stale = false;
            applyAnalysisContext(context, { persist: true });
            renderDeterministicAnalysis(bundle, activeModels, context);
            setAnalysisStatus("Historical archive analysis updated with Gemini provider ML classifier.");
          }
        } catch (error) {
          if (runToken === state.analysisRunToken) {
            context.providerMlForecast = null;
            context.uiState.error = String(error?.message || error);
            context.deterministicModels = activeModels;
            applyAnalysisContext(context, { persist: true });
            setCloudMlStatus("fallback", "Gemini provider ML: fallback · deterministic models shown", { detail: String(error?.message || error), route: "/api/provider-ml/forecast" });
            renderDeterministicAnalysis(bundle, activeModels, context);
            showToast("Gemini provider ML fallback displayed; deterministic historical analysis remains available.");
          }
        }
      }

      if (!wantsCloudMlExplanation) {
        setAnalysisStatus(wantsProviderMl ? "Historical archive analysis updated with Gemini provider ML path." : "Historical archive analysis updated with deterministic models.");
        showToast(wantsProviderMl ? "Gemini provider ML path updated." : "Historical archive analysis updated.");
        return activeModels;
      }

      try {
        const forecast = await runCloudMlForecast(bundle, activeModels, { runToken, context });
        if (forecast && runToken === state.analysisRunToken) {
          context.aiForecast = forecast;
          context.deterministicModels = state.lastDeterministicModels || activeModels;
          context.uiState.stale = false;
          applyAnalysisContext(context, { persist: true });
          renderCloudMlForecast(forecast);
          setAnalysisStatus("Historical archive analysis updated with validated Gemini AI explanation.");
        }
      } catch (error) {
        if (runToken === state.analysisRunToken) {
          context.aiForecast = null;
          context.uiState.error = String(error?.message || error);
          context.deterministicModels = state.lastDeterministicModels || activeModels;
          applyAnalysisContext(context, { persist: true });
          renderCloudMlFallback(error, bundle, context.deterministicModels);
          setAnalysisStatus("Historical archive analysis updated; AI explanation fallback shown.");
          showToast("AI fallback displayed; deterministic/Gemini-provider-ML historical analysis remains available.");
        }
      }

      return state.lastDeterministicModels || activeModels;
    } catch (error) {
      if (runToken === state.analysisRunToken) renderAnalysisError(error);
      return null;
    } finally {
      if (runToken === state.analysisRunToken) setAnalysisLoading(false);
      requestAnimationFrame(measureStickyOffsets);
    }
  }

  async function runSelectedAnalysis(options = {}) {
    return updateNowAndOutlook(options);
  }

  function validateCloudMlForecastSemantics(forecast, context = state.analysisContext) {
    const dd = context?.dataDefinition || state.lastDataDefinition;
    const horizonHours = Number(forecast?.forecastHorizonHours ?? dd?.outlook?.horizonHours ?? 0);
    const startMs = Date.parse(context?.runAtUtc || forecast?.generatedAtUtc || dd?.timeRange?.endUtc || isoNow());
    const endMs = Number.isFinite(startMs) ? startMs + Math.max(0, horizonHours) * 3600000 : null;
    const allowedEvidenceTerms = [
      "kp", "bz", "bt", "speed", "wind", "density", "pressure", "x-ray", "xray", "flare",
      "rules", "trend", "analog", "ensemble", "coverage", "coverage", "data definition",
      "feature", "window", "horizon", "source", "mission"
    ];

    (forecast.possibleEvents || []).forEach((event, index) => {
      ["earliestUtc", "latestUtc"].forEach(key => {
        if (!event[key]) return;
        const eventMs = Date.parse(event[key]);
        if (!Number.isFinite(eventMs)) throw new Error(`CloudML event ${index + 1} has invalid ${key}.`);
        if (endMs && (eventMs < startMs - 5 * 60000 || eventMs > endMs + 5 * 60000)) {
          throw new Error(`CloudML event ${index + 1} falls outside the selected forecast horizon.`);
        }
      });

      const evidenceText = (event.evidence || []).join(" ").toLowerCase();
      if (!allowedEvidenceTerms.some(term => evidenceText.includes(term))) {
        throw new Error(`CloudML event ${index + 1} references evidence that is not in the unified feature/model bundle.`);
      }

      const narrative = `${event.eventType || ""} ${event.plainLanguage || ""} ${(event.evidence || []).join(" ")}`.toLowerCase();
      if (/(official|noaa|swpc)\s+(alert|watch|warning)\s+(issued|active|in effect|declared)/.test(narrative)) {
        throw new Error(`CloudML event ${index + 1} appears to invent an official alert/watch/warning.`);
      }
    });
    return forecast;
  }

  function validateCloudMlForecastClient(forecast, context = state.analysisContext) {
    if (!forecast || typeof forecast !== "object") throw new Error("CloudML returned no JSON object.");
    if (forecast.schemaVersion !== CLOUDML_FORECAST_SCHEMA_VERSION) throw new Error("CloudML schema version mismatch.");
    if (forecast.provider !== "gemini") throw new Error("CloudML provider mismatch.");
    if (!Array.isArray(forecast.possibleEvents)) throw new Error("CloudML possibleEvents must be an array.");
    if (!String(forecast.mandatoryLimit || "").toLowerCase().includes("educational")) {
      throw new Error("CloudML mandatory educational limit missing.");
    }
    forecast.possibleEvents.forEach((event, index) => {
      if (!event || typeof event !== "object") throw new Error(`CloudML event ${index + 1} is invalid.`);
      if (!["lower", "medium", "higher", "unknown"].includes(event.probabilityBand)) throw new Error(`CloudML event ${index + 1} has invalid probability band.`);
      if (!["low", "medium-low", "medium", "medium-high"].includes(event.confidence)) throw new Error(`CloudML event ${index + 1} has invalid confidence.`);
      if (!Array.isArray(event.evidence) || !event.evidence.length) throw new Error(`CloudML event ${index + 1} is missing evidence.`);
      if (!event.modelAgreement || typeof event.modelAgreement !== "object") throw new Error(`CloudML event ${index + 1} is missing model agreement.`);
    });
    return validateCloudMlForecastSemantics(forecast, context);
  }

  async function checkCloudMlStatus(options = {}) {
    try {
      if (!window.shieldAPI?.cloudMlStatus) {
        setCloudMlStatus("not-configured", "Gemini service: backend unavailable", { route: "/api/cloudml/forecast" });
        if (!options.silent) showToast("CloudML backend proxy is unavailable in this runtime.");
        return state.cloudMlStatus;
      }
      const status = await window.shieldAPI.cloudMlStatus();
      const ready = Boolean(status?.configured);
      setCloudMlStatus(ready ? "ready" : "not-configured", ready ? `Gemini service: ready · ${status.modelId}` : "Gemini service: not configured", status);
      renderCloudMlProvenance(state.cloudMlForecast, state.lastDataDefinition, state.lastDeterministicModels);
      if (!options.silent) showToast(ready ? "Gemini CloudML backend is configured." : "Gemini CloudML backend is not configured; deterministic fallback remains available.");
      return status;
    } catch (error) {
      setCloudMlStatus("failed", "Gemini service: status check failed", { error: String(error?.message || error), route: "/api/cloudml/forecast" });
      if (!options.silent) showToast("CloudML status check failed.");
      return state.cloudMlStatus;
    } finally {
      renderAnalysisToolbar();
    }
  }


  // Patched by 2026-09-01.gemini-provider-ml-v1: provider-backed Gemini AI/ML classifier.
  function providerMlBand(probability) {
    const p = Number(probability);
    if (!Number.isFinite(p)) return "unknown";
    if (p >= 0.66) return "higher";
    if (p >= 0.38) return "medium";
    return "lower";
  }

  function validateGeminiProviderMlClient(model) {
    if (!model || typeof model !== "object") throw new Error("Gemini provider ML returned no JSON object.");
    if (model.schemaVersion !== GEMINI_PROVIDER_ML_MODULE_VERSION) throw new Error("Gemini provider ML schema mismatch.");
    if (model.provider !== "gemini") throw new Error("Gemini provider ML provider mismatch.");
    const probability = Number(model.probability);
    if (!Number.isFinite(probability) || probability < 0 || probability > 1) throw new Error("Gemini provider ML probability is invalid.");
    if (!["lower", "medium", "higher", "unknown"].includes(model.probabilityBand)) model.probabilityBand = providerMlBand(probability);
    if (!["low", "medium-low", "medium", "medium-high"].includes(model.confidence)) model.confidence = "low";
    model.topContributors = Array.isArray(model.topContributors) ? model.topContributors.slice(0, 10) : [];
    model.counterSignals = Array.isArray(model.counterSignals) ? model.counterSignals.slice(0, 8) : [];
    model.rationale = Array.isArray(model.rationale) ? model.rationale.slice(0, 10) : [];
    model.uncertainty = Array.isArray(model.uncertainty) ? model.uncertainty.slice(0, 8) : [];
    model.evidence = Array.isArray(model.evidence) ? model.evidence.slice(0, 12) : [...model.topContributors, ...model.rationale].slice(0, 12);
    if (!String(model.mandatoryLimit || "").toLowerCase().includes("educational")) throw new Error("Gemini provider ML mandatory educational limit missing.");
    return model;
  }

  async function runGeminiProviderMlForecast(bundle, deterministicModels, options = {}) {
    if (!window.shieldAPI?.providerMlForecast) throw new Error("Gemini provider ML backend is not available in this runtime.");

    setCloudMlStatus("running", "Gemini provider ML: running…", { route: "/api/provider-ml/forecast" });
    const runToken = Number.isFinite(options.runToken) ? options.runToken : state.analysisRunToken;
    const context = options.context || state.analysisContext || buildAnalysisContext(bundle?.settings || state.analysisSettings).context;
    const payload = {
      schemaVersion: "mission-shield-gemini-provider-ml-request.v1",
      runId: context?.runId || makeRunId("analysis"),
      runAtUtc: context?.runAtUtc || isoNow(),
      analysisContextSchemaVersion: context?.schemaVersion || "analysisContext.v2.historical",
      analysisAsOfUtc: context?.analysisAsOfUtc || bundle?.dataDefinition?.analysisAsOfUtc || bundle?.dataDefinition?.timeRange?.endUtc,
      archiveAsOfUtc: context?.archiveAsOfUtc || bundle?.dataDefinition?.archiveAsOfUtc,
      currentDataExcluded: true,
      futureRowsExcludedFromInputs: true,
      dataDefinition: bundle.dataDefinition,
      latestSample: context?.latestSample || null,
      featureVector: context?.featureVector || selectedRangeFeatures(bundle).featureVector,
      selectedSeriesDigest: selectedSeriesDigest(bundle.selectedSeries || {}),
      deterministicModels,
      missionProfile: state.mission || null,
      sourceMode: context?.sourceMode || state.mode,
      promptTemplateVersion: GEMINI_PROVIDER_ML_PROMPT_TEMPLATE_VERSION
    };

    const response = await withTimeout(window.shieldAPI.providerMlForecast(payload), CLOUDML_RENDERER_TIMEOUT_MS, "Gemini provider ML timed out.");
    if (runToken !== state.analysisRunToken) return null;
    if (!response?.ok) {
      const error = new Error([response?.error, response?.providerError].filter(Boolean).join(" · ") || "Gemini provider ML failed.");
      error.status = response?.status || "failed";
      error.statusInfo = response?.statusInfo || null;
      throw error;
    }

    const model = validateGeminiProviderMlClient(response.model);
    const updatedModels = { ...(deterministicModels || {}), geminiProviderMl: model };
    updatedModels.ensembleBeforeProviderMl = deterministicModels?.ensemble || null;
    updatedModels.ensemble = runEnsembleReconcilerModel(updatedModels, bundle.dataDefinition, state.cloudMlForecast || null);

    state.providerMlForecast = model;
    state.lastDeterministicModels = updatedModels;
    writeStore("shield.providerMlForecast", model);
    writeStore("shield.lastDeterministicModels", updatedModels);

    if (state.analysisContext) {
      state.analysisContext.providerMlForecast = model;
      state.analysisContext.deterministicModels = updatedModels;
      state.analysisContext.uiState = { ...(state.analysisContext.uiState || {}), stale: false, loading: false, error: null };
      persistAnalysisContext(state.analysisContext);
    }
    if (state.current) {
      state.current.providerMlForecast = model;
      state.current.deterministicModels = updatedModels;
    }

    setCloudMlStatus("ok", `Gemini provider ML: ${model.modelId} · p=${Math.round(model.probability * 100)}% · ${model.probabilityBand}`, {
      modelId: model.modelId,
      route: model.provenance?.route || "/api/provider-ml/forecast"
    });
    addAudit("PROVIDER_ML", "Gemini provider ML classifier rendered after schema validation.", {
      modelId: model.modelId,
      schemaVersion: model.schemaVersion,
      probability: model.probability,
      probabilityBand: model.probabilityBand,
      route: model.provenance?.route || "/api/provider-ml/forecast"
    }, { silent: true });
    return model;
  }


  async function runCloudMlForecast(bundle, deterministicModels, options = {}) {
    if (!window.shieldAPI?.cloudMlForecast) {
      throw new Error("CloudML backend proxy is not available in this runtime.");
    }

    setCloudMlStatus("running", "AI explanation: running…", { route: "/api/cloudml/forecast" });
    const runToken = Number.isFinite(options.runToken) ? options.runToken : state.analysisRunToken;
    const context = options.context || state.analysisContext || buildAnalysisContext(bundle?.settings || state.analysisSettings).context;
    const payload = {
      schemaVersion: "mission-shield-cloudml-request.v2",
      runId: context?.runId || makeRunId("analysis"),
      runAtUtc: context?.runAtUtc || isoNow(),
      analysisContextSchemaVersion: context?.schemaVersion || "analysisContext.v1",
      dataDefinition: bundle.dataDefinition,
      latestSample: context?.latestSample || null,
      featureVector: context?.featureVector || selectedRangeFeatures(bundle).featureVector,
      selectedSeriesDigest: selectedSeriesDigest(bundle.selectedSeries || {}),
      deterministicModels,
      missionProfile: state.mission || null,
      sourceMode: context?.sourceMode || state.mode,
      promptTemplateVersion: CLOUDML_PROMPT_TEMPLATE_VERSION
    };

    const response = await withTimeout(
      window.shieldAPI.cloudMlForecast(payload),
      CLOUDML_RENDERER_TIMEOUT_MS,
      "CloudML forecast timed out."
    );
    if (runToken !== state.analysisRunToken) {
      addAudit("CLOUDML", "Ignored stale AI response from an older analysis run.", { runToken }, { silent: true });
      return null;
    }
    if (!response?.ok) {
      const detail = [response?.error, response?.providerError].filter(Boolean).join(" · ");
      const error = new Error(detail || "CloudML forecast failed.");
      error.status = response?.status || "failed";
      error.statusInfo = response?.statusInfo || null;
      throw error;
    }

    const forecast = validateCloudMlForecastClient(response.forecast, context);
    if (runToken !== state.analysisRunToken) {
      addAudit("CLOUDML", "Ignored stale AI forecast after validation.", { runToken }, { silent: true });
      return null;
    }

    state.cloudMlForecast = forecast;
    const cloudMlModel = {
      schemaVersion: CLOUDML_MODULE_VERSION,
      modelRunId: forecast.provenance?.runId || forecast.modelRunId || makeRunId("cloudml"),
      generatedAtUtc: forecast.generatedAtUtc,
      provider: forecast.provider,
      modelId: forecast.modelId,
      forecastHorizonHours: forecast.forecastHorizonHours,
      probabilityBands: (forecast.possibleEvents || []).map(event => event.probabilityBand),
      confidence: (forecast.possibleEvents || [])[0]?.confidence || "low",
      evidence: (forecast.possibleEvents || []).flatMap(event => event.evidence || []).slice(0, 12),
      limitations: [forecast.mandatoryLimit]
    };
    const updatedModels = {
      ...(deterministicModels || {}),
      cloudmlGemini: cloudMlModel
    };
    updatedModels.ensembleBeforeAi = deterministicModels?.ensemble || null;
    updatedModels.ensembleAfterAi = runEnsembleReconcilerModel(updatedModels, bundle.dataDefinition, forecast);
    updatedModels.ensemble = updatedModels.ensembleAfterAi;
    state.lastDeterministicModels = updatedModels;
    writeStore("shield.lastDeterministicModels", updatedModels);
    writeStore("shield.cloudMlForecast", forecast);

    if (state.analysisContext) {
      state.analysisContext.aiForecast = forecast;
      state.analysisContext.deterministicModels = updatedModels;
      state.analysisContext.uiState = { ...(state.analysisContext.uiState || {}), stale: false, loading: false, error: null };
      persistAnalysisContext(state.analysisContext);
    }
    if (state.current) {
      state.current.cloudMlForecast = forecast;
      state.current.deterministicModels = updatedModels;
    }

    setCloudMlStatus("ok", `AI explanation: ${forecast.modelId} · ${forecast.possibleEvents.length} possible events`, {
      modelId: forecast.modelId,
      route: forecast.provenance?.route || "/api/cloudml/forecast"
    });
    renderCloudMlForecast(forecast);
    $("#cloudMlForecastCards")?.setAttribute("aria-busy", "false");
    addAudit("CLOUDML", "Gemini AI explanation rendered after schema and semantic validation.", {
      runId: context?.runId || null,
      modelId: forecast.modelId,
      schemaVersion: forecast.schemaVersion,
      modelRunId: forecast.provenance?.runId || forecast.modelRunId || null,
      route: forecast.provenance?.route || "/api/cloudml/forecast"
    }, { silent: true });
    showToast("AI explanation complete.");
    return forecast;
  }

  function renderCloudMlFallback(error, bundle, models) {
    const message = typeof error === "string" ? error : String(error?.message || error || "CloudML forecast failed.");
    setCloudMlStatus("fallback", "AI explanation: fallback · deterministic models shown", { detail: message, route: "/api/cloudml/forecast" });
    const target = $("#cloudMlForecastCards");
    if (target) {
      target.dataset.stale = "false";
      const dataDefinition = bundle?.dataDefinition || state.lastDataDefinition || state.analysisContext?.dataDefinition;
      target.innerHTML = [
        analysisRunStampHtml(dataDefinition, state.lastAnalysisRun?.settings || state.analysisSettings, state.lastAnalysisRun),
        deterministicCardsHtml({ dataDefinition }, models || state.lastDeterministicModels || {}),
        `<div class="analysis-card forecast-band unknown">
          <strong>AI fallback active</strong>
          <small>rules.v1 + trendPersistence.v1 + analogReplay.v1 remain available</small>
          <p>${escapeHtml(message)}</p>
          <p>${escapeHtml(CLOUDML_MANDATORY_LIMIT)}</p>
        </div>`
      ].join("");
    }
    renderCloudMlProvenance(null, bundle?.dataDefinition || state.lastDataDefinition, models || state.lastDeterministicModels);
    updateAnalysisDirtyUi();
    addAudit("CLOUDML", "AI fallback displayed inside unified outlook.", { message }, { silent: true });
  }

  function renderCloudMlForecast(forecast, options = {}) {
    const target = $("#cloudMlForecastCards");
    if (!target) return;
    target.setAttribute("aria-busy", "false");
    target.dataset.stale = String(Boolean(state.analysisDirty));
    if (!forecast) {
      if (!options.preserveEmpty) {
        target.innerHTML = [
          analysisRunStampHtml(state.lastDataDefinition || state.analysisContext?.dataDefinition, state.lastAnalysisRun?.settings || state.analysisSettings, state.lastAnalysisRun),
          state.lastDeterministicModels ? deterministicCardsHtml({ dataDefinition: state.lastDataDefinition || state.analysisContext?.dataDefinition }, state.lastDeterministicModels) : "",
          cloudMlForecastCardsHtml(null)
        ].join("");
      }
      renderCloudMlProvenance(null, state.lastDataDefinition || state.analysisContext?.dataDefinition, state.lastDeterministicModels);
      updateAnalysisDirtyUi();
      return;
    }

    try {
      validateCloudMlForecastClient(forecast, state.analysisContext || { dataDefinition: state.lastDataDefinition });
    } catch (error) {
      renderCloudMlFallback(error, { dataDefinition: state.lastDataDefinition || state.analysisContext?.dataDefinition }, state.lastDeterministicModels);
      return;
    }

    target.dataset.stale = "false";
    const dataDefinition = state.lastDataDefinition || state.analysisContext?.dataDefinition;
    const stampHtml = analysisRunStampHtml(dataDefinition, state.lastAnalysisRun?.settings || state.analysisSettings, state.lastAnalysisRun);
    const deterministicHtml = state.lastDeterministicModels ? deterministicCardsHtml({ dataDefinition }, state.lastDeterministicModels) : "";
    target.innerHTML = stampHtml + deterministicHtml + cloudMlForecastCardsHtml(forecast);
    renderCloudMlProvenance(forecast, dataDefinition, state.lastDeterministicModels);
    updateAnalysisDirtyUi();
  }

  function renderCloudMlProvenance(forecast, dataDefinition = state.lastDataDefinition, deterministicModels = state.lastDeterministicModels) {
    const prov = $("#cloudMlProvenanceCards");
    if (!prov) return;
    const modelRunIds = deterministicModels
      ? Object.entries(deterministicModels).map(([key, model]) => `${key}: ${model?.modelRunId || "not-run"}`).join(" · ")
      : "No deterministic run IDs yet.";
    const coverageWarnings = dataDefinition?.coverageWarnings || [];
    const cloudCard = forecast ? `
      <div class="provenance-card">
        <strong>AI explanation · Gemini optional</strong>
        <span class="model-status ok">${escapeHtml(forecast.modelId)}</span>
        <p>Provider: ${escapeHtml(forecast.provider)} · Schema: ${escapeHtml(forecast.schemaVersion)} · Prompt: ${escapeHtml(forecast.provenance?.promptTemplateVersion || CLOUDML_PROMPT_TEMPLATE_VERSION)}</p>
        <p>Generated: ${escapeHtml(forecast.generatedAtUtc)} · Route: ${escapeHtml(forecast.provenance?.route || "/api/cloudml/forecast")}</p>
        <p>${escapeHtml(forecast.mandatoryLimit)}</p>
      </div>`
      : `
      <div class="provenance-card">
        <strong>AI explanation · Gemini optional</strong>
        <span class="model-status ${cloudMlClassFromStatus(state.cloudMlStatus?.status || "not-checked")}">${escapeHtml(state.cloudMlStatus?.label || "Gemini service: not checked")}</span>
        <p>Renderer uses the backend proxy/IPC bridge only; provider secrets are not stored in renderer code.</p>
        <p>Fallback: rules.v1, trendPersistence.v1, analogReplay.v1, and ensembleReconciler.v1 remain available.</p>
      </div>`;
    const dataCard = dataDefinition ? `
      <div class="provenance-card">
        <strong>dataDefinition.v2</strong>
        <p>Range: ${escapeHtml(dataDefinition.timeRange.label)} · ${escapeHtml(dataDefinition.timeRange.startUtc)} to ${escapeHtml(dataDefinition.timeRange.endUtc)}</p>
        <p>Interval: ${escapeHtml(dataDefinition.dataInterval.label)} · Aggregation: ${escapeHtml(dataDefinition.aggregation.mode)} · Feature window: ${escapeHtml(String(dataDefinition.featureWindow.effectiveMinutes))} min · Outlook: ${escapeHtml(dataDefinition.outlook.label)}</p>
        <p>${escapeHtml(dataDefinition.cacheArchive.status)}</p>
      </div>`
      : `
      <div class="provenance-card">
        <strong>dataDefinition.v2</strong>
        <p>No data-definition run captured yet. Run historical analysis to record range, interval, aggregation, feature window, coverage, and outlook.</p>
      </div>`;
    const modelCard = `
      <div class="provenance-card">
        <strong>Model agreement / run IDs</strong>
        <p>${escapeHtml(modelRunIds)}</p>
        <p>${escapeHtml(coverageWarnings.length ? coverageWarnings.slice(0, 3).join(" ") : "No coverage warnings for the selected run.")}</p>
      </div>`;
    prov.innerHTML = cloudCard + dataCard + modelCard;
  }

  function syncSourceButtons() {
    $$(".source-btn").forEach(btn => {
      const active = btn.dataset.source === state.mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
      btn.setAttribute("aria-selected", String(active));
      btn.setAttribute("tabindex", active ? "0" : "-1");
    });
    if (typeof syncModePanels === "function") syncModePanels();
  }


  function syncManualInputs() {
    const map = [
      ["manualKp", "kp", "manualKpOut", 1],
      ["manualSpeed", "speed", "manualSpeedOut", 0],
      ["manualDensity", "density", "manualDensityOut", 1],
      ["manualBz", "bzMin", "manualBzOut", 1],
      ["manualDuration", "bzDuration", "manualDurationOut", 0],
      ["manualBt", "btMax", "manualBtOut", 1]
    ];
    map.forEach(([id, key, out, digits]) => {
      const input = $(`#${id}`);
      const output = $(`#${out}`);
      if (!input || !output) return;
      input.value = state.manual[key];
      output.textContent = Number(state.manual[key]).toFixed(digits);
    });
    $("#manualXray").value = state.manual.xrayFlux;
    $("#manualShock").checked = Boolean(state.manual.recentShock);
  }

  function syncMissionInputs() {
    $("#missionName").value = state.mission.missionName || "";
    $("#orbitClass").value = state.mission.orbitClass || "LEO";
    $("#altitudeKm").value = state.mission.altitudeKm ?? "";
    $("#communications").value = state.mission.communications || "";
    $("#criticalOps").value = state.mission.criticalOps || "";
    $("#subsystemFocus").value = state.mission.subsystemFocus || "All subsystems";
    $("#missionNotes").value = state.mission.missionNotes || "";
  }
  function syncAlertInputs() {
    const pairs = [
      ["alertKp", "kpThreshold"],
      ["alertBz", "bzThreshold"],
      ["alertBzDuration", "bzDurationThreshold"],
      ["alertSpeed", "speedThreshold"],
      ["alertStale", "staleMinutes"],
      ["alertDedup", "dedupMinutes"]
    ];
    pairs.forEach(([id, key]) => {
      const el = $(`#${id}`);
      if (!el) return;
      if (document.activeElement !== el) el.value = state.alertRules[key];
      el.setAttribute("aria-invalid", "false");
    });
  }

  function setAlertRule(inputId, key, raw, min, max) {
    const el = $(`#${inputId}`);
    const error = $(`#${inputId}Error`);
    const value = safeNumber(raw);
    if (value === null) {
      if (el) el.setAttribute("aria-invalid", "true");
      if (error) error.textContent = `Enter a number from ${min} to ${max}. Previous value kept.`;
      return false;
    }
    const clamped = clamp(value, min, max);
    state.alertRules[key] = clamped;
    if (el) {
      el.setAttribute("aria-invalid", "false");
      if (value !== clamped) el.value = clamped;
    }
    if (error) error.textContent = value !== clamped ? `Value clamped to ${clamped}. Allowed range: ${min} to ${max}.` : `Allowed range: ${min} to ${max}.`;
    writeStore("shield.alertRules", state.alertRules);
    return true;
  }

  function addUserNote(text) {
    const clean = String(text || "").trim();
    addAudit("NOTE", clean || "User note added.", {
      riskLabel: state.current?.risk?.riskLabel,
      mode: sourceLabel()
    });
    showToast("Note added to history.");
  }
  function setupInputs() {
    Object.assign(MISSION_PRESETS, storedObject(readStore("shield.customMissionPresets", {})));

    const presetSelect = $("#missionPreset");
    if (presetSelect) {
      presetSelect.innerHTML = Object.keys(MISSION_PRESETS).map(name => `<option>${escapeHtml(name)}</option>`).join("");
      presetSelect.value = Object.keys(MISSION_PRESETS).find(name => MISSION_PRESETS[name].missionType === state.mission.missionType && MISSION_PRESETS[name].missionName === state.mission.missionName) || "LEO CubeSat Demo";
    }

    const scenarioSelect = $("#scenarioSelect");
    if (scenarioSelect) {
      scenarioSelect.innerHTML = Object.keys(SCENARIOS).map(name => `<option>${escapeHtml(name)}</option>`).join("");
      scenarioSelect.value = state.replay.scenarioName;
    }

    syncManualInputs();
    syncMissionInputs();
    syncAlertInputs();
    syncWhatIfOutputs();
    syncAnalysisControls();
    applyViewPreferences();
    renderCloudMlForecast(state.cloudMlForecast, { preserveEmpty: true });
    $("#reduceMotionToggle") && ($("#reduceMotionToggle").checked = Boolean(state.reduceMotion));
  }
  let drawerReturnFocus = null;

  function activeDrawer() {
    if (document.body.classList.contains("advanced-open")) return $("#advancedDrawer");
    if (document.body.classList.contains("drawer-open")) return $("#scopeDrawer");
    return null;
  }

  function openDrawer(name, trigger = document.activeElement) {
    closeDrawers(false);
    drawerReturnFocus = trigger || document.activeElement;
    const isAdvanced = name === "advanced";
    document.body.classList.toggle("advanced-open", isAdvanced);
    document.body.classList.toggle("drawer-open", !isAdvanced);
    document.body.classList.remove("nav-open");
    renderShell();
    const closeBtn = isAdvanced ? $("#closeAdvancedDrawer") : $("#closeScopeDrawer");
    requestAnimationFrame(() => closeBtn?.focus());
    document.addEventListener("keydown", trapDrawerFocus);
  }

  function closeDrawers(returnFocus = true) {
    const hadDrawer = document.body.classList.contains("advanced-open") || document.body.classList.contains("drawer-open");
    document.body.classList.remove("advanced-open");
    document.body.classList.remove("drawer-open");
    renderShell();
    if (hadDrawer) document.removeEventListener("keydown", trapDrawerFocus);
    if (returnFocus && drawerReturnFocus?.focus) {
      requestAnimationFrame(() => drawerReturnFocus.focus());
    }
  }

  function trapDrawerFocus(event) {
    const drawer = activeDrawer();
    if (!drawer) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeDrawers();
      document.body.classList.remove("nav-open");
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = $$("button, [href], input, select, textarea, details summary, [tabindex]:not([tabindex='-1'])", drawer)
      .filter(el => !el.disabled && el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function setSourceMode(mode, options = {}) {
    state.mode = "historical";
    writeStore("shield.mode", "historical");
    if (mode && mode !== "historical") {
      showToast("Only historical archive can be used as analytical evidence in this build.");
    }
    return loadHistoricalWindow({ silent: Boolean(options.silent), markDirty: true });
  }

  function activateBriefTab(tabName) {
    const showPreview = tabName === "preview";
    $("#briefEditTab")?.classList.toggle("active", !showPreview);
    $("#briefPreviewTab")?.classList.toggle("active", showPreview);
    $("#briefEditTab")?.setAttribute("aria-selected", String(!showPreview));
    $("#briefPreviewTab")?.setAttribute("aria-selected", String(showPreview));
    const editPane = $("#briefEditPane");
    const previewPane = $("#briefPreviewPane");
    if (editPane) {
      editPane.classList.toggle("active", !showPreview);
      editPane.hidden = showPreview;
    }
    if (previewPane) {
      previewPane.classList.toggle("active", showPreview);
      previewPane.hidden = !showPreview;
    }
    if (showPreview) renderScribe(false);
  }

  function bindEvents() {
    $$("[data-page]").forEach(btn => {
      btn.addEventListener("click", () => {
        switchPage(btn.dataset.page);
        document.body.classList.remove("nav-open");
      });
    });

    $$("[data-drawer='advanced']").forEach(btn => {
      btn.addEventListener("click", () => openDrawer("advanced", btn));
    });

    $("[data-action='refresh']")?.addEventListener("click", () => updateNowAndOutlook({ fetchLive: state.mode === "live", revealResults: true }));
    $("#refreshLiveBtn")?.addEventListener("click", () => updateNowAndOutlook({ fetchLive: state.mode === "live", revealResults: true }));
    $("#quickBriefBtn")?.addEventListener("click", () => {
      switchPage("briefs");
      renderScribe(true);
    });
    $("#advancedDrawerHeaderBtn")?.addEventListener("click", event => openDrawer("advanced", event.currentTarget));

    ["timeRangePreset", "dataIntervalPreset", "aggregationMode", "featureWindowPreset", "analysisMode", "archiveDownloadDays"].forEach(id => {
      $(`#${id}`)?.addEventListener("change", event => {
        const nextValue = event.target.value;
        if (id === "timeRangePreset" && nextValue === "custom") {
          state.analysisSettings.timeRangePreset = "custom";
          state.analysisSettings = normalizeAnalysisSettings(state.analysisSettings);
          writeStore("shield.analysisSettings", state.analysisSettings);
          const customDetails = $("#customTimeRange");
          if (customDetails) customDetails.open = true;
          setCustomRangeError("Choose a start and end UTC time, then click Apply custom range.");
          markAnalysisInputsDirty("Custom time range selected.");
          addAudit("ANALYSIS", "Custom UTC time range selected; waiting for valid start/end.", { settings: state.analysisSettings }, { silent: true });
          renderAnalysisToolbar();
          return;
        }

        state.analysisSettings[id] = nextValue;
        state.analysisSettings = normalizeAnalysisSettings(state.analysisSettings);
        writeStore("shield.analysisSettings", state.analysisSettings);
        markAnalysisInputsDirty("Analysis settings changed.");
        addAudit("ANALYSIS", `Analysis setting changed: ${id}=${nextValue}.`, { settings: state.analysisSettings }, { silent: true });
        recompute();
      });
    });
    ["archiveAutoDownload", "forceArchiveBackfill"].forEach(id => {
      $(`#${id}`)?.addEventListener("change", event => {
        state.analysisSettings[id] = Boolean(event.target.checked);
        state.analysisSettings = normalizeAnalysisSettings(state.analysisSettings);
        writeStore("shield.analysisSettings", state.analysisSettings);
        markAnalysisInputsDirty("Archive download control changed.");
        addAudit("ANALYSIS", `Archive download control changed: ${id}=${state.analysisSettings[id]}.`, { settings: state.analysisSettings }, { silent: true });
        renderAnalysisToolbar();
      });
    });
    $("#forceArchiveBackfillBtn")?.addEventListener("click", () => {
      state.analysisSettings.forceArchiveBackfill = true;
      state.analysisSettings = normalizeAnalysisSettings(state.analysisSettings);
      writeStore("shield.analysisSettings", state.analysisSettings);
      syncAnalysisControls();
      loadHistoricalWindow({ forceAutoDownload: true, markDirty: true });
    });
    $("#cancelArchiveDownloadInlineBtn")?.addEventListener("click", () => {
      if (typeof cancelArchiveDownload === "function") cancelArchiveDownload();
      else window.shieldAPI?.cancelHistoricalDownload?.();
    });
    document.addEventListener("click", handleChartControl);

    $("#outlookHorizon")?.addEventListener("change", event => {
      state.analysisSettings.outlookHorizonHours = Number(event.target.value) || 0;
      state.analysisSettings = normalizeAnalysisSettings(state.analysisSettings);
      writeStore("shield.analysisSettings", state.analysisSettings);
      markAnalysisInputsDirty("Backtest horizon changed.");
      addAudit("ANALYSIS", `Backtest horizon changed: ${outlookHorizonLabel(state.analysisSettings.outlookHorizonHours)}.`, { settings: state.analysisSettings }, { silent: true });
      recompute();
    });
    $("#applyCustomRangeBtn")?.addEventListener("click", () => {
      const validation = validateCustomRangeInputs();
      if (!validation.valid) {
        setAnalysisStatus("Custom range invalid — correct it before analysis.");
        showToast("Custom time range is invalid.");
        return;
      }

      state.analysisSettings.timeRangePreset = "custom";
      state.analysisSettings.customStartUtc = validation.startValue;
      state.analysisSettings.customEndUtc = validation.endValue;
      state.analysisSettings = normalizeAnalysisSettings(state.analysisSettings);
      writeStore("shield.analysisSettings", state.analysisSettings);
      markAnalysisInputsDirty("Custom UTC time range applied.");
      addAudit("ANALYSIS", "Custom UTC time range applied.", { settings: state.analysisSettings }, { silent: true });
      recompute();
    });
    ["rangeStartUtc", "rangeEndUtc"].forEach(id => {
      $(`#${id}`)?.addEventListener("input", () => {
        if (state.analysisSettings.timeRangePreset === "custom") validateCustomRangeInputs();
      });
    });
    $("#runAnalysisBtn")?.addEventListener("click", () => updateNowAndOutlook({ fetchLive: state.mode === "live", revealResults: true }));
    $("#runCloudMlBtn")?.addEventListener("click", () => updateNowAndOutlook({ forceCloudMl: true, fetchLive: state.mode === "live", revealResults: true }));
    $("#appZoomSelect")?.addEventListener("change", event => {
      setAppZoom(event.target.value, "select");
    });
    $("#pinHeaderToggle")?.addEventListener("change", event => {
      state.headerPinned = Boolean(event.target.checked);
      writeStore("shield.headerPinned", state.headerPinned);
      applyViewPreferences();
      updateCharts();
    });
    $("#testCloudMlBtn")?.addEventListener("click", () => checkCloudMlStatus());
    $("#openCloudMlProvenanceBtn")?.addEventListener("click", () => {
      const details = $("#cloudMlProvenanceDetails");
      if (details) details.open = !details.open;
      renderCloudMlProvenance(state.cloudMlForecast, state.lastDataDefinition, state.lastDeterministicModels);
    });

    $("#mobileMenuBtn")?.addEventListener("click", () => document.body.classList.toggle("nav-open"));
    $("#commandMenuBtn")?.addEventListener("click", () => document.body.classList.add("nav-open"));
    $("#railScrim")?.addEventListener("click", () => document.body.classList.remove("nav-open"));

    $("#advancedDrawerBtn")?.addEventListener("click", event => openDrawer("advanced", event.currentTarget));
    $("#bottomMoreBtn")?.addEventListener("click", event => openDrawer("advanced", event.currentTarget));
    $("#closeAdvancedDrawer")?.addEventListener("click", () => closeDrawers());
    $("#scopeDrawerBtn")?.addEventListener("click", event => openDrawer("scope", event.currentTarget));
    $("#closeScopeDrawer")?.addEventListener("click", () => closeDrawers());

    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !activeDrawer()) {
        document.body.classList.remove("nav-open");
      }
    });

    $$(".source-btn").forEach(btn => {
      btn.addEventListener("click", () => setSourceMode(btn.dataset.source));
      btn.addEventListener("keydown", event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const buttons = $$(".source-btn");
        const idx = buttons.indexOf(btn);
        let nextIdx = idx;
        if (event.key === "ArrowLeft") nextIdx = Math.max(0, idx - 1);
        if (event.key === "ArrowRight") nextIdx = Math.min(buttons.length - 1, idx + 1);
        if (event.key === "Home") nextIdx = 0;
        if (event.key === "End") nextIdx = buttons.length - 1;
        buttons[nextIdx]?.focus();
      });
    });

    $("#advancedForceRefreshBtn")?.addEventListener("click", () => loadHistoricalWindow({ silent: false, markDirty: true }));
    $$("[data-source-return]").forEach(btn => btn.addEventListener("click", () => setSourceMode(btn.dataset.sourceReturn)));

    $$("[data-manual-preset-card]").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.manualPresetCard;
        const preset = MANUAL_PRESETS[key];
        if (!preset) return;
        state.manual = { ...state.manual, ...preset, timestamp: isoNow() };
        state.mode = "historical";
        state.manualConfirmed = true;
        writeStore("shield.manualConfirmed", true);
        $("#manualPreset") && ($("#manualPreset").value = key);
        syncManualInputs();
        addAudit("MODE", `Demo preset card selected: ${preset.label}.`, {}, { silent: true });
        markAnalysisInputsDirty("Demo/manual source values changed.");
        recompute();
      });
    });

    $("#manualPreset")?.addEventListener("change", event => {
      const preset = MANUAL_PRESETS[event.target.value];
      if (!preset) return;
      state.manual = { ...state.manual, ...preset, timestamp: isoNow() };
      state.mode = "historical";
      state.manualConfirmed = true;
      writeStore("shield.manualConfirmed", true);
      syncManualInputs();
      addAudit("MODE", `Demo preset selected: ${preset.label}.`, {}, { silent: true });
      markAnalysisInputsDirty("Demo/manual source values changed.");
      recompute();
    });

    const manualBindings = [
      ["manualKp", "kp", "manualKpOut", 1],
      ["manualSpeed", "speed", "manualSpeedOut", 0],
      ["manualDensity", "density", "manualDensityOut", 1],
      ["manualBz", "bzMin", "manualBzOut", 1],
      ["manualDuration", "bzDuration", "manualDurationOut", 0],
      ["manualBt", "btMax", "manualBtOut", 1]
    ];
    manualBindings.forEach(([id, key, out, digits]) => {
      $(`#${id}`)?.addEventListener("input", event => {
        const value = safeNumber(event.target.value);
        if (value === null) return;
        state.manual[key] = value;
        state.manual.timestamp = isoNow();
        state.manualConfirmed = true;
        writeStore("shield.manualConfirmed", true);
        $("#manualPreset") && ($("#manualPreset").value = "");
        $(`#${out}`) && ($(`#${out}`).textContent = value.toFixed(digits));
        if (state.mode === "manual") {
          markAnalysisInputsDirty("Demo/manual source values changed.");
          recompute();
        }
      });
    });
    $("#manualXray")?.addEventListener("input", event => {
      state.manual.xrayFlux = safeNumber(event.target.value) || 0;
      state.manual.timestamp = isoNow();
      state.manualConfirmed = true;
      writeStore("shield.manualConfirmed", true);
      $("#manualPreset") && ($("#manualPreset").value = "");
      if (state.mode === "manual") {
        markAnalysisInputsDirty("Demo/manual source values changed.");
        recompute();
      }
    });
    $("#manualShock")?.addEventListener("change", event => {
      state.manual.recentShock = event.target.checked;
      state.manual.timestamp = isoNow();
      state.manualConfirmed = true;
      writeStore("shield.manualConfirmed", true);
      $("#manualPreset") && ($("#manualPreset").value = "");
      if (state.mode === "manual") {
        markAnalysisInputsDirty("Demo/manual source values changed.");
        recompute();
      }
    });

    $("#missionPreset")?.addEventListener("change", event => {
      state.mission = { ...MISSION_PRESETS[event.target.value] };
      syncMissionInputs();
      addAudit("MISSION", `Mission preset selected: ${event.target.value}.`, { mission: state.mission }, { silent: true });
      recompute();
    });

    ["missionName", "orbitClass", "altitudeKm", "communications", "criticalOps", "subsystemFocus", "missionNotes"].forEach(id => {
      $(`#${id}`)?.addEventListener("input", () => {
        updateMissionFromInputs();
        recompute();
      });
      $(`#${id}`)?.addEventListener("change", () => {
        updateMissionFromInputs();
        recompute();
      });
    });

    $("#saveMissionPresetBtn")?.addEventListener("click", () => {
      updateMissionFromInputs();
      const name = window.prompt("Preset name", state.mission.missionName || "Custom mission");
      if (!name) return;
      const custom = storedObject(readStore("shield.customMissionPresets", {}));
      const mission = { ...state.mission, missionName: name.trim() || "Custom mission" };
      mission.missionType = missionTypeFromOrbit(mission.orbitClass, mission.missionName);
      custom[mission.missionName] = mission;
      Object.assign(MISSION_PRESETS, custom);
      writeStore("shield.customMissionPresets", custom);
      state.mission = mission;
      setupInputs();
      recompute();
      showToast("Mission preset saved.");
    });

    $("#resetMissionPresetBtn")?.addEventListener("click", () => {
      state.mission = { ...MISSION_PRESETS["LEO CubeSat Demo"] };
      syncMissionInputs();
      recompute();
      showToast("Demo mission profile restored.");
    });

    const alertPairs = [
      ["alertKp", "kpThreshold", 0, 9],
      ["alertBz", "bzThreshold", -40, 20],
      ["alertBzDuration", "bzDurationThreshold", 0, 240],
      ["alertSpeed", "speedThreshold", 250, 1200],
      ["alertStale", "staleMinutes", 5, 360],
      ["alertDedup", "dedupMinutes", 0, 240]
    ];
    alertPairs.forEach(([id, key, min, max]) => {
      $(`#${id}`)?.addEventListener("input", event => setAlertRule(id, key, event.target.value, min, max));
      $(`#${id}`)?.addEventListener("change", event => setAlertRule(id, key, event.target.value, min, max));
    });

    $("#evaluateAlertsBtn")?.addEventListener("click", () => evaluateAlerts(false));
    $("#addAuditBtn")?.addEventListener("click", () => {
      addUserNote($("#userNoteText")?.value || "");
      if ($("#userNoteText")) $("#userNoteText").value = "";
      renderLedger();
      renderDashboard();
    });
    $("#clearAlertsBtn")?.addEventListener("click", () => {
      state.alertHistory = [];
      writeStore("shield.alertHistory", state.alertHistory);
      addAudit("HISTORY", "Alert history cleared.", {}, { silent: true });
      renderLedger();
      renderDashboard();
      showToast("Alerts cleared.");
    });

    $("#exportHtmlBtn")?.addEventListener("click", () => {
      closeDrawers(false);
      switchPage("briefs");
      renderScribe(true);
    });
    $("#exportJsonBtn")?.addEventListener("click", () => exportJsonEvidence());
    $("#exportCsvBtn")?.addEventListener("click", () => exportCsvLedger());
    $("#copyTokenBtn")?.addEventListener("click", () => copyStateToken());
    $("#importScenarioBtn")?.addEventListener("click", () => importScenarioToken($("#scenarioTokenInput")?.value || ""));
    $("#scenarioTokenInput")?.addEventListener("input", () => {
      state.pendingScenario = null;
      $("#importScenarioBtn") && ($("#importScenarioBtn").textContent = "Preview & import");
      $("#scenarioImportStatus") && ($("#scenarioImportStatus").textContent = "Imported scenarios are validated before they replace current demo/manual, mission, alert, or replay values.");
    });
    $("#openDataFolderBtn")?.addEventListener("click", openDataFolder);
    $("#resetAppStateBtn")?.addEventListener("click", resetAppState);

    $("#reduceMotionToggle")?.addEventListener("change", event => {
      state.reduceMotion = Boolean(event.target.checked);
      writeStore("shield.reduceMotion", state.reduceMotion);
      renderShell();
      showToast(state.reduceMotion ? "Decorative motion reduced." : "Decorative motion enabled.");
    });
    $("#clearLocalHistoryBtn")?.addEventListener("click", () => {
      state.alertHistory = [];
      state.auditTrail = [];
      state.lastExport = null;
      writeStore("shield.alertHistory", state.alertHistory);
      writeStore("shield.auditTrail", state.auditTrail);
      writeStore("shield.lastExport", state.lastExport);
      addAudit("HISTORY", "Local alert and audit history cleared.", {}, { silent: true });
      renderLedger();
      renderDashboard();
      showToast("Local history cleared; current settings remain.");
    });
    $$("#auditFilterChips .filter-chip").forEach(btn => btn.addEventListener("click", () => {
      state.auditFilter = btn.dataset.auditFilter || "all";
      writeStore("shield.auditFilter", state.auditFilter);
      renderLedger();
    }));

    $("#scenarioSelect")?.addEventListener("change", event => {
      stopReplay();
      state.replay.scenarioName = event.target.value;
      state.replay.index = 0;
      writeStore("shield.replayScenario", state.replay.scenarioName);
      addAudit("REPLAY", `Replay scenario selected: ${state.replay.scenarioName}.`, {}, { silent: true });
      renderReplay();
      updateCharts();
    });

    $("#frameSlider")?.addEventListener("input", event => {
      state.replay.index = Number(event.target.value);
      if (state.mode === "replay") applyReplayFrame(false);
      else {
        renderReplay();
        updateCharts();
      }
    });

    $("#playbackSpeed")?.addEventListener("change", event => {
      state.replay.intervalMs = Number(event.target.value);
      if (state.replay.playing) {
        stopReplay(false);
        playReplay();
      }
    });

    $("#playReplayBtn")?.addEventListener("click", () => {
      if (state.replay.playing) stopReplay();
      else playReplay();
    });
    $("#stepReplayBtn")?.addEventListener("click", () => {
      stepReplay();
      if (state.mode === "replay") applyReplayFrame(false);
      else {
        renderReplay();
        updateCharts();
      }
    });
    $("#applyReplayFrameBtn")?.addEventListener("click", () => {
      applyReplayFrame(false);
      switchPage("dashboard");
      showToast("Replay frame applied to Historical Archive.");
    });
    $("#resetReplayBtn")?.addEventListener("click", () => {
      stopReplay();
      state.replay.index = 0;
      resetReplayModifiers();
      applyReplayFrame(false);
    });
    $("#resetReplayModifiersBtn")?.addEventListener("click", () => {
      resetReplayModifiers();
      if (state.mode === "replay") applyReplayFrame(false);
      else {
        renderReplay();
        updateCharts();
      }
      showToast("Replay what-if modifiers reset.");
    });

    $("#whatIfKp")?.addEventListener("input", event => {
      state.replay.modifiers.kpOffset = Number(event.target.value);
      syncWhatIfOutputs();
      if (state.mode === "replay") applyReplayFrame(false);
      else updateCharts();
    });
    $("#whatIfBz")?.addEventListener("input", event => {
      state.replay.modifiers.bzOffset = Number(event.target.value);
      syncWhatIfOutputs();
      if (state.mode === "replay") applyReplayFrame(false);
      else updateCharts();
    });
    $("#whatIfSpeed")?.addEventListener("input", event => {
      state.replay.modifiers.speedPct = Number(event.target.value);
      syncWhatIfOutputs();
      if (state.mode === "replay") applyReplayFrame(false);
      else updateCharts();
    });
    $("#whatIfShock")?.addEventListener("change", event => {
      state.replay.modifiers.forceShock = event.target.checked;
      if (state.mode === "replay") applyReplayFrame(false);
      else updateCharts();
    });

    $("#generateBriefBtn")?.addEventListener("click", () => {
      renderScribe(true);
      activateBriefTab("edit");
      addAudit("BRIEF", "Brief generated from historical evidence.", {}, { silent: true });
      showToast("Brief generated from historical evidence.");
    });
    $("#briefAudience")?.addEventListener("change", () => renderScribe(true));
    $("#briefStyle")?.addEventListener("change", () => renderScribe(true));
    $("#includeImpacts")?.addEventListener("change", () => renderScribe(true));
    $("#includeActions")?.addEventListener("change", () => renderScribe(true));
    $("#includeLimits")?.addEventListener("change", () => renderScribe(true));
    $("#briefText")?.addEventListener("input", () => renderScribe(false));
    $("#copyBriefBtn")?.addEventListener("click", copyBriefText);
    $("#exportBriefMarkdownBtn")?.addEventListener("click", () => exportBrief("markdown"));
    $("#exportBriefHtmlBtn")?.addEventListener("click", () => exportBrief("html"));
    $$(".brief-tab").forEach(btn => btn.addEventListener("click", () => activateBriefTab(btn.dataset.briefTab)));

    $$("[data-reset-chart]").forEach(btn => btn.addEventListener("click", () => resetChart(btn.dataset.resetChart)));
    $$(".dashboard-details, .inline-details").forEach(details => details.addEventListener("toggle", () => requestAnimationFrame(updateCharts)));

    window.addEventListener("resize", debounce(() => {
      updateCharts();
      measureStickyOffsets();
    }, 120));
  }

  function switchPage(page) {
    page = canonicalPage(page);
    if (!PAGE_META[page]) page = "dashboard";
    state.page = page;
    writeStore("shield.page", state.page);
    renderShell();
    if (page === "briefs") renderScribe(true);
    requestAnimationFrame(() => {
      measureStickyOffsets();
      updateCharts();
    });
  }


  function updateMissionFromInputs() {
    state.mission = {
      ...state.mission,
      missionName: $("#missionName").value.trim() || "Unnamed mission",
      orbitClass: $("#orbitClass").value,
      altitudeKm: $("#altitudeKm").value,
      communications: $("#communications").value.trim(),
      criticalOps: $("#criticalOps").value.trim(),
      subsystemFocus: $("#subsystemFocus").value,
      missionNotes: $("#missionNotes").value.trim()
    };
    state.mission.missionType = missionTypeFromOrbit(state.mission.orbitClass, state.mission.missionName);
  }
  function missionTypeFromOrbit(orbitClass, missionName) {
    const name = String(missionName || "").toLowerCase();
    const orbit = String(orbitClass || "").toLowerCase();

    if (name.includes("eva") || orbit.includes("human")) return "Human EVA Scenario";
    if (orbit.includes("lunar")) return "Lunar Mission Concept";
    if (orbit.includes("interplanetary") || name.includes("mars")) return "Mars Mission Concept";
    if (orbit.includes("geo")) return "GEO Satellite";
    if (orbit.includes("meo")) return "MEO Satellite";
    if (orbit.includes("ground")) return "Ground Station";
    if (orbit.includes("polar")) return "Polar-Orbiting Satellite";
    if (orbit.includes("unknown") || name.includes("unknown")) return "Unknown Mission";
    return "LEO CubeSat";
  }
  function riskSeverityValue(label) {
    return ({ CALM: 0, WATCH: 1, ELEVATED: 2, STORM: 3 })[String(label || "").toUpperCase()] ?? 0;
  }

  function evaluateAlerts(bypassDedup = false) {
    if (!state.current) return;
    if (state.mode === "manual" && !state.manualConfirmed) {
      showToast("Demo/manual alerts are disabled until you select Demo/manual in Advanced.");
      return;
    }

    const { features, risk, gate } = state.current;
    const fired = [];
    const now = Date.now();
    const dedupMs = Math.max(0, safeNumber(state.alertRules.dedupMinutes) || 0) * 60000;

    const maybe = (rule, value, message) => {
      const sourceMode = state.mode;
      const dedupKey = `${rule}:${risk.riskLabel}:${sourceMode}`;
      const lastSame = state.alertHistory.find(a => a.dedupKey === dedupKey || (a.rule === rule && a.riskLabel === risk.riskLabel && a.sourceMode === sourceMode));
      const lastRule = state.alertHistory.find(a => a.rule === rule && a.sourceMode === sourceMode);
      const lastMs = lastSame ? Date.parse(lastSame.time) : 0;
      const escalated = lastRule && riskSeverityValue(risk.riskLabel) > riskSeverityValue(lastRule.riskLabel);
      if (bypassDedup || escalated || !lastMs || now - lastMs >= dedupMs) {
        fired.push({
          id: `AL-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          time: isoNow(),
          rule,
          value,
          message: escalated ? `${message} Escalation from ${modelLabelText(lastRule.riskLabel)} to ${modelLabelText(risk.riskLabel)}.` : message,
          riskLabel: risk.riskLabel,
          sourceMode,
          dedupKey,
          gate: gate.status,
          action: "Local app alert only. Review evidence, verify official sources, and follow authorized procedures."
        });
      }
    };

    if (Number.isFinite(features.kp) && features.kp >= state.alertRules.kpThreshold) {
      maybe("ALERT-KP", features.kp.toFixed(1), `Kp ${features.kp.toFixed(1)} ≥ local threshold ${state.alertRules.kpThreshold}.`);
    }
    if (Number.isFinite(features.bzMin) && Number.isFinite(features.bzDuration) &&
      features.bzMin <= state.alertRules.bzThreshold && features.bzDuration >= state.alertRules.bzDurationThreshold) {
      maybe("ALERT-BZ-DURATION", `${features.bzMin.toFixed(1)} nT / ${features.bzDuration.toFixed(0)} min`, "Southward Bz threshold and duration threshold both exceeded.");
    }
    if (Number.isFinite(features.speed) && features.speed >= state.alertRules.speedThreshold) {
      maybe("ALERT-SPEED", `${features.speed.toFixed(0)} km/s`, `Solar-wind speed ≥ local threshold ${state.alertRules.speedThreshold} km/s.`);
    }

    const dq = features.dataQuality || {};
    if (Number.isFinite(dq.latencyMin) && dq.latencyMin >= state.alertRules.staleMinutes) {
      maybe("ALERT-DATA-STALE", `${dq.latencyMin.toFixed(1)} min`, "Live data latency exceeded local stale-data threshold.");
    }
    if (dq.status === "missing" || dq.status === "partial") maybe("ALERT-DATA-MISSING", dq.status, "Critical live data are missing or partial.");

    if (fired.length) {
      state.alertHistory.unshift(...fired);
      state.alertHistory = state.alertHistory.slice(0, 120);
      writeStore("shield.alertHistory", state.alertHistory);
      addAudit("ALERT", `${fired.length} local app alert rule(s) fired.`, { rules: fired.map(f => f.rule) }, { silent: true });
      showToast(`${fired.length} local app alert rule(s) fired.`);
    } else {
      addAudit("ALERT", "Local app alert rules evaluated; no new rules fired.", { riskLabel: risk.riskLabel, dedupMinutes: state.alertRules.dedupMinutes }, { silent: true });
      showToast("No new local app alert rules fired for the current state.");
    }
    renderLedger();
    renderDashboard();
  }
  function briefSourceRows(features) {
    const fq = features.feedQuality || state.feedQuality || archiveFeedQualityMap(state.archiveCoverage);
    const rows = [
      ["kp", "Historical Kp archive"],
      ["bz", "Historical IMF Bz archive"],
      ["bt", "Historical IMF Bt archive"],
      ["speed", "Historical solar-wind speed archive"],
      ["density", "Historical solar-wind density archive"],
      ["xray", "Historical GOES X-ray archive"],
      ["alerts", "Historical alert/event archive"]
    ];
    return rows.map(([key, label]) => {
      const q = fq[key] || coverageToQuality(key, state.archiveCoverage);
      return {
        key,
        label,
        url: key,
        status: q.shortLabel || q.label || q.status || "not loaded",
        latest: q.finalizedThroughUtc || q.archiveAsOfUtc || state.archiveAsOfUtc || null,
        fetchedAt: null,
        rowCount: q.rowCount ?? q.selectedPointCount ?? null,
        warnings: q.parserWarnings || q.warnings || [],
        sourceVersion: q.sourceVersion || state.sourceVersions?.[key] || "local-archive",
        coveragePct: q.coveragePct ?? null
      };
    });
  }

  function buildBriefMarkdown() {
    if (!state.current) return "";
    const { features, risk, coverage, impacts, actions, gate } = state.current;
    const audience = $("#briefAudience")?.value || "General public / beginner";
    const style = $("#briefStyle")?.value || "concise";
    const includeImpacts = $("#includeImpacts")?.checked ?? true;
    const includeActions = $("#includeActions")?.checked ?? true;
    const includeLimits = true;
    const dq = features.dataQuality || {};
    const modelLabel = modelLabelText(risk.riskLabel);
    const official = features.officialSwpcScale || gScaleFromKp(features.kp);
    const radio = features.radioBlackoutContext || rScaleFromXrayFlux(features.xrayFlux);
    const generatedAt = isoNow();
    const watermark = state.mode === "manual" ? "SIMULATED / not historical archive" : state.mode === "replay" ? "REPLAY FRAME / not historical archive" : "HISTORICAL ARCHIVE WINDOW";
    const dataDefinition = state.current?.dataDefinition || state.analysisContext?.dataDefinition || state.lastDataDefinition || buildCurrentAnalysisBundle().dataDefinition;
    const runId = state.lastAnalysisRun?.runId || state.analysisContext?.runId || "not run";
    const modelRunIds = state.lastDeterministicModels
      ? Object.entries(state.lastDeterministicModels).map(([key, model]) => `${key}=${model?.modelRunId || "not-run"}`).join("; ")
      : "not run";
    const cloudRunId = state.cloudMlForecast?.provenance?.runId || state.cloudMlForecast?.modelRunId || "not run";

    const lines = [];
    lines.push("# Space Weather Mission Shield Lite — Brief");
    lines.push("");
    lines.push(`Generated at UTC: ${formatUtcTime(generatedAt)}`);
    lines.push(`Generated local time: ${formatLocalTime(generatedAt)}`);
    lines.push(`Model version: ${MODEL_VERSION}`);
    lines.push(`Source mode: ${sourceLabel()}`);
    lines.push(`Mode watermark: ${watermark}`);
    lines.push(`Run ID: ${runId}; stale=${state.analysisDirty ? "yes — update needed" : "no"}`);
    lines.push(`Data definition: ${dataDefinition.schemaVersion}; range=${dataDefinition.timeRange.label}; interval=${dataDefinition.dataInterval.label}; aggregation=${dataDefinition.aggregation.mode}; featureWindow=${dataDefinition.featureWindow.effectiveMinutes} min; outlook=${dataDefinition.outlook.label}`);
    lines.push(`Source coverage warnings: ${dataDefinition.coverageWarnings.length ? dataDefinition.coverageWarnings.join(" | ") : "none"}`);
    lines.push(`Deterministic model run IDs: ${modelRunIds}`);
    lines.push(`CloudML run ID: ${cloudRunId}`);
    lines.push(`Audience: ${audience}`);
    lines.push(`Official verification required: yes — verify NOAA SWPC products and mission-authorized procedures for real decisions.`);
    lines.push(`Scope: ${EDU_SCOPE_NOTE}`);
    lines.push("");
    lines.push("## Historical evidence from selected window");
    lines.push(`- Model label: ${modelLabel} (internal code: ${risk.riskLabel})`);
    lines.push(`- Official/Kp context: ${official.label || official.code || "unknown"} — ${official.detail || "verify official SWPC products"}`);
    lines.push(`- X-ray/radio context: ${xrayClass(features.xrayFlux)} · ${radio.label || "R-scale context unknown"} (context only)`);
    lines.push(`- Data state: ${dq.label || "—"}${dq.latencyMin ? ` (${latencyLabel(dq.latencyMin)} latency)` : ""}`);
    lines.push(`- Evidence timestamp: ${formatUtcTime(features.timestamp || dq.latest)} (${ageLabel(features.timestamp || dq.latest)})`);
    lines.push(`- Kp: ${round(features.kp, 1)}${features.kpSource ? ` · ${features.kpSource}` : ""}`);
    lines.push(`- Solar-wind speed: ${round(features.speed, 0)} km/s`);
    lines.push(`- Plasma density: ${round(features.density, 1)} cm⁻³`);
    lines.push(`- Bz minimum: ${round(features.bzMin, 1)} nT`);
    lines.push(`- Southward Bz duration: ${round(features.bzDuration, 0)} min${features.bzGapCount ? `; gap count ${features.bzGapCount}` : ""}`);
    lines.push(`- Bt maximum: ${round(features.btMax, 1)} nT`);
    lines.push(`- Recent shock/CME context: ${features.recentShock ? "present" : "not present"}${features.shockContext?.source ? ` · ${features.shockContext.source}` : ""}`);
    lines.push("");
    lines.push("## Risk result");
    lines.push(`- Educational model label: ${modelLabel}`);
    lines.push(`- Rule score index: ${risk.riskScore.toFixed(1)}`);
    lines.push(`- Model confidence: ${risk.confidence}`);
    if (style === "detailed") {
      lines.push(`- Uncalibrated score index display: ${Math.round(risk.probabilityKp5 * 100)}% scale proxy (not a validated probability).`);
    }
    lines.push(`- Training gate: ${gate.status}`);
    lines.push(`- Gate note: ${gate.note}`);
    lines.push("");
    lines.push("## Fired rules");
    if (risk.rules.length) {
      risk.rules.forEach(rule => lines.push(`- ${rule}`));
    } else {
      lines.push("- No threshold rules fired.");
    }

    lines.push("");
    lines.push("## Evidence details");
    risk.evidence.forEach(item => lines.push(`- ${item.rule}: ${item.message}`));

    lines.push("");
    lines.push("## Sources used");
    briefSourceRows(features).forEach(row => {
      lines.push(`- ${row.label}: ${row.status}; latest=${row.latest ? formatUtcTime(row.latest) : "—"}; fetched=${row.fetchedAt ? formatUtcTime(row.fetchedAt) : "—"}; rows=${row.rowCount ?? "—"}; url=${row.url}`);
      if (row.warnings.length) lines.push(`  - Parser/fetch warnings: ${row.warnings.join("; ")}`);
    });

    lines.push("");
    lines.push("## Mission context");
    lines.push(`- Mission name: ${state.mission.missionName || "Unnamed mission"}`);
    lines.push(`- Mission type: ${missionType(state.mission)}`);
    lines.push(`- Orbit class: ${state.mission.orbitClass || "Unknown"}`);
    lines.push(`- Communications: ${state.mission.communications || "Unknown"}`);
    lines.push(`- Critical operations during ${outlookHorizonLabel(state.analysisSettings.outlookHorizonHours, { fallback: "selected outlook window" })}: ${state.mission.criticalOps || "Unknown"}`);
    lines.push(`- Coverage conclusion: ${coverage.conclusion}`);
    lines.push(`- Mission fit: supported ${coverage.supportedHazards.length}/5; partial ${coverage.partialHazards.length}/5; locked ${coverage.unsupportedCriticalHazards.length}/5.`);
    if (coverage.unsupportedCriticalHazards.length) lines.push(`- Unsupported critical hazards: ${coverage.unsupportedCriticalHazards.join(", ")}`);

    if (includeImpacts) {
      lines.push("");
      lines.push("## Subsystem impact summary");
      impacts.forEach(row => {
        lines.push(`- ${row.subsystem}: ${row.severity} — ${row.interpretation} (${row.scopeNote})`);
      });
    }

    if (includeActions) {
      lines.push("");
      lines.push("## Training action queue");
      actions.slice(0, 8).forEach(action => lines.push(`- ${action}`));
    }

    lines.push("");
    lines.push("## CloudML / forecasting provenance");
    lines.push(`- AI explanation module: optional Gemini explanation/outlook layer inside the unified run.`);
    lines.push(`- AI/CloudML status: ${state.cloudMlStatus?.label || "AI explanation: not checked"}.`);
    lines.push(`- CloudML schema: ${state.cloudMlForecast?.schemaVersion || CLOUDML_FORECAST_SCHEMA_VERSION}.`);
    lines.push(`- CloudML model: ${state.cloudMlForecast?.modelId || "not run / not configured"}.`);
    lines.push(`- Long-horizon AI explanations are marked experimental until backtested/calibrated.`);
    if (state.cloudMlForecast?.possibleEvents?.length) {
      state.cloudMlForecast.possibleEvents.forEach(event => {
        lines.push(`- Possible event: ${event.eventType}; band=${event.probabilityBand}; confidence=${event.confidence}; evidence=${(event.evidence || []).join(" | ")}`);
      });
    }

    if (includeLimits) {
      lines.push("");
      lines.push("## Important limits");
      HARD_LIMITS.forEach(limit => lines.push(`- ${limit}`));
      lines.push("- This output is not an official forecast, flight-rule engine, radiation/safety assessment, or spacecraft command recommendation.");
    }

    return lines.join("\n");
  }
  function buildBriefHtml(markdown = currentBriefMarkdown()) {
    const body = markdownPreview(markdown);
    const features = state.current?.features || {};
    const risk = state.current?.risk || {};
    const dq = features.dataQuality || {};
    const sourceRows = briefSourceRows(features);
    const dataDefinition = state.current?.dataDefinition || state.lastDataDefinition || buildCurrentAnalysisBundle().dataDefinition;
    const metadata = {
      generatedAtUtc: formatUtcTime(isoNow()),
      modelVersion: MODEL_VERSION,
      sourceMode: sourceLabel(),
      modeWatermark: state.mode === "manual" ? "SIMULATED / not historical archive" : state.mode === "replay" ? "REPLAY FRAME / not historical archive" : "HISTORICAL ARCHIVE WINDOW",
      dataDefinition: `${dataDefinition.schemaVersion}; ${dataDefinition.timeRange.label}; ${dataDefinition.dataInterval.label}; feature ${dataDefinition.featureWindow.effectiveMinutes} min; outlook ${dataDefinition.outlook.label}`,
      cloudMl: state.cloudMlForecast ? `${state.cloudMlForecast.provider} ${state.cloudMlForecast.modelId} ${state.cloudMlForecast.schemaVersion}` : (state.cloudMlStatus?.label || "Gemini service: not checked"),
      modelLabel: modelLabelText(risk.riskLabel),
      dataState: dq.label || "—",
      evidenceTimestamp: formatUtcTime(features.timestamp || dq.latest)
    };
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Space Weather Mission Shield Lite Brief</title>
<style>
  body{font-family:Inter,Segoe UI,sans-serif;margin:0;padding:28px;background:#06162f;color:#102033;}
  .brief{max-width:980px;margin:0 auto;background:#fff;border-radius:24px;padding:28px;box-shadow:0 22px 70px rgba(0,0,0,.25);}
  h1,h2,h3{letter-spacing:-.03em;color:#102033;}
  h1{font-size:2rem;margin-top:0}
  h2{margin-top:1.4rem;border-top:1px solid #d9ecff;padding-top:1rem}
  p,li{color:#4f6078;line-height:1.55}
  ul{padding-left:1.2rem}
  code{display:block;white-space:pre-wrap;overflow-wrap:anywhere;color:#0f4774;background:#eef7ff;padding:3px 5px;border-radius:6px}
  .guardrail,.metadata{padding:12px 14px;border:1px solid #9df4eb;background:#e8fffb;border-radius:16px;color:#0f4774;font-weight:700}
  .metadata{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;margin:12px 0 18px;background:#f3fbff;border-color:#cfeaff;font-weight:650}
  .source-table{width:100%;border-collapse:collapse;margin:12px 0 18px;font-size:.88rem}
  .source-table th,.source-table td{border-bottom:1px solid #d9ecff;padding:8px;text-align:left;vertical-align:top}
</style>
</head>
<body>
  <main class="brief">
    <p class="guardrail">${escapeHtml(renderLimitCue("short"))}</p>
    <section class="metadata" aria-label="Brief metadata">
      ${Object.entries(metadata).map(([key, value]) => `<div><strong>${escapeHtml(key)}</strong><br>${escapeHtml(value)}</div>`).join("")}
    </section>
    <table class="source-table" aria-label="Sources used">
      <thead><tr><th>Source</th><th>Status</th><th>Latest</th><th>Fetched</th><th>Rows</th></tr></thead>
      <tbody>
        ${sourceRows.map(row => `<tr><td>${escapeHtml(row.label)}</td><td>${escapeHtml(row.status)}</td><td>${row.latest ? escapeHtml(formatUtcTime(row.latest)) : "—"}</td><td>${row.fetchedAt ? escapeHtml(formatUtcTime(row.fetchedAt)) : "—"}</td><td>${escapeHtml(row.rowCount ?? "—")}</td></tr>`).join("")}
      </tbody>
    </table>
    ${body}
  </main>
</body>
</html>`;
  }

  function currentBriefMarkdown() {
    const edited = $("#briefText")?.value?.trim();
    return edited || buildBriefMarkdown();
  }

  function withMandatoryBriefLimits(markdown) {
    const text = String(markdown || "");
    if (/##\s+Important limits/i.test(text) && /No radiation dosage assessment/i.test(text)) return text;
    return `${text.trim()}\n\n## Important limits\n- ${HARD_LIMITS.join("\n- ")}\n- This output is not an official forecast, flight-rule engine, radiation/safety assessment, or spacecraft command recommendation.`;
  }


  async function saveTextFile(defaultPath, content, filters) {
    if (window.shieldAPI?.saveTextFile) {
      const result = await window.shieldAPI.saveTextFile({ defaultPath, content, filters });
      if (result?.canceled) return false;
      return result;
    }

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = defaultPath;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return { filePath: defaultPath };
  }
  async function exportBrief(type = "html") {
    if (!state.current || state.loading.export) return;
    setExportLoading(true);
    try {
      const stamp = humanFileTime();
      let defaultPath;
      let content;
      let filters;
      const markdown = withMandatoryBriefLimits(currentBriefMarkdown());
      if (type === "markdown") {
        defaultPath = `mission-shield-brief-${stamp}.md`;
        content = markdown;
        filters = [{ name: "Markdown", extensions: ["md"] }, { name: "Text", extensions: ["txt"] }];
      } else {
        defaultPath = `mission-shield-brief-${stamp}.html`;
        content = buildBriefHtml(markdown);
        filters = [{ name: "HTML", extensions: ["html"] }];
      }

      const result = await saveTextFile(defaultPath, content, filters);
      if (result) {
        state.lastExport = { type: type.toUpperCase(), time: isoNow(), filePath: result.filePath || defaultPath };
        writeStore("shield.lastExport", state.lastExport);
        addAudit("EXPORT", `${type.toUpperCase()} brief exported from current edited text.`, { filePath: state.lastExport.filePath }, { silent: true });
        renderDashboard();
        renderLedger();
        showToast(`${type.toUpperCase()} brief export prepared.`);
      }
    } finally {
      setExportLoading(false);
    }
  }
  async function exportJsonEvidence() {
    if (state.loading.export) return;
    setExportLoading(true);
    try {
      const payload = {
        schema: "mission-shield-evidence-v2",
        modelVersion: MODEL_VERSION,
        exportedAt: isoNow(),
        exportedAtUtc: formatUtcTime(isoNow()),
        scope: EDU_SCOPE_NOTE,
        hardLimits: HARD_LIMITS,
        mode: state.mode,
        mission: state.mission,
        runId: state.lastAnalysisRun?.runId || state.analysisContext?.runId || null,
        analysisContext: state.analysisContext,
        dataDefinition: state.current?.dataDefinition || state.analysisContext?.dataDefinition || state.lastDataDefinition || buildCurrentAnalysisBundle().dataDefinition,
        deterministicModels: state.lastDeterministicModels,
        cloudMlForecast: state.cloudMlForecast,
        cloudMlStatus: state.cloudMlStatus,
        modelRunIds: state.lastDeterministicModels
          ? Object.fromEntries(Object.entries(state.lastDeterministicModels).map(([key, model]) => [key, model?.modelRunId || null]))
          : {},
        current: state.current,
        feedQuality: state.current?.features?.feedQuality || state.feedQuality,
        alertRules: state.alertRules,
        alertHistory: state.alertHistory.slice(0, 100),
        auditTrail: state.auditTrail.slice(0, 100)
      };
      const defaultPath = `mission-shield-evidence-${humanFileTime()}.json`;
      const result = await saveTextFile(defaultPath, JSON.stringify(payload, null, 2), [{ name: "JSON", extensions: ["json"] }]);
      if (result) {
        state.lastExport = { type: "JSON", time: isoNow(), filePath: result.filePath || defaultPath };
        writeStore("shield.lastExport", state.lastExport);
        addAudit("EXPORT", "JSON evidence export prepared.", { filePath: state.lastExport.filePath }, { silent: true });
        renderDashboard();
        renderLedger();
        showToast("JSON evidence export prepared.");
      }
    } finally {
      setExportLoading(false);
    }
  }
  async function exportCsvLedger() {
    if (state.loading.export) return;
    setExportLoading(true);
    try {
      const rows = [["kind", "time", "id_or_rule", "message", "risk_label", "value"]];
      state.alertHistory.forEach(a => rows.push(["alert", a.time, a.rule, a.message, a.riskLabel, a.value]));
      state.auditTrail.forEach(a => rows.push(["audit", a.time, a.id, a.message, "", a.type]));
      const header = `# schema=mission-shield-history-v1 model=${MODEL_VERSION} exportedAt=${isoNow()}`;
      const csv = `${header}\n${rows.map(row => row.map(cell => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\n")}`;
      const defaultPath = `mission-shield-history-${humanFileTime()}.csv`;
      const result = await saveTextFile(defaultPath, csv, [{ name: "CSV", extensions: ["csv"] }]);
      if (result) {
        state.lastExport = { type: "CSV", time: isoNow(), filePath: result.filePath || defaultPath };
        writeStore("shield.lastExport", state.lastExport);
        addAudit("EXPORT", "CSV history export prepared.", { filePath: state.lastExport.filePath }, { silent: true });
        renderDashboard();
        renderLedger();
        showToast("CSV history export prepared.");
      }
    } finally {
      setExportLoading(false);
    }
  }

  async function copyStateToken() {
    const scenario = {
      schema: "space-weather-mission-shield-lite-scenario",
      version: STORE_VERSION,
      mode: state.mode,
      manual: state.manual,
      mission: state.mission,
      alertRules: state.alertRules,
      replay: { scenarioName: state.replay.scenarioName, ...state.replay.modifiers }
    };
    const token = btoa(unescape(encodeURIComponent(JSON.stringify(scenario))));
    await navigator.clipboard?.writeText(token);
    addAudit("EXPORT", "Scenario share token copied to clipboard.", {}, { silent: true });
    showToast("Scenario share token copied.");
  }

  function decodeScenarioToken(raw) {
    const text = String(raw || "").trim();
    if (!text) throw new Error("Paste a scenario token or JSON first.");
    if (text.length > 20000) throw new Error("Scenario token is too large.");
    try {
      return JSON.parse(text);
    } catch {
      try {
        return JSON.parse(decodeURIComponent(escape(atob(text))));
      } catch {
        throw new Error("Scenario could not be decoded as JSON or base64 JSON.");
      }
    }
  }

  function cleanScenarioString(value, max = 140, fallback = "") {
    const s = String(value ?? fallback).replace(/[\u0000-\u001f\u007f]/g, " ").trim();
    return s.slice(0, max);
  }

  function validateScenarioPayload(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Scenario payload must be an object.");
    const safe = {};
    const allowedModes = new Set(["live", "manual", "replay"]);
    if (data.mode !== undefined) safe.mode = allowedModes.has(String(data.mode)) ? String(data.mode) : "manual";

    if (data.manual && typeof data.manual === "object") {
      safe.manual = {
        ...DEFAULT_MANUAL,
        kp: clamp(safeNumber(data.manual.kp) ?? DEFAULT_MANUAL.kp, 0, 9),
        speed: clamp(safeNumber(data.manual.speed) ?? DEFAULT_MANUAL.speed, 250, 1200),
        density: clamp(safeNumber(data.manual.density) ?? DEFAULT_MANUAL.density, 0, 80),
        bzMin: clamp(safeNumber(data.manual.bzMin) ?? DEFAULT_MANUAL.bzMin, -50, 50),
        bzDuration: clamp(safeNumber(data.manual.bzDuration) ?? DEFAULT_MANUAL.bzDuration, 0, 240),
        btMax: clamp(safeNumber(data.manual.btMax) ?? DEFAULT_MANUAL.btMax, 0, 80),
        xrayFlux: clamp(safeNumber(data.manual.xrayFlux) ?? DEFAULT_MANUAL.xrayFlux, 0, 0.01),
        recentShock: Boolean(data.manual.recentShock),
        timestamp: isoNow()
      };
    }

    if (data.mission && typeof data.mission === "object") {
      const allowedOrbits = new Set(["LEO", "Polar LEO", "MEO", "GEO", "Lunar", "Interplanetary", "Ground", "Human EVA", "Unknown"]);
      const orbitClass = allowedOrbits.has(String(data.mission.orbitClass)) ? String(data.mission.orbitClass) : "Unknown";
      safe.mission = {
        missionName: cleanScenarioString(data.mission.missionName, 80, "Imported mission"),
        orbitClass,
        altitudeKm: data.mission.altitudeKm === "" ? "" : clamp(safeNumber(data.mission.altitudeKm) ?? 0, 0, 500000),
        communications: cleanScenarioString(data.mission.communications, 120, "Unknown"),
        criticalOps: cleanScenarioString(data.mission.criticalOps, 160, "unknown"),
        subsystemFocus: cleanScenarioString(data.mission.subsystemFocus, 80, "All subsystems"),
        missionNotes: cleanScenarioString(data.mission.missionNotes, 500, "")
      };
      safe.mission.missionType = missionTypeFromOrbit(safe.mission.orbitClass, safe.mission.missionName);
    }

    if (data.alertRules && typeof data.alertRules === "object") {
      safe.alertRules = {
        kpThreshold: clamp(safeNumber(data.alertRules.kpThreshold) ?? ALERT_DEFAULTS.kpThreshold, 0, 9),
        bzThreshold: clamp(safeNumber(data.alertRules.bzThreshold) ?? ALERT_DEFAULTS.bzThreshold, -40, 20),
        bzDurationThreshold: clamp(safeNumber(data.alertRules.bzDurationThreshold) ?? ALERT_DEFAULTS.bzDurationThreshold, 0, 240),
        speedThreshold: clamp(safeNumber(data.alertRules.speedThreshold) ?? ALERT_DEFAULTS.speedThreshold, 250, 1200),
        staleMinutes: clamp(safeNumber(data.alertRules.staleMinutes) ?? ALERT_DEFAULTS.staleMinutes, 5, 360),
        dedupMinutes: clamp(safeNumber(data.alertRules.dedupMinutes) ?? ALERT_DEFAULTS.dedupMinutes, 0, 240)
      };
    }

    if (data.replay && typeof data.replay === "object") {
      safe.replay = {
        kpOffset: clamp(safeNumber(data.replay.kpOffset) ?? 0, -2, 2),
        bzOffset: clamp(safeNumber(data.replay.bzOffset) ?? 0, -10, 10),
        speedPct: clamp(safeNumber(data.replay.speedPct) ?? 0, -30, 35),
        forceShock: Boolean(data.replay.forceShock)
      };
      if (SCENARIOS[data.replay.scenarioName]) safe.replay.scenarioName = data.replay.scenarioName;
    }

    const supported = ["manual", "mission", "alertRules", "replay", "mode"].filter(key => Object.prototype.hasOwnProperty.call(safe, key));
    if (!supported.length) throw new Error("Scenario contains no supported fields.");
    return safe;
  }

  function scenarioImportPreview(data) {
    const safe = validateScenarioPayload(data);
    const changes = [];
    if (safe.manual) changes.push("demo/manual values");
    if (safe.mission) changes.push(`mission profile${safe.mission.missionName ? ` (${safe.mission.missionName})` : ""}`);
    if (safe.alertRules) changes.push("alert rules");
    if (safe.replay) changes.push("replay modifiers");
    if (safe.mode) changes.push(`mode request (${safe.mode})`);
    return { safe, changes };
  }

  function applyScenarioObject(data) {
    const safe = validateScenarioPayload(data);
    const applied = [];
    if (safe.manual) {
      state.manual = { ...DEFAULT_MANUAL, ...safe.manual, timestamp: isoNow() };
      applied.push("demo/manual values");
    }
    if (safe.mission) {
      state.mission = { ...state.mission, ...safe.mission };
      state.mission.missionType = missionTypeFromOrbit(state.mission.orbitClass, state.mission.missionName);
      syncMissionInputs();
      applied.push("mission profile");
    }
    if (safe.alertRules) {
      state.alertRules = { ...ALERT_DEFAULTS, ...safe.alertRules };
      syncAlertInputs();
      applied.push("alert rules");
    }
    if (safe.replay) {
      state.replay.modifiers = { ...state.replay.modifiers, ...safe.replay };
      if (safe.replay.scenarioName) state.replay.scenarioName = safe.replay.scenarioName;
      syncWhatIfOutputs();
      applied.push("replay modifiers");
    }
    state.mode = "historical";
    state.manualConfirmed = false;
    writeStore("shield.manualConfirmed", state.manualConfirmed);
    addAudit("IMPORT", `Scenario imported: ${applied.join(", ") || "no changes"}.`, {}, { silent: true });
    recompute();
    return applied;
  }

  function importScenarioToken(raw) {
    const status = $("#scenarioImportStatus");
    const btn = $("#importScenarioBtn");
    try {
      if (!state.pendingScenario) {
        const data = decodeScenarioToken(raw);
        const preview = scenarioImportPreview(data);
        state.pendingScenario = preview.safe;
        if (status) status.textContent = `Preview: this will import ${preview.changes.join(", ")}. Click Apply import to continue.`;
        if (btn) btn.textContent = "Apply import";
        showToast("Scenario validated. Review preview, then apply.");
        return true;
      }
      const applied = applyScenarioObject(state.pendingScenario);
      state.pendingScenario = null;
      if (status) status.textContent = `Imported and applied: ${applied.join(", ") || "no changes"}.`;
      if (btn) btn.textContent = "Preview & import";
      showToast("Scenario imported.");
      return true;
    } catch (error) {
      state.pendingScenario = null;
      if (btn) btn.textContent = "Preview & import";
      if (status) status.textContent = error.message;
      showToast(error.message);
      return false;
    }
  }

  async function copyBriefText() {
    const text = currentBriefMarkdown();
    await navigator.clipboard?.writeText(text);
    addAudit("BRIEF", "Brief copied to clipboard.", {}, { silent: true });
    showToast("Brief text copied.");
  }


  async function openDataFolder() {
    if (window.shieldAPI?.openDataFolder) {
      const folder = await window.shieldAPI.openDataFolder();
      showToast(`Opened local app folder: ${folder}`);
    } else {
      showToast("Settings folder is available only in the Electron app.");
    }
  }

  function scenarioBaseData(name) {
    const key = SCENARIOS[name] ? name : "CME arrival training storm";
    const len = 96;
    const start = Date.now() - (len - 1) * 5 * 60000;
    const points = [];
    for (let i = 0; i < len; i++) {
      const t = new Date(start + i * 5 * 60000).toISOString();
      const wave = Math.sin(i / 7) * 0.35 + Math.cos(i / 11) * 0.18;
      let kp = 2.2 + wave;
      let speed = 390 + Math.sin(i / 9) * 24;
      let density = 5.2 + Math.cos(i / 8) * 1.3;
      let bz = -1.2 + Math.sin(i / 5) * 2.2;
      let bt = 6.2 + Math.abs(Math.sin(i / 10)) * 3.5;
      let xrayFlux = 8e-7;
      let recentShock = false;
      let gap = false;

      if (key === "CME arrival training storm") {
        if (i >= 18) {
          density += clamp((i - 18) / 8, 0, 1) * 13;
          speed += clamp((i - 18) / 18, 0, 1) * 245;
          bt += clamp((i - 18) / 11, 0, 1) * 16;
          recentShock = i < 42;
        }
        if (i >= 26 && i <= 58) {
          bz = -8.5 - Math.sin((i - 26) / 6) * 5.5;
          kp = 5.2 + Math.sin((i - 28) / 8) * 1.3 + clamp((i - 32) / 18, 0, 1) * 1.3;
        }
        if (i > 58) {
          bz = -3 + Math.sin(i / 5) * 2.4;
          kp = 4.6 - clamp((i - 58) / 32, 0, 1) * 2.0 + Math.sin(i / 6) * 0.35;
          density = 10 - clamp((i - 58) / 28, 0, 1) * 4;
          speed = 640 - clamp((i - 58) / 36, 0, 1) * 90;
          bt = 15 - clamp((i - 58) / 30, 0, 1) * 8;
        }
        xrayFlux = i > 35 && i < 45 ? 1.4e-6 : 9e-7;
      }

      if (key === "High-speed stream rehearsal") {
        speed = 385 + clamp((i - 20) / 30, 0, 1) * 285 - clamp((i - 68) / 28, 0, 1) * 90 + Math.sin(i / 5) * 28;
        kp = 2.5 + clamp((i - 26) / 20, 0, 1) * 2.6 - clamp((i - 70) / 20, 0, 1) * 1.5 + Math.sin(i / 6) * .45;
        bz = -2.2 + Math.sin(i / 4) * 4.2;
        if (i > 36 && i < 61) bz -= 2.7;
        bt = 7 + clamp((i - 26) / 20, 0, 1) * 7 + Math.sin(i / 8) * 1.5;
        density = 4.8 + Math.sin(i / 7) * 1.2;
      }

      if (key === "Quiet baseline") {
        kp = 1.8 + Math.sin(i / 8) * 0.45;
        speed = 360 + Math.sin(i / 10) * 22;
        density = 4.4 + Math.cos(i / 8) * 1.1;
        bz = -0.8 + Math.sin(i / 6) * 2.4;
        bt = 5.5 + Math.abs(Math.sin(i / 11)) * 2;
      }

      if (key === "Data gap drill") {
        kp = 3.2 + Math.sin(i / 9) * 0.7;
        speed = 420 + Math.sin(i / 8) * 32;
        density = 6 + Math.cos(i / 6) * 1.5;
        bz = -2 + Math.sin(i / 5) * 3.2;
        bt = 7 + Math.abs(Math.sin(i / 10)) * 4;
        if (i >= 30 && i <= 43) gap = true;
        if (i > 50 && i < 67) {
          kp += 1.5;
          speed += 125;
          bz -= 4;
        }
      }

      points.push({
        t,
        kp: clamp(kp, 0, 9),
        speed: Math.max(250, speed),
        density: Math.max(0, density),
        bz,
        bt: Math.max(0, bt),
        xrayFlux,
        recentShock,
        gap
      });
    }
    return points;
  }

  function scenarioWorkingData() {
    const base = scenarioBaseData(state.replay.scenarioName);
    const m = state.replay.modifiers;
    return base.map(frame => ({
      ...frame,
      kp: clamp(frame.kp + m.kpOffset, 0, 9),
      bz: frame.bz + m.bzOffset,
      speed: Math.max(250, frame.speed * (1 + m.speedPct / 100)),
      recentShock: frame.recentShock || m.forceShock
    }));
  }

  function replayFeatures(options = {}) {
    const data = scenarioWorkingData();
    const idx = clamp(state.replay.index, 0, data.length - 1);
    const frame = data[idx];
    const frameMs = Date.parse(frame.t);
    const range = resolveTimeRange(state.analysisSettings, frameMs);
    const featureWindow = featureWindowDetailsForRange(range, state.analysisSettings);
    const startWindowMs = frameMs - featureWindow.minutes * 60000;
    const windowFrames = data.filter(f => {
      const x = Date.parse(f.t);
      return Number.isFinite(x) && x >= startWindowMs && x <= frameMs;
    });
    const bzPoints = windowFrames.map(f => ({ x: Date.parse(f.t), v: f.bz }));
    return {
      kp: frame.kp,
      speed: frame.speed,
      density: frame.density,
      bzMin: minValue(bzPoints),
      bzDuration: southwardDuration(bzPoints, -5, 8),
      btMax: maxValue(windowFrames.map(f => ({ x: Date.parse(f.t), v: f.bt }))),
      xrayFlux: frame.xrayFlux,
      recentShock: frame.recentShock,
      timestamp: frame.t,
      mode: "replay",
      dataQuality: replayDataQuality(frame),
      officialSwpcScale: gScaleFromKp(frame.kp),
      radioBlackoutContext: rScaleFromXrayFlux(frame.xrayFlux),
      modelVersion: MODEL_VERSION,
      featureWindowMinutes: featureWindow.minutes,
      featureWindowPreset: featureWindow.preset,
      featureWindowClamped: featureWindow.clamped
    };
  }

  function applyReplayFrame(show = true, stopPlayback = true) {
    if (stopPlayback) stopReplay(false);
    state.mode = "historical";
    writeStore("shield.mode", state.mode);
    markAnalysisInputsDirty("Replay frame/source input changed.");
    syncSourceButtons();
    recompute();
    if (show) switchPage("replay");
  }

  function playReplay() {
    const replayLength = scenarioWorkingData().length;
    if (state.replay.index >= replayLength - 1) state.replay.index = 0;
    state.mode = "historical";
    state.replay.playing = true;
    syncSourceButtons();
    if (state.replay.timer) clearInterval(state.replay.timer);
    state.replay.timer = setInterval(() => {
      stepReplay();
      recompute();
      if (state.replay.index >= scenarioWorkingData().length - 1) stopReplay();
    }, state.replay.intervalMs);
    applyReplayFrame(false, false);
    renderReplay();
  }

  function stopReplay(render = true) {
    state.replay.playing = false;
    if (state.replay.timer) {
      clearInterval(state.replay.timer);
      state.replay.timer = null;
    }
    if (render) renderReplay();
  }

  function stepReplay() {
    const len = scenarioWorkingData().length;
    state.replay.index = clamp(state.replay.index + 1, 0, len - 1);
    $("#frameSlider").value = state.replay.index;
  }

  function resetReplayModifiers() {
    state.replay.modifiers = { kpOffset: 0, bzOffset: 0, speedPct: 0, forceShock: false };
    $("#whatIfKp").value = 0;
    $("#whatIfBz").value = 0;
    $("#whatIfSpeed").value = 0;
    $("#whatIfShock").checked = false;
    syncWhatIfOutputs();
  }

  function syncWhatIfOutputs() {
    const m = state.replay.modifiers;
    $("#whatIfKpOut").textContent = `${m.kpOffset >= 0 ? "+" : ""}${m.kpOffset.toFixed(1)}`;
    $("#whatIfBzOut").textContent = `${m.bzOffset >= 0 ? "+" : ""}${m.bzOffset.toFixed(1)}`;
    $("#whatIfSpeedOut").textContent = `${m.speedPct >= 0 ? "+" : ""}${m.speedPct.toFixed(0)}%`;
  }

  function syntheticSeries(features) {
    const now = Date.parse(features.timestamp || isoNow()) || Date.now();
    const range = resolveTimeRange(state.analysisSettings, now);
    const minutes = Math.max(5, range.minutes);
    const targetCount = minutes <= 60 ? 24 : minutes <= 360 ? 72 : minutes <= 1440 ? 96 : minutes <= 43200 ? 160 : 220;
    const len = Math.max(8, Math.min(366, targetCount));
    const start = range.startMs;
    const step = len > 1 ? (range.endMs - range.startMs) / (len - 1) : 5 * 60000;
    const points = { kp: [], bz: [], speed: [], density: [], bt: [], xray: [] };
    for (let i = 0; i < len; i++) {
      const x = Math.round(start + i * step);
      const n = len > 1 ? i / (len - 1) : 1;
      const drift = Math.sin(i / 5) * 0.35 + Math.cos(i / 8) * 0.18;
      points.kp.push({ x, t: new Date(x).toISOString(), v: clamp((features.kp ?? 3) + drift - (1 - n) * 0.25, 0, 9) });
      points.bz.push({ x, t: new Date(x).toISOString(), v: (features.bzMin ?? -3) + Math.sin(i / 4) * 1.7 + (1 - n) * 1.0 });
      points.speed.push({ x, t: new Date(x).toISOString(), v: Math.max(250, (features.speed ?? 450) + Math.sin(i / 7) * 22 - (1 - n) * 16) });
      points.density.push({ x, t: new Date(x).toISOString(), v: Math.max(0, (features.density ?? 6) + Math.cos(i / 6) * 1.2) });
      points.bt.push({ x, t: new Date(x).toISOString(), v: Math.max(0, (features.btMax ?? 8) + Math.abs(Math.sin(i / 7)) * 2.4) });
      points.xray.push({ x, t: new Date(x).toISOString(), v: Math.max(1e-9, (features.xrayFlux ?? 1e-6) * (1 + Math.sin(i / 9) * 0.12)) });
    }
    points._syntheticCoverage = `${range.label} generated as simulation at ${len} decimated points`;
    return points;
  }

  function currentSeries() {
    state.mode = "historical";
    return normalizeHistoricalSeries(state.historicalSeries || {}, {
      archiveAsOfUtc: state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || archiveAsOfUtc(),
      analysisAsOfUtc: state.historicalQuery?.endUtc || state.archiveAsOfUtc || archiveAsOfUtc(),
      coverage: state.archiveCoverage || {},
      sourceVersions: state.sourceVersions || {}
    });
  }

  function deriveRiskTimeline(series) {
    const metricKeys = ["kp", "bz", "speed", "density", "bt"];
    const allTimes = [...new Set(metricKeys
      .flatMap(key => (series[key] || []).map(pointTimeMs).filter(Number.isFinite)))]
      .sort((a, b) => a - b);
    if (!allTimes.length) return [];

    const sorted = {};
    metricKeys.forEach(key => {
      sorted[key] = (series[key] || []).map(coercePoint).filter(Boolean).sort((a, b) => a.x - b.x);
    });

    const carryAt = (key, x) => {
      const arr = sorted[key] || [];
      let best = null;
      for (const point of arr) {
        if (point.x <= x) best = point;
        else break;
      }
      return best?.v ?? null;
    };

    return allTimes.map(x => {
      const bzHistory = sorted.bz.filter(point => point.x <= x && point.x >= x - Math.max(30, featureWindowMinutesForRange(resolveTimeRange(state.analysisSettings, x), state.analysisSettings)) * 60000);
      const btHistory = sorted.bt.filter(point => point.x <= x && point.x >= x - Math.max(30, featureWindowMinutesForRange(resolveTimeRange(state.analysisSettings, x), state.analysisSettings)) * 60000);
      const f = {
        kp: carryAt("kp", x),
        bzMin: minValue(bzHistory) ?? carryAt("bz", x),
        bzDuration: southwardDuration(bzHistory, -5, 8),
        speed: carryAt("speed", x),
        density: carryAt("density", x),
        btMax: maxValue(btHistory) ?? carryAt("bt", x),
        recentShock: false,
        dataQuality: { status: "timeline" }
      };
      const r = classifyGeomagnetic(f);
      return { x, t: new Date(x).toISOString(), v: r.riskScore };
    });
  }

  function updateCharts() {
    if (!state.current) return;
    const series = state.analysisContext?.selectedSeries || currentAnalysisSeries();
    const sourceType = series._sourceType || (state.mode === "live" ? "live" : state.mode === "replay" ? "replay" : "simulation");
    const sourceLabelForCharts = series._sourceLabel || (sourceType === "live" ? "LIVE" : sourceType === "replay" ? "REPLAY / training frame" : "SIMULATION / not historical archive");
    const chartLineDash = sourceType === "simulation" ? [9, 7] : sourceType === "replay" ? [3, 5] : [];
    const chartWatermark = sourceType === "simulation" ? "SIMULATED / not historical archive" : sourceType === "replay" ? "REPLAY FRAME / not historical archive" : "";
    const riskSeries = deriveRiskTimeline(series);
    const replayData = scenarioWorkingData();
    const replayRisk = replayData.map((frame, idx) => {
      const prev = replayData.slice(Math.max(0, idx - 18), idx + 1);
      const bzPoints = prev.map(f => ({ x: Date.parse(f.t), v: f.bz }));
      const r = classifyGeomagnetic({
        kp: frame.kp,
        speed: frame.speed,
        density: frame.density,
        bzMin: minValue(bzPoints),
        bzDuration: southwardDuration(bzPoints, -5, 8),
        btMax: frame.bt,
        recentShock: frame.recentShock,
        dataQuality: { status: "replay" }
      });
      return { x: Date.parse(frame.t), t: frame.t, v: r.riskScore };
    });

    setChart("dashboardChart", {
      title: "Risk-score timeline",
      yLabel: "score",
      series: [{ name: "Risk score", color: "#21e6d2", points: riskSeries, lineDash: chartLineDash }],
      sourceType,
      sourceLabel: sourceLabelForCharts,
      watermark: chartWatermark,
      yDomain: [0, 11],
      thresholds: [
        { y: 2, label: "EDU WATCH", color: "rgba(255,225,119,.42)" },
        { y: 4, label: "ELEVATED", color: "rgba(255,181,87,.45)" },
        { y: 7, label: "STORM", color: "rgba(255,94,120,.48)" }
      ],
      currentX: (state.current.features.timestamp ? Date.parse(state.current.features.timestamp) : null)
    });

    setChart("kpChart", {
      title: "Kp index",
      yLabel: "Kp",
      series: [{ name: "Kp", color: "#5effd4", points: series.kp || [], lineDash: chartLineDash }],
      sourceType,
      sourceLabel: sourceLabelForCharts,
      watermark: chartWatermark,
      yDomain: [0, 9],
      thresholds: [
        { y: 4, label: "Kp 4", color: "rgba(255,225,119,.38)" },
        { y: 5, label: "Kp 5", color: "rgba(255,181,87,.42)" },
        { y: 6, label: "Kp 6", color: "rgba(255,142,108,.42)" },
        { y: 7, label: "Kp 7", color: "rgba(255,94,120,.48)" }
      ]
    });

    setChart("bzChart", {
      title: "Bz GSM",
      yLabel: "nT",
      series: [{ name: "Bz", color: "#54a7ff", points: series.bz || [], lineDash: chartLineDash }],
      sourceType,
      sourceLabel: sourceLabelForCharts,
      watermark: chartWatermark,
      yDomain: [-30, 20],
      thresholds: [
        { y: -5, label: "≤ -5", color: "rgba(255,225,119,.45)" },
        { y: -10, label: "≤ -10", color: "rgba(255,94,120,.48)" }
      ],
      invertBandsBelow: true
    });

    setChart("speedChart", {
      title: "Solar-wind speed",
      yLabel: "km/s",
      series: [{ name: "Speed", color: "#ffb557", points: series.speed || [], lineDash: chartLineDash }],
      sourceType,
      sourceLabel: sourceLabelForCharts,
      watermark: chartWatermark,
      yDomain: [250, 900],
      thresholds: [
        { y: 500, label: "500", color: "rgba(255,225,119,.42)" },
        { y: 700, label: "700", color: "rgba(255,94,120,.44)" }
      ]
    });

    setChart("replayChart", {
      title: "Replay composite",
      yLabel: "score / Kp",
      series: [
        { name: "Risk score", color: "#21e6d2", points: replayRisk, lineDash: [3, 5] },
        { name: "Kp", color: "#ffe177", points: replayData.map(f => ({ x: Date.parse(f.t), t: f.t, v: f.kp, gap: f.gap })), lineDash: [3, 5] },
        { name: "Bz abs(south)", color: "#b86dff", points: replayData.map(f => ({ x: Date.parse(f.t), t: f.t, v: Math.max(0, -f.bz / 2), gap: f.gap })), lineDash: [3, 5] }
      ],
      sourceType: "replay",
      sourceLabel: "REPLAY / training scenario",
      watermark: "REPLAY FRAME / not historical archive",
      gapBands: replayData.filter(f => f.gap).map(f => ({ x: Date.parse(f.t), label: "synthetic data gap" })),
      yDomain: [0, 11],
      thresholds: [
        { y: 2, label: "EDU WATCH", color: "rgba(255,225,119,.42)" },
        { y: 4, label: "ELEVATED", color: "rgba(255,181,87,.45)" },
        { y: 7, label: "STORM", color: "rgba(255,94,120,.48)" }
      ],
      currentX: replayData[state.replay.index] ? Date.parse(replayData[state.replay.index].t) : null
    });
  }
  function setChart(canvasId, config) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("tabindex", "0");
    canvas.setAttribute("aria-label", config.ariaLabel || `${config.title || "Chart"} with ${config.series?.length || 0} series. Keyboard: Arrow keys pan, plus/minus zoom, Home reset.`);
    const allPoints = [];
    (config.series || []).forEach(series => (series.points || []).forEach(point => {
      if (Number.isFinite(point.x) && Number.isFinite(point.v)) allPoints.push(point);
    }));
    if (!allPoints.length) {
      updateChartSummary(canvasId, config, []);
      updateChartDataTable(canvasId, config, []);
      drawEmptyCanvas(canvas, "No chart data available yet.");
      return;
    }
    const minX = allPoints.reduce((best, p) => Math.min(best, p.x), Infinity);
    const maxX = allPoints.reduce((best, p) => Math.max(best, p.x), -Infinity);
    if (!charts[canvasId]) {
      charts[canvasId] = { canvas, view: { minX, maxX }, defaultView: { minX, maxX }, dragging: false, hover: null };
      installChartInteractions(charts[canvasId]);
    }
    const chart = charts[canvasId];
    chart.config = config;
    chart.defaultView = { minX, maxX };
    if (!chart.view || chart.view.minX < minX || chart.view.maxX > maxX || chart.view.minX === chart.view.maxX) {
      chart.view = { minX, maxX };
    }
    updateChartSummary(canvasId, config, allPoints);
    updateChartDataTable(canvasId, config, allPoints);
    scheduleDrawChart(chart);
  }

  function scheduleDrawChart(chart) {
    if (!chart) return;
    if (chart._raf) cancelAnimationFrame(chart._raf);
    chart._raf = requestAnimationFrame(() => {
      chart._raf = null;
      drawChart(chart);
    });
  }

  function resetChart(canvasId) {
    const chart = charts[canvasId];
    if (!chart) return;
    chart.view = { ...chart.defaultView };
    chart.hover = null;
    drawChart(chart);
    showToast("Chart zoom reset.");
  }

  function updateChartSummary(canvasId, config, points) {
    const el = document.getElementById(`${canvasId}Summary`);
    if (!el) return;
    const prefix = config.watermark ? `${config.watermark}. ` : config.sourceLabel ? `${config.sourceLabel}. ` : "";
    if (!points.length) {
      el.textContent = `${prefix}${config.title || "Chart"}: no data available yet.`;
      return;
    }
    const first = points.reduce((a, b) => a.x < b.x ? a : b);
    const last = points.reduce((a, b) => a.x > b.x ? a : b);
    const values = points.map(p => p.v).filter(Number.isFinite);
    const min = Math.min(...values);
    const max = Math.max(...values);
    el.textContent = `${prefix}${config.title || "Chart"} from ${formatEvidenceTime(first.t || first.x)} to ${formatEvidenceTime(last.t || last.x)}; values range ${min.toFixed(2)} to ${max.toFixed(2)}.`;
  }

  function updateChartDataTable(canvasId, config, points) {
    const holder = document.querySelector(`#${canvasId}Table div`);
    if (!holder) return;
    if (!points.length) {
      holder.innerHTML = `<div class="empty-state">No chart data available.</div>`;
      return;
    }
    const rows = (config.series || []).flatMap(series => (series.points || []).slice(-18).map(point => ({
      series: series.name,
      time: point.t || point.x,
      value: point.v,
      gap: point.gap
    })));
    holder.innerHTML = `<table class="data-table compact"><thead><tr><th>Series</th><th>UTC time</th><th>Value</th><th>Flag</th></tr></thead><tbody>${
      rows.map(row => `<tr><td>${escapeHtml(row.series)}</td><td>${escapeHtml(formatUtcTime(row.time))}</td><td>${Number.isFinite(row.value) ? row.value.toFixed(2) : "—"}</td><td>${row.gap ? "gap" : ""}</td></tr>`).join("")
    }</tbody></table>`;
  }


  function drawEmptyCanvas(canvas, message) {
    const ctx = canvas.getContext("2d");
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * ratio));
    canvas.height = Math.max(1, Math.floor(rect.height * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.fillStyle = "rgba(255,255,255,.80)";
    ctx.font = "700 14px Inter, sans-serif";
    ctx.fillText(message, 22, 44);
  }

  function drawChart(chart) {
    const { canvas, config } = chart;
    if (!canvas || !config) return;
    const ctx = canvas.getContext("2d");
    const ratio = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const pad = { left: 48, right: 18, top: 38, bottom: 36 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;
    const [minY, maxY] = config.yDomain || deriveYDomain(config.series);
    const minX = chart.view.minX;
    const maxX = chart.view.maxX;
    const xScale = x => pad.left + ((x - minX) / (maxX - minX || 1)) * plotW;
    const yScale = y => pad.top + (1 - ((y - minY) / (maxY - minY || 1))) * plotH;

    ctx.clearRect(0, 0, width, height);

    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, "#071a3c");
    bg.addColorStop(1, "#0a2857");
    ctx.fillStyle = bg;
    roundedRect(ctx, 0, 0, width, height, 18);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    roundedRect(ctx, pad.left, pad.top, plotW, plotH, 12);
    ctx.clip();

    for (let i = 0; i <= 4; i++) {
      const y = pad.top + (plotH / 4) * i;
      ctx.strokeStyle = "rgba(255,255,255,.10)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();
    }

    (config.gapBands || []).forEach(band => {
      if (!Number.isFinite(band.x) || band.x < minX || band.x > maxX) return;
      const x = xScale(band.x);
      ctx.fillStyle = "rgba(255,255,255,.12)";
      ctx.fillRect(Math.max(pad.left, x - 5), pad.top, 10, plotH);
      ctx.strokeStyle = "rgba(255,255,255,.45)";
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    (config.thresholds || []).forEach(th => {
      const y = yScale(th.y);
      if (config.invertBandsBelow) {
        ctx.fillStyle = th.color;
        ctx.fillRect(pad.left, y, plotW, pad.top + plotH - y);
      } else {
        ctx.fillStyle = th.color;
        ctx.fillRect(pad.left, pad.top, plotW, Math.max(0, y - pad.top));
      }
      ctx.strokeStyle = th.color.replace(".42", ".95").replace(".45", ".95").replace(".48", ".95").replace(".38", ".85");
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,.80)";
      ctx.font = "800 10px Inter, sans-serif";
      ctx.fillText(th.label, pad.left + 6, y - 5);
    });

    (config.series || []).forEach(series => {
      const pts = (series.points || []).filter(p => p.x >= minX && p.x <= maxX && Number.isFinite(p.v));
      if (pts.length < 2) return;

      ctx.lineWidth = 2.5;
      ctx.strokeStyle = series.color || "#21e6d2";
      ctx.setLineDash(series.lineDash || []);
      ctx.shadowColor = series.color || "#21e6d2";
      ctx.shadowBlur = 8;
      ctx.beginPath();
      pts.forEach((p, i) => {
        const x = xScale(p.x);
        const y = yScale(p.v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;

      const last = pts[pts.length - 1];
      ctx.fillStyle = series.color || "#21e6d2";
      ctx.beginPath();
      ctx.arc(xScale(last.x), yScale(last.v), 3.6, 0, Math.PI * 2);
      ctx.fill();
    });

    if (Number.isFinite(config.currentX) && config.currentX >= minX && config.currentX <= maxX) {
      const x = xScale(config.currentX);
      ctx.strokeStyle = "rgba(255,255,255,.74)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(255,255,255,.86)";
      ctx.font = "850 10px Inter, sans-serif";
      ctx.fillText("current", x + 6, pad.top + 12);
    }

    if (chart.hover) {
      const hx = clamp(chart.hover.x, pad.left, pad.left + plotW);
      const dataX = minX + ((hx - pad.left) / plotW) * (maxX - minX);
      const nearest = nearestPoint(config.series, dataX, minX, maxX);
      if (nearest) {
        const px = xScale(nearest.point.x);
        const py = yScale(nearest.point.v);
        ctx.strokeStyle = "rgba(255,255,255,.50)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, pad.top);
        ctx.lineTo(px, pad.top + plotH);
        ctx.stroke();
        ctx.fillStyle = nearest.series.color || "#21e6d2";
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();

        const valueLabel = `${nearest.series.name}: ${nearest.point.v.toFixed(2)}`;
        const timeLabel = formatUtcTime(nearest.point.t || nearest.point.x);
        ctx.font = "850 12px Inter, sans-serif";
        const tw = Math.max(ctx.measureText(valueLabel).width, ctx.measureText(timeLabel).width) + 18;
        const tx = clamp(px + 10, pad.left + 4, Math.max(pad.left + 4, width - tw - 6));
        const ty = clamp(py - 46, 8, Math.max(8, height - 48));
        ctx.fillStyle = "rgba(4, 15, 35, .94)";
        roundedRect(ctx, tx, ty, tw, 42, 10);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(valueLabel, tx + 9, ty + 16);
        ctx.fillStyle = "rgba(255,255,255,.74)";
        ctx.font = "750 10px Inter, sans-serif";
        ctx.fillText(timeLabel, tx + 9, ty + 31);
      }
    }

    if (config.watermark) {
      ctx.save();
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = "#ffffff";
      ctx.font = "950 22px Inter, sans-serif";
      ctx.translate(pad.left + plotW / 2, pad.top + plotH / 2);
      ctx.rotate(-0.22);
      ctx.textAlign = "center";
      ctx.fillText(config.watermark, 0, 0);
      ctx.restore();
    }

    ctx.restore();

    ctx.fillStyle = "rgba(255,255,255,.94)";
    ctx.font = "950 13px Inter, sans-serif";
    const titleWidth = ctx.measureText(config.title || "").width;
    ctx.fillText(config.title || "", pad.left, 22);

    if (config.sourceLabel) {
      const badge = String(config.sourceLabel).slice(0, 42);
      ctx.font = "900 9px Inter, sans-serif";
      const bw = ctx.measureText(badge).width + 14;
      ctx.fillStyle = config.sourceType === "live" ? "rgba(33,230,210,.24)" : config.sourceType === "replay" ? "rgba(184,109,255,.24)" : "rgba(255,181,87,.24)";
      roundedRect(ctx, width - bw - 14, 8, bw, 20, 9);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.88)";
      ctx.fillText(badge, width - bw - 7, 22);
      ctx.font = "950 13px Inter, sans-serif";
    }

    const legendX = pad.left + Math.max(140, titleWidth + 22);
    let lx = legendX;
    (config.series || []).forEach(series => {
      ctx.fillStyle = series.color || "#21e6d2";
      ctx.beginPath();
      ctx.arc(lx, 17, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.78)";
      ctx.font = "800 11px Inter, sans-serif";
      ctx.fillText(series.name, lx + 8, 21);
      lx += ctx.measureText(series.name).width + 34;
    });

    ctx.fillStyle = "rgba(255,255,255,.62)";
    ctx.font = "800 10px Inter, sans-serif";
    ctx.fillText(String(maxY), 8, pad.top + 4);
    ctx.fillText(String(minY), 8, pad.top + plotH);
    ctx.fillText(formatChartAxisTime(minX, minX, maxX), pad.left, height - 12);
    const rightLabel = formatChartAxisTime(maxX, minX, maxX);
    const rightW = ctx.measureText(rightLabel).width;
    ctx.fillText(rightLabel, Math.max(pad.left, width - pad.right - rightW - 4), height - 12);
  }

  function deriveYDomain(series) {
    const vals = series.flatMap(s => s.points || []).map(p => p.v).filter(Number.isFinite);
    if (!vals.length) return [0, 1];
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = Math.max(1, (max - min) * .12);
    return [Math.floor(min - pad), Math.ceil(max + pad)];
  }

  function nearestPoint(seriesList, dataX, minX, maxX) {
    let best = null;
    let bestDist = Infinity;
    (seriesList || []).forEach(series => {
      (series.points || []).forEach(point => {
        if (point.x < minX || point.x > maxX) return;
        const dist = Math.abs(point.x - dataX);
        if (dist < bestDist) {
          bestDist = dist;
          best = { series, point };
        }
      });
    });
    return best;
  }

  function roundedRect(ctx, x, y, w, h, r) {
    // Patched by 2026-09-01.debug-logs-canvas-v1: guard tiny/negative chart boxes.
    const rx = Number.isFinite(Number(x)) ? Number(x) : 0;
    const ry = Number.isFinite(Number(y)) ? Number(y) : 0;
    const rw = Math.max(0, Number.isFinite(Number(w)) ? Number(w) : 0);
    const rh = Math.max(0, Number.isFinite(Number(h)) ? Number(h) : 0);
    const requested = Math.max(0, Number.isFinite(Number(r)) ? Number(r) : 0);
    const radius = Math.max(0, Math.min(requested, rw / 2, rh / 2));
    ctx.beginPath();
    if (rw <= 0 || rh <= 0) {
      ctx.rect(rx, ry, 0, 0);
      return;
    }
    if (radius <= 0) {
      ctx.rect(rx, ry, rw, rh);
      return;
    }
    ctx.moveTo(rx + radius, ry);
    ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, radius);
    ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, radius);
    ctx.arcTo(rx, ry + rh, rx, ry, radius);
    ctx.arcTo(rx, ry, rx + rw, ry, radius);
    ctx.closePath();
  }

  function installChartInteractions(chart) {
    const canvas = chart.canvas;

    canvas.addEventListener("mousemove", event => {
      const rect = canvas.getBoundingClientRect();
      chart.hover = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      if (chart.dragging) {
        const dx = event.clientX - chart.dragStartX;
        panChart(chart, dx);
        chart.dragStartX = event.clientX;
      }
      scheduleDrawChart(chart);
    });

    canvas.addEventListener("mouseleave", () => {
      chart.hover = null;
      chart.dragging = false;
      scheduleDrawChart(chart);
    });

    canvas.addEventListener("mousedown", event => {
      chart.dragging = true;
      chart.dragStartX = event.clientX;
      canvas.style.cursor = "grabbing";
    });

    window.addEventListener("mouseup", () => {
      if (chart.dragging) {
        chart.dragging = false;
        canvas.style.cursor = "crosshair";
      }
    });

    canvas.addEventListener("wheel", event => {
      if (event.ctrlKey) return;
      event.preventDefault();
      zoomChart(chart, event);
      scheduleDrawChart(chart);
    }, { passive: false });

    canvas.addEventListener("dblclick", () => {
      chart.view = { ...chart.defaultView };
      scheduleDrawChart(chart);
    });

    canvas.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "+", "=", "-", "_", "Home"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Home") {
        chart.view = { ...chart.defaultView };
      } else if (event.key === "ArrowLeft") {
        panChart(chart, 48);
      } else if (event.key === "ArrowRight") {
        panChart(chart, -48);
      } else {
        const fakeEvent = { clientX: canvas.getBoundingClientRect().left + canvas.getBoundingClientRect().width / 2, deltaY: ["+", "="].includes(event.key) ? -1 : 1 };
        zoomChart(chart, fakeEvent);
      }
      scheduleDrawChart(chart);
    });
  }

  function zoomChart(chart, event) {
    const { canvas } = chart;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const padLeft = 48;
    const padRight = 18;
    const plotW = rect.width - padLeft - padRight;
    const frac = clamp((x - padLeft) / (plotW || 1), 0, 1);
    const span = chart.view.maxX - chart.view.minX;
    const factor = event.deltaY < 0 ? 0.78 : 1.28;
    let newSpan = clamp(span * factor, 10 * 60000, chart.defaultView.maxX - chart.defaultView.minX);
    if (!Number.isFinite(newSpan) || newSpan <= 0) newSpan = span;
    let minX = chart.view.minX + span * frac - newSpan * frac;
    let maxX = minX + newSpan;
    if (minX < chart.defaultView.minX) {
      minX = chart.defaultView.minX;
      maxX = minX + newSpan;
    }
    if (maxX > chart.defaultView.maxX) {
      maxX = chart.defaultView.maxX;
      minX = maxX - newSpan;
    }
    chart.view = { minX, maxX };
  }

  function panChart(chart, dxPixels) {
    const rect = chart.canvas.getBoundingClientRect();
    const span = chart.view.maxX - chart.view.minX;
    const delta = -(dxPixels / Math.max(1, rect.width - 66)) * span;
    let minX = chart.view.minX + delta;
    let maxX = chart.view.maxX + delta;
    if (minX < chart.defaultView.minX) {
      maxX += chart.defaultView.minX - minX;
      minX = chart.defaultView.minX;
    }
    if (maxX > chart.defaultView.maxX) {
      minX -= maxX - chart.defaultView.maxX;
      maxX = chart.defaultView.maxX;
    }
    chart.view = { minX, maxX };
  }

  function shouldBindInlineHelp(el, seenTerms) {
    const termKey = el?.dataset?.term;
    if (!KEY_HELP_TERMS.has(termKey) || !GLOSSARY[termKey]) return false;
    if (el.closest("button, .nav-item, .bottom-nav-item, .button-cluster, .action-strip, .cloudml-action-row")) return false;
    if (seenTerms.has(termKey)) return false;
    return true;
  }

  function cleanupInlineHelp(el) {
    if (!el) return;
    el.classList.remove("term-help");
    el.removeAttribute("aria-expanded");
    el.removeAttribute("aria-describedby");
    el.removeAttribute("data-glossary-bound");
    Array.from(el.querySelectorAll(":scope > .help-chip")).forEach(chip => chip.remove());
  }

  function initializeGlossaryHelp() {
    let tooltip = $("#glossaryTooltip");
    if (!tooltip) {
      tooltip = document.createElement("div");
      tooltip.id = "glossaryTooltip";
      tooltip.className = "term-tooltip";
      tooltip.setAttribute("role", "tooltip");
      tooltip.hidden = true;
      document.body.appendChild(tooltip);
    }

    const clearTimers = () => {
      clearTimeout(initializeGlossaryHelp._openTimer);
      clearTimeout(initializeGlossaryHelp._closeTimer);
    };

    const hide = () => {
      clearTimers();
      tooltip.hidden = true;
      tooltip.removeAttribute("data-active-term");
      $$(".help-chip[aria-expanded='true']").forEach(el => el.setAttribute("aria-expanded", "false"));
    };

    const scheduleHide = () => {
      clearTimeout(initializeGlossaryHelp._closeTimer);
      initializeGlossaryHelp._closeTimer = setTimeout(hide, HELP_CLOSE_DELAY_MS);
    };

    const placeTooltip = (el) => {
      const rect = el.getBoundingClientRect();
      const tooltipRect = tooltip.getBoundingClientRect();
      const width = tooltipRect.width || 320;
      const height = tooltipRect.height || 120;
      const style = getComputedStyle(document.documentElement);
      const stickyOffset = document.body.classList.contains("header-pinned")
        ? parseFloat(style.getPropertyValue("--command-bar-height")) || 0
        : 0;
      const minTop = Math.min(window.innerHeight - 48, Math.max(12, stickyOffset + 10));
      const maxLeft = Math.max(12, window.innerWidth - width - 12);
      const left = clamp(rect.left + rect.width / 2 - width / 2, 12, maxLeft);
      let top = rect.bottom + 8;

      if (top + height > window.innerHeight - 12 && rect.top - height - 8 >= minTop) {
        top = rect.top - height - 8;
      }
      top = clamp(top, minTop, Math.max(minTop, window.innerHeight - height - 12));

      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    };

    const show = (el, chip) => {
      const term = GLOSSARY[el.dataset.term];
      if (!term) return;
      clearTimers();
      tooltip.innerHTML = `<strong>${escapeHtml(term.label)}</strong><span>${escapeHtml(term.short)}</span>${term.detail ? `<small>${escapeHtml(term.detail)}</small>` : ""}`;
      tooltip.hidden = false;
      tooltip.dataset.activeTerm = el.dataset.term;
      const trigger = chip || el.querySelector(":scope > .help-chip");
      if (trigger) {
        trigger.setAttribute("aria-describedby", "glossaryTooltip");
        trigger.setAttribute("aria-expanded", "true");
        requestAnimationFrame(() => placeTooltip(trigger));
      } else {
        requestAnimationFrame(() => placeTooltip(el));
      }
    };

    const scheduleShow = (el, chip) => {
      clearTimeout(initializeGlossaryHelp._openTimer);
      clearTimeout(initializeGlossaryHelp._closeTimer);
      initializeGlossaryHelp._openTimer = setTimeout(() => show(el, chip), HELP_OPEN_DELAY_MS);
    };

    const seenTerms = new Set();
    $$("[data-term]").forEach(el => {
      if (!shouldBindInlineHelp(el, seenTerms)) {
        cleanupInlineHelp(el);
        return;
      }
      seenTerms.add(el.dataset.term);

      if (!el.dataset.glossaryBound) {
        el.dataset.glossaryBound = "true";
        el.classList.add("term-help");

        let chip = Array.from(el.children).find(child => child.classList?.contains("help-chip"));
        if (!chip) {
          chip = document.createElement("span");
          chip.className = "help-chip";
          chip.textContent = "?";
          el.appendChild(document.createTextNode(" "));
          el.appendChild(chip);
        }

        chip.setAttribute("role", "button");
        chip.setAttribute("tabindex", "0");
        chip.setAttribute("aria-label", `Help: ${GLOSSARY[el.dataset.term].label}`);
        chip.setAttribute("aria-expanded", "false");

        chip.addEventListener("click", event => {
          event.preventDefault();
          event.stopPropagation();
          tooltip.hidden || tooltip.dataset.activeTerm !== el.dataset.term ? show(el, chip) : hide();
        });
        chip.addEventListener("mouseenter", () => scheduleShow(el, chip));
        chip.addEventListener("mouseleave", scheduleHide);
        chip.addEventListener("focus", () => scheduleShow(el, chip));
        chip.addEventListener("blur", scheduleHide);
        chip.addEventListener("keydown", event => {
          if (event.key === "Escape") {
            event.preventDefault();
            hide();
          } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            tooltip.hidden || tooltip.dataset.activeTerm !== el.dataset.term ? show(el, chip) : hide();
          }
        });
      }
    });

    if (!initializeGlossaryHelp._documentBound) {
      initializeGlossaryHelp._documentBound = true;
      tooltip.addEventListener("mouseenter", () => clearTimeout(initializeGlossaryHelp._closeTimer));
      tooltip.addEventListener("mouseleave", scheduleHide);
      document.addEventListener("click", event => {
        if (event.target.closest(".help-chip") || event.target.closest("#glossaryTooltip")) return;
        hide();
      });
      document.addEventListener("keydown", event => {
        if (event.key === "Escape") hide();
      });
      window.addEventListener("resize", () => {
        const activeChip = $(`.help-chip[aria-expanded="true"]`);
        if (activeChip && !tooltip.hidden) requestAnimationFrame(() => placeTooltip(activeChip));
      });
    }
  }

  function debounce(fn, ms) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  }
  function init() {
    setupInputs();
    initializeLayoutGuards();
    initializeZoomShortcuts();
    bindEvents();
    initializeGlossaryHelp();
    if (!state.auditTrail.length) {
      addAudit("SYSTEM", "App initialized with Historical Archive, Mission, Replay, Briefs, and Advanced/History.", {}, { silent: true });
    }
    recompute({ audit: false });
    renderScribe(true);
    checkCloudMlStatus({ silent: true });
    requestAnimationFrame(updateCharts);

    // Historical-only build: no startup live/current refresh.
  }


  // Historical-only conversion overrides generated from historical_only_conversion_audit.html.
  // These functions intentionally supersede earlier live/manual/replay analytical paths while
  // keeping training/replay UI available as a sandbox that is excluded from evidence.

  function normalizeAnalysisSettings(raw = {}) {
    const settings = { ...ANALYSIS_DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
    if (settings.timeRangePreset !== "custom" && !TIME_RANGE_PRESETS[settings.timeRangePreset]) {
      settings.timeRangePreset = ANALYSIS_DEFAULTS.timeRangePreset;
    }
    settings.archiveRangeBlocked = false;
    if (!DATA_INTERVAL_PRESETS[settings.dataIntervalPreset]) {
      settings.dataIntervalPreset = ANALYSIS_DEFAULTS.dataIntervalPreset;
    }
    if (!["metricDefault", "latest", "mean", "median", "min", "max", "peak"].includes(settings.aggregationMode)) {
      settings.aggregationMode = ANALYSIS_DEFAULTS.aggregationMode;
    }
    if (settings.featureWindowPreset !== "auto") {
      const minutes = Number(settings.featureWindowPreset);
      settings.featureWindowPreset = Number.isFinite(minutes) && minutes > 0 ? String(minutes) : "auto";
    }
    const horizon = Number(settings.outlookHorizonHours ?? settings.outlookHorizon ?? 0);
    settings.outlookHorizonHours = Number.isFinite(horizon) ? clamp(horizon, 0, 168) : 0;
    if (!["rules", "trend", "analog", "localMl", "geminiProviderMl", "cloudmlGemini", "ensemble", "aiNarrative"].includes(settings.analysisMode)) {
      settings.analysisMode = ANALYSIS_DEFAULTS.analysisMode;
    }
    settings.cloudMlEnabled = settings.cloudMlEnabled === true;
    settings.customStartUtc = typeof settings.customStartUtc === "string" ? settings.customStartUtc : "";
    settings.customEndUtc = typeof settings.customEndUtc === "string" ? settings.customEndUtc : "";
    const archiveDays = Number(settings.archiveDownloadDays ?? ANALYSIS_DEFAULTS.archiveDownloadDays);
    settings.archiveDownloadDays = Number.isFinite(archiveDays) ? clamp(Math.round(archiveDays), 1, 120) : ANALYSIS_DEFAULTS.archiveDownloadDays;
    settings.archiveAutoDownload = settings.archiveAutoDownload !== false;
    settings.forceArchiveBackfill = Boolean(settings.forceArchiveBackfill);
    settings.chartCompactMode = settings.chartCompactMode !== false;
    return settings;
  }

  function outlookHorizonLabel(hours, options = {}) {
    const h = Number(hours) || 0;
    if (h <= 0) return options.fallback || "retrospective only";
    if (h < 1) return `withhold next ${Math.round(h * 60)} min`;
    if (h === 1) return "withhold next 1 hour";
    if (h < 24) return `withhold next ${round(h, h % 1 ? 2 : 0)} hours`;
    const days = h / 24;
    if (days === 1) return "withhold next 1 day";
    return `withhold next ${round(days, days % 1 ? 1 : 0)} days`;
  }

  function analysisModeLabel(mode) {
    return ({
      rules: "historical rules only",
      trend: "historical rules + trend baseline",
      analog: "historical rules + training-pattern comparison",
      localMl: "local ML classifier (trained in-app, no key)",
      geminiProviderMl: "Gemini provider ML classifier",
      cloudmlGemini: "optional AI explanation / backtest note",
      ensemble: "historical deterministic + local ML + Gemini provider ML ensemble",
      aiNarrative: "AI explanation from historical deterministic results"
    })[mode] || "historical deterministic ensemble";
  }

  function feedQualityLabelClass(status) {
    if (status === "full" || status === "ok" || status === "complete") return "good";
    if (status === "partial" || status === "thin" || status === "delayed") return "warn";
    if (status === "missing" || status === "stale" || status === "failed") return "danger";
    return "info";
  }

  function sourceLabel(mode = state.mode) {
    if (mode === "historical" || mode === "archive") return "Historical archive";
    if (mode === "replay") return "Training replay (excluded)";
    if (mode === "manual") return "Training sandbox (excluded)";
    if (mode === "live") return "Live disabled";
    return "Historical archive";
  }

  function archiveAsOfMs() {
    const candidates = [
      state.archiveAsOfUtc,
      state.archiveStatus?.archiveAsOfUtc,
      state.lastDataDefinition?.archiveAsOfUtc,
      state.analysisContext?.archiveAsOfUtc
    ];
    for (const candidate of candidates) {
      const parsed = Date.parse(candidate || "");
      if (Number.isFinite(parsed)) return parsed;
    }
    return Date.now() - ARCHIVE_FINALIZATION_LAG_HOURS * 3600000;
  }

  function archiveAsOfUtc() {
    return new Date(archiveAsOfMs()).toISOString();
  }

  function archiveFinalizationLagHours() {
    const lag = Number(state.archiveStatus?.finalizationLagHours ?? ARCHIVE_FINALIZATION_LAG_HOURS);
    return Number.isFinite(lag) ? lag : ARCHIVE_FINALIZATION_LAG_HOURS;
  }

  function archiveCoverageValues(coverage = state.archiveCoverage) {
    return Object.values(coverage || {}).filter(item => item && typeof item === "object");
  }

  function archiveQualityFromCoverage(coverage = state.archiveCoverage, meta = {}) {
    const values = archiveCoverageValues(coverage);
    const criticalKeys = ["kp", "bz", "speed"];
    const critical = criticalKeys.map(key => coverage?.[key]).filter(Boolean);
    const average = values.length
      ? Math.round(values.reduce((sum, item) => sum + (Number(item.coveragePct) || 0), 0) / values.length)
      : 0;
    const hasAny = values.some(item => (Number(item.selectedPointCount ?? item.pointCount ?? 0) || 0) > 0);
    const missingCritical = criticalKeys.filter(key => !coverage?.[key] || coverage[key].status === "missing");
    let status = "unknown";
    if (!values.length || !hasAny || missingCritical.length === criticalKeys.length) status = "missing";
    else if (values.some(item => item.status === "missing") || missingCritical.length) status = "partial";
    else if (values.some(item => item.status === "thin")) status = "thin";
    else if (values.some(item => item.status === "partial")) status = "partial";
    else status = "full";

    const labelStatus = status === "full" ? "full" : status === "partial" ? "partial" : status === "thin" ? "thin" : status === "missing" ? "missing" : "unknown";
    const archiveAsOf = meta.archiveAsOfUtc || state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || archiveAsOfUtc();
    return {
      status: labelStatus,
      label: `Archive coverage: ${labelStatus}`,
      shortLabel: labelStatus === "full" ? "Full" : labelStatus === "partial" ? "Partial" : labelStatus === "thin" ? "Thin" : labelStatus === "missing" ? "Missing" : "Unknown",
      coveragePct: average,
      latest: archiveAsOf,
      archiveAsOfUtc: archiveAsOf,
      finalizationLagHours: archiveFinalizationLagHours(),
      message: values.length
        ? `Historical archive coverage averages ${average}%; relative windows end at ${formatUtcTime(archiveAsOf)} and current/live rows are excluded.`
        : `No historical archive coverage has been loaded; add archive rows or choose another window. Relative windows still end at ${formatUtcTime(archiveAsOf)}.`
    };
  }

  function coverageToQuality(key, coverage = state.archiveCoverage) {
    const source = ARCHIVE_SOURCES[key] || {};
    const item = coverage?.[key] || {};
    const status = item.status || "missing";
    const selected = Number(item.selectedPointCount ?? item.pointCount ?? 0) || 0;
    const expected = Number(item.expectedPointCount ?? 0) || 0;
    const pct = Number(item.coveragePct ?? 0) || 0;
    return {
      feedKey: key,
      status,
      label: `${source.label || key}: ${status}`,
      shortLabel: status === "full" ? "Full" : status === "partial" ? "Partial" : status === "thin" ? "Thin" : status === "missing" ? "Missing" : status,
      cadenceLabel: source.label || key,
      role: source.role || "Archive",
      latest: item.finalizedThroughUtc || state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || archiveAsOfUtc(),
      archiveAsOfUtc: state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || archiveAsOfUtc(),
      finalizedThroughUtc: item.finalizedThroughUtc || state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || archiveAsOfUtc(),
      rowCount: selected,
      expectedPointCount: expected,
      coveragePct: pct,
      sourceVersion: item.sourceVersion || state.sourceVersions?.[key] || source.sourceVersion || "local-archive",
      parserWarnings: item.warnings || [],
      message: `${source.label || key} coverage ${pct}% (${selected}/${expected || "?"} expected points).`
    };
  }

  function archiveFeedQualityMap(coverage = state.archiveCoverage) {
    const map = {
      kp: coverageToQuality("kp", coverage),
      bz: coverageToQuality("bz", coverage),
      bt: coverageToQuality("bt", coverage),
      speed: coverageToQuality("speed", coverage),
      density: coverageToQuality("density", coverage),
      xray: coverageToQuality("xray", coverage),
      alerts: coverageToQuality("alerts", coverage)
    };
    map.mag = {
      ...map.bz,
      feedKey: "mag",
      cadenceLabel: "Historical IMF Bz/Bt archive",
      label: `Historical IMF Bz/Bt archive: ${map.bz.shortLabel}/${map.bt.shortLabel}`,
      shortLabel: [map.bz.shortLabel, map.bt.shortLabel].filter(Boolean).join("/") || "Missing",
      coveragePct: Math.round(((Number(map.bz.coveragePct) || 0) + (Number(map.bt.coveragePct) || 0)) / 2),
      rowCount: (Number(map.bz.rowCount) || 0) + (Number(map.bt.rowCount) || 0)
    };
    map.wind = {
      ...map.speed,
      feedKey: "wind",
      cadenceLabel: "Historical solar-wind speed/density archive",
      label: `Historical solar-wind archive: ${map.speed.shortLabel}/${map.density.shortLabel}`,
      shortLabel: [map.speed.shortLabel, map.density.shortLabel].filter(Boolean).join("/") || "Missing",
      coveragePct: Math.round(((Number(map.speed.coveragePct) || 0) + (Number(map.density.coveragePct) || 0)) / 2),
      rowCount: (Number(map.speed.rowCount) || 0) + (Number(map.density.rowCount) || 0)
    };
    return map;
  }

  function featureWindowDetailsForRange(range, settings = state.analysisSettings) {
    const rangeMinutes = Math.max(1, Number(range?.minutes) || TIME_RANGE_PRESETS["30d"].minutes);
    let requested = settings?.featureWindowPreset || "auto";
    let recommended;
    if (rangeMinutes <= 720) recommended = Math.max(60, Math.min(rangeMinutes, 360));
    else if (rangeMinutes <= 4320) recommended = 720;
    else if (rangeMinutes <= 43200) recommended = 1440;
    else recommended = 4320;

    let requestedMinutes = requested === "auto" ? recommended : Number(requested);
    if (!Number.isFinite(requestedMinutes) || requestedMinutes <= 0) {
      requested = "auto";
      requestedMinutes = recommended;
    }
    const effectiveMinutes = Math.max(1, Math.min(rangeMinutes, requestedMinutes));
    return {
      preset: requested,
      recommendedMinutes: Math.round(recommended),
      requestedMinutes: Math.round(requestedMinutes),
      minutes: Math.round(effectiveMinutes),
      clamped: effectiveMinutes < requestedMinutes,
      warning: effectiveMinutes < requestedMinutes
        ? `Feature window clamped to ${Math.round(effectiveMinutes)} min because it cannot exceed the selected archive range.`
        : ""
    };
  }

  function resolveTimeRange(settings = state.analysisSettings, anchorMs = archiveAsOfMs()) {
    const normalized = normalizeAnalysisSettings(settings);
    const cutoffMs = Math.min(Number.isFinite(anchorMs) ? anchorMs : archiveAsOfMs(), archiveAsOfMs());
    if (normalized.timeRangePreset === "custom") {
      const startMs = parseUtcInput(normalized.customStartUtc);
      const endMs = parseUtcInput(normalized.customEndUtc);
      const durationDays = Number.isFinite(startMs) && Number.isFinite(endMs) ? (endMs - startMs) / 86400000 : 0;
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs && endMs <= cutoffMs && durationDays <= ARCHIVE_MAX_CUSTOM_DAYS) {
        return {
          preset: "custom",
          label: `Custom historical range (${formatUtcTime(startMs)} to ${formatUtcTime(endMs)})`,
          startMs,
          endMs,
          minutes: Math.max(1, Math.round((endMs - startMs) / 60000)),
          tier: "historical",
          archiveAsOfUtc: new Date(cutoffMs).toISOString()
        };
      }
    }

    const presetKey = TIME_RANGE_PRESETS[normalized.timeRangePreset] && normalized.timeRangePreset !== "custom"
      ? normalized.timeRangePreset
      : ANALYSIS_DEFAULTS.timeRangePreset;
    const preset = TIME_RANGE_PRESETS[presetKey] || TIME_RANGE_PRESETS["30d"];
    const endMs = cutoffMs;
    const startMs = endMs - preset.minutes * 60000;
    return { preset: presetKey, ...preset, startMs, endMs, tier: "historical", archiveAsOfUtc: new Date(cutoffMs).toISOString() };
  }

  function normalizeHistoricalSeries(series = {}, response = {}) {
    const coverage = response.coverage || state.archiveCoverage || {};
    const sourceVersions = response.sourceVersions || state.sourceVersions || {};
    const archiveAsOf = response.archiveAsOfUtc || state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || archiveAsOfUtc();
    const selected = {
      _sourceType: "historical",
      _sourceLabel: "HISTORICAL ARCHIVE · finalized rows only",
      _kpSource: "Historical Kp archive",
      _dataQuality: archiveQualityFromCoverage(coverage, { archiveAsOfUtc: archiveAsOf }),
      _feedQuality: archiveFeedQualityMap(coverage),
      _shockContext: { active: false, source: "Historical archive", time: null, title: "No live shock context", snippet: "Live/current shock context is excluded; only archived event rows are used." },
      _swpcAlerts: [],
      _archiveAsOfUtc: archiveAsOf,
      _analysisAsOfUtc: response.analysisAsOfUtc || response.endUtc || archiveAsOf,
      _sourceVersions: sourceVersions,
      _currentDataExcluded: true,
      _futureRowsExcludedFromInputs: true
    };
    SERIES_FIELDS.forEach(field => {
      const input = Array.isArray(series?.[field]) ? series[field] : [];
      selected[field] = input.map(coercePoint).filter(Boolean).sort((a, b) => a.x - b.x);
    });
    if (!selected.kp.length && selected.kp3h.length) selected.kp = selected.kp3h.slice();
    if (!selected.kp3h.length && selected.kp.length) selected.kp3h = selected.kp.slice();
    if (!selected.kpNow.length && selected.kp.length) selected.kpNow = selected.kp.slice();
    selected._swpcAlerts = (Array.isArray(series?.alerts) ? series.alerts : [])
      .map(item => ({ time: item.t || item.time || null, title: item.title || "Archived event", message: item.message || "" }))
      .filter(item => item.time);
    return selected;
  }

  function emptyHistoricalResponse(message = "No historical archive rows are available for the selected window.") {
    const archiveAsOf = state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || archiveAsOfUtc();
    const coverage = {};
    Object.keys(ARCHIVE_SOURCES).forEach(key => {
      coverage[key] = {
        field: key,
        status: "missing",
        selectedPointCount: 0,
        expectedPointCount: 0,
        coveragePct: 0,
        gaps: [],
        sourceVersion: state.sourceVersions?.[key] || ARCHIVE_SOURCES[key].sourceVersion,
        finalizationLagHours: archiveFinalizationLagHours(),
        finalizedThroughUtc: archiveAsOf,
        warnings: [message]
      };
    });
    return {
      ok: true,
      status: "missing",
      archiveAsOfUtc: archiveAsOf,
      analysisAsOfUtc: archiveAsOf,
      currentDataExcluded: true,
      futureRowsExcludedFromInputs: true,
      sourceVersions: state.sourceVersions || {},
      coverage,
      series: Object.fromEntries(SERIES_FIELDS.map(field => [field, []])),
      message
    };
  }

  async function refreshArchiveStatus(options = {}) {
    let status;
    try {
      if (window.shieldAPI?.archiveStatus) {
        status = await window.shieldAPI.archiveStatus({ autoBootstrap: false, autoDownloadEnabled: state.analysisSettings?.archiveAutoDownload !== false, nceiSwpcDailyMaxDays: state.analysisSettings?.archiveDownloadDays || 7 });
      } else {
        status = emptyHistoricalResponse("Archive IPC bridge is unavailable in this runtime.");
        status.status = "bridge-unavailable";
      }
    } catch (error) {
      status = emptyHistoricalResponse(String(error?.message || error || "Archive status failed."));
      status.status = "failed";
      status.error = String(error?.message || error);
    }
    state.archiveStatus = status && typeof status === "object" ? status : {};
    state.archiveAsOfUtc = state.archiveStatus.archiveAsOfUtc || state.archiveAsOfUtc || archiveAsOfUtc();
    state.sourceVersions = state.archiveStatus.sourceVersions || state.sourceVersions || {};
    state.archiveCoverage = state.archiveStatus.coverage || state.archiveCoverage || {};
    state.feedQuality = archiveFeedQualityMap(state.archiveCoverage);
    writeStore("shield.archiveStatus", state.archiveStatus);
    writeStore("shield.archiveAsOfUtc", state.archiveAsOfUtc);
    writeStore("shield.sourceVersions", state.sourceVersions);
    writeStore("shield.archiveCoverage", state.archiveCoverage);
    writeStore("shield.feedQuality", state.feedQuality);
    if (!options.silent) showToast(`Archive status: ${state.archiveStatus.status || "ready"} · as of ${formatUtcTime(state.archiveAsOfUtc)}`);
    return state.archiveStatus;
  }


  // Patched by 2026-09-01.archive-progress-cancel-v1: archive download progress UI.
  function formatArchiveBytes(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return "—";
    const units = ["B", "KB", "MB", "GB"];
    let size = n;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) {
      size /= 1024;
      unit += 1;
    }
    return `${size >= 10 || unit === 0 ? size.toFixed(0) : size.toFixed(1)} ${units[unit]}`;
  }

  function formatArchiveDuration(seconds) {
    const n = Number(seconds);
    if (!Number.isFinite(n) || n <= 0) return "—";
    if (n < 60) return `${Math.ceil(n)}s`;
    const minutes = Math.floor(n / 60);
    const secs = Math.round(n % 60);
    if (minutes < 60) return `${minutes}m ${secs}s`;
    const hours = Math.floor(minutes / 60);
    return `${hours}h ${minutes % 60}m`;
  }

  function shortArchiveUrl(event = {}) {
    if (event.fileName) return event.fileName;
    if (event.urlPath) return event.urlPath.split("/").filter(Boolean).slice(-2).join("/");
    return event.urlOrigin || "—";
  }

  function ensureArchiveProgressUi() {
    let box = $("#archiveDownloadProgress");
    if (box) return box;

    const statusLine = $("#archiveStatusLine");
    const host = statusLine?.parentElement || document.body;
    box = document.createElement("div");
    box.id = "archiveDownloadProgress";
    box.className = "archive-progress-card is-idle";
    box.hidden = true;
    box.innerHTML = `
      <div class="archive-progress-header">
        <div>
          <div class="archive-progress-title">Archive download progress</div>
          <div id="archiveProgressMessage" class="archive-progress-message">Waiting for archive activity…</div>
        </div>
        <button id="cancelArchiveDownloadBtn" class="btn btn-danger archive-cancel-btn" type="button" disabled>Cancel</button>
      </div>
      <div class="archive-progress-track" aria-label="Archive download progress">
        <div id="archiveProgressFill" class="archive-progress-fill" style="width:0%"></div>
      </div>
      <div class="archive-progress-grid">
        <span>Overall</span><strong id="archiveProgressOverall">—</strong>
        <span>Current file</span><strong id="archiveProgressFile">—</strong>
        <span>Source</span><strong id="archiveProgressSource">—</strong>
        <span>Timeframe</span><strong id="archiveProgressRange">—</strong>
        <span>Weight</span><strong id="archiveProgressBytes">—</strong>
        <span>ETA</span><strong id="archiveProgressEta">—</strong>
      </div>
    `;

    if (statusLine?.nextSibling) host.insertBefore(box, statusLine.nextSibling);
    else host.appendChild(box);

    $("#cancelArchiveDownloadBtn")?.addEventListener("click", cancelArchiveDownload);
    return box;
  }

  async function cancelArchiveDownload() {
    const btn = $("#cancelArchiveDownloadBtn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Cancelling…";
    }
    updateArchiveProgressUi({
      phase: "cancel-requested",
      status: "running",
      cancellable: false,
      message: "Cancel requested. Stopping the archive download…"
    });
    try {
      if (window.shieldAPI?.cancelHistoricalDownload) {
        await window.shieldAPI.cancelHistoricalDownload();
      }
    } catch (error) {
      console.warn("Archive cancel request failed.", error);
      updateArchiveProgressUi({
        phase: "cancel-error",
        status: "error",
        message: `Cancel request failed: ${String(error?.message || error)}`
      });
    }
  }

  function updateArchiveProgressUi(event = {}) {
    const box = ensureArchiveProgressUi();
    state.archiveProgress = { ...(state.archiveProgress || {}), ...(event || {}) };
    const status = event.status || state.archiveProgress.status || "idle";
    const phase = event.phase || state.archiveProgress.phase || "idle";
    const running = status === "running" || ["start", "fetch-start", "fetch-response", "fetch-progress", "fetch-decode", "waiting", "cancel-requested"].includes(phase);
    const complete = status === "complete" || phase === "complete";
    const cancelled = status === "cancelled" || phase === "cancelled" || phase === "fetch-cancelled";
    const error = status === "error" || phase === "fetch-error" || phase === "cancel-error";

    box.hidden = !(running || complete || cancelled || error);
    box.classList.toggle("is-running", running);
    box.classList.toggle("is-complete", complete);
    box.classList.toggle("is-cancelled", cancelled);
    box.classList.toggle("is-error", error);

    const percentRaw = Number(event.overallPercent ?? state.archiveProgress.overallPercent ?? event.filePercent ?? 0);
    const percent = Math.max(0, Math.min(100, Number.isFinite(percentRaw) ? percentRaw : 0));
    const fill = $("#archiveProgressFill");
    if (fill) fill.style.width = `${complete ? 100 : percent}%`;

    const completed = Number(event.completedRequests ?? state.archiveProgress.completedRequests ?? 0);
    const total = Number(event.totalRequests ?? state.archiveProgress.totalRequests ?? 0);
    const filePercent = Number(event.filePercent ?? state.archiveProgress.filePercent ?? 0);
    const bytesLoaded = Number(event.bytesLoaded ?? state.archiveProgress.bytesLoaded ?? 0);
    const bytesTotal = Number(event.bytesTotal ?? state.archiveProgress.bytesTotal ?? 0);

    const message = event.message || state.archiveProgress.message || (running ? "Downloading archive data…" : complete ? "Archive download complete." : cancelled ? "Archive download cancelled." : "Archive progress idle.");
    const source = event.sourceLabel || state.archiveProgress.sourceLabel || event.source || state.archiveProgress.source || "—";
    const range = event.rangeLabel || state.archiveProgress.rangeLabel || "—";
    const file = shortArchiveUrl(event.fileName ? event : state.archiveProgress);
    const byteLabel = bytesTotal > 0
      ? `${formatArchiveBytes(bytesLoaded)} / ${formatArchiveBytes(bytesTotal)} (${Math.round(filePercent || 0)}%)`
      : bytesLoaded > 0 ? `${formatArchiveBytes(bytesLoaded)} downloaded` : "Size unknown";
    const overall = total > 0
      ? `${Math.round(percent)}% · ${Math.min(completed, total)}/${total} requests`
      : `${Math.round(percent)}%`;
    const eta = running ? formatArchiveDuration(event.etaSeconds ?? state.archiveProgress.etaSeconds) : "—";

    const setText = (selector, value) => {
      const el = $(selector);
      if (el) el.textContent = value;
    };
    setText("#archiveProgressMessage", message);
    setText("#archiveProgressOverall", overall);
    setText("#archiveProgressFile", file || "—");
    setText("#archiveProgressSource", source);
    setText("#archiveProgressRange", range);
    setText("#archiveProgressBytes", byteLabel);
    setText("#archiveProgressEta", eta);

    const btn = $("#cancelArchiveDownloadBtn");
    if (btn) {
      btn.disabled = !running || event.cancellable === false;
      btn.textContent = cancelled ? "Cancelled" : "Cancel";
    }
  }

  function setupArchiveProgressBridge() {
    ensureArchiveProgressUi();
    if (!window.shieldAPI?.onArchiveProgress) {
      updateArchiveProgressUi({
        phase: "bridge-unavailable",
        status: "idle",
        message: "Progress bridge unavailable in this runtime."
      });
      return;
    }
    if (state._archiveProgressBridgeInstalled) return;
    state._archiveProgressBridgeInstalled = true;
    try {
      const unsubscribe = window.shieldAPI.onArchiveProgress(updateArchiveProgressUi);
      state._archiveProgressUnsubscribe = unsubscribe;
    } catch (error) {
      console.warn("Could not install archive progress listener.", error);
    }
  }


  function setArchiveLoading(isLoading, message = "") {
    // Patched by archive-progress-cancel-v1: archive-progress-aware loading state.
    ensureArchiveProgressUi();
    state.loading.archive = Boolean(isLoading);
    state.loading.live = false;
    document.body.classList.toggle("is-refreshing", Boolean(isLoading));
    const label = isLoading ? "Loading archive…" : "Load archive window";
    $$("#refreshLiveBtn, #loadArchiveWindowBtn, [data-action='refresh']").forEach(btn => {
      btn.disabled = Boolean(isLoading);
      setButtonLabel(btn, label);
    });
    const forceBtn = $("#advancedForceRefreshBtn");
    if (forceBtn) {
      forceBtn.disabled = true;
      forceBtn.textContent = "Live refresh disabled";
    }
    if (message) {
      const line = $("#archiveStatusLine");
      if (line) line.textContent = message;
      if (isLoading) updateArchiveProgressUi({ phase: "ui-loading", status: "running", message, cancellable: true });
    }
    if (!isLoading && state.archiveProgress?.status === "running") {
      updateArchiveProgressUi({ phase: "ui-complete", status: "complete", message: "Archive operation finished." });
    }
  }

  function setLiveLoading(isLoading) {
    setArchiveLoading(isLoading, isLoading ? "Loading historical archive window…" : "Historical archive ready.");
  }

  async function loadHistoricalWindow(options = {}) {
    const { silent = false, markDirty = true } = options;
    if (state.loading.archive) return { ok: true, status: "already-loading" };
    state.mode = "historical";
    writeStore("shield.mode", "historical");
    setArchiveLoading(true, "Checking archive status…");
    try {
      await refreshArchiveStatus({ silent: true });
      const range = resolveTimeRange(state.analysisSettings, archiveAsOfMs());
      const request = {
        startUtc: new Date(range.startMs).toISOString(),
        endUtc: new Date(range.endMs).toISOString(),
        metrics: ["kp", "bz", "bt", "speed", "density", "xray", "alerts"],
        intervalPreset: state.analysisSettings.dataIntervalPreset,
        aggregationMode: state.analysisSettings.aggregationMode,
        maxRows: 12000,
        nceiSwpcDailyMaxDays: state.analysisSettings.archiveDownloadDays || 7,
        autoDownloadEnabled: state.analysisSettings.archiveAutoDownload !== false,
        forceAutoDownload: Boolean(options.forceAutoDownload || state.analysisSettings.forceArchiveBackfill)
      };
      let response;
      if (window.shieldAPI?.queryHistoricalWindow) {
        response = await window.shieldAPI.queryHistoricalWindow(request);
      } else {
        response = emptyHistoricalResponse("Archive IPC query bridge is unavailable in this runtime.");
      }
      // Archive query diagnostics are intentionally opt-in. Enable with
      // localStorage.setItem("shield.archiveDebug", "1") in DevTools when needed.
      if (rendererDebugEnabled()) {
        try {
          console.info("[Historical archive] query response", {
            status: response?.status,
            archiveAsOfUtc: response?.archiveAsOfUtc,
            autoDownload: response?.autoDownload,
            coverage: response?.coverage
          });
        } catch {
          // Ignore console/serialization issues.
        }
        try {
          const archiveDebugPayload = {
            status: response?.status,
            archiveAsOfUtc: response?.archiveAsOfUtc,
            analysisAsOfUtc: response?.analysisAsOfUtc,
            request: response?.request || request,
            seriesCounts: Object.fromEntries(Object.entries(response?.series || {})
              .filter(([, value]) => Array.isArray(value))
              .map(([key, value]) => [key, value.length])),
            coverage: Object.fromEntries(Object.entries(response?.coverage || {})
              .map(([key, value]) => [key, {
                status: value?.status,
                selectedPointCount: value?.selectedPointCount,
                expectedPointCount: value?.expectedPointCount,
                coveragePct: value?.coveragePct,
                selectedStartUtc: value?.selectedStartUtc,
                selectedEndUtc: value?.selectedEndUtc,
                warnings: value?.warnings
              }])),
            autoDownload: response?.autoDownload
          };
          console.info("[Historical archive JSONL]", JSON.stringify(archiveDebugPayload));
        } catch (debugError) {
          console.warn("[Historical archive JSON] failed to stringify response", debugError);
        }
      }
      if (!response?.ok) throw new Error(response?.error || "Historical archive query failed.");

      state.archiveAsOfUtc = response.archiveAsOfUtc || state.archiveAsOfUtc || archiveAsOfUtc();
      state.lastArchiveAutoDownload = response.autoDownload || {};
      writeStore("shield.lastArchiveAutoDownload", state.lastArchiveAutoDownload);
      state.archiveCoverage = response.coverage || {};
      state.sourceVersions = response.sourceVersions || state.sourceVersions || {};
      state.historicalQuery = { ...request, archiveAsOfUtc: state.archiveAsOfUtc };
      state.historicalSeries = normalizeHistoricalSeries(response.series || {}, response);
      state.feedQuality = archiveFeedQualityMap(state.archiveCoverage);
      state.shockContext = state.historicalSeries._shockContext;
      state.swpcAlerts = state.historicalSeries._swpcAlerts || [];

      writeStore("shield.archiveAsOfUtc", state.archiveAsOfUtc);
      writeStore("shield.archiveCoverage", state.archiveCoverage);
      writeStore("shield.sourceVersions", state.sourceVersions);
      writeStore("shield.historicalQuery", state.historicalQuery);
      writeStore("shield.historicalSeries", state.historicalSeries);
      writeStore("shield.feedQuality", state.feedQuality);
      writeStore("shield.shockContext", state.shockContext);
      writeStore("shield.swpcAlerts", state.swpcAlerts);
      if (request.forceAutoDownload && state.analysisSettings.forceArchiveBackfill) {
        state.analysisSettings.forceArchiveBackfill = false;
        state.analysisSettings = normalizeAnalysisSettings(state.analysisSettings);
        writeStore("shield.analysisSettings", state.analysisSettings);
        syncAnalysisControls();
      }

      const quality = archiveQualityFromCoverage(state.archiveCoverage, { archiveAsOfUtc: state.archiveAsOfUtc });
      const statusLine = $("#archiveStatusLine");
      if (statusLine) statusLine.textContent = `${quality.label} · ${quality.message}`;
      $("#archiveCoverageChips") && ($("#archiveCoverageChips").innerHTML = renderFeedQualityChips(state.feedQuality));
      if (markDirty) markAnalysisInputsDirty("Historical archive window loaded.");
      addAudit("DATA", "Historical archive window loaded through IPC query.", {
        request: state.historicalQuery,
        archiveAsOfUtc: state.archiveAsOfUtc,
        coverage: state.archiveCoverage,
        currentDataExcluded: true
      }, { silent: true });
      if (!silent) showToast(response.status === "missing" ? "Archive window loaded with missing coverage." : "Historical archive window loaded.");
      if (options.recompute !== false && !state.loading.analysis) recompute();
      return response;
    } catch (error) {
      const errorMessage = String(error?.message || error || "Historical archive query failed.");
      if (/archive download cancelled|cancelled/i.test(errorMessage)) {
        updateArchiveProgressUi({ phase: "cancelled", status: "cancelled", cancelled: true, message: "Archive download was cancelled." });
      }
      const fallback = emptyHistoricalResponse(errorMessage);
      state.archiveCoverage = fallback.coverage;
      state.historicalSeries = normalizeHistoricalSeries(fallback.series, fallback);
      state.feedQuality = archiveFeedQualityMap(state.archiveCoverage);
      writeStore("shield.archiveCoverage", state.archiveCoverage);
      writeStore("shield.historicalSeries", state.historicalSeries);
      writeStore("shield.feedQuality", state.feedQuality);
      const line = $("#archiveStatusLine");
      if (line) line.textContent = /archive download cancelled|cancelled/i.test(errorMessage) ? "Archive download cancelled." : `Archive query error: ${errorMessage}`;
      if (!silent) showToast(/archive download cancelled|cancelled/i.test(errorMessage) ? "Archive download cancelled." : "Archive query failed; missing coverage is shown.");
      addAudit("DATA", "Historical archive query failed; missing coverage shown.", { message: String(error?.message || error) }, { silent: true });
      return fallback;
    } finally {
      setArchiveLoading(false);
      renderAnalysisToolbar();
    }
  }

  async function refreshLive(options = {}) {
    state.mode = "historical";
    writeStore("shield.mode", "historical");
    if (!options.silent) showToast("Live/current fetches are disabled in this historical-only build. Loading the archive window instead.");
    addAudit("DATA", "Blocked live refresh in historical-only build; archive query used instead.", {}, { silent: true });
    return loadHistoricalWindow({ ...options, silent: options.silent !== false, markDirty: options.markDirty !== false });
  }

  function currentSeries() {
    state.mode = "historical";
    return normalizeHistoricalSeries(state.historicalSeries || {}, {
      archiveAsOfUtc: state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || archiveAsOfUtc(),
      analysisAsOfUtc: state.historicalQuery?.endUtc || state.archiveAsOfUtc || archiveAsOfUtc(),
      coverage: state.archiveCoverage || {},
      sourceVersions: state.sourceVersions || {}
    });
  }

  function buildDataDefinition(series, settings = state.analysisSettings) {
    const archiveAsOf = state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || archiveAsOfUtc();
    const range = resolveTimeRange(settings, Date.parse(archiveAsOf));
    const interval = resolveDataInterval(settings);
    const featureWindow = featureWindowDetailsForRange(range, settings);
    const sourceCoverage = {};
    Object.keys(ARCHIVE_SOURCES).forEach(field => {
      if (state.archiveCoverage?.[field]) {
        sourceCoverage[field] = { ...state.archiveCoverage[field] };
      } else if (Array.isArray(series?.[field])) {
        sourceCoverage[field] = {
          ...rangeCoverage(series[field], range),
          sourceVersion: state.sourceVersions?.[field] || ARCHIVE_SOURCES[field].sourceVersion,
          finalizedThroughUtc: archiveAsOf,
          finalizationLagHours: archiveFinalizationLagHours()
        };
      }
    });
    const dataDefinition = {
      schemaVersion: DATA_DEFINITION_SCHEMA_VERSION,
      generatedAtUtc: isoNow(),
      historicalOnly: true,
      currentDataExcluded: true,
      noCurrentData: true,
      futureRowsExcludedFromInputs: true,
      archiveAsOfUtc: archiveAsOf,
      analysisAsOfUtc: new Date(range.endMs).toISOString(),
      finalizationLagHours: archiveFinalizationLagHours(),
      cutoffPolicy: {
        relativeWindowsEndAt: "archiveAsOfUtc",
        rejectsEndAfterArchiveAsOfUtc: true,
        currentLiveRowsExcluded: true,
        maxCustomRangeDays: ARCHIVE_MAX_CUSTOM_DAYS
      },
      timeRange: {
        preset: range.preset,
        label: range.label,
        startUtc: new Date(range.startMs).toISOString(),
        endUtc: new Date(range.endMs).toISOString(),
        durationMinutes: range.minutes,
        availabilityTier: "historical"
      },
      dataInterval: {
        preset: settings.dataIntervalPreset,
        label: interval.label,
        requestedPreset: settings.dataIntervalPreset,
        requestedLabel: interval.label,
        actualLabel: interval.bucketMs ? interval.label : "Archive native",
        bucketMs: interval.bucketMs,
        aggregationMode: settings.aggregationMode || "metricDefault",
        metricDefaults: METRIC_DEFAULT_AGGREGATION
      },
      aggregation: {
        mode: settings.aggregationMode || "metricDefault",
        metricDefaults: METRIC_DEFAULT_AGGREGATION
      },
      featureWindow: {
        preset: featureWindow.preset,
        requestedMinutes: featureWindow.requestedMinutes,
        recommendedMinutes: featureWindow.recommendedMinutes,
        effectiveMinutes: featureWindow.minutes,
        minutes: featureWindow.minutes,
        clamped: featureWindow.clamped,
        warning: featureWindow.warning
      },
      outlook: {
        horizonHours: Number(settings.outlookHorizonHours) || 0,
        label: outlookHorizonLabel(settings.outlookHorizonHours),
        semantics: Number(settings.outlookHorizonHours) > 0
          ? "Backtest forecast as-of analysisAsOfUtc; future verification rows are withheld from inputs."
          : "Retrospective summary only; no future forecast semantics."
      },
      sourceMode: {
        mode: "historical",
        sourceType: "historical",
        sourceLabel: "Historical archive only"
      },
      archiveSourceRegistry: ARCHIVE_SOURCES,
      sourceVersions: state.sourceVersions || {},
      sourceCoverage,
      archiveCoverage: sourceCoverage,
      archiveQuery: state.historicalQuery || null,
      cacheArchive: {
        required: true,
        status: "historical archive query layer active",
        note: "Manual, replay, synthetic, and live/current rows are excluded from analytical evidence."
      }
    };
    dataDefinition.coverageWarnings = coverageWarningsFromDataDefinition(dataDefinition);
    return dataDefinition;
  }

  function selectedRangeFeatures(bundle) {
    const series = bundle?.selectedSeries || {};
    const rawSeries = bundle?.rawSeries || {};
    const dd = bundle?.dataDefinition || buildCurrentAnalysisBundle(bundle?.settings || state.analysisSettings).dataDefinition;
    const settings = bundle?.settings || state.analysisSettings;
    const windowMinutes = Number(dd.featureWindow?.effectiveMinutes || dd.featureWindow?.minutes) || featureWindowMinutesForRange(resolveTimeRange(settings), settings);

    const latestMs = (...groups) => {
      const times = groups
        .flatMap(group => (Array.isArray(group) ? group : []))
        .map(pointTimeMs)
        .filter(Number.isFinite);
      return times.length ? Math.max(...times) : null;
    };

    const evidenceEndMs = latestMs(series.kp, series.kpNow, series.kp3h, series.bz, series.bt, series.speed, series.density, series.xray)
      || Date.parse(dd.analysisAsOfUtc || dd.timeRange?.endUtc || "")
      || archiveAsOfMs();

    const inWindow = points => {
      const windowed = pointsWithin(points || [], evidenceEndMs, windowMinutes);
      return windowed.length ? windowed : (points || []);
    };
    const seriesFor = (...names) => {
      for (const name of names) {
        if (Array.isArray(series[name]) && series[name].length) return series[name];
      }
      return [];
    };
    const meanOf = points => aggregateValues((points || []).map(p => p.v), "mean");
    const medianOf = points => aggregateValues((points || []).map(p => p.v), "median");

    const kpSeries = seriesFor("kp", "kp3h", "kpNow");
    const bzSeries = seriesFor("bz");
    const btSeries = seriesFor("bt");
    const speedSeries = seriesFor("speed");
    const densitySeries = seriesFor("density");
    const xraySeries = seriesFor("xray");

    const kpWindow = inWindow(kpSeries);
    const bzWindow = inWindow(bzSeries);
    const btWindow = inWindow(btSeries);
    const speedWindow = inWindow(speedSeries);
    const densityWindow = inWindow(densitySeries);
    const xrayWindow = inWindow(xraySeries);

    const kpLatest = latestNumeric(kpSeries);
    const kpMaxWindow = maxValue(kpWindow);
    const kpFirst = firstNumeric(kpWindow);
    const kpDelta = Number.isFinite(kpLatest) && Number.isFinite(kpFirst) ? kpLatest - kpFirst : null;

    const bzLatest = latestNumeric(bzSeries);
    const bzMinWindow = minValue(bzWindow);
    const bzContinuity = southwardDuration(bzWindow, -5, 8, true);

    const speedLatest = latestNumeric(speedSeries);
    const speedMeanWindow = meanOf(speedWindow);
    const speedFirst = firstNumeric(speedWindow);
    const speedDelta = Number.isFinite(speedLatest) && Number.isFinite(speedFirst) ? speedLatest - speedFirst : null;

    const densityLatest = latestNumeric(densitySeries);
    const densityMedianWindow = medianOf(densityWindow);
    const btLatest = latestNumeric(btSeries);
    const btMaxWindow = maxValue(btWindow);
    const xrayLatest = latestNumeric(xraySeries);
    const xrayPeakWindow = maxValue(xrayWindow);

    const sourceType = "historical";
    const sourceMode = "historical";
    const dataQuality = series._dataQuality || rawSeries._dataQuality || archiveQualityFromCoverage(dd.archiveCoverage || dd.sourceCoverage || state.archiveCoverage, { archiveAsOfUtc: dd.archiveAsOfUtc });
    const feedQuality = series._feedQuality || rawSeries._feedQuality || archiveFeedQualityMap(dd.archiveCoverage || dd.sourceCoverage || state.archiveCoverage);
    const shockContext = series._shockContext || rawSeries._shockContext || { active: false, source: "Historical archive", time: null, title: "No live/current shock context", snippet: "Current/live shock context excluded." };

    const criticalCoverage = ["kp", "bz", "speed"].map(key => dd.sourceCoverage?.[key]).filter(Boolean);
    const allCoverage = Object.values(dd.sourceCoverage || {});
    const coveragePct = allCoverage.length
      ? Math.round(allCoverage.reduce((sum, c) => sum + (Number(c.coveragePct) || 0), 0) / allCoverage.length)
      : 0;
    const missingCriticalFeeds = criticalCoverage
      .filter(c => ["missing", "thin"].includes(c.status))
      .map(c => c.feedKey || c.field || "critical metric");
    const coverageStatus = allCoverage.some(c => c.status === "missing")
      ? "missing"
      : allCoverage.some(c => c.status === "thin")
        ? "thin"
        : allCoverage.some(c => c.status === "partial")
          ? "partial"
          : allCoverage.length
            ? "full"
            : "unknown";

    const timestampUtc = new Date(evidenceEndMs).toISOString();
    const pressureProxyLatest = Number.isFinite(densityLatest) && Number.isFinite(speedLatest)
      ? densityLatest * Math.pow(speedLatest / 400, 2)
      : null;
    const latestSample = {
      timestampUtc,
      asOfUtc: dd.analysisAsOfUtc || timestampUtc,
      sampleSemantics: "window-end historical sample",
      kp: kpLatest,
      bz: bzLatest,
      speed: speedLatest,
      density: densityLatest,
      bt: btLatest,
      xrayFlux: xrayLatest
    };

    const featureVector = {
      schemaVersion: "featureVector.v3.historical",
      analysisAsOfUtc: dd.analysisAsOfUtc || timestampUtc,
      archiveAsOfUtc: dd.archiveAsOfUtc || state.archiveAsOfUtc || archiveAsOfUtc(),
      futureRowsExcludedFromInputs: true,
      currentDataExcluded: true,
      kpLatest,
      kpMaxWindow,
      kpDelta,
      kpSlope: kpDelta === null ? null : kpDelta / Math.max(1, windowMinutes),
      bzLatest,
      bzMinWindow,
      bzSouthwardDurationMin: bzContinuity.minutes,
      bzGapCount: bzContinuity.gapCount,
      speedLatest,
      speedMeanWindow,
      speedDelta,
      densityLatest,
      densityMedianWindow,
      btLatest,
      btMaxWindow,
      xrayPeakWindow,
      xrayClass: xrayClass(xrayPeakWindow),
      pressureProxyLatest,
      archiveCoverageStatus: coverageStatus,
      coverageStatus,
      coveragePct,
      missingCriticalFeeds,
      sourceMode,
      sourceType,
      featureWindowMinutes: windowMinutes,
      featureWindowClamped: Boolean(dd.featureWindow?.clamped)
    };

    return {
      kp: kpLatest,
      kpMaxWindow,
      kpSource: series._kpSource || rawSeries._kpSource || "Historical Kp archive",
      speed: speedLatest,
      speedMeanWindow,
      density: densityMedianWindow ?? densityLatest,
      densityLatest,
      bzMin: bzMinWindow ?? bzLatest,
      bzLatest,
      bzDuration: bzContinuity.minutes,
      bzGapCount: bzContinuity.gapCount,
      btMax: btMaxWindow ?? btLatest,
      btLatest,
      xrayFlux: xrayPeakWindow ?? xrayLatest,
      recentShock: Boolean(shockContext?.active),
      shockContext,
      swpcAlerts: rawSeries._swpcAlerts || series._swpcAlerts || state.swpcAlerts || [],
      timestamp: timestampUtc,
      mode: sourceMode,
      dataQuality,
      feedQuality,
      archiveCoverage: dd.archiveCoverage || dd.sourceCoverage || state.archiveCoverage,
      archiveAsOfUtc: dd.archiveAsOfUtc || state.archiveAsOfUtc || archiveAsOfUtc(),
      analysisAsOfUtc: dd.analysisAsOfUtc || timestampUtc,
      currentDataExcluded: true,
      futureRowsExcludedFromInputs: true,
      officialSwpcScale: gScaleFromKp(kpLatest),
      radioBlackoutContext: rScaleFromXrayFlux(xrayPeakWindow ?? xrayLatest),
      modelVersion: MODEL_VERSION,
      featureWindowMinutes: windowMinutes,
      featureWindowPreset: dd.featureWindow?.preset || "auto",
      featureWindowClamped: Boolean(dd.featureWindow?.clamped),
      latestSample,
      windowEndSample: latestSample,
      featureVector
    };
  }

  function currentFeatures() {
    if (state.analysisContext?.features && !state.analysisDirty) {
      return state.analysisContext.features;
    }
    const bundle = buildCurrentAnalysisBundle(state.analysisSettings);
    return selectedRangeFeatures(bundle);
  }

  function buildAnalysisContext(settings = state.analysisSettings, options = {}) {
    const normalized = normalizeAnalysisSettings(settings);
    const bundle = buildCurrentAnalysisBundle(normalized);
    const features = selectedRangeFeatures(bundle);
    const risk = classifyGeomagnetic(features);
    const hazards = buildHazardState(features, risk);
    const coverage = coverageCheck(state.mission, hazards);
    const impacts = buildImpacts(state.mission, risk, coverage);
    const actions = recommendedActions(state.mission, risk, coverage, features);
    const gate = trainingGate(risk, coverage, state.mission, features);
    const runAtUtc = options.runAtUtc || isoNow();
    const runId = options.runId || state.analysisContext?.runId || makeRunId("analysis");
    const context = {
      schemaVersion: "analysisContext.v2.historical",
      runId,
      runAtUtc,
      analysisAsOfUtc: bundle.dataDefinition.analysisAsOfUtc,
      archiveAsOfUtc: bundle.dataDefinition.archiveAsOfUtc,
      futureRowsExcludedFromInputs: true,
      currentDataExcluded: true,
      sourceMode: "historical",
      sourceLabel: sourceLabel("historical"),
      dataDefinition: bundle.dataDefinition,
      selectedSeries: bundle.selectedSeries,
      latestSample: features.latestSample || null,
      windowEndSample: features.windowEndSample || features.latestSample || null,
      featureVector: features.featureVector || {},
      features,
      deterministicModels: options.deterministicModels || state.lastDeterministicModels || null,
      aiForecast: options.aiForecast === undefined ? (state.analysisDirty ? null : state.cloudMlForecast || null) : options.aiForecast,
      risk,
      hazards,
      coverage,
      impacts,
      actions,
      gate,
      settings: normalized,
      archiveCoverage: bundle.dataDefinition.archiveCoverage,
      sourceVersions: bundle.dataDefinition.sourceVersions,
      sourceEvidenceHash: analysisEvidenceHash(bundle),
      uiState: {
        stale: Boolean(state.analysisDirty),
        loading: Boolean(state.loading?.analysis),
        error: null
      }
    };
    return { context, bundle };
  }

  function analysisEvidenceHash(bundle) {
    return hashString(stableStringify({
      settings: bundle?.settings || state.analysisSettings,
      sourceMode: { mode: "historical", sourceType: "historical" },
      archiveAsOfUtc: bundle?.dataDefinition?.archiveAsOfUtc || state.archiveAsOfUtc || null,
      analysisAsOfUtc: bundle?.dataDefinition?.analysisAsOfUtc || null,
      sourceVersions: bundle?.dataDefinition?.sourceVersions || state.sourceVersions || {},
      archiveCoverage: bundle?.dataDefinition?.archiveCoverage || bundle?.dataDefinition?.sourceCoverage || state.archiveCoverage || {},
      currentDataExcluded: true,
      futureRowsExcludedFromInputs: true,
      selectedSeries: selectedSeriesDigest(bundle?.selectedSeries || {})
    }));
  }

  function validateCustomRangeInputs() {
    const startInput = $("#rangeStartUtc");
    const endInput = $("#rangeEndUtc");
    const startValue = startInput?.value || "";
    const endValue = endInput?.value || "";
    let message = "";
    const startMs = parseUtcInput(startValue);
    const endMs = parseUtcInput(endValue);
    const cutoffMs = archiveAsOfMs();
    const maxMs = ARCHIVE_MAX_CUSTOM_DAYS * 86400000;

    if (!startValue || !endValue) {
      message = "Choose both a start and an end UTC time before applying a custom historical range.";
    } else if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
      message = "Enter valid UTC dates/times.";
    } else if (endMs <= startMs) {
      message = "End UTC must be after Start UTC.";
    } else if (endMs > cutoffMs) {
      message = `End UTC must not be after archiveAsOfUtc (${formatUtcTime(cutoffMs)}).`;
    } else if ((endMs - startMs) > maxMs) {
      message = `Custom historical ranges are limited to ${ARCHIVE_MAX_CUSTOM_DAYS} days unless server-side aggregation is added.`;
    }
    setCustomRangeError(message);
    return { valid: !message, startMs, endMs, startValue, endValue, message };
  }

  function syncAnalysisControls() {
    state.analysisSettings = normalizeAnalysisSettings(state.analysisSettings);
    const s = state.analysisSettings;
    const rangeSelect = $("#timeRangePreset");
    if (rangeSelect) {
      const expectedOptions = HISTORICAL_RANGE_PRESET_ORDER.map(key => {
        const preset = TIME_RANGE_PRESETS[key];
        const selected = key === s.timeRangePreset ? " selected" : "";
        const label = preset?.label || key;
        const text = key === "custom" ? "Custom historical range…" : label;
        return `<option value="${escapeHtml(key)}"${selected}>${escapeHtml(text)}</option>`;
      }).join("");
      if (rangeSelect.innerHTML.replace(/\s+/g, " ").trim() !== expectedOptions.replace(/\s+/g, " ").trim()) {
        rangeSelect.innerHTML = expectedOptions;
      }
      Array.from(rangeSelect.options || []).forEach(option => {
        option.disabled = false;
        option.textContent = option.value === "custom"
          ? "Custom historical range…"
          : (TIME_RANGE_PRESETS[option.value]?.label || option.textContent || option.value);
      });
      rangeSelect.value = s.timeRangePreset;
    }
    const controls = {
      dataIntervalPreset: s.dataIntervalPreset,
      aggregationMode: s.aggregationMode,
      featureWindowPreset: s.featureWindowPreset,
      analysisMode: s.analysisMode,
      outlookHorizon: String(s.outlookHorizonHours)
    };
    Object.entries(controls).forEach(([id, value]) => {
      const el = $(`#${id}`);
      if (el && el.value !== String(value)) el.value = String(value);
    });
    const archiveDays = $("#archiveDownloadDays");
    if (archiveDays && archiveDays.value !== String(s.archiveDownloadDays)) archiveDays.value = String(s.archiveDownloadDays);
    const autoDownload = $("#archiveAutoDownload");
    if (autoDownload) autoDownload.checked = s.archiveAutoDownload !== false;
    const forceBackfill = $("#forceArchiveBackfill");
    if (forceBackfill) forceBackfill.checked = Boolean(s.forceArchiveBackfill);
    const customDetails = $("#customTimeRange");
    if (customDetails) customDetails.open = s.timeRangePreset === "custom";
    const startInput = $("#rangeStartUtc");
    const endInput = $("#rangeEndUtc");
    if (startInput && !startInput.matches(":focus")) startInput.value = s.customStartUtc || "";
    if (endInput && !endInput.matches(":focus")) endInput.value = s.customEndUtc || "";
    if (s.timeRangePreset !== "custom") setCustomRangeError("");
  }

  function renderFeedQualityChips(feedQuality, options = {}) {
    const coverage = state.archiveCoverage || {};
    const feeds = [
      ["kp", "Kp archive", "Critical"],
      ["bz", "IMF Bz archive", "Critical"],
      ["bt", "IMF Bt archive", "Context"],
      ["speed", "Solar-wind speed archive", "Critical"],
      ["density", "Solar-wind density archive", "Context"],
      ["xray", "GOES X-ray archive", "Context"],
      ["alerts", "Alert/event archive", "Context"]
    ];
    const selected = options.compact ? feeds.filter(([key]) => ["kp", "bz", "speed", "alerts"].includes(key)) : feeds;
    return selected.map(([key, name, role]) => {
      const q = (feedQuality && feedQuality[key]) || coverageToQuality(key, coverage);
      const short = q.shortLabel || q.status || "—";
      const pct = Number.isFinite(Number(q.coveragePct)) ? `${Math.round(Number(q.coveragePct))}%` : "—";
      const count = q.rowCount ?? q.selectedPointCount ?? 0;
      const expected = q.expectedPointCount ?? coverage?.[key]?.expectedPointCount ?? "—";
      const version = q.sourceVersion || state.sourceVersions?.[key] || "local-archive";
      return `<span class="tag ${feedQualityLabelClass(q.status)}" title="${escapeHtml(q.message || "")}">${escapeHtml(name)} · ${escapeHtml(short)} · ${escapeHtml(role)} · ${escapeHtml(pct)} · ${escapeHtml(count)}/${escapeHtml(expected)} · ${escapeHtml(version)}</span>`;
    }).join("");
  }

  function renderAnalysisToolbar() {
    syncAnalysisControls();
    const dataDefinition = state.current?.dataDefinition || buildCurrentAnalysisBundle().dataDefinition;
    const line = $("#rangeCoverageLine");
    if (line && dataDefinition) {
      const coverage = Object.values(dataDefinition.archiveCoverage || dataDefinition.sourceCoverage || {});
      const full = coverage.filter(c => c.status === "full").length;
      const partial = coverage.filter(c => c.status === "partial").length;
      const thin = coverage.filter(c => c.status === "thin").length;
      const missing = coverage.filter(c => c.status === "missing").length;
      const coverageText = coverage.length
        ? `coverage full ${full}, partial ${partial}, thin ${thin}, missing ${missing}`
        : "coverage not yet measured";
      const featureText = dataDefinition.featureWindow.clamped
        ? `${dataDefinition.featureWindow.effectiveMinutes} min (clamped)`
        : dataDefinition.featureWindow.preset === "auto"
          ? `auto → ${dataDefinition.featureWindow.effectiveMinutes} min`
          : `${dataDefinition.featureWindow.effectiveMinutes} min`;
      const cloudText = state.cloudMlStatus?.label || "Gemini service: not checked";
      const archiveControlText = `backfill cap ${state.analysisSettings.archiveDownloadDays || ANALYSIS_DEFAULTS.archiveDownloadDays} day-files · downloads ${state.analysisSettings.archiveAutoDownload === false ? "off" : "on"}${state.analysisSettings.forceArchiveBackfill ? " · force refresh next load" : ""}`;
      const dirtyText = state.analysisDirty ? " · INPUTS CHANGED — RUN NEEDED" : "";
      const runText = state.lastAnalysisRun?.runId ? ` · Run ID: ${state.lastAnalysisRun.runId}` : "";
      line.textContent = `Archive window: ${dataDefinition.timeRange.label} · archiveAsOfUtc: ${formatUtcTime(dataDefinition.archiveAsOfUtc)} · ${coverageText} · Interval: ${dataDefinition.dataInterval.label} · Aggregation: ${dataDefinition.aggregation.mode} · Feature window: ${featureText} · Backtest: ${dataDefinition.outlook.label} · Method: ${analysisModeLabel(state.analysisSettings.analysisMode)} · ${archiveControlText} · current/live excluded · ${cloudText}${runText}${dirtyText}`;
    }

    const chip = $("#cloudMlStatusChip");
    if (chip) {
      const status = state.cloudMlStatus?.status || "not-checked";
      chip.textContent = state.cloudMlStatus?.label || "Gemini service: not checked";
      chip.className = `tiny-chip model-status ${cloudMlClassFromStatus(status)}`;
    }

    const quality = archiveQualityFromCoverage(state.archiveCoverage || {}, { archiveAsOfUtc: dataDefinition?.archiveAsOfUtc });
    const statusLine = $("#archiveStatusLine");
    if (statusLine) {
      statusLine.textContent = `${quality.label} · archiveAsOfUtc ${formatUtcTime(quality.archiveAsOfUtc)} · current/live rows excluded.`;
    }
    $("#archiveCoverageChips") && ($("#archiveCoverageChips").innerHTML = renderFeedQualityChips(state.feedQuality || archiveFeedQualityMap(state.archiveCoverage)));
    updateAnalysisDirtyUi();
  }

  function updateAnalysisDirtyUi(message = "") {
    const dirty = Boolean(state.analysisDirty);
    document.body.classList.toggle("analysis-stale", dirty);
    const msg = message || (dirty
      ? "Inputs changed — run historical analysis to refresh the archive context."
      : state.lastAnalysisRun
        ? `Historical archive analysis current · Run ${formatUtcTime(state.lastAnalysisRun.runAtUtc)}.`
        : "Settings ready. Load an archive window to create the first historical run.");

    const status = $("#analysisDirtyMessage");
    if (status) {
      status.textContent = msg;
      status.dataset.state = dirty ? "stale" : state.lastAnalysisRun ? "current" : "ready";
    }

    const toolbar = $(".analysis-toolbar");
    if (toolbar) toolbar.dataset.analysisDirty = String(dirty);

    const resultPanel = $("#cloudMlForecasterPanel");
    if (resultPanel) resultPanel.dataset.analysisDirty = String(dirty);

    const cards = $("#cloudMlForecastCards");
    if (cards) {
      cards.dataset.stale = String(dirty);
      if (dirty) cards.setAttribute("aria-busy", "false");
    }
  }

  function setAnalysisLoading(isLoading, message = "") {
    if (!state.loading || typeof state.loading !== "object") state.loading = {};
    state.loading.analysis = Boolean(isLoading);
    const runBtn = $("#runAnalysisBtn");
    const cloudBtn = $("#runCloudMlBtn");
    if (runBtn) {
      runBtn.disabled = Boolean(isLoading);
      setButtonLabel(runBtn, isLoading ? "Running…" : "Run historical analysis");
    }
    const loadBtn = $("#refreshLiveBtn");
    if (loadBtn) {
      loadBtn.disabled = Boolean(isLoading || state.loading.archive);
      setButtonLabel(loadBtn, isLoading ? "Running…" : "Load archive window");
    }
    if (cloudBtn) {
      cloudBtn.disabled = true;
      setButtonLabel(cloudBtn, "AI runs with historical analysis");
    }
    $("#cloudMlForecastCards")?.setAttribute("aria-busy", String(Boolean(isLoading)));
    if (message) setAnalysisStatus(message);
  }

  function renderShell() {
    state.page = canonicalPage(state.page);
    state.mode = "historical";
    const meta = PAGE_META[state.page] || PAGE_META.dashboard;
    $("#pageTitle") && ($("#pageTitle").textContent = meta.title);
    $("#pageSubtitle") && ($("#pageSubtitle").textContent = meta.subtitle);
    document.body.classList.toggle("reduce-motion", Boolean(state.reduceMotion));

    $$(".nav-item, .bottom-nav-item[data-page]").forEach(btn => {
      const active = canonicalPage(btn.dataset.page) === state.page;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-current", active ? "page" : "false");
    });

    $$(".page").forEach(section => {
      const active = section.id === state.page;
      section.classList.toggle("active", active);
      section.setAttribute("aria-hidden", active ? "false" : "true");
    });

    const { features, risk, gate } = state.current || { features: currentFeatures(), risk: { riskLabel: "CALM", displayLabel: "Educational Calm" }, gate: { status: "calculating" } };
    const dq = features.dataQuality || archiveQualityFromCoverage(state.archiveCoverage);
    const official = features.officialSwpcScale || gScaleFromKp(features.kp);
    const qualityClass = feedQualityLabelClass(dq.status);

    $("#modeChip") && ($("#modeChip").textContent = sourceLabel("historical"));
    $("#freshnessChip") && ($("#freshnessChip").textContent = `Archive: ${dq.shortLabel || dq.label || "—"}`);
    $("#freshnessChip") && ($("#freshnessChip").className = `chip ${qualityClass}`);
    $("#riskChip") && ($("#riskChip").textContent = `Model: ${modelLabelText(risk.riskLabel)}`);
    $("#riskChip") && ($("#riskChip").className = `chip ${risk.riskLabel === "STORM" ? "danger" : risk.riskLabel === "ELEVATED" || risk.riskLabel === "WATCH" ? "warn" : "good"}`);
    $("#officialChip") && ($("#officialChip").textContent = `Kp context: ${official.code || "unknown"}`);
    $("#officialChip") && ($("#officialChip").className = `chip ${official.code && official.code !== "none" && official.code !== "unknown" ? "warn" : "info"}`);

    const statusText = `Archive ${dq.shortLabel || dq.status || "pending"}`;
    $("#railStatusText") && ($("#railStatusText").textContent = statusText);
    $("#railStatus") && ($("#railStatus").className = `rail-status ${qualityClass}`);

    const banner = $("#modeBanner");
    if (banner) {
      const shouldShow = ["missing", "thin", "partial", "unknown"].includes(dq.status);
      banner.hidden = !shouldShow;
      if (shouldShow) {
        banner.innerHTML = `<strong>${escapeHtml(statusText)}</strong><span>${escapeHtml(dq.message || gate?.status || "Archive source status.")}</span><button class="btn ghost" type="button" data-source-return="historical">Load archive window</button>`;
        $$("[data-source-return]", banner).forEach(btn => btn.addEventListener("click", () => loadHistoricalWindow({ silent: false, markDirty: true })));
      }
    }

    const refreshBtn = $("#refreshLiveBtn");
    const quickBtn = $("#quickBriefBtn");
    if (refreshBtn) {
      refreshBtn.classList.toggle("btn-primary", state.page === "dashboard");
      refreshBtn.disabled = Boolean(state.loading.archive || state.loading.analysis);
      if (!state.loading.archive && !state.loading.analysis) setButtonLabel(refreshBtn, state.page === "dashboard" ? "Load archive window" : "Load archive");
    }
    if (quickBtn) {
      quickBtn.classList.toggle("btn-primary", state.page === "briefs");
      quickBtn.textContent = state.page === "briefs" ? "Generate brief" : "Create brief";
    }

    const advancedOpen = document.body.classList.contains("advanced-open");
    const limitsOpen = document.body.classList.contains("drawer-open");
    $$("#advancedDrawerBtn, #advancedDrawerHeaderBtn, #bottomMoreBtn, [data-drawer='advanced']").forEach(btn => { btn.setAttribute("aria-expanded", String(advancedOpen)); btn.setAttribute("aria-controls", "advancedDrawer"); });
    $("#scopeDrawerBtn")?.setAttribute("aria-expanded", String(limitsOpen));
    const advancedDrawer = $("#advancedDrawer");
    const scopeDrawer = $("#scopeDrawer");
    if (advancedDrawer) {
      advancedDrawer.setAttribute("aria-hidden", String(!advancedOpen));
      advancedDrawer.toggleAttribute("inert", !advancedOpen);
    }
    if (scopeDrawer) {
      scopeDrawer.setAttribute("aria-hidden", String(!limitsOpen));
      scopeDrawer.toggleAttribute("inert", !limitsOpen);
    }
  }

  function syncModePanels() {
    $$("[data-mode-panel]").forEach(panel => {
      const active = panel.dataset.modePanel === "historical";
      panel.hidden = !active;
      panel.setAttribute("aria-hidden", String(!active));
    });
    const details = $("#manualAdvancedValues");
    if (details) details.open = false;
  }

  async function setSourceMode(mode, options = {}) {
    state.mode = "historical";
    writeStore("shield.mode", "historical");
    if (mode && mode !== "historical") {
      showToast("Manual, replay, and live modes are training-only or disabled; analytical evidence remains historical archive only.");
      addAudit("MODE", `Blocked source mode '${mode}' in historical-only build.`, {}, { silent: true });
    }
    await loadHistoricalWindow({ silent: Boolean(options.silent), markDirty: true });
    syncSourceButtons();
  }

  function renderLedger() {
    syncAlertInputs();
    if (!state.current) return;
    const { features } = state.current;
    const alertTarget = $("#alertList");
    if (alertTarget) {
      alertTarget.innerHTML = state.alertHistory.length
        ? state.alertHistory.slice(0, 30).map(alert => `
          <div class="ledger-item">
            <strong>${escapeHtml(alert.rule)}${alert.riskLabel ? ` · ${escapeHtml(modelLabelText(alert.riskLabel))}` : ""}</strong>
            <span>${escapeHtml(alert.message)}</span>
            <div class="ledger-meta">
              <span class="tag warn">${escapeHtml(alert.value ?? "")}</span>
              <span class="tag info">${formatEvidenceTime(alert.time)}</span>
              <span class="tag info">${escapeHtml(alert.sourceMode || "Historical archive")}</span>
            </div>
          </div>
        `).join("")
        : `<div class="empty-state">No local app threshold rules have fired yet.</div>`;
    }

    $$("#auditFilterChips .filter-chip").forEach(btn => {
      const active = (btn.dataset.auditFilter || "all") === state.auditFilter;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    const auditTarget = $("#auditList");
    if (auditTarget) {
      const entries = state.auditFilter === "all" ? state.auditTrail : state.auditTrail.filter(entry => entry.type === state.auditFilter);
      auditTarget.innerHTML = entries.length
        ? entries.slice(0, 35).map(entry => `
          <div class="ledger-item">
            <strong>${escapeHtml(entry.type)} · ${formatEvidenceTime(entry.time)}</strong>
            <span>${escapeHtml(entry.message)}</span>
            <div class="ledger-meta">
              <span class="tag info">${escapeHtml(entry.id)}</span>
            </div>
          </div>
        `).join("")
        : `<div class="empty-state">No ${escapeHtml(state.auditFilter)} audit entries yet. Data stays local unless copied or exported.</div>`;
    }

    $("#provenanceCards") && ($("#provenanceCards").innerHTML = Object.entries(ARCHIVE_SOURCES).map(([key, source]) => {
      const q = coverageToQuality(key, state.archiveCoverage);
      return `
        <div class="provenance-card">
          <strong>${escapeHtml(source.label)}</strong>
          <span class="tag ${feedQualityLabelClass(q.status)}">${escapeHtml(q.shortLabel || q.status)} · ${escapeHtml(source.role || "Archive")}</span>
          <small>archiveAsOfUtc: ${formatUtcTime(q.archiveAsOfUtc)}</small>
          <small>Selected rows: ${q.rowCount ?? 0} / expected ${q.expectedPointCount ?? "—"} · coverage ${q.coveragePct ?? 0}%</small>
          <details>
            <summary>Archive provenance</summary>
            <p>${escapeHtml(q.message || "")}</p>
            <p>sourceVersion: ${escapeHtml(q.sourceVersion || "local-archive")} · finalization lag: ${escapeHtml(q.finalizationLagHours ?? archiveFinalizationLagHours())}h</p>
            <code>${escapeHtml(key)}</code>
          </details>
        </div>`;
    }).join(""));

    const storageLabel = $("#storageUsageLabel");
    if (storageLabel) {
      let bytes = 0;
      try {
        Object.keys(localStorage).forEach(key => { if (key.startsWith("shield.")) bytes += key.length + (localStorage.getItem(key) || "").length; });
      } catch { /* ignore */ }
      storageLabel.textContent = `Storage use: ${(bytes / 1024).toFixed(1)} KB in local shield.* keys. Archive rows live outside localStorage.`;
    }
    const reduce = $("#reduceMotionToggle");
    if (reduce && reduce.checked !== state.reduceMotion) reduce.checked = Boolean(state.reduceMotion);
  }

  function validateCloudMlForecastSemantics(forecast, context = state.analysisContext) {
    const dd = context?.dataDefinition || state.lastDataDefinition;
    if (dd && dd.currentDataExcluded !== true) throw new Error("CloudML historical/backtest context must exclude current/live rows.");
    if (dd && dd.futureRowsExcludedFromInputs !== true) throw new Error("CloudML historical/backtest context must exclude future rows from inputs.");
    const horizonHours = Number(forecast?.forecastHorizonHours ?? dd?.outlook?.horizonHours ?? 0);
    const startMs = Date.parse(context?.analysisAsOfUtc || dd?.analysisAsOfUtc || dd?.timeRange?.endUtc || archiveAsOfUtc());
    const endMs = Number.isFinite(startMs) ? startMs + Math.max(0, horizonHours) * 3600000 : null;
    const allowedEvidenceTerms = [
      "kp", "bz", "bt", "speed", "wind", "density", "pressure", "x-ray", "xray", "flare",
      "rules", "trend", "analog", "ensemble", "coverage", "archive", "historical", "as-of",
      "backtest", "retrospective", "data definition", "feature", "window", "horizon", "source", "mission"
    ];

    (forecast.possibleEvents || []).forEach((event, index) => {
      ["earliestUtc", "latestUtc"].forEach(key => {
        if (!event[key]) return;
        const eventMs = Date.parse(event[key]);
        if (!Number.isFinite(eventMs)) throw new Error(`CloudML event ${index + 1} has invalid ${key}.`);
        if (endMs && (eventMs < startMs - 5 * 60000 || eventMs > endMs + 5 * 60000)) {
          throw new Error(`CloudML event ${index + 1} falls outside the selected backtest horizon.`);
        }
      });

      const evidenceText = (event.evidence || []).join(" ").toLowerCase();
      if (!allowedEvidenceTerms.some(term => evidenceText.includes(term))) {
        throw new Error(`CloudML event ${index + 1} references evidence that is not in the historical archive feature/model bundle.`);
      }

      const narrative = `${event.eventType || ""} ${event.plainLanguage || ""} ${(event.evidence || []).join(" ")}`.toLowerCase();
      if (/(official|noaa|swpc)\s+(alert|watch|warning)\s+(issued|active|in effect|declared)/.test(narrative)) {
        throw new Error(`CloudML event ${index + 1} appears to invent an official alert/watch/warning.`);
      }
      if (/\b(currently|right now|live now|as of now)\b/.test(narrative)) {
        throw new Error(`CloudML event ${index + 1} uses current/live wording in a historical-only context.`);
      }
    });
    return forecast;
  }

  async function runCloudMlForecast(bundle, deterministicModels, options = {}) {
    if (!window.shieldAPI?.cloudMlForecast) {
      throw new Error("CloudML backend proxy is not available in this runtime.");
    }

    setCloudMlStatus("running", "AI explanation: running…", { route: "/api/cloudml/forecast" });
    const runToken = Number.isFinite(options.runToken) ? options.runToken : state.analysisRunToken;
    const context = options.context || state.analysisContext || buildAnalysisContext(bundle?.settings || state.analysisSettings).context;
    const payload = {
      schemaVersion: "mission-shield-cloudml-request.v3.historical",
      runId: context?.runId || makeRunId("analysis"),
      runAtUtc: context?.runAtUtc || isoNow(),
      analysisAsOfUtc: context?.analysisAsOfUtc || bundle.dataDefinition.analysisAsOfUtc,
      archiveAsOfUtc: context?.archiveAsOfUtc || bundle.dataDefinition.archiveAsOfUtc,
      futureRowsExcludedFromInputs: true,
      currentDataExcluded: true,
      historicalOnly: true,
      withheldVerification: null,
      analysisContextSchemaVersion: context?.schemaVersion || "analysisContext.v2.historical",
      dataDefinition: bundle.dataDefinition,
      latestSample: context?.windowEndSample || context?.latestSample || null,
      windowEndSample: context?.windowEndSample || context?.latestSample || null,
      featureVector: context?.featureVector || selectedRangeFeatures(bundle).featureVector,
      selectedSeriesDigest: selectedSeriesDigest(bundle.selectedSeries || {}),
      deterministicModels,
      missionProfile: state.mission || null,
      sourceMode: "historical",
      promptTemplateVersion: CLOUDML_PROMPT_TEMPLATE_VERSION
    };

    const response = await withTimeout(
      window.shieldAPI.cloudMlForecast(payload),
      CLOUDML_RENDERER_TIMEOUT_MS,
      "CloudML historical/backtest explanation timed out."
    );
    if (runToken !== state.analysisRunToken) {
      addAudit("CLOUDML", "Ignored stale AI response from an older analysis run.", { runToken }, { silent: true });
      return null;
    }
    if (!response?.ok) {
      const detail = [response?.error, response?.providerError].filter(Boolean).join(" · ");
      const error = new Error(detail || "CloudML historical/backtest explanation failed.");
      error.status = response?.status || "failed";
      error.statusInfo = response?.statusInfo || null;
      throw error;
    }

    const forecast = validateCloudMlForecastClient(response.forecast, context);
    if (runToken !== state.analysisRunToken) {
      addAudit("CLOUDML", "Ignored stale AI forecast after validation.", { runToken }, { silent: true });
      return null;
    }

    state.cloudMlForecast = forecast;
    const cloudMlModel = {
      schemaVersion: CLOUDML_MODULE_VERSION,
      modelRunId: forecast.provenance?.runId || forecast.modelRunId || makeRunId("cloudml"),
      generatedAtUtc: forecast.generatedAtUtc,
      provider: forecast.provider,
      modelId: forecast.modelId,
      forecastHorizonHours: forecast.forecastHorizonHours,
      probabilityBands: (forecast.possibleEvents || []).map(event => event.probabilityBand),
      confidence: (forecast.possibleEvents || [])[0]?.confidence || "low",
      evidence: (forecast.possibleEvents || []).flatMap(event => event.evidence || []).slice(0, 12),
      limitations: [forecast.mandatoryLimit],
      analysisAsOfUtc: payload.analysisAsOfUtc,
      futureRowsExcludedFromInputs: true,
      currentDataExcluded: true
    };
    const updatedModels = {
      ...(deterministicModels || {}),
      cloudmlGemini: cloudMlModel
    };
    updatedModels.ensembleBeforeAi = deterministicModels?.ensemble || null;
    updatedModels.ensembleAfterAi = runEnsembleReconcilerModel(updatedModels, bundle.dataDefinition, forecast);
    updatedModels.ensemble = updatedModels.ensembleAfterAi;
    state.lastDeterministicModels = updatedModels;
    writeStore("shield.lastDeterministicModels", updatedModels);
    writeStore("shield.cloudMlForecast", forecast);

    if (state.analysisContext) {
      state.analysisContext.aiForecast = forecast;
      state.analysisContext.deterministicModels = updatedModels;
      state.analysisContext.uiState = { ...(state.analysisContext.uiState || {}), stale: false, loading: false, error: null };
      persistAnalysisContext(state.analysisContext);
    }
    if (state.current) {
      state.current.cloudMlForecast = forecast;
      state.current.deterministicModels = updatedModels;
    }

    setCloudMlStatus("ok", `AI explanation: ${forecast.modelId} · ${forecast.possibleEvents.length} possible events`, {
      modelId: forecast.modelId,
      route: forecast.provenance?.route || "/api/cloudml/forecast"
    });
    renderCloudMlForecast(forecast);
    $("#cloudMlForecastCards")?.setAttribute("aria-busy", "false");
    addAudit("CLOUDML", "Gemini historical/backtest explanation rendered after schema and semantic validation.", {
      runId: context?.runId || null,
      modelId: forecast.modelId,
      schemaVersion: forecast.schemaVersion,
      modelRunId: forecast.provenance?.runId || forecast.modelRunId || null,
      route: forecast.provenance?.route || "/api/cloudml/forecast",
      analysisAsOfUtc: payload.analysisAsOfUtc,
      futureRowsExcludedFromInputs: true
    }, { silent: true });
    showToast("AI explanation complete.");
    return forecast;
  }

  async function updateNowAndOutlook(options = {}) {
    if (state.loading?.analysis) {
      showToast("Historical archive analysis is already running.");
      return state.lastDeterministicModels || null;
    }

    const runToken = ++state.analysisRunToken;
    setAnalysisLoading(true, "Loading archive window, then running historical analysis…");

    try {
      if (options.revealResults !== false && state.page !== "dashboard") {
        switchPage("dashboard");
      }

      await loadHistoricalWindow({ silent: true, markDirty: false, recompute: false });

      state.cloudMlForecast = null;
      state.providerMlForecast = null;
      if (state.current) {
        state.current.cloudMlForecast = null;
        state.current.providerMlForecast = null;
      }
      writeStore("shield.cloudMlForecast", null);
      writeStore("shield.providerMlForecast", null);

      const runAtUtc = isoNow();
      const { context, bundle } = buildAnalysisContext(state.analysisSettings, {
        runId: makeRunId("analysis"),
        runAtUtc,
        aiForecast: null,
        providerMlForecast: null
      });
      context.uiState.loading = true;
      context.uiState.stale = false;
      applyAnalysisContext(context, { persist: false });

      const models = buildDeterministicModels(bundle, context);
      let activeModels = models;
      context.deterministicModels = activeModels;
      context.uiState.loading = false;
      context.uiState.stale = false;
      applyAnalysisContext(context, { persist: true });

      const runRecord = recordAnalysisRun(bundle, activeModels, context);
      renderAll();
      renderDeterministicAnalysis(bundle, activeModels, context);
      addAudit("ANALYSIS", "Historical archive analysis completed.", {
        runId: runRecord.runId,
        dataDefinition: bundle.dataDefinition,
        sourceEvidenceHash: runRecord.sourceEvidenceHash,
        settings: runRecord.settings,
        modelRunIds: runRecord.modelRunIds,
        analysisAsOfUtc: context.analysisAsOfUtc,
        archiveAsOfUtc: context.archiveAsOfUtc,
        futureRowsExcludedFromInputs: true,
        currentDataExcluded: true
      }, { silent: true });

      requestAnimationFrame(() => {
        $("#cloudMlForecasterPanel")?.scrollIntoView({
          block: "start",
          behavior: options.instantScroll ? "auto" : "smooth"
        });
      });

      const mode = state.analysisSettings.analysisMode;
      const wantsProviderMl = Boolean(options.forceProviderMl || mode === "geminiProviderMl" || mode === "ensemble");
      const wantsCloudMl = Boolean(state.analysisSettings.cloudMlEnabled || options.forceCloudMl || mode === "cloudmlGemini");

      if (!bundle.dataDefinition.outlook.horizonHours && (wantsProviderMl || wantsCloudMl) && mode !== "aiNarrative") {
        const blockedLabel = wantsProviderMl ? "Gemini provider ML" : "AI explanation";
        setCloudMlStatus("fallback", `${blockedLabel}: not started · backtest horizon off`, { route: wantsProviderMl ? "/api/provider-ml/forecast" : "/api/cloudml/forecast" });
        renderDeterministicAnalysis(bundle, activeModels, context);
        setAnalysisStatus(`Historical archive analysis updated; choose a backtest horizon to run ${blockedLabel}.`);
        showToast(`Historical analysis updated. Backtest horizon is off, so ${blockedLabel} was not started.`);
        return activeModels;
      }

      if (wantsProviderMl) {
        try {
          const providerMl = await runGeminiProviderMlForecast(bundle, activeModels, { runToken, context });
          if (providerMl && runToken === state.analysisRunToken) {
            activeModels = state.lastDeterministicModels || activeModels;
            context.providerMlForecast = providerMl;
            context.deterministicModels = activeModels;
            context.uiState.stale = false;
            context.uiState.error = null;
            applyAnalysisContext(context, { persist: true });
            renderDeterministicAnalysis(bundle, activeModels, context);
            setAnalysisStatus("Historical archive analysis updated with Gemini provider ML classifier.");
          }
        } catch (error) {
          if (runToken === state.analysisRunToken) {
            context.providerMlForecast = null;
            context.uiState.error = String(error?.message || error);
            context.deterministicModels = activeModels;
            applyAnalysisContext(context, { persist: true });
            setCloudMlStatus("fallback", "Gemini provider ML: fallback · deterministic/local models shown", { detail: String(error?.message || error), route: "/api/provider-ml/forecast" });
            renderDeterministicAnalysis(bundle, activeModels, context);
            showToast("Gemini provider ML fallback displayed; deterministic/local historical analysis remains available.");
          }
        }
      }

      if (!wantsCloudMl) {
        const statusText = wantsProviderMl
          ? (context.providerMlForecast ? "Historical archive analysis updated with Gemini provider ML path." : "Historical archive analysis updated with deterministic/local ML models; Gemini provider ML did not return output.")
          : (mode === "localMl" ? "Historical archive analysis updated with local ML classifier." : "Historical archive analysis updated with deterministic models.");
        setAnalysisStatus(statusText);
        showToast(context.providerMlForecast ? "Gemini provider ML path updated." : (mode === "localMl" ? "Local ML analysis updated." : "Historical archive analysis updated."));
        return activeModels;
      }

      try {
        const forecast = await runCloudMlForecast(bundle, activeModels, { runToken, context });
        if (forecast && runToken === state.analysisRunToken) {
          context.aiForecast = forecast;
          context.deterministicModels = state.lastDeterministicModels || activeModels;
          context.uiState.stale = false;
          context.uiState.error = null;
          applyAnalysisContext(context, { persist: true });
          renderCloudMlForecast(forecast);
          setAnalysisStatus("Historical archive analysis updated with validated AI explanation.");
        }
      } catch (error) {
        if (runToken === state.analysisRunToken) {
          context.aiForecast = null;
          context.uiState.error = String(error?.message || error);
          context.deterministicModels = state.lastDeterministicModels || activeModels;
          applyAnalysisContext(context, { persist: true });
          renderCloudMlFallback(error, bundle, context.deterministicModels);
          setAnalysisStatus("Historical archive analysis updated; AI fallback shown.");
          showToast("AI fallback displayed; deterministic/local historical analysis remains available.");
        }
      }

      return state.lastDeterministicModels || activeModels;
    } catch (error) {
      if (runToken === state.analysisRunToken) renderAnalysisError(error);
      return null;
    } finally {
      if (runToken === state.analysisRunToken) setAnalysisLoading(false);
      requestAnimationFrame(measureStickyOffsets);
    }
  }

  async function runSelectedAnalysis(options = {}) {
    return updateNowAndOutlook(options);
  }

  function applyReplayFrame(show = true, stopPlayback = true) {
    if (stopPlayback) stopReplay(false);
    showToast("Replay frames are training sandbox data and cannot be applied as historical archive evidence.");
    addAudit("MODE", "Replay apply blocked in historical-only build.", {}, { silent: true });
    state.mode = "historical";
    writeStore("shield.mode", "historical");
    syncSourceButtons();
    if (show) switchPage("replay");
  }

  function playReplay() {
    const replayLength = scenarioWorkingData().length;
    if (state.replay.index >= replayLength - 1) state.replay.index = 0;
    state.replay.playing = true;
    syncSourceButtons();
    if (state.replay.timer) clearInterval(state.replay.timer);
    state.replay.timer = setInterval(() => {
      stepReplay();
      renderReplay();
      updateCharts();
      if (state.replay.index >= scenarioWorkingData().length - 1) stopReplay();
    }, state.replay.intervalMs);
    renderReplay();
  }

  async function init() {
    setupInputs();
    setupArchiveProgressBridge();
    initializeLayoutGuards();
    initializeZoomShortcuts();
    bindEvents();
    $("#loadArchiveWindowBtn")?.addEventListener("click", () => loadHistoricalWindow({ silent: false, markDirty: true }));
    $("#openArchiveFolderBtn")?.addEventListener("click", openDataFolder);
    initializeGlossaryHelp();
    state.mode = "historical";
    writeStore("shield.mode", "historical");
    if (!state.auditTrail.length) {
      addAudit("SYSTEM", "Historical-only archive analyzer initialized. Live/current fetches are disabled; manual/replay data is training-only.", {}, { silent: true });
    }
    await refreshArchiveStatus({ silent: true });
    await loadHistoricalWindow({ silent: true, markDirty: false, recompute: false });
    recompute({ audit: false });
    renderScribe(true);
    checkCloudMlStatus({ silent: true });
    requestAnimationFrame(updateCharts);
  }


  // STRICT_ARCHIVE_GRAPH_GATE_V1_START
  if (!window.__strictHistoricalArchiveGraphGateV1) {
    window.__strictHistoricalArchiveGraphGateV1 = true;

    const STRICT_ARCHIVE_REQUIRED_METRICS = Object.freeze(["kp", "bz", "bt", "speed", "density", "xray"]);
    const STRICT_ARCHIVE_METRIC_META = Object.freeze({
      kp: { label: "Kp", unit: "Kp", color: "#21e6d2" },
      bz: { label: "IMF Bz", unit: "nT", color: "#ff6b8a" },
      bt: { label: "IMF Bt", unit: "nT", color: "#a78bfa" },
      speed: { label: "Solar-wind speed", unit: "km/s", color: "#4cc9f0" },
      density: { label: "Proton density", unit: "cm⁻³", color: "#ffd166" },
      xray: { label: "GOES X-ray flux", unit: "W/m²", color: "#8ef778" }
    });

    const __strictBaseModelLabelText = modelLabelText;
    const __strictBaseRiskClass = riskClass;
    const __strictBaseRiskCaption = riskCaption;
    const __strictBaseBuildAnalysisContext = buildAnalysisContext;
    const __strictBaseBuildDeterministicModels = buildDeterministicModels;
    const __strictBaseRenderDeterministicAnalysis = renderDeterministicAnalysis;
    const __strictBaseUpdateNowAndOutlook = updateNowAndOutlook;
    const __strictBaseRenderAll = renderAll;
    const __strictBaseRenderScribe = renderScribe;
    const __strictBaseUpdateCharts = updateCharts;
    const __strictBaseBuildBriefMarkdown = buildBriefMarkdown;
    const __strictBaseCurrentBriefMarkdown = currentBriefMarkdown;
    const __strictBaseExportBrief = exportBrief;
    const __strictBaseExportJsonEvidence = exportJsonEvidence;
    const __strictBaseCopyBriefText = copyBriefText;
    const __strictBaseRunCloudMlForecast = typeof runCloudMlForecast === "function" ? runCloudMlForecast : null;
    const __strictBaseLoadHistoricalWindow = typeof loadHistoricalWindow === "function" ? loadHistoricalWindow : null;
    const __strictBaseInit = init;

    function strictRequiredArchiveMetrics() {
      let configured = "";
      try {
        configured = localStorage.getItem("shield.strictRequiredArchiveMetrics") || localStorage.getItem("shield.requiredArchiveMetrics") || "";
      } catch { /* ignore */ }
      if (!configured) return STRICT_ARCHIVE_REQUIRED_METRICS.slice();
      let parsed;
      try {
        parsed = JSON.parse(configured);
      } catch {
        parsed = configured.split(/[,;\s]+/).map(item => item.trim()).filter(Boolean);
      }
      const allowed = new Set(Object.keys(STRICT_ARCHIVE_METRIC_META));
      const metrics = (Array.isArray(parsed) ? parsed : [])
        .map(item => String(item || "").trim().toLowerCase())
        .filter(item => allowed.has(item));
      return metrics.length ? [...new Set(metrics)] : STRICT_ARCHIVE_REQUIRED_METRICS.slice();
    }

    function strictMetricLabel(metric) {
      return STRICT_ARCHIVE_METRIC_META[metric]?.label || metric;
    }

    function strictMetricUnit(metric) {
      return STRICT_ARCHIVE_METRIC_META[metric]?.unit || "";
    }

    function strictMetricPoints(series = {}, metric) {
      const arrays = metric === "kp"
        ? [series.kp, series.kp3h, series.kpNow]
        : [series[metric]];
      const best = arrays.find(arr => Array.isArray(arr) && arr.length) || [];
      return best
        .map(point => {
          const x = Number.isFinite(point?.x) ? point.x : Date.parse(point?.t || point?.time || "");
          const v = Number(point?.v ?? point?.value);
          return Number.isFinite(x) && Number.isFinite(v) ? { ...point, x, t: point?.t || new Date(x).toISOString(), v } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.x - b.x);
    }

    function strictCurrentBundle() {
      try {
        return buildCurrentAnalysisBundle(state.analysisSettings);
      } catch (error) {
        return {
          selectedSeries: state.analysisContext?.selectedSeries || state.historicalSeries || {},
          dataDefinition: state.current?.dataDefinition || state.analysisContext?.dataDefinition || state.lastDataDefinition || {},
          settings: state.analysisSettings
        };
      }
    }

    function strictMetricStats(series = {}, coverage = {}, metric) {
      const points = strictMetricPoints(series, metric);
      const values = points.map(point => point.v).filter(Number.isFinite);
      const cov = coverage?.[metric] || {};
      const rowCount = Math.max(
        points.length,
        Number(cov.selectedPointCount ?? cov.pointCount ?? cov.rowCount ?? 0) || 0
      );
      const coveragePct = Number.isFinite(Number(cov.coveragePct)) ? Number(cov.coveragePct) : (rowCount ? 100 : 0);
      return {
        metric,
        label: strictMetricLabel(metric),
        unit: strictMetricUnit(metric),
        count: rowCount,
        plottedCount: points.length,
        present: rowCount > 0 && points.length > 0,
        coveragePct,
        status: rowCount > 0 && points.length > 0 ? (cov.status || "present") : "missing",
        firstUtc: points[0]?.t || null,
        lastUtc: points[points.length - 1]?.t || null,
        min: values.length ? Math.min(...values) : null,
        max: values.length ? Math.max(...values) : null,
        sourceVersion: cov.sourceVersion || state.sourceVersions?.[metric] || "not loaded",
        warnings: cov.warnings || cov.parserWarnings || []
      };
    }

    function strictArchiveDataGate(bundle = null) {
      const b = bundle || strictCurrentBundle();
      const series = b?.selectedSeries || state.analysisContext?.selectedSeries || state.historicalSeries || {};
      const dd = b?.dataDefinition || state.current?.dataDefinition || state.analysisContext?.dataDefinition || state.lastDataDefinition || {};
      const coverage = dd.archiveCoverage || dd.sourceCoverage || state.archiveCoverage || {};
      const metrics = strictRequiredArchiveMetrics();
      const metricStats = metrics.map(metric => strictMetricStats(series, coverage, metric));
      const missing = metricStats.filter(item => !item.present);
      const sourceType = String(series?._sourceType || state.mode || "").toLowerCase();
      const trainingFallback = ["manual", "replay", "simulation", "demo"].includes(sourceType) || ["manual", "replay"].includes(String(state.mode || "").toLowerCase());
      const ok = missing.length === 0 && !trainingFallback;
      const autoDownload = state.lastArchiveAutoDownload || state.archiveStatus?.autoDownload || {};
      const archiveAsOfUtc = dd.archiveAsOfUtc || state.archiveAsOfUtc || state.archiveStatus?.archiveAsOfUtc || null;
      const analysisAsOfUtc = dd.analysisAsOfUtc || dd.timeRange?.endUtc || state.historicalQuery?.endUtc || archiveAsOfUtc || null;
      const message = ok
        ? `All specified archive metrics are present (${metrics.map(strictMetricLabel).join(", ")}).`
        : `Blocked: missing specified historical archive data (${missing.map(item => item.label).join(", ") || "training/demo source"}). No model, AI, brief, or evidence report will be produced.`;
      return {
        ok,
        metrics,
        metricStats,
        missingMetrics: missing.map(item => item.metric),
        missingLabels: missing.map(item => item.label),
        trainingFallback,
        sourceType,
        archiveAsOfUtc,
        analysisAsOfUtc,
        autoDownload,
        message
      };
    }

    function strictBlockedMarkdown(gate = strictArchiveDataGate()) {
      const rows = gate.metricStats.map(item => `| ${item.label} | ${item.present ? "present" : "MISSING"} | ${item.plottedCount} | ${Math.round(item.coveragePct || 0)}% | ${item.firstUtc ? formatUtcTime(item.firstUtc) : "—"} | ${item.lastUtc ? formatUtcTime(item.lastUtc) : "—"} | ${item.sourceVersion || "—"} |`);
      const attempts = gate.autoDownload?.attempts?.length
        ? gate.autoDownload.attempts.map(attempt => `- ${attempt.source || "source"}: ${attempt.ok ? "ok" : "failed"}${attempt.message ? ` — ${attempt.message}` : ""}`).join("\n")
        : "- No download-attempt details were returned by the archive store.";
      return [
        "# Report blocked — specified archive data missing",
        "",
        "No operational, educational, AI, mission-impact, or evidence report was generated.",
        "",
        `Reason: ${gate.message}`,
        "",
        `archiveAsOfUtc: ${gate.archiveAsOfUtc || "not loaded"}`,
        `analysisAsOfUtc: ${gate.analysisAsOfUtc || "not loaded"}`,
        "",
        "## Required archive data",
        "",
        "| Metric | Gate | Plotted rows | Coverage | First UTC | Last UTC | Source version |",
        "|---|---:|---:|---:|---|---|---|",
        ...rows,
        "",
        "## Auto-download attempts",
        "",
        attempts,
        "",
        "## Required action",
        "",
        "Load a historical archive that contains every required metric above, or configure HISTORICAL_ARCHIVE_URL to a full archive endpoint. Replay/demo/manual data is not accepted as a fallback."
      ].join("\n");
    }

    function strictEnsureAllDataGraphPanel() {
      if ($("#strictArchiveDataGraphPanel")) return $("#strictArchiveDataGraphPanel");
      const anchor = $("#cloudMlForecasterPanel") || $(".analysis-toolbar") || $("#dashboard");
      if (!anchor) return null;
      const html = `
        <article id="strictArchiveDataGraphPanel" class="panel strict-archive-graph-panel" aria-labelledby="strictArchiveDataGraphTitle">
          <div class="panel-topline">
            <span class="module-icon">📉</span>
            <span class="mini-label">Specified historical data graph</span>
            <span id="strictArchiveDataGateChip" class="tiny-chip model-status failed">Data gate pending</span>
          </div>
          <h2 id="strictArchiveDataGraphTitle">All specified archive data</h2>
          <p id="strictArchiveDataGateStatus" class="strict-archive-gate-status">Waiting for archive query.</p>
          <canvas id="allArchiveDataChart" class="chart strict-archive-data-chart" height="320" role="img" aria-label="Graph plotting Kp, IMF Bz, IMF Bt, solar-wind speed, proton density, and GOES X-ray flux from the selected historical archive window"></canvas>
          <p id="allArchiveDataChartSummary" class="chart-summary">Specified archive data graph will appear after archive rows load.</p>
          <details id="allArchiveDataChartTable" class="chart-data-table"><summary>View plotted normalized data table</summary><div></div></details>
          <div id="strictArchiveMetricCoverageTable" class="strict-archive-metric-table" aria-live="polite"></div>
          <details class="strict-archive-download-details">
            <summary>Auto-download attempts and strict report gate</summary>
            <pre id="strictArchiveDownloadAttempts">No attempt details yet.</pre>
          </details>
        </article>`;
      anchor.insertAdjacentHTML("afterend", html);
      return $("#strictArchiveDataGraphPanel");
    }

    function strictFormatValue(value, digits = 2) {
      return Number.isFinite(value) ? Number(value).toFixed(digits) : "—";
    }

    function strictRenderMetricCoverageTable(gate) {
      const holder = $("#strictArchiveMetricCoverageTable");
      if (!holder) return;
      holder.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Required metric</th>
              <th>Gate</th>
              <th>Rows plotted</th>
              <th>Coverage</th>
              <th>Range</th>
              <th>Observed min/max</th>
              <th>Source version</th>
            </tr>
          </thead>
          <tbody>
            ${gate.metricStats.map(item => `
              <tr class="${item.present ? "present" : "missing"}">
                <td>${escapeHtml(item.label)} <small>${escapeHtml(item.unit)}</small></td>
                <td>${item.present ? "Present" : "Missing"}</td>
                <td>${escapeHtml(String(item.plottedCount))}</td>
                <td>${escapeHtml(String(Math.round(item.coveragePct || 0)))}%</td>
                <td>${escapeHtml(item.firstUtc ? formatUtcTime(item.firstUtc) : "—")} → ${escapeHtml(item.lastUtc ? formatUtcTime(item.lastUtc) : "—")}</td>
                <td>${escapeHtml(strictFormatValue(item.min))} / ${escapeHtml(strictFormatValue(item.max))}</td>
                <td>${escapeHtml(item.sourceVersion || "not loaded")}</td>
              </tr>`).join("")}
          </tbody>
        </table>`;
    }

    function strictRenderDownloadAttempts(gate) {
      const node = $("#strictArchiveDownloadAttempts");
      if (!node) return;
      const auto = gate.autoDownload || {};
      const payload = {
        gateOk: gate.ok,
        missingMetrics: gate.missingMetrics,
        archiveAsOfUtc: gate.archiveAsOfUtc,
        analysisAsOfUtc: gate.analysisAsOfUtc,
        autoDownload: auto
      };
      node.textContent = JSON.stringify(payload, null, 2);
    }

    function strictLaneSeriesForChart(series = {}, gate = strictArchiveDataGate()) {
      const total = gate.metricStats.length || 1;
      return gate.metricStats.map((stats, index) => {
        const points = strictMetricPoints(series, stats.metric);
        const values = points.map(point => point.v).filter(Number.isFinite);
        const min = values.length ? Math.min(...values) : 0;
        const max = values.length ? Math.max(...values) : 1;
        const span = max - min || 1;
        const lane = total - index - 1;
        return {
          name: `${stats.label} (${stats.unit})`,
          color: STRICT_ARCHIVE_METRIC_META[stats.metric]?.color || "#ffffff",
          points: points.map(point => ({
            x: point.x,
            t: point.t,
            // Normalized lanes allow Kp, nT, km/s, density, and W/m² to be
            // verified together in one graph without hiding low-magnitude series.
            v: lane + 0.15 + ((point.v - min) / span) * 0.70,
            rawValue: point.v,
            metric: stats.metric
          }))
        };
      });
    }

    function strictRenderAllDataGraph(bundle = null, gate = null) {
      strictEnsureAllDataGraphPanel();
      const b = bundle || strictCurrentBundle();
      const series = b?.selectedSeries || state.analysisContext?.selectedSeries || state.historicalSeries || {};
      const g = gate || strictArchiveDataGate(b);
      const chip = $("#strictArchiveDataGateChip");
      if (chip) {
        chip.textContent = g.ok ? "Data gate passed" : "Data gate blocked";
        chip.className = `tiny-chip model-status ${g.ok ? "ok" : "failed"}`;
      }
      const status = $("#strictArchiveDataGateStatus");
      if (status) {
        status.innerHTML = g.ok
          ? `<strong>Data gate passed.</strong> ${escapeHtml(g.message)} Reports may be generated from actual archive rows.`
          : `<strong>Reports blocked.</strong> ${escapeHtml(g.message)} Use the graph and table below to confirm exactly what was loaded.`;
      }

      strictRenderMetricCoverageTable(g);
      strictRenderDownloadAttempts(g);

      if (typeof setChart === "function") {
        setChart("allArchiveDataChart", {
          title: "All specified archive data (normalized lanes)",
          yLabel: "metric lanes",
          sourceType: "historical",
          sourceLabel: "Historical archive rows only",
          watermark: g.ok ? "" : "REPORTS BLOCKED — MISSING SPECIFIED DATA",
          ariaLabel: "Graph plotting all required historical archive data: Kp, IMF Bz, IMF Bt, solar-wind speed, proton density, and GOES X-ray flux. Values are normalized into separate lanes.",
          yDomain: [0, Math.max(1, g.metricStats.length)],
          thresholds: [],
          series: strictLaneSeriesForChart(series, g)
        });
      }

      const summary = $("#allArchiveDataChartSummary");
      if (summary) {
        const rows = g.metricStats.map(item => `${item.label}: ${item.plottedCount} row${item.plottedCount === 1 ? "" : "s"}${item.present ? "" : " (missing)"}`).join(" · ");
        summary.textContent = `${g.ok ? "Data gate passed" : "Reports blocked"}. ${rows}. Values are normalized by metric lane so every required data source can be visually confirmed in one chart.`;
      }
      return g;
    }

    function strictBlockedRisk() {
      return {
        riskLabel: "INSUFFICIENT",
        displayLabel: "Insufficient data",
        riskScore: 0,
        scoreIndex: 0,
        probabilityKp5: 0,
        confidence: "None",
        evidence: [{ rule: "R-DATA-STRICT", message: "Specified historical archive data is missing; model scoring is blocked.", points: 0 }],
        rules: ["R-DATA-STRICT"],
        pressureProxy: null,
        missingFeatures: []
      };
    }

    function strictBlockedContextPatch(context, gate) {
      const features = context.features || {};
      const dataQuality = features.dataQuality || {};
      context.strictArchiveGate = gate;
      context.features = {
        ...features,
        strictArchiveGate: gate,
        currentDataExcluded: true,
        futureRowsExcludedFromInputs: true,
        dataQuality: {
          ...dataQuality,
          status: "missing",
          shortLabel: "Missing specified data",
          label: "Archive data gate blocked",
          message: gate.message
        }
      };
      context.risk = {
        ...strictBlockedRisk(),
        missingFeatures: gate.missingMetrics
      };
      context.hazards = {
        geomagnetic: {
          coverage: "not available",
          level: "Not assessed",
          confidence: "None",
          evidence: [gate.message]
        },
        flareRadio: {
          coverage: "not available",
          level: "Not assessed",
          confidence: "None",
          evidence: ["GOES X-ray data is required before report generation."]
        },
        radiation: {
          coverage: "not assessed",
          level: "Not assessed",
          confidence: "None",
          evidence: ["No SEP proton flux, dose, shielding, electronics upset, or human safety model is implemented."]
        },
        drag: {
          coverage: "not available",
          level: "Not assessed",
          confidence: "None",
          evidence: ["Geomagnetic and solar-wind data are required before drag proxy reporting."]
        },
        humanSafety: {
          coverage: "not assessed",
          level: "Not assessed",
          confidence: "None",
          evidence: ["Human safety and EVA radiation are outside scope."]
        }
      };
      context.coverage = {
        supportedHazards: [],
        partialHazards: [],
        unsupportedCriticalHazards: ["Specified archive data gate"],
        table: gate.metricStats.map(item => ({
          hazard: item.label,
          relevance: 1,
          coverage: item.present ? "present" : "missing",
          confidence: item.present ? "Not scored" : "None",
          status: item.present ? "Available but model blocked until all required metrics load" : "Missing required archive metric"
        })),
        confidence: "None",
        conclusion: "Analysis/report generation blocked until every specified archive metric is loaded."
      };
      context.impacts = [];
      context.actions = [
        "Load archive window again after confirming network access.",
        "Inspect the All specified archive data graph/table for missing metrics.",
        "Configure HISTORICAL_ARCHIVE_URL or provide a local archive file that contains all required metrics.",
        "Do not use replay/demo/manual data as a fallback for reports."
      ];
      context.gate = {
        status: "BLOCKED — missing specified archive data",
        reason: gate.message,
        requiredMetrics: gate.metrics,
        missingMetrics: gate.missingMetrics
      };
      context.deterministicModels = null;
      context.aiForecast = null;
      context.uiState = {
        ...(context.uiState || {}),
        stale: false,
        loading: false,
        error: gate.message,
        reportBlocked: true
      };
      return context;
    }

    modelLabelText = function strictModelLabelText(label) {
      if (String(label || "").toUpperCase() === "INSUFFICIENT") return "Insufficient data";
      return __strictBaseModelLabelText(label);
    };

    riskClass = function strictRiskClass(label) {
      if (String(label || "").toUpperCase() === "INSUFFICIENT") return "risk-insufficient";
      return __strictBaseRiskClass(label);
    };

    riskCaption = function strictRiskCaption(label) {
      if (String(label || "").toUpperCase() === "INSUFFICIENT") return "Reports blocked until specified archive data loads";
      return __strictBaseRiskCaption(label);
    };

    buildAnalysisContext = function strictBuildAnalysisContext(settings = state.analysisSettings, options = {}) {
      const built = __strictBaseBuildAnalysisContext(settings, options);
      const gate = strictArchiveDataGate(built.bundle);
      if (!gate.ok) strictBlockedContextPatch(built.context, gate);
      return built;
    };

    buildDeterministicModels = function strictBuildDeterministicModels(bundle, context = null) {
      const gate = strictArchiveDataGate(bundle);
      if (!gate.ok) {
        state.lastDeterministicModels = null;
        writeStore("shield.lastDeterministicModels", null);
        throw new Error(gate.message);
      }
      return __strictBaseBuildDeterministicModels(bundle, context);
    };

    renderDeterministicAnalysis = function strictRenderDeterministicAnalysis(bundle, models, context = state.analysisContext) {
      const gate = strictArchiveDataGate(bundle || { selectedSeries: context?.selectedSeries, dataDefinition: context?.dataDefinition });
      if (!gate.ok) {
        strictRenderAllDataGraph(bundle, gate);
        strictRenderBlockedAnalysisPanel(gate);
        return;
      }
      return __strictBaseRenderDeterministicAnalysis(bundle, models, context);
    };

    function strictRenderBlockedAnalysisPanel(gate = strictArchiveDataGate()) {
      const target = $("#cloudMlForecastCards");
      if (target) {
        target.setAttribute("aria-busy", "false");
        target.dataset.stale = "false";
        target.innerHTML = `
          <div class="analysis-card forecast-band unknown strict-report-blocked-card">
            <strong>Reports and models blocked</strong>
            <small>Missing specified historical archive data — no fallback output</small>
            <p>${escapeHtml(gate.message)}</p>
            <p>Required metrics: ${escapeHtml(gate.metrics.map(strictMetricLabel).join(", "))}.</p>
            <p>Missing: ${escapeHtml(gate.missingLabels.length ? gate.missingLabels.join(", ") : "training/demo/replay source was selected")}.</p>
            <p>Use the “All specified archive data” graph to verify actual rows before generating any report.</p>
          </div>`;
      }
      setAnalysisStatus(gate.message);
      setCloudMlStatus("failed", "AI/model blocked: missing specified archive data", { missingMetrics: gate.missingMetrics });
    }

    function strictApplyReportGateUi(gate = strictArchiveDataGate()) {
      strictEnsureAllDataGraphPanel();
      const blocked = !gate.ok;
      document.body.classList.toggle("strict-archive-blocked", blocked);
      const disableSelectors = [
        "#quickBriefBtn",
        "#generateBriefBtn",
        "#copyBriefBtn",
        "#exportBriefMarkdownBtn",
        "#exportBriefHtmlBtn",
        "#exportJsonBtn"
      ];
      disableSelectors.forEach(selector => {
        const btn = $(selector);
        if (!btn) return;
        btn.disabled = blocked;
        btn.title = blocked ? "Reports are blocked until all specified archive metrics are loaded." : "";
      });

      if (blocked) {
        $("#riskChip") && ($("#riskChip").textContent = "Model: Blocked — missing data");
        $("#riskChip") && ($("#riskChip").className = "chip danger");
        $("#modelLabelChip") && ($("#modelLabelChip").textContent = "Model: Insufficient data");
        $("#modelLabelChip") && ($("#modelLabelChip").className = "tag danger");
        $("#gateChip") && ($("#gateChip").textContent = "Gate: BLOCKED");
        $("#gateChip") && ($("#gateChip").className = "tag gate-chip danger");
        $("#dashTimestamp") && ($("#dashTimestamp").textContent = `Blocked: ${gate.message}`);
        $("#nextActionTitle") && ($("#nextActionTitle").textContent = "Load specified archive data");
        $("#nextActionText") && ($("#nextActionText").textContent = "No report will be generated until every required archive metric appears in the graph/table.");
        $("#qualityList") && ($("#qualityList").innerHTML = gate.metricStats.map(item => `<li><strong>${escapeHtml(item.label)}:</strong> ${item.present ? `${escapeHtml(String(item.plottedCount))} archive rows plotted` : "missing — blocks reports"}</li>`).join(""));
        strictRenderBlockedAnalysisPanel(gate);
      }
    }

    updateNowAndOutlook = async function strictUpdateNowAndOutlook(options = {}) {
      if (state.loading?.analysis) {
        showToast("Historical archive analysis is already checking data.");
        return null;
      }

      let delegated = false;
      setAnalysisLoading(true, "Loading specified archive data and checking the strict report gate…");
      try {
        if (options.revealResults !== false && state.page !== "dashboard") switchPage("dashboard");
        if (__strictBaseLoadHistoricalWindow) {
          await loadHistoricalWindow({ silent: true, markDirty: false, recompute: false });
        }
        const bundle = strictCurrentBundle();
        const gate = strictRenderAllDataGraph(bundle);
        if (!gate.ok) {
          const { context } = buildAnalysisContext(state.analysisSettings, {
            runId: makeRunId("blocked"),
            runAtUtc: isoNow(),
            aiForecast: null,
            deterministicModels: null
          });
          applyAnalysisContext(context, { persist: true });
          state.cloudMlForecast = null;
          state.lastDeterministicModels = null;
          state.lastAnalysisRun = null;
          state.analysisDirty = false;
          writeStore("shield.cloudMlForecast", null);
          writeStore("shield.lastDeterministicModels", null);
          writeStore("shield.lastAnalysisRun", null);
          writeStore("shield.analysisDirty", false);
          addAudit("ANALYSIS", "Strict report gate blocked model/report generation because specified archive data is missing.", {
            requiredMetrics: gate.metrics,
            missingMetrics: gate.missingMetrics,
            archiveAsOfUtc: gate.archiveAsOfUtc,
            analysisAsOfUtc: gate.analysisAsOfUtc,
            noFallbacks: true
          }, { silent: true });
          renderAll();
          strictApplyReportGateUi(gate);
          showToast("Reports blocked: missing specified archive data.");
          return null;
        }

        delegated = true;
        setAnalysisLoading(false);
        return await __strictBaseUpdateNowAndOutlook({ ...options, fetchLive: false, fallbackToManual: false });
      } catch (error) {
        renderAnalysisError(error);
        return null;
      } finally {
        if (!delegated) setAnalysisLoading(false);
        requestAnimationFrame(() => {
          strictRenderAllDataGraph();
          strictApplyReportGateUi();
        });
      }
    };

    runSelectedAnalysis = function strictRunSelectedAnalysis(options = {}) {
      return updateNowAndOutlook(options);
    };

    if (__strictBaseRunCloudMlForecast) {
      runCloudMlForecast = async function strictRunCloudMlForecast(bundle, deterministicModels, options = {}) {
        const gate = strictArchiveDataGate(bundle);
        if (!gate.ok) {
          strictRenderBlockedAnalysisPanel(gate);
          throw new Error(gate.message);
        }
        return __strictBaseRunCloudMlForecast(bundle, deterministicModels, options);
      };
    }

    if (__strictBaseLoadHistoricalWindow) {
      loadHistoricalWindow = async function strictLoadHistoricalWindow(options = {}) {
        const response = await __strictBaseLoadHistoricalWindow(options);
        state.lastArchiveAutoDownload = response?.autoDownload || state.archiveStatus?.autoDownload || null;
        writeStore("shield.lastArchiveAutoDownload", state.lastArchiveAutoDownload);
        requestAnimationFrame(() => {
          const gate = strictRenderAllDataGraph();
          strictApplyReportGateUi(gate);
        });
        return response;
      };
    }

    buildBriefMarkdown = function strictBuildBriefMarkdown() {
      const gate = strictArchiveDataGate();
      if (!gate.ok) return strictBlockedMarkdown(gate);
      return __strictBaseBuildBriefMarkdown();
    };

    currentBriefMarkdown = function strictCurrentBriefMarkdown() {
      const gate = strictArchiveDataGate();
      if (!gate.ok) return strictBlockedMarkdown(gate);
      return __strictBaseCurrentBriefMarkdown();
    };

    renderScribe = function strictRenderScribe(forceGenerate = false) {
      const gate = strictArchiveDataGate();
      if (!gate.ok) {
        const text = strictBlockedMarkdown(gate);
        const textArea = $("#briefText");
        if (textArea) textArea.value = text;
        $("#briefPreview") && ($("#briefPreview").innerHTML = markdownPreview(text));
        $("#briefEvidenceSummary") && ($("#briefEvidenceSummary").innerHTML = `
          <div><span class="metric-label">Report gate</span><strong class="metric-value small">Blocked</strong></div>
          <div><span class="metric-label">Missing</span><strong class="metric-value small">${escapeHtml(gate.missingLabels.join(", ") || "specified data")}</strong></div>
          <div><span class="metric-label">No fallbacks</span><strong class="metric-value small">Replay/demo/manual rejected</strong></div>
          <div><span class="metric-label">Graph</span><strong class="metric-value small">See All specified archive data</strong></div>
        `);
        strictApplyReportGateUi(gate);
        return;
      }
      return __strictBaseRenderScribe(forceGenerate);
    };

    async function strictBlockReportAction(actionLabel) {
      const gate = strictArchiveDataGate();
      if (gate.ok) return false;
      strictRenderAllDataGraph(null, gate);
      strictApplyReportGateUi(gate);
      showToast(`${actionLabel} blocked: missing specified archive data.`);
      addAudit("EXPORT", `${actionLabel} blocked by strict archive data gate.`, {
        requiredMetrics: gate.metrics,
        missingMetrics: gate.missingMetrics,
        noFallbacks: true
      }, { silent: true });
      return true;
    }

    exportBrief = async function strictExportBrief(type = "html") {
      if (await strictBlockReportAction(`${String(type).toUpperCase()} brief export`)) return;
      return __strictBaseExportBrief(type);
    };

    exportJsonEvidence = async function strictExportJsonEvidence() {
      if (await strictBlockReportAction("JSON evidence export")) return;
      return __strictBaseExportJsonEvidence();
    };

    copyBriefText = async function strictCopyBriefText() {
      if (await strictBlockReportAction("Copy brief")) return;
      return __strictBaseCopyBriefText();
    };

    renderAll = function strictRenderAll() {
      const result = __strictBaseRenderAll();
      requestAnimationFrame(() => {
        const gate = strictRenderAllDataGraph();
        strictApplyReportGateUi(gate);
      });
      return result;
    };

    updateCharts = function strictUpdateCharts() {
      let result;
      try {
        result = __strictBaseUpdateCharts();
      } catch (error) {
        console.warn("Base chart update failed before strict archive graph render.", error);
      }
      strictRenderAllDataGraph();
      return result;
    };

    function strictInstallReportGuards() {
      if (window.__strictHistoricalArchiveReportClickGuards) return;
      window.__strictHistoricalArchiveReportClickGuards = true;
      document.addEventListener("click", event => {
        const target = event.target?.closest?.("#quickBriefBtn, #generateBriefBtn, #copyBriefBtn, #exportBriefMarkdownBtn, #exportBriefHtmlBtn, #exportJsonBtn, .next-action-buttons [data-page='briefs']");
        if (!target) return;
        const gate = strictArchiveDataGate();
        if (gate.ok) return;
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
        strictBlockReportAction("Report");
      }, true);
    }

    init = async function strictInit() {
      strictInstallReportGuards();
      const result = await __strictBaseInit();
      strictInstallReportGuards();
      requestAnimationFrame(() => {
        const gate = strictRenderAllDataGraph();
        strictApplyReportGateUi(gate);
      });
      return result;
    };
  }
  // STRICT_ARCHIVE_GRAPH_GATE_V1_END

  init();
})();
