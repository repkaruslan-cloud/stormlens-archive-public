# AI/ML setup and key safety

This build has two separate AI-related paths.

## 1. Local ML classifier — no key, no network

The `localMlLogistic.v1` model is a real in-app machine-learning classifier.
It trains a small regularized logistic-regression model from the selected
historical archive rows and predicts a coarse educational disturbance band for
the selected backtest horizon.

It uses Kp, IMF Bz, IMF Bt, solar-wind speed, proton density, and an X-ray
proxy when available.

It does **not** call Gemini, OpenAI, or any provider API. It does **not** need
an API key. Source rows stay in the app process.

Use it from the app:

1. Load/download an archive window.
2. Choose a backtest horizon such as 3h, 6h, 12h, or 24h.
3. Set **Historical method** to **Local ML classifier (trained in-app, no API key)**,
   or use ensemble mode to compare local ML with the transparent baselines.
4. Click **Run historical analysis**.

The output card is `localMlLogistic.v1`.

## 2. Optional LLM explanation — key stays backend-only

The existing Gemini/CloudML path is an explanation layer, not the local ML model.
If enabled, the renderer never receives the provider key. The Electron main
process reads `GEMINI_API_KEY` from the environment and calls the provider.

For local development:

```powershell
$env:GEMINI_API_KEY="your-key-here"
$env:GEMINI_FORECAST_MODEL="gemini-3.6-flash"
npm start
```

Do **not** paste keys into `renderer.js`, `preload.js`, `index.html`, committed
source code, or client-side config.

## For distribution to other people

Recommended options:

1. **Use Local ML only** — no key is needed.
2. **Let each user provide their own provider key** — users set an environment
   variable on their own machine. Do not ship your key.
3. **Use a backend proxy you control** — put your provider key only on your
   server, never in the shipped app. Add auth, quotas, and log redaction.

## What not to do

- Do not hard-code API keys in app JS files.
- Do not commit `.env` files.
- Do not include provider keys in build scripts or packaged resources.
- Do not print provider keys in logs.
- Do not send full archives to LLMs unless users explicitly consent and you have
  a data-retention policy.
