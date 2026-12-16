# From simulator to vehicle

The simulator implements the between-run learning loop. A first vehicle version needs a source of measured trials and a deterministic way to apply a reviewed map. The decision-making code can run on a laptop during development. The browser remains a tool for replay and simulation.

| Simulator code | Vehicle version |
| --- | --- |
| [`prepareTrack`](../dist/simulation.mjs#L109) and [`findZones`](../dist/simulation.mjs#L211) | Keep the distance-based map and the straight-end windows. Fuse logged position, speed, and inertial data to estimate lap progress. Use measured braking and lateral acceleration to identify windows and verify them across baseline laps. |
| [`lap`](../dist/simulation.mjs#L156) | Keep the physics model as an offline predictor. Calibrate it with measured speed, powertrain, and fuel data. Use logged sector time, measured or calibrated fuel, and the delivered reduction as learning observations. |
| [`forecast`](../dist/simulation.mjs#L267), [`chooseMap`](../dist/simulation.mjs#L287), and the trial selection in [`runSimulation`](../dist/simulation.mjs#L310) | Extract these functions for offline use. Keep the Gaussian-process update, discrete uncertainty-aware trial selection, and pace-budget allocation. Compare identical trial data, predictions, and maps when porting the algorithm to another language. |
| [`trimProfile`](../dist/simulation.mjs#L235) and the validation phase | Retain smooth transitions as a design objective. Use the measured actuator response to choose feasible transitions and test the combined map on separate laps. |

Record lap and zone IDs, delivered reduction, elapsed seconds, and fuel grams for every trial. Keep matched baseline records, raw telemetry, driver, map version, and conditions. The learned effects are signed changes relative to the baseline. Use repeated baseline runs to estimate variability and verify effects across the whole lap as well as at individual zones.

## Confirm how the vehicle can reduce torque

The website applies a mathematical wheel-force cap. A vehicle needs a manufacturer-supported control path with a verified relationship between the requested reduction, actual torque, and fuel consumed. A cable-actuated throttle moves mechanically with the pedal. Software needs a different approved actuation path to change torque in that configuration. An ignition intervention can lower torque while fuel is still injected, so test actual fuel flow at the relevant speed and load before modeling any benefit. For competition use, confirm the intended implementation against the applicable event regulations. [Formula SAE rules and resources](https://www.fsaeonline.com/cdsweb/gen/DocumentResources.aspx)

## Development sequence

1. **Read-only logs.** Record synchronized position, speed, engine speed, gear, throttle, brake state, and estimated fuel use. Verify fuel against independent stint measurements. Replay logs to check lap wrap, missed samples, and nearby track sections.
2. **Dyno and bench.** Characterize the approved torque-reduction method. Validate the driver disable and the return to baseline control on invalid position, communication loss, reset, and stale requests. Keep existing ECU protections and shutdown systems independent of this feature.
3. **Shadow mode.** Log where an approved map would act during a run. Compare that replay with what the driver actually did.
4. **Controlled testing.** Use a fixed, reviewed map between runs. Compare baseline, a uniform-cut strategy, and the learned strategy with matched drivers and conditions. Compare grams per lap, seconds per lap, and repeatability against the same pace budget.

The learning module should propose maps between runs. The live application should use a preapproved map and deterministic limits, with the vehicle controller retaining authority over the engine.
