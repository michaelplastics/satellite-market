// Runs many simulations across the CPU cores. runAll(list of option objects) -> results in the same order
// (without the time series). The trace is loaded once per worker: opt.cluster picks it (default venus).
const {Worker,isMainThread,parentPort}=require('worker_threads'),os=require('os');
if(isMainThread){
 module.exports=(opts,onDone)=>new Promise((res,rej)=>{
  const out=new Array(opts.length);let next=0,left=opts.length;if(!left)return res(out);
  const ws=Array.from({length:Math.min(os.cpus().length,opts.length)},()=>new Worker(__filename));
  const give=w=>{if(next<opts.length){w.postMessage({i:next,opt:opts[next]});next++}else w.terminate()};
  for(const w of ws){w.on('message',m=>{out[m.i]=m.r;if(onDone)onDone(m.i,m.r);left--;give(w);if(!left)res(out)});w.on('error',rej);give(w)}})}
else{
 const C=require('../engine.js'),traces={};
 parentPort.on('message',({i,opt})=>{const c=opt.cluster||'venus',trace=traces[c]||(traces[c]=require(`../data/${c}.json`));
  const r=C.run(Object.assign({},opt,{trace}));delete r.series;parentPort.postMessage({i,r})})}
