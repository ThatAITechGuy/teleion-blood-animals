// The right side of an animal facing local -Z is +X. Slots follow
// SIDES everywhere, including the rig, facial slips and eye shaders.
import {clamp,lerp,SIDES} from './common.mjs';

export function tuck(keys,frame){
 if(frame<keys[0][0]||frame>keys.at(-1)[0])return 0;
 let i=1;
 while(i<keys.length-1&&frame>keys[i][0])i++;
 const [t,a]=keys[i-1],[u,b]=keys[i];
 return lerp(a,b,(frame-t)/(u-t));
}

export function attention(settings,take,f,enabled=true){
 const trace=settings.attention;
 if(!enabled||!Object.hasOwn(trace.windows,take))return {};
 if(trace.source!==settings.blinks.source)throw Error('Different facial recordings');
 const event=trace.windows[take];
 return {foldRight:tuck(trace.keys,f),single:event.independent?1:0};
}

export function eyelids(state,input){
 const v=input.performance;
 const extra=[v?.closeLeft??0,v?.closeRight??0];
 const side=input.single??0;
 if(![0,...SIDES].includes(side)||!extra.every(Number.isFinite))throw RangeError('Check eyelid sides and weights');
 state.face.lids=SIDES.map((s,i)=>clamp(Math.max(extra[i],side&&s!==side?0:state.face.blink)));
 state.fold=[v?.foldLeft??0,v?.foldRight??0].map(value=>{
   if(!Number.isFinite(value))throw RangeError('Check ear weights');
   return clamp(value);
 });
}
export const blinkFor=(state,side)=>state.lids?.[side>0?1:0]??state.blink;
