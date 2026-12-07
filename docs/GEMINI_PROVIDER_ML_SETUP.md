# Gemini Provider ML setup

This build includes `geminiProviderMl.v1`, a provider-backed Gemini AI model path.

It is different from the narrative explanation route:

- `geminiProviderMl.v1` returns a structured classifier result: probability,
  probability band, risk scores, confidence, top contributors, counter-signals,
  rationale, uncertainty, and provenance.
- `cloudmlForecast.v1` remains the optional Gemini narrative/backtest explanation.

## Key safety

`GEMINI_API_KEY` is read only in the Electron main process / backend process.
It is not exposed to `renderer.js`, `preload.js`, `index.html`, localStorage,
or the browser DevTools network panel.

Do not hard-code provider keys in app files.

## Local developer start

PowerShell:

```powershell
cd C:\Users\Elena\Downloads\SpaceWeather
$env:GEMINI_API_KEY="YOUR_KEY_HERE"
$env:GEMINI_ML_MODEL="gemini-3.6-flash"
$env:GEMINI_FORECAST_MODEL="gemini-3.6-flash"
npm start
```

Inside the app:

1. Load/download archive coverage.
2. Choose a backtest horizon, for example 3h or 6h.
3. Set **Historical method** to **Gemini provider ML classifier (backend key)**.
4. Click **Run historical analysis**.

## Distribution to other users

Do not ship your personal key.

Safe options:

1. Each user supplies their own key using environment variables.
2. You run your own HTTPS backend/proxy that stores the provider key server-side,
   adds authentication/rate-limits, and calls Gemini from the server.
3. Disable provider AI and use deterministic-only mode if no key is configured.

This is educational/backtest analysis only and is not an operational forecast.
