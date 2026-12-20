// Pack world cities (GeoNames >= 1000 people, via the all-the-cities npm package) into src/cities.b64
// for the globe page. 5 bytes per city: lon u16, lat u16, log-population u8. Sorted by population.
// Usage: npm i --no-save all-the-cities && node tools/globe-cities.js [minPop=2000]
const fs = require("fs"), path = require("path");
const cities = require("all-the-cities");
const min = +(process.argv[2] || 2000);
const list = cities.filter(c => c.population >= min).sort((a, b) => b.population - a.population);
const buf = Buffer.alloc(list.length * 5);
list.forEach((c, i) => {
  const [lon, lat] = c.loc.coordinates;
  buf.writeUInt16LE(Math.round((lon + 180) / 360 * 65535), i * 5);
  buf.writeUInt16LE(Math.round((lat + 90) / 180 * 65535), i * 5 + 2);
  buf.writeUInt8(Math.round(Math.log10(c.population) / 8 * 255), i * 5 + 4); // pop = 10^(b/255*8)
});
const out = path.join(__dirname, "..", "src", "cities.b64");
fs.writeFileSync(out, buf.toString("base64"));
console.log(list.length, "cities >=", min, "->", out, buf.length, "bytes");
