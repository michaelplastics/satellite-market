// Second-cluster check: the main comparison on another Helios cluster. Usage: node compute/tools/check-cluster.js uranus [seeds]
// (build compute/data/<cluster>.json first with helios_extract.py; only venus.json is committed)
const C=require('../engine.js'),cl=process.argv[2]||'uranus',trace=require(`../data/${cl}.json`),N=+process.argv[3]||3;
const out={cluster:cl,seeds:N,rows:[]};
for(const scenario of ['normal','shortage'])for(const mech of ['quota','fcfs','priority','queue','market']){
 let c=0,d=0;for(let s=1;s<=N;s++){const r=C.run({trace,scenario,mech,seed:s});c+=r.costPerJob.total/N;d+=r.meanDelayMin/N}
 out.rows.push({scenario,mech,cost:c,delay:d});console.error(scenario,mech,c.toFixed(1),d.toFixed(1))}
console.log(JSON.stringify(out));
