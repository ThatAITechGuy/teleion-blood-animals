// Performance controls only alter the authored rig when a director supplies
// a cue. A cut or a seek never advances an independent actor clock.
import {walkPlan,advance,home} from './footfall.mjs';
import {clamp,lerp,ramp,TAU,vec} from './common.mjs';

export function direct(state,input,s,config){
 const v=input.performance;
 if(!v)return state;
 const g=config.gesture,f=state.face,p=state;
 const lower=g.individual[input.profile]??g.lower;
 const lean=v.lower,hold=clamp(lean+Math.abs(v.nudge));
 const breath=p.breathing*(1-hold);
 const focus=1-(1-g.steady)*lean;
 const listening=v.ears;
 p.nose=lean;
 p.sniff=f.sniff=lean*(.5+.5*Math.sin(TAU*g.nosePulse*p.time));
 f.yaw=s.gait.look*(g.turn*v.x+g.breathYaw*Math.sin(p.time)*(1-hold));
 f.pitch=g.idle+v.y*g.pitch*focus-lean*lower.pitch+g.breath*breath+
   g.noseTilt*p.sniff*(1-hold)+(f.pitch-g.idle)*p.energy;
 f.dip=v.y*g.neck*focus-lean*lower.neck+g.breath*breath+(f.dip-g.breath*breath)*p.energy;
 f.roll=v.tilt*g.headRoll;
 if(input.headPose){
   f.yaw=input.headPose.yaw;f.pitch=input.headPose.pitch;
   if(!Number.isFinite(f.yaw+f.pitch))throw RangeError('Invalid head orientation');
   f.dip=f.pitch*g.neck/g.pitch;
 }
 f.gazeX=clamp(v.eyeX*g.eyes+(v.eyeX-v.x)*g.glance,-1,1);
 f.gazeY=clamp(v.eyeY*g.eyes-g.steady*lean,-1,1);
 f.blink=Math.max(f.blink,v.blink);
 p.earBend=listening*g.earBend;
 p.earTurn=g.earTurn*v.x;
 p.forward=v.nudge*g.reach;
 p.pitchAxis-=lower.spine*lean;
 p.bob-=lower.chest*lean*s.fore[0][1]+v.crouch*g.tilt*s.fore[0][1];
 p.bob-=g.breath*hold*p.breathing*config.path.lateral;
 const b=config.balance;
 const rise=p.rise=clamp(v.rise??0)*(1-clamp(p.energy));
 if(rise){
   p.bob-=rise*b.sit*s.hind[0][1];
   p.pitchAxis+=rise*b.axis;
   p.forward-=rise*b.base*s.hind[0][2];
   f.dip-=rise*b.bend;
   f.pitch-=rise*b.lookDown;
 }
 p.tailSweep=v.tail*g.tailBeat;
 return p;
}

const radians=TAU/360;
const ease5=q=>q*q*q*(10+q*(-15+6*q));
export function bearing(from,to){
 const delta=(to-from)%360;
 return delta>180?delta-360:delta< -180?delta+360:delta;
}

// Integrated smoothstep velocity. The central span has constant speed.
// Both velocity and acceleration vanish at every scripted stop.
function travel(t,c){
 const x=clamp(t);
 if(x>1-c)return 1-travel(1-x,c);
 if(x>=c)return (x-.5*c)/(1-c);
 const a=x/c;
 return c*a*a*a*(1-.5*a)/(1-c);
}

function evaluate(keys,t,fields){
 const out={};
 for(const name of fields){
   const list=keys[name];
   let k=0;
   while(k<list.length&&list[k][0]<=t)k++;
   const start=list[k-1]??list[0],end=list[k]??start;
   out[name]=start===end?start[1]:lerp(start[1],end[1],ramp(start[0],end[0],t));
 }
 return out;
}

export const channels=['x','y','lower','nudge','tilt','blink','crouch','rise','ears','tail','jaw','closeLeft','closeRight','foldLeft','foldRight'];
export const positive=['lower','blink','crouch','rise','jaw','closeLeft','closeRight','foldLeft','foldRight'];
function keyframes(track){
 return Object.fromEntries(channels.map(field=>{
   const keys=track.filter(p=>p[field]!=null).map(p=>[p.at,p[field]]);
   if(!keys.length||keys[0][0]>0)keys.unshift([0,0]);
   return [field,keys];
 }));
}

function motion(spec,start,s,scale,settings,profile,transfer){
 const {path:c}=settings.acting,flow=settings.dynamics.flow,g=s.gait;
 const a=start,b=spec.to,turn=radians*bearing(a[2],b[2]),span=spec.end-spec.at;
 const length=Math.hypot(b[0]-a[0],b[1]-a[1])/scale;
 const stance=settings.mechanics.stance[profile];
 const trot=spec.gait==='trot',run=spec.gait==='run';
 const projection=settings.mechanics.projection;
 const bound=projection.strideScale[profile]??1;
 const lift=projection.clearanceScale[profile]??1;
 const walk=walkPlan(settings,profile,spec.gait,transfer);
 const stride=walk?.step??g.step*(trot?flow.trotStep:run?flow.gallopStep*bound:1);
 const duty=walk?.hind.support??(run?flow.fastDuty:trot?flow.trotDuty:flow.walkDuty);
 const cycles=Math.max(c.strideMinimum,(length+c.turnStride*Math.abs(turn))/(stride*(1-c.ramp)));
 const duration=cycles+2*c.lead;
 function origin(phase){
   const q=travel((phase-c.lead)/cycles,c.ramp);
   const yaw=-a[2]*radians-turn*q;
   return {x:lerp(a[0],b[0],q),z:lerp(a[1],b[1],q),yaw,sin:Math.sin(yaw),cos:Math.cos(yaw),q};
 }
 return time=>{
   const phase=clamp((time-spec.at)/span)*duration;
   const root=origin(phase),u=(phase-c.lead)/cycles;
   const energy=ramp(0,c.ramp,u)*ramp(1,1-c.ramp,u);
   // Feet are placed at the world position of the support midpoint.
   // Interpolation happens in the fixed world frame, then returns to body
   // coordinates. A foot at rest is therefore independent of camera speed.
   function plant(i,h,support,anchor,placement=0,leg){
     const q=clamp((h-support)/(1-support));
     const mid=phase-h+support*.5,left=origin(mid),right=origin(mid+1);
     const reference=(p,t)=>{
       const u=(t-c.lead)/cycles;
       const travel=ramp(0,c.ramp,u)*ramp(1,1-c.ramp,u);
       const rest=home(stance,i<2,Math.sign(anchor.x));
       const z=anchor.z+lerp(rest,placement,travel);
       return [(p.x-root.x)/scale+p.cos*anchor.x+p.sin*z,
         (p.z-root.z)/scale-p.sin*anchor.x+p.cos*z];
     };
     const m=reference(left,mid),n=reference(right,mid+1);
     const k=leg?advance(q,leg.swing):ease5(q);
     const x=lerp(m[0],n[0],k),z=lerp(m[1],n[1],k);
     const delta=Math.hypot(n[0]-m[0],n[1]-m[1]);
     // Very short settling steps still unload and lift before the next
     // support. Only a stationary anchor remains loaded through both phases.
     const weight=delta<=c.rest?0:Math.max(ramp(c.liftFrom,c.liftTo,delta),clamp(delta/c.liftTo)*c.shortLift);
     const fold=weight*Math.sin(Math.PI*q)**2;
     const twist=clamp(lerp(left.yaw,right.yaw,k)-root.yaw,-c.maximumAngle,c.maximumAngle);
     return {dx:x*root.cos-z*root.sin-anchor.x,dz:x*root.sin+z*root.cos-anchor.z,
       fold,raise:g.clearance*fold*(run?c.gallopLift*lift:trot?c.trotLift:(leg?.lift??1)),twist,
       loaded:h<support||weight===0};
   }
   const signal={phase,duty,speed:length*duration*energy/((1-c.ramp)*cycles*span),
     step:stride,distance:length*root.q,energy};
   return {root,signal,plant,mode:spec.gait};
 };
}

export function block(actor,settings){
 const keys=keyframes(actor.gestures),s=settings.profiles[actor.species];
 const moves=actor.moves.map((spec,i)=>motion(spec,i?actor.moves[i-1].to:actor.start,s,actor.scale,settings,actor.species,actor.transfer));
 return time=>{
   let location=actor.start,part=null;
   for(const [i,spec] of actor.moves.entries()){
     if(time<spec.at)break;
     if(time<spec.end){part=moves[i](time);break}
     location=spec.to;
   }
   const face=evaluate(keys,time,channels);
   const gaze=evaluate(keys,time+settings.acting.gesture.lookLead,['x','y']);
   const performance={...face,eyeX:gaze.x,eyeY:gaze.y};
   const root=part?.root??{x:location[0],z:location[1],yaw:-location[2]*radians};
   const input={performance,signal:part?.signal,plant:part?.plant,transfer:actor.transfer??1};
   return {time:time+(actor.delay??0),root,mode:part?.mode??'look',input};
 };
}

export function poseActor(animal,record,cue,method='seek'){
 const {root,time,mode,input}=cue;
 const obj=animal.root;
 obj.position.set(root.x,0,root.z);
 obj.rotation.y=root.yaw;
 obj.scale.setScalar(record.scale);
 obj.updateMatrixWorld(true);
 const p=method==='sample'?animal.rig.sample(time,mode,input):
   method==='seek'?animal.poseAt(time,mode,input):animal.step(time,mode,input);
 return p;
}
export function jointPosition(animal,point,offset=[0,0,0]){
 const s=animal.s,p=animal.rig.pose;
 let local;
 if(point==='nose'||point==='mouth'||point==='eyes'){
   local=vec(...s.neck.origin);
   if(point==='eyes')local.add(vec(0,s.eyes.pivot[1],s.eyes.pivot[2]));
   else {
     local.add(vec(...s.nose.center));
     if(point==='mouth')local.y-=s.nose.radii[1]*2;
   }
   local.add(vec(...offset)).applyMatrix4(p.drive.head);
 }else{
   const named={head:p.head,root:vec(),back:p.axis[Math.floor(p.axis.length/2)],tail:p.tail.at(-1)??p.axis.at(-1),
     chest:p.collar[0],left:p.links[0].foot,right:p.links[1].foot};
   if(!Object.hasOwn(named,point))throw Error('Unknown attachment '+point);
   local=named[point].clone().add(vec(...offset));
 }
 return local.applyMatrix4(animal.root.matrixWorld);
}
