// All times are seconds. The observation table keeps the original frame rate.
import {clamp,lerp,ramp} from './common.mjs';

export function shutter(t,p){
 return t<p.close?ramp(0,p.close,t):1-ramp(p.close+p.squeeze,p.close+p.squeeze+p.open,t);
}
export const duration=p=>p.close+p.squeeze+p.open;

// Preserve the previous response on profiles without an observation.
// Story cues can supply a time in the same clock used by the rest of the body.
export function reflex(time,mode,settings,input){
 const d=settings.display.detail;
 const p=settings.gaze?.cast[input.profile],timing=settings.gaze?.timing;
 const named=input.blinkEvent;
 const cycle=(time-d.blinkOffset)/d.blinkInterval;
 const origin=Math.floor(cycle);
 const dt=(cycle-origin)*d.blinkInterval;
 const config=p&&settings.blinks?.events;
 const main=config?.[p?.modes[mode]??p?.modes.other]?.clock??d;
 const second=config?.[p?.echo]?.clock??main;
 if(named){
   const event=config?.[named.name];
   if(!event?.clock||!Number.isFinite(named.at))throw RangeError('Choose a measured blink and a finite cue');
   return shutter(time-named.at,event.clock);
 }
 const called=origin%(timing?.repetition??3)===(timing?.offset??1);
 const trigger=dt-duration(main)-main.open;
 return Math.max(shutter(dt,main),called?(timing?.strength??.81)*shutter(trigger,second):0);
}

// Shape-preserving cubic interpolation through equally spaced observed
// columns. The two corners and every measured height are exact, including
// both horizontal tangencies. No extrapolation outside the canthi.
export function heights(samples,column){
 const n=samples.length-1,spacing=2/n;
 const y=samples.map((point,i)=>{
   if(Math.abs(point[0]-(i*spacing-1))>Number.EPSILON*samples.length||!Number.isFinite(point[column]))throw Error('Expected evenly spaced contour marks');
   return point[column];
 });
 const d=y.slice(1).map((v,i)=>v-y[i]);
 const m=y.map((_,i)=>{
   if(i===0||i===n)return d[i===0?0:n-1];
   const a=d[i-1],b=d[i];
   return a*b>0?2*a*b/(a+b):0;
 });
 return x=>{
   const u=clamp((x+1)/spacing,0,n);
   const i=Math.min(n-1,Math.floor(u)),q=u-i;
   return lerp(y[i],y[i+1],q*q*(3-2*q))+q*(1-q)*lerp(m[i],-m[i+1],q);
 };
}

export function margins(s,detail,profile,observed=null){
 const variant=detail.variants[profile],o=detail.orbital;
 const priorAspect=s.eyes.aspect*(variant?.aperture??1);
 const c=observed?.design;
 if(!c){
   const margin=(x,upper,closed)=>{
     const flared=ramp(-o.sharp,-1,x);
     const tear=(variant?.tear??detail.tearWidth)*flared;
     const edge=Math.max(0,1-x*x)**((variant?.corners??1)*(.72+flared*o.notch));
     const arch=(upper>0?detail.upper:-detail.lower)*(1-(variant?.slope??detail.angle)*x*upper);
     return priorAspect*edge*lerp(arch,-detail.seam,closed)-tear;
   };
   return {margin,tilt:s.eyes.tilt,width:s.eyes.width*(variant?.aperture??1),aspect:priorAspect};
 }
 const {outline,share}=observed;
 const upper=heights(outline.samples,1),lower=heights(outline.samples,2);
 const centerSeam=lerp(upper(0),lower(0),share);
 function margin(x,sign,closed){
   const a=upper(x),b=lower(x);
   // Material at the two edges travels different distances. At full
   // closure the edges share the very same point, even at the corners.
   const travel=lerp(a,b,share);
   const regular=clamp(centerSeam*(1-x*x),b,a);
   const meet=lerp(travel,regular,c.continuity);
   return c.height*lerp(sign>0?a:b,meet,clamp(closed));
 }
 const height=margin(0,1,0)-margin(0,-1,0);
 return {margin,width:s.eyes.width*c.width,tilt:outline.tilt,aspect:height/2};
}

export function ocular(settings,key){
 const design=settings.gaze?.cast[key];
 if(!design)return null;
 const model=settings.lids[design.library],record=settings.blinks;
 if(model.evidence.source!==record.source)throw Error('Check sources for the facial measurements');
 return {design,outline:model.outline,share:record.corners.upper};
}

export function eventTime(study,event,frame){
 return (frame-event.cue)*study.rate[1]/study.rate[0];
}
export function response(study,event,frame,choice){
 const i=study.events[event];
 const compared=choice==='fitted'?i.clock:choice==='turn'?study.events.turn.clock:null;
 if(!compared&&choice!=='prior')throw RangeError('Unknown prediction');
 return shutter(eventTime(study,i,frame),compared??study.prior);
}
