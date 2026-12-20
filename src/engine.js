// ===== Orbital engine + market (no DOM; runs in the page, in a Web Worker, or in Node) =====
const Sim=(()=>{
const MU=398600.4418,RE=6378.137,J2=1.08262668e-3,G0=9.80665,D2R=Math.PI/180,TAU=2*Math.PI,DAY=86400,YEAR=365.25*DAY;
const SUN_RATE=TAU/(365.2422*DAY); // rad/s: RAAN drift that makes an orbit sun-synchronous
const HBR=0.02; // km, combined hard-body radius
const rng=seed=>{let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};
const jd=ms=>ms/86400000+2440587.5;
const gmst=ms=>{const d=jd(ms)-2451545;return((280.46061837+360.98564736629*d)%360+360)%360*D2R};
function sun(ms){const n=jd(ms)-2451545,L=(280.46+0.9856474*n)*D2R,g=(357.528+0.9856003*n)*D2R,
 lam=L+(1.915*Math.sin(g)+0.02*Math.sin(2*g))*D2R,eps=(23.439-4e-7*n)*D2R;
 const ra=Math.atan2(Math.cos(eps)*Math.sin(lam),Math.cos(lam)),dec=Math.asin(Math.sin(eps)*Math.sin(lam));
 return{ra,dec,u:[Math.cos(dec)*Math.cos(ra),Math.cos(dec)*Math.sin(ra),Math.sin(dec)]}}
// Exponential atmosphere (Vallado, Table 8-4, moderate solar activity): base km, density kg/m3, scale height km
const ATM=[[150,2.07e-9,22.523],[180,5.464e-10,29.74],[200,2.789e-10,37.105],[250,7.248e-11,45.546],[300,2.418e-11,53.628],[350,9.518e-12,53.298],[400,3.725e-12,58.515],[450,1.585e-12,60.828],[500,6.967e-13,63.822],[600,1.454e-13,71.835],[700,3.614e-14,88.667],[800,1.17e-14,124.64],[900,5.245e-15,181.05],[1000,3.019e-15,268],[1100,1.585e-15,269]];
const SOLAR={low:0.35,moderate:1,high:2.8}; // density multiplier vs. moderate activity (approximate at 400-600 km)
function rho(h,f){let b=ATM[0];for(const r of ATM)if(h>=r[0])b=r;return f*b[1]*Math.exp(-(h-b[0])/b[2])}
function rates(s){const a=s.a,e=s.e,n=Math.sqrt(MU/a**3),p=a*(1-e*e),k=1.5*J2*(RE/p)**2*n,c=Math.cos(s.i);
 s.dO=-k*c;s.dw=k/2*(5*c*c-1);s.dM=n+k/2*Math.sqrt(1-e*e)*(3*c*c-1)}
const ssoInc=a=>Math.acos(-SUN_RATE/(1.5*J2*(RE/a)**2*Math.sqrt(MU/a**3)));
function reepoch(s,t){const d=t-s.t0;s.O0+=s.dO*d;s.w0+=s.dw*d;s.M0=((s.M0+s.dM*d)%TAU+TAU)%TAU;s.t0=t}
// Secular-J2 Keplerian state (ECI, km and km/s) written into out[o..o+5]
function pv(s,t,out,o){const d=t-s.t0,O=s.O0+s.dO*d,w=s.w0+s.dw*d,M=(s.M0+s.dM*d)%TAU,e=s.e,a=s.a;
 let E=M;for(let k=0;k<(e>0.01?6:3);k++)E-=(E-e*Math.sin(E)-M)/(1-e*Math.cos(E));
 const cE=Math.cos(E),sE=Math.sin(E),sq=Math.sqrt(1-e*e),r=a*(1-e*cE),xp=a*(cE-e),yp=a*sq*sE,f=Math.sqrt(MU*a)/r,vx=-f*sE,vy=f*sq*cE;
 const cO=Math.cos(O),sO=Math.sin(O),cw=Math.cos(w),sw=Math.sin(w),ci=Math.cos(s.i),si=Math.sin(s.i);
 const P1=cO*cw-sO*sw*ci,P2=sO*cw+cO*sw*ci,P3=sw*si,Q1=-cO*sw-sO*cw*ci,Q2=-sO*sw+cO*cw*ci,Q3=cw*si;
 out[o]=P1*xp+Q1*yp;out[o+1]=P2*xp+Q2*yp;out[o+2]=P3*xp+Q3*yp;out[o+3]=P1*vx+Q1*vy;out[o+4]=P2*vx+Q2*vy;out[o+5]=P3*vx+Q3*vy}
// State vector -> elements (epoch t). Inverse of pv, so burns and breakups are exact two-body impulses.
function setRV(s,x,t){const[rx,ry,rz,vx,vy,vz]=x,r=Math.hypot(rx,ry,rz),v2=vx*vx+vy*vy+vz*vz,rv=rx*vx+ry*vy+rz*vz;
 const hx=ry*vz-rz*vy,hy=rz*vx-rx*vz,hz=rx*vy-ry*vx,h=Math.hypot(hx,hy,hz);
 const ex=((v2-MU/r)*rx-rv*vx)/MU,ey=((v2-MU/r)*ry-rv*vy)/MU,ez=((v2-MU/r)*rz-rv*vz)/MU;let e=Math.hypot(ex,ey,ez);
 const a=1/(2/r-v2/MU),i=Math.acos(Math.max(-1,Math.min(1,hz/h))),O=Math.atan2(hx,-hy),si=Math.sin(i)||1e-9,cO=Math.cos(O),sO=Math.sin(O);
 const u=Math.atan2(rz/si,rx*cO+ry*sO);let w=e>1e-9?Math.atan2(ez/si,ex*cO+ey*sO):0;if(e<1e-9)e=0;
 const nu=u-w,E=2*Math.atan(Math.sqrt((1-e)/(1+e))*Math.tan(nu/2)),M=E-e*Math.sin(E);
 Object.assign(s,{a,e,i,O0:O,w0:w,M0:(M%TAU+TAU)%TAU,t0:t});rates(s)}
const unit=(lat,lon)=>[Math.cos(lat)*Math.cos(lon),Math.cos(lat)*Math.sin(lon),Math.sin(lat)];
function dest(lat,lon,brg,ang){const la=Math.asin(Math.sin(lat)*Math.cos(ang)+Math.cos(lat)*Math.sin(ang)*Math.cos(brg));
 return[la,lon+Math.atan2(Math.sin(brg)*Math.sin(ang)*Math.cos(lat),Math.cos(ang)-Math.sin(lat)*Math.sin(la))]}
// Space-industry hubs: name, lat, lon, standard UTC offset (h)
// Space-industry hubs: name, lat, lon, standard UTC offset (h), home market, regional market
const HUBS=[["Los Angeles",34.05,-118.24,-8,"usa","namerica"],["Seattle",47.61,-122.33,-8,"usa","namerica"],["Denver",39.74,-104.99,-7,"usa","namerica"],["Washington",38.9,-77.04,-5,"usa","namerica"],["São Paulo",-23.55,-46.63,-3,"brazil","samerica"],["London",51.51,-0.13,0,"uk","europe"],["Toulouse",43.6,1.44,1,"france","europe"],["Munich",48.14,11.58,1,"germany","europe"],["Lagos",6.52,3.38,1,"nigeria","africa"],["Nairobi",-1.29,36.82,3,"kenya","africa"],["Dubai",25.2,55.27,4,"gulf","mideast"],["Bengaluru",12.97,77.59,5.5,"india","sasia"],["Beijing",39.9,116.4,8,"china","easia"],["Shanghai",31.23,121.47,8,"china","easia"],["Singapore",1.35,103.82,8,"sea","sea"],["Seoul",37.57,126.98,9,"korea","easia"],["Tokyo",35.68,139.69,9,"japan","easia"],["Sydney",-33.87,151.21,10,"australia","oceania"],["Moscow",55.76,37.62,3,"russia","russia"],["Almaty",43.24,76.89,5,"casia","casia"],["Mexico City",19.43,-99.13,-6,"mexico","camerica"]];
const REGIONS=[...new Set(HUBS.map(h=>h[5]))];
let MARKETS=[];const setMarkets=m=>{MARKETS=m};
const SYL=["ka","vel","tor","mir","sa","den","lo","ri","zan","bel","or","nis","tal","vex","pra","qu","ny","ash","em","dra","sol","ky","ren","ith"],SUF=["Orbital","Space","Systems","Sat","Aerospace","Networks","Link","Geo"];
const SHELLS=[340,525,540,550,560,570,600,1110,1130,1150,1200,1325];
const MECH={vickrey:"Second-price right-of-way",split:"Split-the-difference",fcfs:"First-come rule (no market)",both:"Both maneuver (no coordination)",none:"Nobody maneuvers"};
const MARGIN={tight:3,normal:12,generous:40}; // m/s of collision-avoidance allowance in each satellite's lifetime budget
// 1-sigma position uncertainty (km) radial / in-track / cross-track at epoch, and growth per day of prediction
const TRACK={gps:{b:[0.03,0.08,0.04],g:[0.02,0.4,0.05]},radar:{b:[0.12,0.4,0.15],g:[0.08,2.0,0.2]}};
// Bus classes: Hall-effect smallsat vs chemical cubesat/smallsat
const BUS={elec:{m:[260,320],isp:1500,F:0.04,Pthr:650,Psol:1800,Pbus:900,batt:2000,life:5},chem:{m:[120,220],isp:220,F:1,Pthr:20,Psol:320,Pbus:160,batt:320,life:4}};

const deorbitDv=a=>{const rp=RE+250;if(a<=rp)return 0;const v=Math.sqrt(MU/a),va=Math.sqrt(MU*(2/a-2/(a+rp)));return(v-va)*1000};
const dvLeft=s=>s.deb?0:s.isp*G0*Math.log((s.dry+s.prop)/s.dry);
const usable=s=>dvLeft(s)-deorbitDv(s.a); // above the end-of-life disposal reserve
function skRate(W,s){const h=s.a-RE;if(h>800)return 0;const v=Math.sqrt(MU/s.a)*1000,da=s.B*rho(h,W.solar)*Math.sqrt(MU*1e9*s.a*1e3)*DAY;return v/(2*s.a*1e3)*da} // m/s per day of reboost
const mass=s=>s.dry+(s.prop||0);
const accel=s=>s.F/mass(s); // m/s2

function makeSat(W,co,R,el,age){
 const b=co.elec?BUS.elec:BUS.chem,U=(x,y)=>x+(y-x)*R(),m=U(b.m[0],b.m[1]),life=b.life*YEAR*U(.9,1.3);
 const s=Object.assign({id:W.sats.length,co:co.id,dry:m,prop:0,isp:b.isp,F:b.F,Pthr:b.Pthr,Psol:b.Psol*U(.9,1.1),Pbus:b.Pbus*U(.9,1.1),batt:b.batt,soc:U(.7,1),
  B:2.2*U(2,6)/m,life,age0:age,launched:-age,lic:false,out:0,alive:true,burn:null,deb:false,nomA:el.a,lit:true},el);
 rates(s);age=Math.min(age,0.97*life);s.age0=age;s.launched=-age;
 // Propellant sized for the design life at moderate solar activity: reboosts + avoidance allowance + disposal
 const sk=skRate({solar:1},s)*life/DAY,need=sk+W.cfg.margin+deorbitDv(s.a),mp=m*(Math.exp(need/(s.isp*G0))-1);
 // Fuel already spent by this age: reboosts (the real solar cycle ran 0.7-1.6x the design case) plus avoidance burns
 const f=age/life,spent=sk*f*U(0.7,1.6)+W.cfg.margin*f*U(0,2),left=Math.max(deorbitDv(s.a)+U(0.4,3),need-spent);
 s.dry=m;s.prop=Math.min(mp,m*(Math.exp(left/(s.isp*G0))-1));return s}

function create(c){
 const MK={};for(const m of(c.markets||MARKETS))MK[m.key]=m;
 const R=rng(c.seed),U=(a,b)=>a+(b-a)*R(),N=()=>{let u=0;while(!u)u=R();return Math.sqrt(-2*Math.log(u))*Math.cos(TAU*R())},pick=a=>a[Math.floor(R()*a.length)];
 c.margin=MARGIN[c.scarcity]??12;
 const W={cfg:c,R,t:0,ms0:c.epochMs,solar:SOLAR[c.solar]??1,cos:[],sats:[],events:[],feed:[],pending:[],
  stats:{screened:0,alerts:0,maneuvers:0,dv:0,dvSK:0,fuelKg:0,transfers:0,risk:0,collisions:0,slotRev:0,slots:0,reentries:0,retired:0,stuck:0,debris:0,debrisAlerts:0,lost:0},
  nextSlot:c.slotEveryH*3600,lastCov:0,lastSlow:0};
 const hubW=HUBS.map(()=>R()**2+0.05),hw=hubW.reduce((a,b)=>a+b,0),used=new Set(),order=REGIONS.map((x,i)=>i).sort(()=>R()-.5);
 for(let k=0;k<c.nCo;k++){
  // The first companies anchor each world region so no continent is left unserved; the rest cluster by hub weight.
  let h;const anchor=k<REGIONS.length?REGIONS[order[k]]:null;
  if(anchor){const hs=HUBS.map((x,i)=>i).filter(i=>HUBS[i][5]===anchor);h=hs[Math.floor(R()*hs.length)]}
  else{let u=R()*hw;h=0;while(u>hubW[h])u-=hubW[h++]}const hub=HUBS[h];
  const lat=(hub[1]+N()*2.5)*D2R,lon=(hub[2]+N()*3)*D2R;
  let name;do{name=pick(SYL)+pick(SYL)+(R()<.4?pick(SYL):"");name=name[0].toUpperCase()+name.slice(1)+" "+pick(SUF)}while(used.has(name));used.add(name);
  let n=Math.max(8,Math.min(Math.round(c.fleet*30*R()**-0.8),Math.round(c.fleet*1000)));if(anchor)n=Math.max(n,Math.round(c.fleet*U(90,160)));
  const satVal=Math.exp(Math.log(n>40?1.2e6:3e6)+N()*0.45);
  const mk=MK[anchor||n>=150||(n>=50&&R()<.35)?hub[5]:hub[4]];
  const pts=mk.pts.map(([la,lo,tz])=>[...unit(la*D2R,lo*D2R),tz]);
  const co={id:k,name,hub:hub[0],lat,lon,tz:hub[3],hue:(k*137.508)%360,n0:n,satVal,market:mk.key,mname:mk.name,mlat:mk.lat,mmax:mk.maxLat,pts,ops:Math.exp(Math.log(4000)+N()*0.5),
   rate:2500*n**0.75*Math.exp(N()*0.35),cash:n*satVal*0.25*Math.exp(N()*0.5)+6e6,dv:0,dvSK:0,fuelKg:0,paid:0,recv:0,won:0,yielded:0,stuck:0,retired:0,lost:0,rev:0,cov:0,bhCov:0,bhT:0,slotsWon:0,elec:n>40||R()<.3};
  co.cash0=co.cash;W.cos.push(co)}
 const sunRA=sun(c.epochMs).ra;
 for(const co of W.cos){
  const n=co.n0,plan=[];
  if(n<16){ // sun-synchronous, node local time chosen so passes land inside the working day
   const alt=pick([500,525,550,575,600])+U(-2,2),a=RE+alt,p=Math.min(3,Math.ceil(n/4));
   for(let j=0;j<p;j++){const ltan=10.5+(p>1?j*3/(p-1):1.5)+U(-.4,.4)-(co.tz-co.lon/D2R/15);plan.push({a,i:ssoInc(a),O:sunRA+(ltan-12)*15*D2R+(R()<.5?Math.PI:0),k:Math.ceil(n/p)})}
  }else{
   const shells=n>200||(n>100&&R()<.5)?2:1;
   for(let s=0;s<shells;s++){const alt=pick(SHELLS)+U(-3,3),inc=s===0?Math.min(75,Math.max(co.mmax+U(0,8),35)):Math.min(70,Math.max(Math.abs(co.mlat)+U(5,15),30)),m=Math.round(n/shells),P=Math.max(2,Math.round(Math.sqrt(m)*U(.6,1.1))),off=R()*TAU;
    for(let j=0;j<P;j++)plan.push({a:RE+alt,i:inc*D2R,O:off+j*TAU/P,k:Math.round(m/P),walker:true,F:Math.floor(R()*P),P,m,j})}
  }
  let made=0;const life=(co.elec?BUS.elec:BUS.chem).life*YEAR;
  for(const pl of plan){const ph=R()*TAU,age=R()*life*0.95;for(let q=0;q<pl.k&&made<n;q++,made++){
   const w0=R()*TAU,el={a:pl.a,e:U(1e-4,1.2e-3),i:pl.i,O0:pl.O,w0,M0:((ph+q*TAU/pl.k+(pl.walker?pl.j*pl.F*TAU/pl.m:0)-w0)%TAU+TAU)%TAU,t0:0};
   W.sats.push(makeSat(W,co,R,el,Math.min(life*0.97,Math.max(0,age+U(-.1,.1)*life))))}}
 }
 alloc(W);
 log(W,"info",`${W.cos.length} companies, ${W.sats.length} satellites generated across ${new Set(W.cos.map(c=>c.hub)).size} hubs.`);
 positions(W,0);coverage(W,0);return W;
}
function alloc(W){const n=W.sats.length;for(const k of["P","F"]){const a=new Float64Array(n*6);if(W[k])a.set(W[k].subarray(0,Math.min(W[k].length,n*6)));W[k]=a}
 for(const k of["lat","lon","cosL"]){const a=new Float32Array(n);if(W[k])a.set(W[k].subarray(0,Math.min(W[k].length,n)));W[k]=a}}
const msAt=(W,t)=>W.ms0+t*1000;
const age=(W,s)=>s.age0+W.t;

// ---------- burns ----------
const X6=new Float64Array(6);
function impulse(W,s,dv,t){ // tangential impulse dv (m/s) at time t, exact two-body
 pv(s,t,X6,0);const v=Math.hypot(X6[3],X6[4],X6[5]),k=(dv/1000)/v;X6[3]+=X6[3]*k;X6[4]+=X6[4]*k;X6[5]+=X6[5]*k;setRV(s,X6,t)}
function spend(W,s,dv,kind){const m=mass(s),mp=Math.min(s.prop,m*(1-Math.exp(-Math.abs(dv)/(s.isp*G0))));s.prop-=mp;
 const co=W.cos[s.co];co.fuelKg+=mp;W.stats.fuelKg+=mp;if(kind==="sk"){co.dvSK+=Math.abs(dv);W.stats.dvSK+=Math.abs(dv)}else{co.dv+=Math.abs(dv);W.stats.dv+=Math.abs(dv)}}
const burnTime=(s,dv)=>Math.abs(dv)/accel(s)/(s.F<0.5?0.75:1); // electric thrusters only fire ~75% of the time (power, eclipse)
function canThrust(s){return s.F>=0.5||(s.soc>0.4&&(s.lit||s.soc>0.6))}
function runBurns(W,dt){for(const s of W.sats){if(!s.alive||!s.burn)continue;s.thrust=false;if(!canThrust(s))continue;
 const b=s.burn,dv=Math.min(b.rem,accel(s)*dt);if(dv<=0||s.prop<=0){s.burn=null;continue}
 impulse(W,s,b.sign*dv,W.t);spend(W,s,dv,b.kind);b.rem-=dv;s.thrust=true;
 if(b.rem<=1e-6){s.burn=null;s.out=Math.max(s.out,W.t+300)}}} // 5 min to slew back to payload attitude

// ---------- state each step ----------
function positions(W,dt){const g=gmst(msAt(W,W.t)),P=W.P,su=sun(msAt(W,W.t)).u,el=W.cfg.minEl*D2R;
 for(const s of W.sats){if(!s.alive)continue;const o=s.id*6;pv(s,W.t,P,o);const x=P[o],y=P[o+1],z=P[o+2],r=Math.hypot(x,y,z);
  W.lat[s.id]=Math.asin(z/r);let L=Math.atan2(y,x)-g;L=(L+3*Math.PI)%TAU-Math.PI;W.lon[s.id]=L;
  W.cosL[s.id]=Math.cos(Math.acos(RE/r*Math.cos(el))-el);
  if(s.deb)continue;
  const d=x*su[0]+y*su[1]+z*su[2];s.lit=d>0||(r*r-d*d)>RE*RE; // cylindrical Earth shadow
  if(dt>0){const P_=(s.lit?s.Psol:0)-s.Pbus-(s.thrust?s.Pthr:0);s.soc=Math.max(0,Math.min(1,s.soc+P_*dt/3600/s.batt))}}}
const localHour=(W,co,t)=>((msAt(W,t)/3600000+co.tz)%24+24)%24;
const isBH=(W,co,t)=>{const h=localHour(W,co,t);return h>=9&&h<17};
const bhTz=(W,tz,t)=>{const h=((msAt(W,t)/3600000+tz)%24+24)%24;return h>=9&&h<17};
function covers(W,s,p){const id=s.id,la=W.lat[id],lo=W.lon[id],c=Math.cos(la);return c*Math.cos(lo)*p[0]+c*Math.sin(lo)*p[1]+Math.sin(la)*p[2]>W.cosL[id]}
const serving=(W,s)=>s.alive&&!s.deb&&s.out<=W.t&&!(s.burn&&s.F<0.5)&&s.soc>0.08;
function coverage(W,dt){
 const byCo=W.cos.map(()=>[]);for(const s of W.sats)if(serving(W,s))byCo[s.co].push(s);
 for(const co of W.cos){let hit=0;for(const p of co.pts){for(const s of byCo[co.id])if(covers(W,s,p)){hit++;break}}
  co.cov=hit/co.pts.length;co.nAlive=byCo[co.id].length;}
 for(const co of W.cos){const N=co.pts.length;let hit=0,bhN=0,bhHit=0;co.ptCov=co.ptCov||[];co.ptBH=co.ptBH||[];
  for(let k=0;k<N;k++){const p=co.pts[k];let c=false;for(const s of byCo[co.id])if(covers(W,s,p)){c=true;break}const b=bhTz(W,p[3],W.t);co.ptCov[k]=c;co.ptBH[k]=b;if(c)hit++;if(b){bhN++;if(c)bhHit++}}
  co.cov=hit/N;co.bh=bhN>0;co.bhShare=bhN/N;co.covBHnow=bhN?bhHit/bhN:null;
  if(dt>0){const r=co.rate*(bhHit+0.1*(hit-bhHit))/N*dt/3600;co.cash+=r;co.rev+=r;co.bhCov+=bhHit*dt;co.bhT+=bhN*dt}}}
// revenue-weighted share of the market served only by this satellite right now (9-5 points count fully, others 10%)
function marginal(W,s){const co=W.cos[s.co];let only=0;for(const p of co.pts){if(!covers(W,s,p))continue;let other=false;
 for(const q of W.sats)if(q!==s&&q.co===s.co&&serving(W,q)&&covers(W,q,p)){other=true;break}if(!other)only+=bhTz(W,p[3],W.t)?1:0.1}return only/co.pts.length}

// ---------- conjunction assessment ----------
const T12=new Float64Array(12);
function closest(a,b,tc){pv(a,tc-30,T12,0);pv(b,tc-30,T12,6);const rx=T12[0]-T12[6],ry=T12[1]-T12[7],rz=T12[2]-T12[8],vx=T12[3]-T12[9],vy=T12[4]-T12[10],vz=T12[5]-T12[11];
 let u=-(rx*vx+ry*vy+rz*vz)/(vx*vx+vy*vy+vz*vz);u=Math.max(0,Math.min(60,u));
 return{d:Math.hypot(rx+vx*u,ry+vy*u,rz+vz*u),m:[rx+vx*u,ry+vy*u,rz+vz*u],v:[vx,vy,vz],X:T12.slice()}}
// 1-sigma position uncertainty in radial / in-track / cross-track (km), growing with prediction time
function sig(W,s){const L=W.cfg.lookMin/1440,T=TRACK[s.deb?"radar":W.cfg.track]||TRACK.radar,k=s.deb?2:1;return T.b.map((b,i)=>k*(b+T.g[i]*L))}
function cov3(C,X,o,sg){const r=[X[o],X[o+1],X[o+2]],v=[X[o+3],X[o+4],X[o+5]],rn=Math.hypot(...r),R_=r.map(x=>x/rn);
 const c=[R_[1]*v[2]-R_[2]*v[1],R_[2]*v[0]-R_[0]*v[2],R_[0]*v[1]-R_[1]*v[0]],cn=Math.hypot(...c),C_=c.map(x=>x/cn),I=[C_[1]*R_[2]-C_[2]*R_[1],C_[2]*R_[0]-C_[0]*R_[2],C_[0]*R_[1]-C_[1]*R_[0]];
 for(const[u,s2]of[[R_,sg[0]**2],[I,sg[1]**2],[C_,sg[2]**2]])for(let i=0;i<3;i++)for(let j=0;j<3;j++)C[i*3+j]+=s2*u[i]*u[j]}
// Probability of collision: 2D Gaussian in the encounter plane (short-encounter, small-HBR form of Foster's method)
function pcOf(W,a,b,cl){const C=new Float64Array(9);cov3(C,cl.X,0,sig(W,a));cov3(C,cl.X,6,sig(W,b));
 const vn=Math.hypot(...cl.v),z=cl.v.map(x=>x/vn);let x=cl.d>1e-6?cl.m.map(q=>q/cl.d):null;
 if(!x){const t=Math.abs(z[0])<.9?[1,0,0]:[0,1,0];x=[t[1]*z[2]-t[2]*z[1],t[2]*z[0]-t[0]*z[2],t[0]*z[1]-t[1]*z[0]];const n=Math.hypot(...x);x=x.map(q=>q/n)}
 const y=[z[1]*x[2]-z[2]*x[1],z[2]*x[0]-z[0]*x[2],z[0]*x[1]-z[1]*x[0]];
 const q=(u,w)=>{let s=0;for(let i=0;i<3;i++)for(let j=0;j<3;j++)s+=u[i]*C[i*3+j]*w[j];return s};
 const cxx=q(x,x),cyy=q(y,y),cxy=q(x,y),det=cxx*cyy-cxy*cxy;
 return Math.min(1,HBR*HBR/(2*Math.sqrt(det))*Math.exp(-0.5*cl.d*cl.d*cyy/det))}
// Smallest finite tangential burn, started now, that drives Pc below threshold/10. Burns are simulated
// as an impulse at the burn's midpoint; it must finish a minute before closest approach.
function planDV(W,s,o,tc){const goal=W.cfg.pcThr/10,save={a:s.a,e:s.e,i:s.i,O0:s.O0,w0:s.w0,M0:s.M0,t0:s.t0};let best=null;
 for(const dv of[0.02,0.04,0.08,0.15,0.3,0.6,1.2,2.4,4]){const tb=burnTime(s,dv);if(W.t+tb>tc-60)break;
  for(const sg of[1,-1]){impulse(W,s,sg*dv,W.t+tb/2);const cl=closest(s,o,tc),p=pcOf(W,s,o,cl);Object.assign(s,save);rates(s);
   if(p<goal){best={dv:sg*dv,tb,miss:cl.d};break}}if(best)break}
 return best||{fail:true,dv:0,tb:0}}
function moveCost(W,s,pl){ // what this operator honestly loses by moving: fuel, shortened life, lost service, ops fee
 if(pl.fail||s.deb)return{total:Infinity,why:"cannot finish a burn in time"};
 const co=W.cos[s.co],dv=Math.abs(pl.dv),Fa=usable(s);if(Fa<dv)return{total:Infinity,why:"no fuel above its disposal reserve"};
 const Lr=Math.max(s.life-age(W,s),DAY)/DAY,rsk=skRate(W,s),surplus=Fa-rsk*Lr;
 const daily=co.rate*(8+1.6)*Math.max(co.bhT?co.bhCov/co.bhT:co.cov,.05)/Math.max(co.nAlive||1,1);
 const fuel=co.satVal*(Lr*DAY/s.life)*dv/Fa,life=surplus<dv?Math.min(Lr,(dv-Math.max(surplus,0))/Math.max(rsk,1e-3))*daily:0;
 const outage=co.rate*marginal(W,s)*(pl.tb+300)/3600;
 return{fuel,life,outage,ops:co.ops,total:fuel+life+outage+co.ops,scarce:life>0}}
function log(W,type,text,extra){W.feed.unshift(Object.assign({t:W.t,type,text},extra||{}));if(W.feed.length>200)W.feed.length=200}
const fm=x=>!isFinite(x)?"∞":x>=1e6?"$"+(x/1e6).toFixed(2)+"M":x>=1e4?"$"+Math.round(x/1e3)+"k":x>=1e3?"$"+(x/1e3).toFixed(1)+"k":"$"+Math.round(x);
const f2=x=>Math.abs(x).toFixed(2);
function move(W,s,pl){s.burn={rem:Math.abs(pl.dv),sign:Math.sign(pl.dv),kind:"ca"};s.out=Math.max(s.out,W.t+(s.F<0.5?0:300));W.stats.maneuvers++}
function resolve(W,ev){const a=W.sats[ev.a],b=W.sats[ev.b],mech=W.cfg.mech,tc=ev.tc;
 if(mech==="none"){ev.how="none";return}
 if(a.deb||b.deb){const s=a.deb?b:a,o=a.deb?a:b,co=W.cos[s.co];if(s.burn){ev.how="busy";return}const pl=planDV(W,s,o,tc),c=moveCost(W,s,pl);W.stats.debrisAlerts++;
  if(isFinite(c.total)){move(W,s,pl);co.yielded++;ev.how="debris";ev.yielder=s.id;log(W,"debris",`${co.name} dodged a debris fragment (${f2(pl.dv)} m/s${s.F<0.5?`, ${Math.round(pl.tb/60)} min of thrusting`:""}).`,{cos:[co.id]})}
  else{ev.how="stuck";co.stuck++;W.stats.stuck++;log(W,"stuck",`${co.name} could not dodge a debris fragment: ${c.why}. Pc ${ev.pc.toExponential(1)}.`,{cos:[co.id]})}return}
 if(a.burn||b.burn){ev.how="busy";return}
 const A=W.cos[a.co],B=W.cos[b.co],pa=planDV(W,a,b,tc),pb=planDV(W,b,a,tc);
 if(mech==="both"){let n=0;for(const[s,p]of[[a,pa],[b,pb]])if(!p.fail&&usable(s)>=Math.abs(p.dv)){move(W,s,p);n++}ev.how="both";
  log(W,"both",`${A.name} and ${B.name} both burned without coordinating (${f2(pa.dv)} + ${f2(pb.dv)} m/s).`,{cos:[A.id,B.id]});return}
 const ca=moveCost(W,a,pa),cb=moveCost(W,b,pb);let y,k,py,cy,ck,how,pay=0;
 const assign=yy=>{if(yy===a){y=a;k=b;py=pa;cy=ca;ck=cb}else{y=b;k=a;py=pb;cy=cb;ck=ca}};
 if(!isFinite(ca.total)&&!isFinite(cb.total)){ev.how="stuck";A.stuck++;B.stuck++;W.stats.stuck++;log(W,"stuck",`Neither ${A.name} (${ca.why}) nor ${B.name} (${cb.why}) can move. Pc ${ev.pc.toExponential(1)}.`,{cos:[A.id,B.id]});return}
 if(A===B){assign(ca.total<=cb.total?a:b);how="internal"}
 else if(a.lic!==b.lic&&isFinite((a.lic?cb:ca).total)){assign(a.lic?b:a);how="licence"}
 else if(mech==="fcfs"&&isFinite((a.launched<b.launched?cb:ca).total)){assign(a.launched<b.launched?b:a);how="fcfs"}
 else{assign(ca.total<=cb.total?a:b);how=mech==="fcfs"?"forced":mech;
  if(how!=="forced"){pay=mech==="vickrey"||!isFinite(ck.total)?cy.total*(mech==="split"?1.5:1):(cy.total+ck.total)/2;
   if(W.cos[k.co].cash<pay){const alt=mech==="vickrey"?ck.total:pay;if(isFinite(ck.total)&&W.cos[y.co].cash>=alt){assign(k);pay=alt}else pay=0}}}
 const Y=W.cos[y.co],K=W.cos[k.co];
 // Optional: the designated yielder may refuse. It compares its net cost of complying (cost minus any payment)
 // with its private expected loss from staying put: Pc x (own hardware + its fleet's share of the debris harm
 // in that shell) plus a regulator's fine. If it refuses, the keeper decides the same way, unpaid.
 if(W.cfg.refuse&&how!=="internal"){const net=cy.total-pay,ry=refuseCost(W,y,ev.pc,true);
  W.onRefuseCheck&&W.onRefuseCheck({ev,how,y,k,cy,ck,pay,ry,net});
  if(ry<net){Y.refused=(Y.refused||0)+1;W.stats.refusals=(W.stats.refusals||0)+1;const fine=fineOf(W,ev.pc);Y.cash-=fine;Y.fines=(Y.fines||0)+fine;W.stats.fines=(W.stats.fines||0)+fine;
   const rk=refuseCost(W,k,ev.pc,false);ev.refused=true;ev.how=how+"-refused";
   if(isFinite(ck.total)&&ck.total<rk){move(W,k,k===a?pa:pb);K.yielded++;W.stats.keeperMoved=(W.stats.keeperMoved||0)+1;log(W,"stuck",`${Y.name} refused to yield (fine ${fm(fine)}), so ${K.name} moved unpaid.`,{cos:[Y.id,K.id]})}
   else{W.stats.unresolved=(W.stats.unresolved||0)+1;log(W,"stuck",`${Y.name} refused to yield (fine ${fm(fine)}) and ${K.name} would not move either. Pc ${ev.pc.toExponential(1)}.`,{cos:[Y.id,K.id]})}
   return}}
 move(W,y,py);
 if(pay>0){K.cash-=pay;K.paid+=pay;Y.cash+=pay;Y.recv+=pay;W.stats.transfers+=pay}
 Y.yielded++;K.won++;ev.how=how;ev.yielder=y.id;ev.cost={y:cy,k:ck,pay};
 const tb=y.F<0.5?`, ${Math.max(1,Math.round(py.tb/60))} min of electric thrust`:"";
 const why=!isFinite(ck.total)?`, whose satellite ${ck.why},`:ck.scarce?`, whose satellite is short of fuel,`:"";
 const txt=how==="internal"?`${Y.name} moved one of its own satellites out of a self-conjunction (${f2(py.dv)} m/s${tb}).`
  :how==="licence"?`${K.name} holds a trajectory licence, so ${Y.name} yielded (${f2(py.dv)} m/s${tb}).`
  :how==="fcfs"?`${Y.name} yielded to the older satellite of ${K.name} (${f2(py.dv)} m/s${tb}).`
  :how==="forced"?`${Y.name} had to yield because ${K.name}'s satellite ${ck.why} (${f2(py.dv)} m/s${tb}).`
  :`${K.name}${why} kept its track (bid ${fm(ck.total)}) and paid ${Y.name} ${fm(pay)} to burn ${f2(py.dv)} m/s${tb} (ask ${fm(cy.total)}).`;
 log(W,how==="internal"?"internal":"row",txt,{cos:[Y.id,K.id],pay})}
const fineOf=(W,pc)=>(W.cfg.fineMult||0)*pc*(W.cfg.harm||20e6);
function shellShare(W,s){let own=0,all=0;for(const q of W.sats)if(q.alive&&Math.abs(q.a-s.a)<30){all++;if(q.co===s.co)own++}return all?own/all:0}
function refuseCost(W,s,pc,designated){const co=W.cos[s.co];return pc*(co.satVal+(W.cfg.selfDebris?shellShare(W,s)*(W.cfg.harm||20e6):0))+(designated?fineOf(W,pc):0)}
function screen(W,dt){
 const T=W.t+W.cfg.lookMin*60,F=W.F,C=dt*16+6,grid=new Map(),live=[];
 for(const s of W.sats){if(!s.alive)continue;pv(s,T,F,s.id*6);const o=s.id*6,key=((Math.floor(F[o]/C)+64)*128+Math.floor(F[o+1]/C)+64)*128+Math.floor(F[o+2]/C)+64;
  let cell=grid.get(key);if(!cell)grid.set(key,cell=[]);cell.push(s.id);live.push([s.id,key])}
 const alerts=[],S=W.sats;
 for(const[i,key]of live){const o=i*6,di=S[i].deb;
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){const cell=grid.get(key+dx*16384+dy*128+dz);if(!cell)continue;
   for(const j of cell){if(j<=i||(di&&S[j].deb))continue;const q=j*6,rx=F[o]-F[q],ry=F[o+1]-F[q+1],rz=F[o+2]-F[q+2],vx=F[o+3]-F[q+3],vy=F[o+4]-F[q+4],vz=F[o+5]-F[q+5],v2=vx*vx+vy*vy+vz*vz;
    const u=-(rx*vx+ry*vy+rz*vz)/v2;if(!(u>=0&&u<dt))continue;const d=Math.hypot(rx+vx*u,ry+vy*u,rz+vz*u);
    if(d<W.cfg.screenKm){W.stats.screened++;const cl=closest(S[i],S[j],T+u),p=pcOf(W,S[i],S[j],cl);if(p>=W.cfg.pcThr)alerts.push({a:i,b:j,tc:T+u,miss:cl.d,pc:p,vrel:Math.sqrt(v2)})}}}}
 for(const ev of alerts){W.stats.alerts++;resolve(W,ev);W.pending.push(ev);W.events.unshift(ev);if(W.events.length>60)W.events.length=60}}
function settle(W){ // at closest approach, score the miss that actually happened with post-burn orbits
 W.pending=W.pending.filter(ev=>{if(ev.tc>W.t)return true;const a=W.sats[ev.a],b=W.sats[ev.b];if(!a.alive||!b.alive)return false;
  const cl=closest(a,b,ev.tc),p=pcOf(W,a,b,cl);ev.final=cl.d;ev.pcf=p;W.stats.risk+=p;
  if(cl.d<HBR||W.R()<p*W.cfg.luck){collide(W,a,b,ev)}return false})}
function lose(W,s){s.alive=false;s.burn=null;if(!s.deb){const co=W.cos[s.co];co.lost++;W.stats.lost++}}
function collide(W,a,b,ev){W.stats.collisions++;const names=[a,b].map(s=>s.deb?"a debris fragment":W.cos[s.co].name);
 log(W,"collision",`Collision between ${names[0]} and ${names[1]} at ${ev.vrel.toFixed(1)} km/s. The wreckage is now a debris cloud.`,{cos:[a,b].filter(s=>!s.deb).map(s=>s.co)});
 breakup(W,[a,b],ev.tc)}
// NASA standard breakup model (catastrophic collision): N(>Lc) = 0.1 M^0.75 Lc^-1.71, fragments >= 10 cm.
function breakup(W,objs,t){const R=W.R,N_=()=>{let u=0;while(!u)u=R();return Math.sqrt(-2*Math.log(u))*Math.cos(TAU*R())};
 const M=objs.reduce((m,s)=>m+(s.deb?1:mass(s)),0),n=Math.min(1500,Math.round(0.1*M**0.75*0.1**-1.71));
 const X=new Float64Array(6),V=[0,0,0];let px=0,py=0,pz=0;
 for(const s of objs){pv(s,t,X,0);const m=s.deb?1:mass(s);V[0]+=X[3]*m/M;V[1]+=X[4]*m/M;V[2]+=X[5]*m/M;px=X[0];py=X[1];pz=X[2];lose(W,s)}
 let made=0;
 for(let k=0;k<n;k++){const dv=10**(1.9+0.4*N_())/1000,th=Math.acos(2*R()-1),ph=R()*TAU;
  const st=[px,py,pz,V[0]+dv*Math.sin(th)*Math.cos(ph),V[1]+dv*Math.sin(th)*Math.sin(ph),V[2]+dv*Math.cos(th)];
  const d={id:W.sats.length,co:-1,deb:true,alive:true,B:2.2*10**(-0.7+0.4*N_()),out:0,soc:1,lit:true,burn:null};setRV(d,st,t);
  if(d.a*(1-d.e)<RE+120||d.e>=0.9)continue;d.nomA=d.a;W.sats.push(d);made++}
 W.stats.debris+=made;alloc(W);positions(W,0);return made}
function breakupRandom(W){const live=W.sats.filter(s=>s.alive&&!s.deb);if(!live.length)return 0;const s=live[Math.floor(W.R()*live.length)],co=W.cos[s.co];
 const n=breakup(W,[s],W.t);log(W,"collision",`${co.name} lost a satellite to an untracked fragment. ${n} new trackable debris pieces.`,{cos:[co.id]});return n}
function slow(W,dt){ // drag, station-keeping, end of life (every 60 s)
 for(const s of W.sats){if(!s.alive)continue;const h=s.a*(1-s.e)-RE;
  if(h<900){const da=s.B*rho(Math.max(h,100),W.solar)*Math.sqrt(MU*1e9*s.a*1e3)*dt/1000;reepoch(s,W.t);s.a-=da;rates(s)}
  if(s.a*(1-s.e)-RE<180){lose(W,s);W.stats.reentries++;if(!s.deb)log(W,"info",`${W.cos[s.co].name} lost a satellite to atmospheric re-entry.`,{cos:[s.co]});continue}
  if(s.deb)continue;const co=W.cos[s.co],Fa=usable(s);
  if(!s.burn&&s.nomA-s.a>1.5&&Fa>0.5){const v=Math.sqrt(MU/s.a);s.burn={rem:Math.min((s.nomA-s.a)*v/(2*s.a)*1000,Fa-0.2),sign:1,kind:"sk"}}
  if(!s.burn&&(Fa<0.3||age(W,s)>s.life)){lose(W,s);co.retired++;W.stats.retired++;
   log(W,"retire",`${co.name} retired a satellite ${age(W,s)>s.life?"at end of design life":`${((s.life-age(W,s))/YEAR).toFixed(1)} years early, out of fuel`}, using its disposal reserve to deorbit.`,{cos:[co.id]})}}}
function slotAuction(W){ // the registry licenses new conflict-protected trajectories by sealed second-price bid
 const R=rng((W.t|0)^W.cfg.seed),K=W.cfg.slotsPer,buf=new Float64Array(6),LIFE_H=5*365*24,sunRA=sun(msAt(W,W.t)).ra,el=W.cfg.minEl*D2R;
 for(let k=0;k<K;k++){
  const sso=R()<.5,alt=[500,525,550,600,650,700][Math.floor(R()*6)]+Math.floor(R()*5),s={t0:W.t,w0:0,e:5e-4,a:RE+alt,M0:R()*TAU};
  s.i=sso?ssoInc(s.a):(30+R()*60)*D2R;s.O0=sso?sunRA+(R()*24-12)*15*D2R:R()*TAU;rates(s);
  const val=W.cos.map(()=>0),bh=W.cos.map(()=>0);
  for(let t=0;t<DAY;t+=240){const tt=W.t+t;pv(s,tt,buf,0);const r=Math.hypot(buf[0],buf[1],buf[2]),la=Math.asin(buf[2]/r),lo=Math.atan2(buf[1],buf[0])-gmst(msAt(W,tt)),cl=Math.cos(Math.acos(RE/r*Math.cos(el))-el),c=Math.cos(la);
   for(const co of W.cos)for(const p of co.pts){if(!bhTz(W,p[3],tt))continue;bh[co.id]++;if(c*Math.cos(lo)*p[0]+c*Math.sin(lo)*p[1]+Math.sin(la)*p[2]>cl)val[co.id]++}}
  const bids=W.cos.map(co=>{const q=bh[co.id]?val[co.id]/bh[co.id]:0,gain=q*(1-co.bhCov/Math.max(co.bhT,1))*co.rate*LIFE_H/3*0.35,v=gain-co.satVal;return{co,v,bid:Math.max(0,Math.min(v,co.cash-co.satVal))}}).filter(b=>b.bid>0).sort((x,y)=>y.bid-x.bid);
  const label=`${alt} km ${sso?"sun-synchronous":(s.i/D2R).toFixed(0)+"° inclined"}`;
  if(!bids.length){log(W,"slot",`No bids for the ${label} trajectory licence.`);continue}
  const win=bids[0],price=bids[1]?bids[1].bid:win.bid*0.2,co=win.co;co.cash-=price+co.satVal;co.slotsWon++;W.stats.slotRev+=price;W.stats.slots++;
  const ns=makeSat(W,co,R,{a:s.a,e:s.e,i:s.i,O0:s.O0,w0:0,M0:s.M0,t0:W.t},0);ns.lic=true;ns.launched=W.t;ns.age0=-W.t;W.sats.push(ns);alloc(W);
  log(W,"slot",`${co.name} won the ${label} trajectory licence with ${fm(win.bid)}, paying ${fm(price)}${bids[1]?"":" (reserve)"} (${bids.length} bidder${bids.length>1?"s":""}) and launched a satellite into it.`,{cos:[co.id],pay:price})}}
function step(W,dt){W.t+=dt;runBurns(W,dt);positions(W,dt);
 if(W.t-W.lastSlow>=60){slow(W,W.t-W.lastSlow);W.lastSlow=W.t}
 screen(W,dt);settle(W);
 if(W.t-W.lastCov>=60){coverage(W,W.t-W.lastCov);W.lastCov=W.t}
 if(W.t>=W.nextSlot){W.nextSlot+=W.cfg.slotEveryH*3600;slotAuction(W)}}
return{refuseCost,fineOf,shellShare,setMarkets,create,step,bhTz,gmst,sun,dvLeft,usable,deorbitDv,skRate,isBH,localHour,msAt,MECH,RE,D2R,YEAR,dest,fm,age,breakupRandom,pv,setRV,closest,pcOf}
})();
if(typeof module!=="undefined")module.exports=Sim;
