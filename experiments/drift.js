// Does a trajectory's conjunction exposure (what right of way protects) drift with the orbit,
// the way its 9-to-5 coverage value does? Probes = licence-like orbits drawn like the registry's.
// For each probe and each epoch (days 0..180), count close approaches (<10 km) with the population
// over 12 hours, and compute its best company's working-hours coverage.
// node experiments/drift.js seed
const Sim = require("../src/engine.js");
Sim.setMarkets(require("../src/markets.json"));
const seed = +(process.argv[2] || 1), RE = 6378.137, D2R = Math.PI / 180, MU = 398600.4418, J2 = 1.08262668e-3;
const W = Sim.create({ seed, nCo: 20, fleet: 1, mech: "vickrey", pcThr: 1e-5, track: "radar", lookMin: 360, outageMin: 10, minEl: 25,
  screenKm: 5, slotEveryH: 6, slotsPer: 3, scarcity: "normal", solar: "moderate", luck: 0, epochMs: Date.UTC(2026, 11, 21, 0) });
let r = seed * 9301 + 49297; const R = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
const rates = s => { const n = Math.sqrt(MU / s.a ** 3), k = 1.5 * J2 * (RE / s.a) ** 2 * n, c = Math.cos(s.i); s.dO = -k * c; s.dw = k / 2 * (5 * c * c - 1); s.dM = n + k / 2 * (3 * c * c - 1); };
const sso = a => Math.acos(-(2 * Math.PI / (365.2422 * 86400)) / (1.5 * J2 * (RE / a) ** 2 * Math.sqrt(MU / a ** 3)));
// probes at the population's own shells so exposure is non-trivial
const shells = [...new Set(W.sats.map(s => Math.round(s.a - RE)))];
const probes = [];
for (let k = 0; k < 48; k++) { const isSso = k % 2 === 0, alt = shells[Math.floor(R() * shells.length)] + (R() - .5) * 6, a = RE + alt;
  const p = { a, e: 5e-4, i: isSso ? sso(a) : (30 + R() * 60) * D2R, O0: R() * 2 * Math.PI, w0: 0, M0: R() * 2 * Math.PI, t0: 0, sso: isSso, alt }; rates(p); probes.push(p); }
const pop = W.sats.filter(s => s.alive);
const EPOCHS = [0, 30, 60, 90, 120, 150, 180], H = 12 * 3600, dt = 20, LIM = +(process.env.LIM || 10);
const P = new Float64Array(6), Q = new Float64Array(pop.length * 6);
const res = probes.map(() => ({ exp: [], cov: [] }));
for (const d of EPOCHS) {
  const t0 = d * 86400, cnt = probes.map(() => 0);
  for (let t = t0; t < t0 + H; t += dt) {
    for (let j = 0; j < pop.length; j++) Sim.pv(pop[j], t, Q, j * 6);
    for (let k = 0; k < probes.length; k++) { Sim.pv(probes[k], t, P, 0);
      for (let j = 0; j < pop.length; j++) { const o = j * 6, rx = P[0] - Q[o], ry = P[1] - Q[o + 1], rz = P[2] - Q[o + 2];
        if (Math.abs(rx) > 350 || Math.abs(ry) > 350 || Math.abs(rz) > 350) continue;
        const vx = P[3] - Q[o + 3], vy = P[4] - Q[o + 4], vz = P[5] - Q[o + 5], v2 = vx * vx + vy * vy + vz * vz, u = -(rx * vx + ry * vy + rz * vz) / v2;
        if (u < 0 || u >= dt) continue; if (Math.hypot(rx + vx * u, ry + vy * u, rz + vz * u) < LIM) cnt[k]++; } } }
  // working-hours coverage of each company's market by the probe alone, over the same 12 h... use a full day for coverage
  for (let k = 0; k < probes.length; k++) {
    const best = W.cos.map(co => { let bh = 0, hit = 0; for (let t = t0; t < t0 + 86400; t += 240) { Sim.pv(probes[k], t, P, 0);
      const rr = Math.hypot(P[0], P[1], P[2]), la = Math.asin(P[2] / rr), lo = Math.atan2(P[1], P[0]) - Sim.gmst(Sim.msAt(W, t)), el = 25 * D2R, cl = Math.cos(Math.acos(RE / rr * Math.cos(el)) - el), c = Math.cos(la);
      for (const p of co.pts) { if (!Sim.bhTz(W, p[3], t)) continue; bh++; if (c * Math.cos(lo) * p[0] + c * Math.sin(lo) * p[1] + Math.sin(la) * p[2] > cl) hit++; } } return bh ? hit / bh : 0; });
    res[k].exp.push(cnt[k]); res[k].cov.push(best);
  }
  process.stderr.write(`seed ${seed} day ${d} done\n`);
}
console.log(JSON.stringify({ seed, epochs: EPOCHS, probes: probes.map((p, k) => ({ sso: p.sso, alt: p.alt, inc: p.i / D2R, exp: res[k].exp, cov: res[k].cov })) }));
