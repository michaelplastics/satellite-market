// Headless run: node tools/run-day.js [mechanism] [scarcity] [warningMin] [tracking] [seed]
const Sim = require("../src/engine.js");
Sim.setMarkets(require("../src/markets.json"));
const [mech = "vickrey", scarcity = "normal", look = "360", track = "radar", seed = "42"] = process.argv.slice(2);
const W = Sim.create({ seed: +seed, nCo: +(process.env.NCO || 24), fleet: 1, mech, pcThr: 1e-5, track, lookMin: +look, outageMin: 10, minEl: 25,
  screenKm: 5, slotEveryH: 6, slotsPer: 3, scarcity, solar: "moderate", luck: 1, epochMs: Date.UTC(2026, 11, 21, 0) });
const t0 = Date.now();
for (let i = 0; i < 86400 / 20; i++) Sim.step(W, 20);
console.log(`${mech} / ${scarcity}: ${W.sats.length} objects, ${(Date.now() - t0) / 1000}s`);
console.log(W.stats);
for (const c of W.cos) console.log(`${c.name.padEnd(24)} ${c.mname.padEnd(26)} ${String(c.n0).padStart(4)} sats  9-5 cov ${(100 * c.bhCov / c.bhT).toFixed(0)}%`);
