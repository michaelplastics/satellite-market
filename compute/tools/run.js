// Quick run: node compute/tools/run.js [mech] [scenario] [seed]
const C=require('../engine.js'),trace=require('../data/venus.json');
const [mech='quota',scenario='normal',seed='1']=process.argv.slice(2);
const t=Date.now(),r=C.run({trace,mech,scenario,seed:+seed});
const {series,recs,opt,...rest}=r;console.log(JSON.stringify(rest,(k,v)=>typeof v==='number'?Math.round(v*100)/100:v,1));console.error((Date.now()-t)/1000+'s');
