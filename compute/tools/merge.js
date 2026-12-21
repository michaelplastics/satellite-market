// Merge partial experiment outputs: node compute/tools/merge.js a.json b.json ... > compute/results.json
const fs=require('fs');const parts=process.argv.slice(2).map(f=>JSON.parse(fs.readFileSync(f,'utf8')));
const out=Object.assign({},parts[0]);for(const p of parts.slice(1))for(const [k,v] of Object.entries(p))if(Array.isArray(v)&&v.length)out[k]=v;
console.log(JSON.stringify(out));
