// World motion and camera paths are separate from the otter's local stroke.
import {lerp,ramp,TAU,clamp} from './common.mjs';
const {sin,cos,PI}=Math;
const half=PI/TAU;
export function swimAt(t,mode,c){
 const m=c.motion,full=mode===c.modes[0],dive=mode==='Dive',rise=mode==='Rise',glide=mode==='Glide';
 const u=t*TAU/m.diveLoop, loop=half-half*cos(u);
 const sink=full?ramp(...m.down,t)-ramp(...m.up,t):glide?1:dive?loop:rise?1-loop:0;
 const ease=full?ramp(m.coast[0],m.coast[1],t)-ramp(m.coast.at(-2),m.coast.at(-1),t):glide?1:0;
 const velocity=range=>{
   const [a,b]=range,x=clamp((t-a)/(b-a));return x*(1-x)/Math.pow(half,1+1);
 };
 const tilt=full?velocity(m.up)-velocity(m.down):rise?sin(u):dive?-sin(u):0;
 const frequency=full?m.frequency:m.bankCycles*2/c.duration;
 const depth=m.depth*sink+m.heave*sin(t*frequency*TAU)*sink-m.surface;
 return {depth,pitch:tilt*m.tilt,roll:m.bank*sin(t*frequency*PI)*sink,
  paddle:lerp(1,m.glideLevel,ease),dive:sink,travel:t*m.speed,phase:t*m.cycle/c.duration};
}
export function shotAt(t,c){
 const i=c.timeline.findLastIndex(s=>s.at<=t);
 const shot=c.timeline[i],end=c.timeline[i+1]?.at??c.duration;
 const f=clamp((t-shot.at)/(end-shot.at));
 return {name:shot.name,angle:shot.from.map((a,j)=>lerp(a,shot.to[j],f))};
}

// Limit both authored shots and manual orbits to the open water over the rocks.
export function clampCameraY(y,c){
 return Math.max(y,c.scene.floor+c.camera.clearance);
}
