import {lerp,clamp} from './common.mjs';

// Integrate a linearly changing stride. A contact anchor evaluated at its
// own mid-stance stays fixed even as the animal accelerates.
export function travelAt(t,p){
 const u=clamp((t-p.start)/(p.end-p.start)),extent=p.end-p.start;
 return t*p.a+(p.b-p.a)*(extent*u*u/2+Math.max(0,t-p.end));
}
export function withTravel(s,p){
 const length=lerp(p.a,p.b,clamp((s.phase-p.start)/(p.end-p.start)));
 return Object.assign(s,{distance:travelAt(s.phase,p)-travelAt(p.origin,p),
   travel:p,step:length,speed:length*(s.rate??p.rate),duty:p.duty});
}

// Monotone cubic in world space. A flat secant on either side of a
// contact gives zero endpoint speed. Midair height cannot overshoot the
// interval. Linear travel of the trunk therefore cannot drag a planted toe.
export function smoothInterval(a,b,c,d,t){
 const slope=(p,q)=>p*q>0?2*p*q/(p+q):0;
 const dx=c-b;
 return b+t*t*(3-2*t)*dx+t*(1-t)*((1-t)*slope(b-a,dx)-t*slope(dx,d-c));
}

export function signalAt(clip,time){
 const v=clamp(time*clip.fps,0,clip.frames.length-1);
 const t=Math.abs(v-Math.round(v))<=Number.EPSILON*Math.max(1,v)?Math.round(v):v;
 const lower=Math.floor(t),upper=Math.ceil(t);
 const a=clip.frames[lower],b=clip.frames[upper];
 const q=t-lower;
 const s={};
 for(const key of ['walk','energy','speed','step','phase','duty','distance','pitch','neck','bob','spine']){
   s[key]=lerp(a[key]??0,b[key]??0,q);
 }
 if(clip.support?.kind==='trail'){
   if(clip.support.swing)s.swing=true;
   if(clip.support.passage)s.passage=clip.support.passage;
   if(clip.support.bearing){
     s.bearing=clip.support.bearing;
     s.seen=lerp(a.seen,b.seen,q);
     s.drop=lerp(a.drop,b.drop,q);
     s.ridge=lerp(a.ridge,b.ridge,q);
   }
   for(const name of ['turn','eyes','earTurn','prick'])s[name]=lerp(a[name]??0,b[name]??0,q);
 }
 if(clip.axial)s.axial=true;
 if(clip.arrival!=null)s.arrival=clip.arrival;
 if(a.cycle!=null)s.cycle=lerp(a.cycle,b.cycle,q);
 if(a.rate!=null)s.rate=lerp(a.rate,b.rate,q);
 if(a.clock!=null)s.clock=lerp(a.clock,b.clock,q);
 if(clip.driver&&(a.paw||b.paw)){
   const x=a.paw??b.paw,y=b.paw??a.paw;
   const weight=lerp(a.paw?.weight??0,b.paw?.weight??0,q);
   if(weight>0)s.paw={driver:clip.driver,weight,angle:lerp(x.angle,y.angle,q),
      drop:lerp(x.drop,y.drop,q),reach:lerp(x.reach,y.reach,q)};
 }
 if(clip.rear&&(a.hind||b.hind)){
   const x=a.hind??b.hind,y=b.hind??a.hind;
   const weight=lerp(a.hind?.weight??0,b.hind?.weight??0,q);
   if(weight>0)s.hind={driver:clip.rear,weight,extension:lerp(x.extension,y.extension,q),
                       drop:lerp(x.drop,y.drop,q),change:lerp(x.change??0,y.change??0,q)};
 }
 s.activity=a.activity;
 if(clip.support)s.support=clip.support.kind;
 if(clip.guide)s.guide=clip.guide;
 if(a.limbs)s.limbs=a.limbs.map((x,i)=>{
   const y=b.limbs[i],during=x.down===y.down;
   // At a boundary the open interval belongs to swing. Start from
   // toe-off or ease into landing without traversing a second stance.
   const progress=during?lerp(x.progress??0,y.progress??0,q):
     x.down?q===0?x.progress:lerp(0,y.progress??0,q):
           q===1?y.progress:lerp(x.progress??0,1,q);
   let offset=lerp(x.offset,y.offset,q),height=lerp(x.height,y.height,q);
   if(clip.support?.smooth&&q>0&&!(x.down&&y.down)){
     const left=clip.frames[Math.max(0,lower-1)],right=clip.frames[Math.min(upper+1,clip.frames.length-1)];
     const site=r=>r.distance-r.limbs[i].offset;
     offset=s.distance-smoothInterval(site(left),site(a),site(b),site(right),q);
     height=smoothInterval(left.limbs[i].height,x.height,y.height,right.limbs[i].height,q);
   }
   return {offset,height,
     down:during?x.down:(q===0?x.down:q===1&&y.down),progress,
     ...(x.pitch!=null?{pitch:lerp(x.pitch,y.pitch,q)}:{}),
     ...(x.bend!=null?{bend:lerp(x.bend,y.bend,q)}:{})};
 });
 return clip.travel?withTravel(s,clip.travel):s;
}
