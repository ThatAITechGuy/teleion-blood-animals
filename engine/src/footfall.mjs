import {lerp,clamp} from './common.mjs';

// The standing base is chosen before a paw touches down. Alternating the
// near and far supports keeps their projected outlines distinct.
export function home(stance,front,side){
 if(!stance)return 0;
 const part=front?stance.fore:stance.hind;
 return part.anchor+part.step*side;
}

// A guide describes a change in *phase*, measured without assuming that
// any particular video plays in real time. Keep the playback rate separate.
export function walkPlan(settings,key,mode,amount=1,arrival){
 const fit=settings.strides?.[key];
 if(!fit||fit.action!==mode||amount===0)return null;
 const gait=settings.profiles[key].gait,flow=settings.dynamics.flow;
 const w=clamp(amount);
 const blend=(base,next)=>lerp(base,next,w);
 const fore=blend(flow.walkDuty,fit.fore.support);
 const hind=blend(flow.walkDuty,fit.hind.support);
 const leg=(role,support)=>({
   support,bias:fit[role].bias*w,lift:blend(1,fit[role].lift),swing:w*fit[role].swing
 });
 return {step:blend(gait.step,fit.stride),fore:leg('fore',fore),hind:leg('hind',hind),
   lag:blend(gait.walkPhase,arrival??fit.arrive)+(fore-hind)*.5};
}

// Warp only the airborne interval. The endpoints retain the original
// position, speed and acceleration of the planted contact anchor.
export function advance(q,correction){
 const x=correction?q+correction*Math.sin(Math.PI*q)**2:q;
 return x*x*x*(10+x*(6*x-15));
}
