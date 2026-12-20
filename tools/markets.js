// Builds src/markets.json: real service markets (countries and continental regions) with
// border outlines for the map and evenly spaced coverage sample points, each with its local UTC offset.
// Usage: node tools/markets.js path/to/world-atlas/countries-110m.json
const fs = require("fs"), path = require("path");
const topo = JSON.parse(fs.readFileSync(process.argv[2]));
const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
const arcs = topo.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
const arc = i => (i < 0 ? arcs[~i].slice().reverse() : arcs[i]);
const C = {};
for (const g of topo.objects.countries.geometries) {
  const polys = g.type === "Polygon" ? [g.arcs] : g.type === "MultiPolygon" ? g.arcs : [];
  C[g.properties.name] = polys.map(p => p.map(r => { let pts = []; for (const i of r) { const a = arc(i); pts = pts.concat(pts.length ? a.slice(1) : a); } return pts; }));
}
// Standard UTC offsets for single-zone countries; others use the nearest hour of solar time.
const TZ = { China: 8, India: 5.5, Japan: 9, "South Korea": 9, "North Korea": 9, Taiwan: 8, "United Kingdom": 0, Ireland: 0, Portugal: 0,
  France: 1, Germany: 1, Spain: 1, Italy: 1, Netherlands: 1, Belgium: 1, Switzerland: 1, Austria: 1, Poland: 1, Czechia: 1, Slovakia: 1, Hungary: 1,
  Denmark: 1, Sweden: 1, Norway: 1, Croatia: 1, Slovenia: 1, Serbia: 1, "Bosnia and Herz.": 1, Montenegro: 1, Macedonia: 1, Albania: 1, Kosovo: 1, Luxembourg: 1,
  Finland: 2, Estonia: 2, Latvia: 2, Lithuania: 2, Romania: 2, Bulgaria: 2, Greece: 2, Nigeria: 1, Kenya: 3, Uganda: 3, Tanzania: 3, Ethiopia: 3,
  "United Arab Emirates": 4, Oman: 4, "Saudi Arabia": 3, Qatar: 3, Kuwait: 3, Iraq: 3, Jordan: 3, Israel: 2, Palestine: 2, Yemen: 3,
  Malaysia: 8, Philippines: 8, Thailand: 7, Vietnam: 7, Cambodia: 7, Laos: 7, Myanmar: 6.5, Bangladesh: 6, "Sri Lanka": 5.5, Nepal: 5.75, Pakistan: 5,
  Ukraine: 2, Belarus: 3, Moldova: 2, Iceland: 0, Turkey: 3, Iran: 3.5, Syria: 3, Lebanon: 2, Afghanistan: 4.5, Bhutan: 6, "Papua New Guinea": 10,
  Kazakhstan: 5, Uzbekistan: 5, Turkmenistan: 5, Kyrgyzstan: 6, Tajikistan: 5,
  Mexico: -6, Guatemala: -6, Belize: -6, Honduras: -6, "El Salvador": -6, Nicaragua: -6, "Costa Rica": -6, Panama: -5, Cuba: -5, Jamaica: -5, Haiti: -5, "Dominican Rep.": -4, "Puerto Rico": -4, Bahamas: -5, "Trinidad and Tobago": -4,
  Brazil: -3, Argentina: -3, Chile: -3, Uruguay: -3, Paraguay: -3, Colombia: -5, Peru: -5, Ecuador: -5, Venezuela: -4, Bolivia: -4, "New Zealand": 12, Mongolia: 8 };
const EUROPE = ["France", "Germany", "Spain", "Italy", "United Kingdom", "Ireland", "Portugal", "Netherlands", "Belgium", "Switzerland", "Austria", "Poland", "Czechia", "Slovakia", "Hungary", "Romania", "Bulgaria", "Greece", "Denmark", "Sweden", "Norway", "Finland", "Estonia", "Latvia", "Lithuania", "Croatia", "Slovenia", "Serbia", "Bosnia and Herz.", "Montenegro", "Macedonia", "Albania", "Kosovo", "Luxembourg", "Ukraine", "Belarus", "Moldova", "Iceland"];
const NOT_AFRICA = new Set(["Saudi Arabia", "Yemen", "Oman", "Israel", "Jordan", "Palestine", "Syria", "Iraq", "United Arab Emirates", "Qatar", "Kuwait", "Spain", "Portugal", "Italy", "Greece", "Turkey", "Cyprus", "N. Cyprus", "Lebanon", "Iran", "France", "Fr. S. Antarctic Lands"]);
const inBox = (b, x, y) => !b || (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
const africa = Object.keys(C).filter(n => !NOT_AFRICA.has(n) && C[n].some(p => p[0].some(([x, y]) => inBox([-18, -35, 52, 37], x, y))) && !["Madagascar"].includes(n) || n === "Madagascar");
const M = [
  { key: "usa", name: "United States", countries: ["United States of America"], box: [-125, 24, -66, 50] },
  { key: "brazil", name: "Brazil", countries: ["Brazil"] },
  { key: "uk", name: "United Kingdom", countries: ["United Kingdom"] },
  { key: "france", name: "France", countries: ["France"], box: [-5, 41, 10, 52] },
  { key: "germany", name: "Germany", countries: ["Germany"] },
  { key: "nigeria", name: "Nigeria", countries: ["Nigeria"] },
  { key: "kenya", name: "Kenya", countries: ["Kenya"] },
  { key: "gulf", name: "Arabian Peninsula", countries: ["Saudi Arabia", "United Arab Emirates", "Oman", "Qatar", "Kuwait", "Yemen"] },
  { key: "india", name: "India", countries: ["India"] },
  { key: "china", name: "China", countries: ["China"] },
  { key: "sea", name: "Southeast Asia", countries: ["Indonesia", "Malaysia", "Thailand", "Vietnam", "Philippines", "Cambodia", "Laos", "Myanmar"] },
  { key: "korea", name: "South Korea", countries: ["South Korea"] },
  { key: "japan", name: "Japan", countries: ["Japan"] },
  { key: "australia", name: "Australia", countries: ["Australia"] },
  { key: "namerica", name: "North America", countries: ["United States of America", "Canada", "Mexico"], box: [-130, 14, -52, 60] },
  { key: "samerica", name: "South America", countries: ["Brazil", "Argentina", "Chile", "Uruguay", "Paraguay", "Colombia", "Peru", "Ecuador", "Venezuela", "Bolivia", "Guyana", "Suriname"] },
  { key: "europe", name: "Europe", countries: EUROPE, box: [-25, 35, 41, 71] },
  { key: "africa", name: "Africa", countries: africa },
  { key: "mideast", name: "Middle East", countries: ["Saudi Arabia", "United Arab Emirates", "Oman", "Qatar", "Kuwait", "Yemen", "Iraq", "Jordan", "Israel", "Palestine", "Turkey", "Iran", "Syria", "Lebanon"] },
  { key: "sasia", name: "South Asia", countries: ["India", "Pakistan", "Bangladesh", "Sri Lanka", "Nepal", "Afghanistan", "Bhutan"] },
  { key: "easia", name: "East Asia", countries: ["China", "Japan", "South Korea", "Taiwan", "Mongolia"] },
  { key: "oceania", name: "Australia, New Zealand and Papua New Guinea", countries: ["Australia", "New Zealand", "Papua New Guinea"] },
  { key: "russia", name: "Russia", countries: ["Russia"], box: [19, 41, 180, 78], tzf: x => Math.round(x / 15 + 0.8) },
  { key: "casia", name: "Central Asia", countries: ["Kazakhstan", "Uzbekistan", "Turkmenistan", "Kyrgyzstan", "Tajikistan"] },
  { key: "mexico", name: "Mexico", countries: ["Mexico"] },
  { key: "camerica", name: "Central America and Caribbean", countries: ["Mexico", "Guatemala", "Belize", "Honduras", "El Salvador", "Nicaragua", "Costa Rica", "Panama", "Cuba", "Jamaica", "Haiti", "Dominican Rep.", "Puerto Rico", "Bahamas", "Trinidad and Tobago"] },
];
function inRing(r, x, y) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }
function inPoly(p, x, y) { if (!inRing(p[0], x, y)) return false; for (let k = 1; k < p.length; k++) if (inRing(p[k], x, y)) return false; return true; }
const out = [];
for (const m of M) {
  const polys = [];
  for (const n of m.countries) { if (!C[n]) throw new Error("missing " + n); for (const p of C[n]) { const cx = p[0].reduce((a, q) => a + q[0], 0) / p[0].length, cy = p[0].reduce((a, q) => a + q[1], 0) / p[0].length; if (inBox(m.box, cx, cy)) polys.push({ n, p }); } }
  const target = m.countries.length > 3 ? 44 : 32;
  let pts = [];
  for (let s = 10; s >= 0.25; s *= 0.9) {
    pts = [];
    for (let y = -85 + s / 2; y < 85; y += s) {
      const sxl = s / Math.max(Math.cos((y * Math.PI) / 180), 0.2);
      for (let x = -180 + sxl / 2; x < 180; x += sxl) {
        if (!inBox(m.box, x, y)) continue;
        const hit = polys.find(q => inPoly(q.p, x, y));
        if (hit) pts.push([+y.toFixed(2), +x.toFixed(2), m.tzf ? m.tzf(x) : TZ[hit.n] ?? Math.round(x / 15)]);
      }
    }
    if (pts.length >= target) break;
  }
  const rings = polys.map(q => q.p[0].flatMap(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]));
  const lat = pts.reduce((a, p) => a + p[0], 0) / pts.length, maxLat = Math.max(...pts.map(p => Math.abs(p[0])));
  out.push({ key: m.key, name: m.name, region: m.countries.length > 3 || ["oceania", "russia"].includes(m.key), pts, rings, lat: +lat.toFixed(1), maxLat });
  console.log(m.key, pts.length, "points, max |lat|", maxLat);
}
fs.writeFileSync(path.join(__dirname, "..", "src", "markets.json"), JSON.stringify(out));
