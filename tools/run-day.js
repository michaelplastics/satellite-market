// Headless run: node tools/run-day.js [mechanism] [scarcity] [warningMin] [tracking] [seed]
const Sim = require("../src/engine.js");
const [mech = "vickrey", scarcity = "normal", look = "360", track = "radar", seed = "42"] = process.argv.slice(2);
const W = Sim.create({ seed: +seed, nCo: 60, fleet: 1, mech, pcThr: 1e-5, track, lookMin: +look, outageMin: 10, minEl: 25,
  screenKm: 5, slotEveryH: 6, slotsPer: 3, scarcity, solar: "moderate", luck: 1, epochMs: Date.UTC(2026, 11, 21, 0) });
const t0 = Date.now();
for (let i = 0; i < 86400 / 20; i++) Sim.step(W, 20);
console.log(`${mech} / ${scarcity}: ${W.sats.length} objects, ${(Date.now() - t0) / 1000}s`);
console.log(W.stats);
