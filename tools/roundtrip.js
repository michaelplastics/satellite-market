// Checks that elements -> state -> elements reproduces the same trajectory.
const Sim = require("../src/engine.js");
const s = {}, c = {}, X = new Float64Array(6), Y = new Float64Array(6);
Sim.setRV(s, [6928, 0, 0, 0, 7.585 * Math.cos(0.93), 7.585 * Math.sin(0.93)], 0);
Sim.pv(s, 500, X, 0); Sim.setRV(c, X, 500); Sim.pv(c, 1500, Y, 0); Sim.pv(s, 1500, X, 0);
const err = Math.hypot(X[0] - Y[0], X[1] - Y[1], X[2] - Y[2]);
console.log("round-trip error (km):", err); if (err > 1e-6) process.exit(1);
