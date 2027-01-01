// Water targets live in the same Y-up, -Z-forward frame as the dry rig.
// The caller owns travel and depth. Sampling never accumulates phase.
import {T,vec,quat,clamp,fract,lerp,smooth,TAU} from './common.mjs';
import {bendLinks} from './contact.mjs';

const {sin,cos,PI}=Math;
const half=PI/TAU;

// Periodic cubic Hermite interpolation. Centered differences make velocity
// continuous at every authored station, including the wrap at the catch.
function strokeAt(rows,phase){
 const n=rows.length,t=n*fract(phase),i=Math.floor(t),q=t-i;
 const prev=rows[(i+n-1)%n],a=rows[i],b=rows[(i+1)%n],next=rows[(i+1+1)%n];
 return a.map((v,k)=>lerp(v,b[k],smooth(q))+
   q*(1-q)*half*((1-q)*(b[k]-prev[k])-q*(next[k]-v)));
}

export function paddling(state,id){
 const {controls,time,face}=state,c=controls.swim;
 if(id!==c.profile)throw Error('The swim motion belongs to another profile');
 const paddle=clamp(controls.paddle??1),dive=clamp(controls.dive??0);
 const phase=controls.swimPhase??time*c.rateHz;
 if(![phase,paddle,dive].every(Number.isFinite))throw Error('Expected finite swim controls');
 const theta=TAU*phase,b=c.trunk,wave=sin(theta+b.phaseLead);
 const pulse=cos(theta+theta)*paddle;
 const sweep=paddle*lerp(1,b.diveSway,dive);
 const diving=dive*paddle;
 const energy=lerp(...b.activity,paddle);
 Object.assign(state,{swim:{paddle,dive,config:c},phase,theta,energy,
   walk:null,guide:null,signal:null,posture:null,weight:0,slope:0,advance:0,
   jump:0,rest:0,rise:0,forward:0,crouch:0,step:0,distance:0,speed:0,duty:0,
   nose:0,quick:false,fast:false,gait:'swim',
   pitchAxis:lerp(...b.pitch,dive)+b.rock*pulse+b.divePitch*diving*cos(theta),roll:b.roll*wave*sweep,
   yawAxis:b.yaw*cos(theta)*sweep,bodySway:b.sway*wave*sweep,
   arch:b.arch*pulse+b.diveBend*diving*sin(theta),bob:b.heave+b.bounce*pulse+b.pulse*state.breathing,
   earBend:b.earFold
 });
 face.yaw*=b.look;
 face.dip=lerp(...b.neck,dive)-b.nod*pulse;
 face.pitch=lerp(...b.skull,dive)+b.lift*wave*paddle;
}

// Each wrist follows an oval relative to its moving shoulder or hip. The
// free distal lever carries the sole. Only the two proximal lengths go
// through the common hinge solver. No ground anchor enters the stroke.
export function paddleLimb(p,link,hip,settings){
 const {dive,config}=p.swim,{side,fore,id,paw}=link,c=config[link.name];
 // Change phase rather than blending opposed paw positions, which would
 // cancel the stroke. The hind pair meet halfway as both legs take over.
 const lag=lerp(side>0?config.sidePhase:0,config.sidePhase*half,fore?0:dive);
 const paddle=p.swim.paddle*lerp(1,c.diveEffort,dive);
 const h=fract(p.phase+c.offset+lag);
 const phase=fract(h+c.warp*sin(TAU*h)/TAU);
 const pressure=sin(TAU*phase);
 const drive=Math.max(0,pressure)*paddle,fold=Math.max(0,-pressure)*paddle;
 const [out,down,back,angle,pitch]=strokeAt(c.stroke,phase).map((v,k)=>lerp(c.glide[k],v,paddle));
 const sign=fore?1:-1;
 link.phase={id,fore,side,sign,front:-sign,phase,duty:0,stance:0,swing:phase,
   loaded:false,pressure:0,response:0,compression:0,ankle:pitch,fold,
   splay:drive*c.fan,bend:fold*c.curl,dx:out*side,dz:back,raise:0,drive};
 const meta=bendLinks(link,settings).at(-1);
 hip.z+=c.scapula*back;
 const wrist=hip.clone().add(vec(side*out,-down,back));
 const target=wrist.clone().addScaledVector(vec(0,-cos(angle),sin(angle)),meta);
 const q=quat().setFromEuler(new T.Euler(pitch,-side*c.blade*drive,side*c.feather*fold,'YXZ'));
 paw.free(link.phase,target,q);
 Object.assign(link,{hip,wrist,foot:paw.foot,toeRotation:paw.toeRotation});
}

export function paddleTail(p,t){
 const {paddle,dive,config}=p.swim,c=config.tail;
 const phase=p.theta-TAU*(c.phase+c.cycles*t);
 const gain=lerp(c.rootGain,1,t);
 return {
   pitch:lerp(...c.basePitch,dive)+c.tipPitch*t+gain*lerp(1,c.diveGain,dive)*lerp(...c.vertical,paddle)*sin(phase),
   yaw:p.yawAxis*(1-t)+gain*lerp(1,c.diveSway,dive)*lerp(...c.lateral,paddle)*cos(phase)
 };
}
