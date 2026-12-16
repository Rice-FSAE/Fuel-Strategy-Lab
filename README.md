# Rice Racing Fuel Strategy Lab

The business-presentation simulator uses a vehicle model and an adaptive torque strategy to estimate the fuel and lap-time trade-off. It runs a baseline, tries cuts in eligible zones, updates the predictions, and checks the combined map against a lap-time budget. The browser version uses simulated measurements. Its results are illustrative until RR01 data is available.

## Run it locally

From this folder, start a static server with Python 3.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Choose a preset or import one closed lap as CSV, GPX, or a GeoJSON LineString. CSV coordinates can be `x,y` in meters or `latitude,longitude` in decimal degrees. Add `elevation_m` if available. Use **Run simulation**, then select a lap in the learning replay to inspect its trial and subsequent prediction.

The simulator has no package or build dependencies. [The web demo](https://rice-racing-fuel-strategy-lab.vincularlacuenta.chatgpt.site) is also available.

## Source

| File | Purpose |
| --- | --- |
| [`dist/simulation.mjs`](dist/simulation.mjs) | Lap physics, eligible zones, Gaussian-process updates, trial selection, and map optimization |
| [`dist/app.mjs`](dist/app.mjs) | Browser inputs, results, charts, and lap replay |
| [Vehicle integration guide](docs/vehicle-integration.md) | Reusable algorithm, telemetry interface, actuation requirements, and test sequence |

The demo has no vehicle communications or live engine control. Montserrat font terms are in [`dist/assets/montserrat-license.txt`](dist/assets/montserrat-license.txt).
