# StormLens Archive

**StormLens Archive** is an archive-backed, educational space-weather analysis cockpit. It helps students, hackathon reviewers, mission-planning learners, and space-weather enthusiasts explore historical geomagnetic conditions, compare transparent baselines with AI-assisted interpretation, and export scoped mission briefs.

> **Safety scope:** StormLens Archive is for education, retrospective analysis, rehearsal, and explanation only. It is **not** an official forecast, flight-rule engine, radiation-dose model, shielding calculator, crew-safety clearance tool, or spacecraft-command authority. Real operations must use NOAA SWPC products, authorized mission procedures, and qualified decision makers.

---

## Selected challenge theme

**Selected theme:** **Space Weather / Mission Resilience**

This project addresses the challenge of helping people understand how solar and geomagnetic conditions can affect space missions, satellites, communications, navigation, and operational planning. Instead of pretending to provide an official live forecast, StormLens focuses on **historical evidence, backtesting, learning, and transparent explanation**.

The app’s challenge framing is:

- Use public space-weather archives to make solar-wind and geomagnetic data easier to inspect.
- Translate technical indicators such as Kp, IMF Bz, IMF Bt, solar-wind speed, proton density, and GOES X-ray flux into clear educational risk context.
- Compare deterministic rules, simple trends, analog-style pattern matching, local machine learning, and optional provider-backed AI.
- Preserve strict safety boundaries so users understand that the output is educational and must be verified against official sources.

---

## Problem statement

Space-weather data is publicly available, but it is difficult for non-specialists to connect raw measurements to mission-relevant learning questions:

- **Data is fragmented.** Kp, IMF magnetic-field data, solar-wind plasma data, and X-ray context often come from different services, cadences, and file formats.
- **Operational language can be confusing.** Students and early-stage mission teams may see terms like Kp, southward Bz, or solar-wind speed without understanding how those signals relate to geomagnetic disturbance potential.
- **Black-box AI can be unsafe.** A general-purpose AI system may overstate certainty, invent measurements, or imply operational authority if the system is not constrained.
- **Live forecasts are not the right target for a hackathon learning tool.** Real forecasts and mission decisions must come from NOAA SWPC and authorized procedures. A safer contribution is to help users learn from historical windows and backtests.
- **Cost and access can limit AI adoption.** IBM watsonx was considered, but Gemini was ultimately used for the provider-backed AI path because watsonx cost/access constraints made Gemini more practical for the final demo.

StormLens Archive solves this by giving users a desktop tool for **historical-only, source-aware, audit-friendly space-weather analysis**.

---

## Solution description

StormLens Archive is an Electron desktop app that loads and analyzes historical space-weather evidence. It gives users a single cockpit for selecting an archive window, downloading/backfilling public data, running a retrospective analysis, comparing model paths, and exporting a scoped brief.

### What the app does

1. **Loads historical evidence**
   - User selects a historical range such as 30, 60, 90, 180, or 365 days, or a custom range.
   - The app queries/backfills supported archives and summarizes coverage.
   - Recent data can be downloaded with progress/cancel controls.

2. **Builds a source-aware data definition**
   - The app tracks time range, data interval, aggregation mode, feature window, source coverage, and warnings.
   - Missing or thin coverage is made visible instead of being silently filled with invented values.

3. **Runs educational analysis methods**
   - Transparent rules baseline.
   - Trend/persistence baseline.
   - Built-in analog replay comparison.
   - Local in-app ML classifier.
   - Optional Gemini provider-backed classifier.
   - Optional Gemini narrative/backtest explanation.
   - Ensemble reconciliation when multiple paths are available.

4. **Presents understandable evidence**
   - Kp, Bz, solar-wind speed, density, Bt, X-ray context, source status, and coverage warnings.
   - Model confidence, fired rules, top contributors, counter-signals, limitations, and provenance.

5. **Exports scoped briefs**
   - Users can generate Markdown/HTML/text-style evidence briefs.
   - Exports carry educational limitations and source/provenance context.

### Public data sources used by the app

The archive store is designed around public historical and recent data sources, including:

- GFZ Potsdam Kp JSON API for Kp index data.
- NASA CDAWeb / OMNI HRO2 HAPI endpoint for interplanetary magnetic field and solar-wind values.
- NOAA SWPC recent solar-wind magnetic field and plasma JSON products.
- NOAA SWPC GOES X-ray JSON products.
- NOAA/NCEI-style SWPC product archives for recent backfill where supported.

The app does not claim these sources are complete for every range. It reports coverage and warnings so the user can judge whether the selected analysis window is strong enough.

---

## AI approach and architecture

StormLens uses a layered architecture so deterministic evidence, local ML, provider-backed AI, and safety boundaries remain separate.

```text
User
  |
  v
Electron Renderer UI
(index.html, styles.css, renderer.js)
  |
  | secure IPC through preload.js
  v
Electron Main Process
(main.js)
  |
  +--> Historical archive store
  |    (server/historical-archive-store.js)
  |
  +--> Optional Gemini provider calls
  |    - provider ML classifier route
  |    - narrative/backtest explanation route
  |
  +--> Optional standalone HTTP proxy
       (server/cloudml-forecast.js)
```

### 1. Renderer layer

Files:

- `index.html`
- `styles.css`
- `renderer.js`

Responsibilities:

- Provides the cockpit UI.
- Lets the user choose archive range, data interval, aggregation, feature window, backtest horizon, and analysis method.
- Renders charts, source coverage, evidence cards, model outputs, warnings, and exports.
- Runs deterministic educational models and the local ML classifier in-app.
- Does **not** store provider API keys.

### 2. Preload bridge

File:

- `preload.js`

Responsibilities:

- Exposes a narrow `shieldAPI` interface through Electron `contextBridge`.
- Keeps `contextIsolation` enabled.
- Routes archive and AI requests through controlled IPC methods instead of giving the renderer direct Node.js or secret access.

### 3. Main process / backend broker

File:

- `main.js`

Responsibilities:

- Creates the Electron window with security-focused settings:
  - `contextIsolation: true`
  - `nodeIntegration: false`
  - `sandbox: true`
- Owns archive IPC handlers.
- Owns provider AI calls.
- Reads `GEMINI_API_KEY` only from the backend/main-process environment.
- Validates provider output schema before displaying it.
- Provides safe fallbacks when Gemini is not configured, times out, or returns invalid output.

### 4. Historical archive store

File:

- `server/historical-archive-store.js`

Responsibilities:

- Manages historical data query/backfill.
- Normalizes public archive rows into the app’s internal series.
- Tracks cadence, coverage, source versions, and finalization lag.
- Enforces a historical/archive-first workflow so the app does not silently mix in live values as if they were archive evidence.

### 5. Deterministic baseline models

Implemented in:

- `renderer.js`

The deterministic layer includes:

- **Rules model (`rules.v1`)**  
  Transparent threshold-style educational risk labeling.
- **Trend persistence (`trendPersistence.v1`)**  
  Simple trend direction and persistence context.
- **Analog replay (`analogReplay.v1`)**  
  Compares the current selected evidence window to built-in training scenarios.
- **Ensemble reconciliation (`ensembleReconciler.v1`)**  
  Compares agreement/disagreement across available model paths.

These baselines are intentionally visible and explainable. They provide fallback behavior when provider AI is unavailable.

### 6. Local in-app ML classifier

Implemented in:

- `renderer.js`

Module:

- `localMlLogistic.v1`

The local classifier is a real in-app machine-learning path. It trains a small regularized logistic-regression model from the selected historical archive rows.

Inputs/features include:

- Kp
- Southward IMF Bz magnitude
- IMF Bt
- Solar-wind speed
- Proton density
- Pressure proxy
- GOES X-ray log proxy
- Binary threshold features such as Bz below -5 nT and speed above 550 km/s

Training labels are derived from the selected future/backtest horizon using educational disturbance proxy thresholds such as:

- Kp >= 5
- Bz <= -8 nT
- Solar-wind speed >= 650 km/s
- GOES X-ray >= `1e-5 W/m²`

Outputs include:

- Probability from 0 to 1
- Coarse band: `lower`, `medium`, `higher`, or `unknown`
- Confidence cue
- Training row count
- Positive/negative balance
- Validation accuracy/Brier score where available
- Coefficients and latest feature context
- Evidence and limitations

Important privacy/cost property:

- This local ML path uses **no external provider API**, **no Gemini key**, and **no watsonx key**.
- Source rows stay inside the local app process.

### 7. Gemini provider-backed classifier

Implemented in:

- `main.js`

Module:

- `geminiProviderMl.v1`

Gemini is used for the optional provider-backed AI classifier because IBM watsonx cost/access constraints made watsonx impractical for the final build.

This path:

- Sends only the selected historical data definition, feature vector, selected series digest, deterministic model summaries, and mission profile context.
- Asks Gemini to return structured JSON only.
- Validates:
  - schema version
  - provider
  - probability
  - probability band
  - confidence
  - risk scores
  - top contributors
  - counter-signals
  - rationale
  - uncertainty
  - mandatory educational limitation
- Rejects unsafe or malformed output.
- Keeps the API key in the Electron main/backend process.

### 8. Gemini narrative/backtest explanation

Implemented in:

- `main.js`
- `server/cloudml-forecast.js`

Module:

- `cloudmlGemini.v1`

This optional path produces a plain-language historical/backtest explanation. It is an explanation layer, not the official model and not an operational forecast.

The prompt rules require Gemini to:

- Use only supplied historical evidence.
- Exclude current/live data.
- Avoid inventing measurements or official alerts.
- Avoid operational safety, crew, shielding, radiation-dose, or command advice.
- Return JSON that can be validated before display.

### 9. Why Gemini instead of IBM watsonx

IBM watsonx was evaluated as the desired IBM-native provider option. However, the final demo uses Gemini because of **watsonx cost/access limitations** during development.

The architecture intentionally keeps provider AI behind a backend adapter so a future team can replace Gemini with watsonx.ai without rewriting the full app:

- Keep the renderer unchanged.
- Preserve the same structured classifier contract.
- Replace the Gemini request function in the backend/main process with a watsonx request.
- Keep schema validation, provenance, safety limitations, and deterministic fallback behavior.

---

## How IBM Bob was used

IBM Bob was used as a project assistant during planning and refinement, not as a runtime dependency in the final app.

Specifically, IBM Bob helped with:

1. **Challenge framing**
   - Clarifying the project focus around space-weather education, mission resilience, and safe interpretation of historical evidence.
   - Keeping the challenge theme connected to public benefit rather than unsupported operational forecasting.

2. **Problem decomposition**
   - Breaking the problem into data ingestion, feature extraction, model comparison, explanation, safety boundaries, and exportable brief generation.

3. **Architecture review**
   - Reinforcing the need for a backend-only provider key.
   - Encouraging a separation between deterministic rules, local ML, provider AI, and user-facing explanations.
   - Highlighting the importance of provenance and fallback behavior.

4. **AI safety checklist**
   - Helping define guardrails such as:
     - no official forecast claims
     - no crew-safety clearance
     - no shielding/radiation-dose calculation
     - no spacecraft command authority
     - verify real decisions with NOAA SWPC and authorized mission procedures

5. **Submission/README refinement**
   - Helping describe the app in a way that is clear to reviewers:
     - problem statement
     - solution description
     - AI approach and architecture
     - selected challenge theme
     - provider choice and limitations

IBM Bob is therefore credited as an ideation, review, and documentation assistant. The shipped app does **not** require IBM Bob credentials and does **not** call IBM Bob at runtime.

---

## Tech stack

- **Electron** desktop app
- **JavaScript / Node.js**
- **HTML/CSS** UI
- **Local regularized logistic regression** implemented in app code
- **Optional Google Gemini API** for provider-backed structured AI classification and explanation
- **Public space-weather archive APIs** for historical evidence

---

## Repository structure

```text
.
├── index.html
├── styles.css
├── renderer.js
├── preload.js
├── main.js
├── package.json
├── package-lock.json
├── .env.example
├── docs/
│   ├── AI_ML_SETUP.md
│   └── GEMINI_PROVIDER_ML_SETUP.md
└── server/
    ├── historical-archive-store.js
    └── cloudml-forecast.js
```

---

## Getting started

### Prerequisites

- Node.js 20+ recommended
- npm
- Internet access for downloading public archive data
- Optional Gemini API key if you want to use the provider-backed AI paths

### Install

```bash
npm install
```

### Run with local/deterministic/Local ML paths only

No AI provider key is required for deterministic analysis or the local in-app ML classifier.

```bash
npm start
```

Inside the app:

1. Choose a historical range.
2. Enable source download/backfill if needed.
3. Choose an analysis method such as:
   - `Clear rules only`
   - `Rules + trend`
   - `Rules + pattern match`
   - `Local ML classifier (trained in-app, no key)`
   - `Historical ensemble`
4. Click **Run historical analysis**.
5. Review evidence, model cards, warnings, and provenance.

### Run with optional Gemini provider AI

PowerShell:

```powershell
$env:GEMINI_API_KEY="YOUR_KEY_HERE"
$env:GEMINI_ML_MODEL="gemini-3.6-flash"
$env:GEMINI_FORECAST_MODEL="gemini-3.6-flash"
npm start
```

macOS/Linux shell:

```bash
export GEMINI_API_KEY="YOUR_KEY_HERE"
export GEMINI_ML_MODEL="gemini-3.6-flash"
export GEMINI_FORECAST_MODEL="gemini-3.6-flash"
npm start
```

Do not commit real API keys. Use environment variables or a backend secret manager.

---

## Optional standalone Gemini proxy

The Electron app can call Gemini through the main process. A standalone compatible HTTP proxy is also provided for deployments that prefer a backend service.

```bash
GEMINI_API_KEY="YOUR_KEY_HERE" npm run start:cloudml-proxy
```

Default route examples:

- `GET /api/cloudml/status`
- `POST /api/cloudml/forecast`

Default port:

- `8787`

---

## Test

```bash
npm run test
```

The public repo test script runs syntax checks for:

- `renderer.js`
- `main.js`
- `preload.js`
- `server/cloudml-forecast.js`
- `server/historical-archive-store.js`

You can also run:

```bash
npm run test:syntax
```

---

## Build

Windows packaging scripts are included:

```bash
npm run pack:win
npm run dist:win
```

Build output is ignored by Git in `dist/`.

---

## Data, privacy, and key safety

- Local deterministic and local ML paths do not need a provider key.
- Gemini is optional.
- `GEMINI_API_KEY` is read by the backend/main process only.
- The renderer does not receive the provider key.
- `.env`, `.env.*`, private keys, logs, and build output are ignored.
- Do not commit API keys, credentials, logs with secrets, or private datasets.
- Do not paste keys into `renderer.js`, `preload.js`, `index.html`, or committed config.

---

## Limitations

StormLens Archive does **not** provide:

- official forecasts
- operational alerts
- GO/NO-GO recommendations
- radiation dose assessment
- shielding calculations
- single-event effects determination
- crew/EVA safety clearance
- spacecraft command authority

Model limitations:

- Historical archive coverage may be incomplete.
- Local ML labels are generated from the selected archive window and may be sparse.
- Gemini output is provider-backed AI, not a calibrated forecast.
- Long-horizon educational outlooks require careful validation and should be treated as experimental.

---

## Future work

- Add a watsonx.ai provider adapter when cost/access constraints allow.
- Add more historical validation reports and benchmark windows.
- Add additional public archive sources.
- Add calibration views for probability bands.
- Expand mission-profile templates and evidence explanations.
- Add automated tests for archive gates, AI schema validation, and export safety text.

---

## License

MIT License. See [`LICENSE`](LICENSE).

---

## Acknowledgments

- Public space-weather data providers including NOAA SWPC, NASA CDAWeb/OMNI, GFZ Potsdam, and NCEI-style archives.
- IBM Bob for ideation, architecture review, safety-scope review, and README/submission refinement.
- Google Gemini for the final optional provider-backed AI path, selected because IBM watsonx cost/access constraints made watsonx impractical for this demo.
