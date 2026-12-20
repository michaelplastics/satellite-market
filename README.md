# Satellite coverage market

A browser simulation of satellite companies around the world competing for 9-to-5 coverage over their home regions, with a bidding market that decides who moves when two satellites are predicted to come too close.

Open `index.html` in a browser. It is a single self-contained page (no server, no build needed to run).

## What's simulated

- **Companies**: randomly generated, clustered around 18 real space-industry hubs with their standard UTC offsets, with power-law fleet sizes, cash, revenue rates and satellite values.
- **Orbits**: Keplerian orbits with secular J2 drift, Earth rotation (GMST), Sun position and day-night line. Burns and breakups are applied to exact state vectors.
- **Drag**: exponential atmosphere (Vallado), scaled by solar activity, with automatic reboosts.
- **Fuel scarcity**: every satellite has a lifetime propellant budget (reboosts + a dodging allowance + a disposal reserve), a random age, and a fuel history. Satellites retire early when only the disposal reserve is left.
- **Power**: cylindrical Earth shadow, solar arrays and batteries; finite-thrust Hall thrusters that only fire with enough charge.
- **Conjunctions**: grid screening at a warning horizon, encounter-plane probability of collision from radial/along-track/cross-track covariance that grows with warning time, and avoidance-burn planning by trial propagation.
- **Market**: second-price or split-the-difference right-of-way auctions, with baselines (first-come, uncoordinated, nobody moves). Bids are the operator's true cost of moving, including a fuel shadow price. A registry sells protected trajectory licences by sealed second-price bid.
- **Debris**: NASA standard breakup model on collision or on demand.

## Layout

- `src/engine.js` – physics and market engine, no DOM. Runs in the page, in a Web Worker (rule comparison), and in Node.
- `src/page.html` – page template (UI, map, controls).
- `src/land.json` – Natural Earth 110m land outlines (from `world-atlas`), simplified.
- `tools/build.py` – inlines the engine and land data into `index.html`.
- `tools/run-day.js` – headless one-day run, e.g. `node tools/run-day.js vickrey tight`.
- `tools/roundtrip.js` – state-vector / orbital-element round-trip check.

After editing anything in `src/`, run `python3 tools/build.py`.

## Simplifications

Mean-element propagation (no SGP4, lunisolar or radiation pressure), circular-orbit drag, tangential burns only, no debris below 10 cm, weekends treated as workdays.
