// One simulated day with the refuse-to-dodge option. Prints JSON.
// node experiments/refusal.js seed mech fineMult selfDebris(0/1) [refuse=1]
const Sim = require("../src/engine.js");
Sim.setMarkets(require("../src/markets.json"));
const [seed, mech, fineMult, selfDebris, refuse = "1"] = process.argv.slice(2);
const W = Sim.create({ seed: +seed, nCo: 20, fleet: 1, mech, pcThr: 1e-5, track: "radar", lookMin: 360, outageMin: 10, minEl: 25,
  screenKm: 5, slotEveryH: 6, slotsPer: 3, scarcity: "normal", solar: "moderate", luck: 0, epochMs: Date.UTC(2026, 11, 21, 0),
  refuse: refuse === "1", fineMult: +fineMult, selfDebris: selfDebris === "1", harm: 20e6 });
const checks = [];
W.onRefuseCheck = c => {
  const priv = Sim.refuseCost(W, c.y, c.ev.pc, false), privK = Sim.refuseCost(W, c.k, c.ev.pc, false);
  checks.push({ how: c.how, pc: c.ev.pc, net: c.net, cy: c.cy.total, ck: c.ck.total, pay: c.pay, priv, privK,
    // fine multiplier (x Pc x $20M) at which complying becomes no worse than refusing
    phiStar: Math.max(0, (c.net - priv) / (c.ev.pc * 20e6)) });
};
for (let i = 0; i < 86400 / 20; i++) Sim.step(W, 20);
const rev = W.cos.reduce((a, c) => a + c.rev, 0), sats = W.sats.filter(s => s.alive && !s.deb).length;
console.log(JSON.stringify({ seed: +seed, mech, fineMult: +fineMult, selfDebris: selfDebris === "1", refuse: refuse === "1",
  stats: W.stats, revPerSatDay: rev / sats, sats, checks }));
