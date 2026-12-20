// ===== Orbital engine + market (no DOM) =====
const Sim=(()=>{
const MU=398600.4418,RE=6378.137,J2=1.08262668e-3,WE=7.2921158553e-5,G0=9.80665,D2R=Math.PI/180,TAU=2*Math.PI;
const SUN_RATE=TAU/(365.2422*86400); // rad/s, needed RAAN drift for a sun-synchronous orbit
const rng=seed=>{let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};
const jd=ms=>ms/86400000+2440587.5;
const gmst=ms=>{const d=jd(ms)-2451545;return((280.46061837+360.98564736629*d)%360+360)%360*D2R};
function sun(ms){const n=jd(ms)-2451545,L=(280.46+0.9856474*n)*D2R,g=(357.528+0.9856003*n)*D2R,
 lam=L+(1.915*Math.sin(g)+0.02*Math.sin(2*g))*D2R,eps=(23.439-4e-7*n)*D2R;
 return{ra:Math.atan2(Math.cos(eps)*Math.sin(lam),Math.cos(lam)),dec:Math.asin(Math.sin(eps)*Math.sin(lam))}}
// Exponential atmosphere (Vallado, Table 8-4): base km, density kg/m3, scale height km
const ATM=[[200,2.789e-10,37.105],[250,7.248e-11,45.546],[300,2.418e-11,53.628],[350,9.518e-12,53.298],[400,3.725e-12,58.515],[450,1.585e-12,60.828],[500,6.967e-13,63.822],[600,1.454e-13,71.835],[700,3.614e-14,88.667],[800,1.17e-14,124.64],[900,5.245e-15,181.05],[1000,3.019e-15,268],[1100,1.585e-15,269]];
function rho(h){let b=ATM[0];for(const r of ATM)if(h>=r[0])b=r;return b[1]*Math.exp(-(h-b[0])/b[2])}
function rates(s){const a=s.a,e=s.e,n=Math.sqrt(MU/a**3),p=a*(1-e*e),k=1.5*J2*(RE/p)**2*n,c=Math.cos(s.i);
 s.n=n;s.dO=-k*c;s.dw=k/2*(5*c*c-1);s.dM=n+k/2*Math.sqrt(1-e*e)*(3*c*c-1)}
const ssoInc=a=>Math.acos(-SUN_RATE/(1.5*J2*(RE/a)**2*Math.sqrt(MU/a**3)));
function reepoch(s,t){const d=t-s.t0;s.O0+=s.dO*d;s.w0+=s.dw*d;s.M0=(s.M0+s.dM*d)%TAU;s.t0=t}
// Secular-J2 Keplerian state (ECI, km and km/s) written into out[o..o+5]
function pv(s,t,out,o){const d=t-s.t0,O=s.O0+s.dO*d,w=s.w0+s.dw*d,M=(s.M0+s.dM*d)%TAU,e=s.e,a=s.a;
 let E=M;for(let k=0;k<3;k++)E-=(E-e*Math.sin(E)-M)/(1-e*Math.cos(E));
 const cE=Math.cos(E),sE=Math.sin(E),sq=Math.sqrt(1-e*e),r=a*(1-e*cE),xp=a*(cE-e),yp=a*sq*sE,f=Math.sqrt(MU*a)/r,vx=-f*sE,vy=f*sq*cE;
 const cO=Math.cos(O),sO=Math.sin(O),cw=Math.cos(w),sw=Math.sin(w),ci=Math.cos(s.i),si=Math.sin(s.i);
 const P1=cO*cw-sO*sw*ci,P2=sO*cw+cO*sw*ci,P3=sw*si,Q1=-cO*sw-sO*cw*ci,Q2=-sO*sw+cO*cw*ci,Q3=cw*si;
 out[o]=P1*xp+Q1*yp;out[o+1]=P2*xp+Q2*yp;out[o+2]=P3*xp+Q3*yp;out[o+3]=P1*vx+Q1*vy;out[o+4]=P2*vx+Q2*vy;out[o+5]=P3*vx+Q3*vy}
const unit=(lat,lon)=>[Math.cos(lat)*Math.cos(lon),Math.cos(lat)*Math.sin(lon),Math.sin(lat)];
function dest(lat,lon,brg,ang){const la=Math.asin(Math.sin(lat)*Math.cos(ang)+Math.cos(lat)*Math.sin(ang)*Math.cos(brg));
 return[la,lon+Math.atan2(Math.sin(brg)*Math.sin(ang)*Math.cos(lat),Math.cos(ang)-Math.sin(lat)*Math.sin(la))]}
// Space-industry hubs: name, lat, lon, standard UTC offset (h)
const HUBS=[["Los Angeles",34.05,-118.24,-8],["Seattle",47.61,-122.33,-8],["Denver",39.74,-104.99,-7],["Washington",38.9,-77.04,-5],["São Paulo",-23.55,-46.63,-3],["London",51.51,-0.13,0],["Toulouse",43.6,1.44,1],["Munich",48.14,11.58,1],["Lagos",6.52,3.38,1],["Nairobi",-1.29,36.82,3],["Dubai",25.2,55.27,4],["Bengaluru",12.97,77.59,5.5],["Beijing",39.9,116.4,8],["Shanghai",31.23,121.47,8],["Singapore",1.35,103.82,8],["Seoul",37.57,126.98,9],["Tokyo",35.68,139.69,9],["Sydney",-33.87,151.21,10]];
const SYL=["ka","vel","tor","mir","sa","den","lo","ri","zan","bel","or","nis","tal","vex","pra","qu","ny","ash","em","dra","sol","ky","ren","ith"],SUF=["Orbital","Space","Systems","Sat","Aerospace","Networks","Link","Geo"];
const SHELLS=[340,525,540,550,560,570,600,1110,1130,1150,1200,1325];
const MECH={vickrey:"Second-price right-of-way",split:"Split-the-difference",fcfs:"First-come rule (no market)",both:"Both maneuver (no coordination)",none:"Nobody maneuvers"};

function create(c){
 const R=rng(c.seed),U=(a,b)=>a+(b-a)*R(),N=()=>{let u=0;while(!u)u=R();return Math.sqrt(-2*Math.log(u))*Math.cos(TAU*R())},pick=a=>a[Math.floor(R()*a.length)];
 const W={cfg:c,t:0,ms0:c.epochMs,cos:[],sats:[],events:[],feed:[],pending:[],stats:{screened:0,alerts:0,maneuvers:0,dv:0,dvSK:0,fuelKg:0,transfers:0,risk:0,riskAvoided:0,collisions:0,slotRev:0,slots:0,reentries:0},nextSlot:c.slotEveryH*3600,lastCov:-1e9,lastDrag:0};
 const hubW=HUBS.map(()=>R()**2+0.05),hw=hubW.reduce((a,b)=>a+b,0);
 const used=new Set();
 for(let k=0;k<c.nCo;k++){
  let u=R()*hw,h=0;while(u>hubW[h])u-=hubW[h++];const hub=HUBS[h];
  const lat=(hub[1]+N()*2.5)*D2R,lon=(hub[2]+N()*3)*D2R;
  let name;do{name=pick(SYL)+pick(SYL)+(R()<.4?pick(SYL):"");name=name[0].toUpperCase()+name.slice(1)+" "+pick(SUF)}while(used.has(name));used.add(name);
  const n=Math.max(2,Math.min(Math.round(c.fleet*5*R()**-1.05),Math.round(c.fleet*600)));
  const satVal=Math.exp(Math.log(n>40?1.2e6:3e6)+N()*0.45),radius=U(450,1100);
  const pts=[unit(lat,lon)];for(const ring of[0.45,0.9])for(let j=0;j<6;j++){const[a,b]=dest(lat,lon,j*TAU/6+ring,ring*radius/RE);pts.push(unit(a,b))}
  W.cos.push({id:k,name,hub:hub[0],lat,lon,tz:hub[3],hue:(k*137.508)%360,n0:n,satVal,radius,pts,
   ops:Math.exp(Math.log(4000)+N()*0.5),rate:2500*n**0.75*Math.exp(N()*0.35),cash:n*satVal*0.25*Math.exp(N()*0.5)+6e6,dv:0,dvSK:0,fuelKg:0,paid:0,recv:0,won:0,yielded:0,rev:0,cov:0,bhCov:0,bhT:0,allCov:0,allT:0,slotsWon:0,elec:n>40||R()<.3});
  W.cos[k].cash0=W.cos[k].cash;
 }
 const sunRA=sun(c.epochMs).ra;
 for(const co of W.cos){
  const n=co.n0,plan=[];
  if(n<16){ // sun-synchronous, node local time chosen so passes land inside the working day
   const alt=pick([500,525,550,575,600])+U(-2,2),a=RE+alt,p=Math.min(3,Math.ceil(n/4));
   for(let j=0;j<p;j++){const ltan=10.5+(p>1?j*3/(p-1):1.5)+U(-.4,.4)-(co.tz-co.lon/D2R/15);plan.push({a,i:ssoInc(a),O:sunRA+(ltan-12)*15*D2R+(R()<.5?Math.PI:0),k:Math.ceil(n/p)})}
  }else{
   const shells=n>120&&R()<.6?2:1;
   for(let s=0;s<shells;s++){const alt=pick(SHELLS)+U(-3,3),inc=Math.min(97,Math.max(Math.abs(co.lat/D2R)+U(4,18),30)),m=Math.round(n/shells),P=Math.max(2,Math.round(Math.sqrt(m)*U(.6,1.1))),off=R()*TAU;
    for(let j=0;j<P;j++)plan.push({a:RE+alt,i:inc*D2R,O:off+j*TAU/P,k:Math.round(m/P),walker:true,F:Math.floor(R()*P),P,m,j})}
  }
  let made=0;
  for(const pl of plan){const ph=R()*TAU;for(let q=0;q<pl.k&&made<n;q++,made++){
   const mass=co.elec?U(260,320):U(120,220),prop=mass*U(.06,.12);
   const w0=R()*TAU,s={id:W.sats.length,co:co.id,a:pl.a,e:U(1e-4,1.2e-3),i:pl.i,O0:pl.O,w0,M0:((ph+q*TAU/pl.k+(pl.walker?pl.j*pl.F*TAU/pl.m:0)-w0)%TAU+TAU)%TAU,t0:0,
    nomA:pl.a,dry:mass-prop,prop,isp:co.elec?1500:220,B:2.2*U(2,8)/mass,launched:-R()*1e8,lic:false,out:0,alive:true};
   rates(s);W.sats.push(s)}}
 }
 const N2=W.sats.length;W.P=new Float64Array(N2*6);W.F=new Float64Array(N2*6);W.lat=new Float32Array(N2);W.lon=new Float32Array(N2);W.cosL=new Float32Array(N2);
 log(W,"info",`${W.cos.length} companies, ${W.sats.length} satellites generated across ${new Set(W.cos.map(c=>c.hub)).size} hubs.`);
 positions(W);coverage(W,0);return W;
}
function grow(W,s){W.sats.push(s);for(const k of["P","F"]){const a=new Float64Array(W.sats.length*6);a.set(W[k]);W[k]=a}for(const k of["lat","lon","cosL"]){const a=new Float32Array(W.sats.length);a.set(W[k]);W[k]=a}}
const dvLeft=s=>s.isp*G0*Math.log((s.dry+s.prop)/s.dry);
function burn(W,s,dv,kind){ // dv m/s, tangential: changes semi-major axis (Gauss), consumes propellant (Tsiolkovsky)
 const m=s.dry+s.prop,mp=Math.min(s.prop,m*(1-Math.exp(-Math.abs(dv)/(s.isp*G0))));s.prop-=mp;
 reepoch(s,W.t);const v=Math.sqrt(MU/s.a);s.a+=2*s.a*(dv/1000)/v;rates(s);
 const co=W.cos[s.co];co.fuelKg+=mp;W.stats.fuelKg+=mp;if(kind==="sk"){co.dvSK+=Math.abs(dv);W.stats.dvSK+=Math.abs(dv)}else{co.dv+=Math.abs(dv);W.stats.dv+=Math.abs(dv)}}
const msAt=(W,t)=>W.ms0+t*1000;
function positions(W){const g=gmst(msAt(W,W.t)),P=W.P;
 for(const s of W.sats){if(!s.alive)continue;const o=s.id*6;pv(s,W.t,P,o);const x=P[o],y=P[o+1],z=P[o+2],r=Math.hypot(x,y,z);
  W.lat[s.id]=Math.asin(z/r);let L=Math.atan2(y,x)-g;L=(L+3*Math.PI)%TAU-Math.PI;W.lon[s.id]=L;
  const el=W.cfg.minEl*D2R;W.cosL[s.id]=Math.cos(Math.acos(RE/r*Math.cos(el))-el)}}
const localHour=(W,co,t)=>((msAt(W,t)/3600000+co.tz)%24+24)%24;
const isBH=(W,co,t)=>{const h=localHour(W,co,t);return h>=9&&h<17};
function covers(W,s,p){const id=s.id,la=W.lat[id],lo=W.lon[id],c=Math.cos(la);return c*Math.cos(lo)*p[0]+c*Math.sin(lo)*p[1]+Math.sin(la)*p[2]>W.cosL[id]}
function coverage(W,dt){
 const byCo=W.cos.map(()=>[]);for(const s of W.sats)if(s.alive&&s.out<=W.t)byCo[s.co].push(s);
 for(const co of W.cos){let hit=0;for(const p of co.pts){for(const s of byCo[co.id])if(covers(W,s,p)){hit++;break}}
  co.cov=hit/co.pts.length;co.bh=isBH(W,co,W.t);
  if(dt>0){const r=co.rate*co.cov*(co.bh?1:0.1)*dt/3600;co.cash+=r;co.rev+=r;co.allCov+=co.cov*dt;co.allT+=dt;if(co.bh){co.bhCov+=co.cov*dt;co.bhT+=dt}}}
}
// marginal share of a company's region served only by this satellite right now
function marginal(W,s){const co=W.cos[s.co];let only=0;for(const p of co.pts){if(!covers(W,s,p))continue;let other=false;
 for(const q of W.sats)if(q!==s&&q.co===s.co&&q.alive&&q.out<=W.t&&covers(W,q,p)){other=true;break}if(!other)only++}return only/co.pts.length}
const HBR=0.02;
function pc(W,d){const sc2=2*W.cfg.sigma**2;return HBR*HBR/(2*sc2)*Math.exp(-d*d/(2*sc2))}
const tmp=new Float64Array(12);
function missAt(a,b,tc){pv(a,tc-20,tmp,0);pv(b,tc-20,tmp,6);const rx=tmp[0]-tmp[6],ry=tmp[1]-tmp[7],rz=tmp[2]-tmp[8],vx=tmp[3]-tmp[9],vy=tmp[4]-tmp[10],vz=tmp[5]-tmp[11];
 let u=-(rx*vx+ry*vy+rz*vz)/(vx*vx+vy*vy+vz*vz);u=Math.max(0,Math.min(40,u));return Math.hypot(rx+vx*u,ry+vy*u,rz+vz*u)}
// smallest tangential burn now that pushes Pc at TCA below threshold/10 (trial propagation of both objects)
function planDV(W,s,o,tc){const save={a:s.a,O0:s.O0,w0:s.w0,M0:s.M0,t0:s.t0},goal=W.cfg.pcThr/10;let best=null;
 for(const dv of[0.02,0.04,0.08,0.15,0.3,0.6,1.2,2.4]){for(const sg of[1,-1]){reepoch(s,W.t);const v=Math.sqrt(MU/s.a);s.a+=2*s.a*(sg*dv/1000)/v;rates(s);
   const d=missAt(s,o,tc);Object.assign(s,save);rates(s);if(pc(W,d)<goal&&(!best||dv<Math.abs(best.dv)))best={dv:sg*dv,miss:d}}if(best)break}
 return best||{dv:2.4,miss:missAt(s,o,tc)}}
function yieldCost(W,s,dv){const co=W.cos[s.co],fuel=co.satVal*Math.abs(dv)/Math.max(dvLeft(s),0.5),outage=co.rate*marginal(W,s)*(isBH(W,co,W.t)?1:0.1)*W.cfg.outageMin/60;
 return{fuel,outage,ops:co.ops,total:fuel+outage+co.ops}}
function log(W,type,text,extra){W.feed.unshift(Object.assign({t:W.t,type,text},extra||{}));if(W.feed.length>200)W.feed.length=200}
const fm=x=>x>=1e6?"$"+(x/1e6).toFixed(2)+"M":x>=1e4?"$"+Math.round(x/1e3)+"k":x>=1e3?"$"+(x/1e3).toFixed(1)+"k":"$"+Math.round(x);
function move(W,s,plan){burn(W,s,plan.dv);s.out=W.t+W.cfg.outageMin*60;W.stats.maneuvers++}
function resolve(W,ev){const a=W.sats[ev.a],b=W.sats[ev.b],A=W.cos[a.co],B=W.cos[b.co],mech=W.cfg.mech,tc=ev.tc;
 if(mech==="none"){ev.how="none";return}
 const pa=planDV(W,a,b,tc),pb=planDV(W,b,a,tc);
 if(mech==="both"){move(W,a,pa);move(W,b,pb);ev.how="both";log(W,"both",`${A.name} and ${B.name} both burned without coordinating (${Math.abs(pa.dv).toFixed(2)} + ${Math.abs(pb.dv).toFixed(2)} m/s).`,{cos:[A.id,B.id]});return}
 const ca=yieldCost(W,a,pa.dv),cb=yieldCost(W,b,pb.dv);
 let y,k,py,cy,ck,how,pay=0;
 const assign=(yy)=>{if(yy===a){y=a;k=b;py=pa;cy=ca;ck=cb}else{y=b;k=a;py=pb;cy=cb;ck=ca}};
 if(A===B){assign(ca.total<=cb.total?a:b);how="internal"}
 else if(a.lic!==b.lic){assign(a.lic?b:a);how="licence"}
 else if(mech==="fcfs"){assign(a.launched<b.launched?b:a);how="fcfs"}
 else{assign(ca.total<=cb.total?a:b);how=mech;
  pay=mech==="vickrey"?cy.total:(cy.total+ck.total)/2;
  if(W.cos[k.co].cash<pay){ // holder cannot afford the right of way: try the reverse trade, else cheaper party yields unpaid
   const alt=mech==="vickrey"?ck.total:pay;if(W.cos[y.co].cash>=alt){assign(k);pay=alt}else pay=0}}
 move(W,y,py);const Y=W.cos[y.co],K=W.cos[k.co];
 if(pay>0){K.cash-=pay;K.paid+=pay;Y.cash+=pay;Y.recv+=pay;W.stats.transfers+=pay}
 Y.yielded++;K.won++;ev.how=how;ev.yielder=y.id;
 ev.cost={y:cy,k:ck,pay};const txt=how==="internal"?`${Y.name} moved one of its own satellites out of a self-conjunction (${Math.abs(py.dv).toFixed(2)} m/s).`
  :how==="licence"?`${K.name} holds a trajectory licence, so ${Y.name} yielded (${Math.abs(py.dv).toFixed(2)} m/s).`
  :how==="fcfs"?`${Y.name} yielded to the older satellite of ${K.name} (${Math.abs(py.dv).toFixed(2)} m/s).`
  :`${K.name} kept its track (bid ${fm(ck.total)}) and paid ${Y.name} ${fm(pay)} to burn ${Math.abs(py.dv).toFixed(2)} m/s (ask ${fm(cy.total)}).`;
 log(W,how==="internal"?"internal":"row",txt,{cos:[Y.id,K.id],pay})}
function screen(W,dt){
 const T=W.t+W.cfg.lookMin*60,F=W.F,C=dt*16+6,grid=new Map(),live=[];
 for(const s of W.sats){if(!s.alive)continue;pv(s,T,F,s.id*6);const o=s.id*6,key=((Math.floor(F[o]/C)+64)*128+Math.floor(F[o+1]/C)+64)*128+Math.floor(F[o+2]/C)+64;
  let cell=grid.get(key);if(!cell)grid.set(key,cell=[]);cell.push(s.id);live.push([s.id,key])}
 const alerts=[];
 for(const[i,key]of live){const o=i*6;
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){const cell=grid.get(key+dx*16384+dy*128+dz);if(!cell)continue;
   for(const j of cell){if(j<=i)continue;const q=j*6,rx=F[o]-F[q],ry=F[o+1]-F[q+1],rz=F[o+2]-F[q+2],vx=F[o+3]-F[q+3],vy=F[o+4]-F[q+4],vz=F[o+5]-F[q+5],v2=vx*vx+vy*vy+vz*vz;
    const u=-(rx*vx+ry*vy+rz*vz)/v2;if(!(u>=0&&u<dt))continue;const d=Math.hypot(rx+vx*u,ry+vy*u,rz+vz*u);
    if(d<W.cfg.screenKm){W.stats.screened++;const p=pc(W,d);if(p>=W.cfg.pcThr)alerts.push({a:i,b:j,tc:T+u,miss:d,pc:p,vrel:Math.sqrt(v2)})}}}}
 for(const ev of alerts){W.stats.alerts++;resolve(W,ev);W.pending.push(ev);W.events.unshift(ev);if(W.events.length>60)W.events.length=60}
}
function settle(W){ // at TCA, evaluate the miss distance that actually happened with post-maneuver orbits
 W.pending=W.pending.filter(ev=>{if(ev.tc>W.t)return true;const a=W.sats[ev.a],b=W.sats[ev.b];if(!a.alive||!b.alive)return false;
  const d=missAt(a,b,ev.tc),p=pc(W,d);ev.final=d;ev.pcf=p;W.stats.risk+=p;W.stats.riskAvoided+=Math.max(0,ev.pc-p);
  if(d<HBR){a.alive=b.alive=false;W.stats.collisions++;log(W,"collision",`Collision: ${W.cos[a.co].name} and ${W.cos[b.co].name} lost a satellite each at ${(ev.vrel).toFixed(1)} km/s.`,{cos:[a.co,b.co]})}
  return false})}
function dragAndKeep(W,dt){for(const s of W.sats){if(!s.alive)continue;const h=s.a-RE;if(h>800)continue;
 const da=s.B*rho(h)*Math.sqrt(MU*1e9*s.a*1e3)*dt/1000; // km lost over dt (circular-orbit decay)
 reepoch(s,W.t);s.a-=da;rates(s);
 if(s.a-RE<180){s.alive=false;W.stats.reentries++;log(W,"info",`${W.cos[s.co].name} lost a satellite to re-entry.`,{cos:[s.co]});continue}
 if(s.nomA-s.a>1.5&&s.prop>0.05){const v=Math.sqrt(MU/s.a);burn(W,s,(s.nomA-s.a)*v/(2*s.a)*1000,"sk")}}}
function slotAuction(W){ // the registry licenses new conflict-protected trajectories by sealed second-price bid
 const R=rng((W.t|0)^W.cfg.seed),K=W.cfg.slotsPer,tmpS={t0:W.t,w0:0,e:5e-4},buf=new Float64Array(6),LIFE_H=5*365*24,sunRA=sun(msAt(W,W.t)).ra;
 for(let k=0;k<K;k++){
  const sso=R()<.5,alt=[500,525,550,600,650,700][Math.floor(R()*6)]+Math.floor(R()*5);const s={...tmpS,a:RE+alt,M0:R()*TAU};
  s.i=sso?ssoInc(s.a):(30+R()*60)*D2R;s.O0=sso?sunRA+(R()*24-12)*15*D2R:R()*TAU;rates(s);
  const val=W.cos.map(()=>0),bh=W.cos.map(()=>0);
  for(let t=0;t<86400;t+=240){const tt=W.t+t;pv(s,tt,buf,0);const r=Math.hypot(buf[0],buf[1],buf[2]),la=Math.asin(buf[2]/r),lo=Math.atan2(buf[1],buf[0])-gmst(msAt(W,tt)),el=W.cfg.minEl*D2R,cl=Math.cos(Math.acos(RE/r*Math.cos(el))-el),c=Math.cos(la);
   for(const co of W.cos){if(!isBH(W,co,tt))continue;bh[co.id]++;let h=0;for(const p of co.pts)if(c*Math.cos(lo)*p[0]+c*Math.sin(lo)*p[1]+Math.sin(la)*p[2]>cl)h++;val[co.id]+=h/co.pts.length}}
  const bids=W.cos.map(co=>{const q=bh[co.id]?val[co.id]/bh[co.id]:0,gain=q*(1-co.bhCov/Math.max(co.bhT,1))*co.rate*LIFE_H/3*0.35,v=gain-co.satVal;return{co,v,bid:Math.max(0,Math.min(v,co.cash-co.satVal))}}).filter(b=>b.bid>0).sort((x,y)=>y.bid-x.bid);
  const label=`${alt} km ${sso?"sun-synchronous":(s.i/D2R).toFixed(0)+"° inclined"}`;
  if(!bids.length){log(W,"slot",`No bids for the ${label} trajectory licence.`);continue}
  const win=bids[0],price=bids[1]?bids[1].bid:win.bid*0.2,co=win.co;co.cash-=price+co.satVal;co.slotsWon++;W.stats.slotRev+=price;W.stats.slots++;
  const mass=co.elec?290:170,ns={id:W.sats.length,co:co.id,a:s.a,e:s.e,i:s.i,O0:s.O0,w0:0,M0:s.M0,t0:W.t,nomA:s.a,dry:mass*.9,prop:mass*.1,isp:co.elec?1500:220,B:2.2*4/mass,launched:W.t,lic:true,out:0,alive:true};
  rates(ns);grow(W,ns);
  log(W,"slot",`${co.name} won the ${label} trajectory licence with ${fm(win.bid)}, paying ${fm(price)}${bids[1]?"":" (reserve)"} (${bids.length} bidder${bids.length>1?"s":""}) and launched a satellite into it.`,{cos:[co.id],pay:price})}
}
function step(W,dt){W.t+=dt;positions(W);dragAndKeep(W,dt);screen(W,dt);settle(W);
 if(W.t-W.lastCov>=60){coverage(W,W.t-Math.max(W.lastCov,0)||60);W.lastCov=W.t}
 if(W.t>=W.nextSlot){W.nextSlot+=W.cfg.slotEveryH*3600;slotAuction(W)}}
return{create,step,gmst,sun,dvLeft,isBH,localHour,msAt,MECH,RE,D2R,dest,fm,pc}
})();
if(typeof module!=="undefined")module.exports=Sim;
