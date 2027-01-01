import {T,vec,quat,clamp,lerp,ramp,smooth,Y,TAU} from './common.mjs';
import {channels,positive,block,poseActor,jointPosition} from './acting.mjs';
import {pushConstraint} from './clearance.mjs';
import {articulation} from './articulation.mjs';

export const anchors=['root','back','chest','head','mouth','nose','eyes','tail','left','right'];
export const modes=['walk','trot','run'];
function requireValue(condition,path){
 if(!condition)throw Error('Check '+path);
}
const record=o=>o&&typeof o==='object'&&!Array.isArray(o);
const number=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
const list=(o,max,lo=0)=>Array.isArray(o)&&o.length<=max&&o.length>=lo;
const readable=(o,max)=>typeof o==='string'&&o.trim().length>0&&o.length<=max;
const identifier=v=>typeof v==='string'&&/^[a-z][a-z0-9_-]{0,47}$/.test(v)&&!Object.hasOwn(Object.prototype,v);
export function validate(story,settings){
 const c=settings.acting.limits;
 const vector=(v,n=3)=>list(v,n,n)&&v.every(x=>number(x,-c.maxPosition,c.maxPosition));
 const clock=t=>number(t,0,c.maxSeconds);
 const ids=new Set(),people=new Set();
 const check=requireValue;
 const register=(row,label)=>{
   check(record(row)&&identifier(row.id)&&!ids.has(row.id),label+' ID');
   ids.add(row.id);
 };
 check(record(story)&&story.version===1,'story format version');
 check(readable(story.title,c.maxTitle),'film title');
 check(!story.subtitle||readable(story.subtitle,c.maxText),'subtitle');
 check(list(story.cast,c.actors,1),'cast');
 check(list(story.props,c.props),'props');
 check(list(story.shots,c.shotCount,1),'shot list');
 check(Object.hasOwn(settings.woods.sky,story.light),'light');
 for(const a of story.cast){
   register(a,'actor');people.add(a.id);
   const p=settings.profiles[a.species];
   check(Object.hasOwn(settings.profiles,a.species)&&Number.isInteger(a.coat)&&a.coat>=0&&a.coat<p.styles.length,a.id+' species or coat');
   check(Object.hasOwn(settings.finish.coats,a.finish),a.id+' fur finish');
   check(number(a.scale,c.minScale,c.maxScale)&&vector(a.start),a.id+' scale or start');
   check(number(a.transfer??1,0,1)&&clock(a.delay??0),a.id+' clock or motion fit');
   check(list(a.moves,c.points)&&list(a.gestures,c.keys),a.id+' cue lists');
   let last=0;
   for(const cue of a.moves){
     check(record(cue)&&clock(cue.at)&&clock(cue.end)&&cue.at>=last&&cue.end-cue.at>=c.minDuration,a.id+' move timing');
     check(vector(cue.to)&&modes.includes(cue.gait),a.id+' destination or gait');
     last=cue.end;
   }
   last=-1;
   for(const k of a.gestures){
     check(record(k)&&clock(k.at)&&k.at>last,a.id+' gesture order');
     for(const [key,v] of Object.entries(k)){
       if(key==='at')continue;
       check(channels.includes(key)&&number(v,positive.includes(key)?0:-1,1),a.id+' gesture '+key);
     }
     last=k.at;
   }
 }
 for(const p of story.props){
   register(p,'prop');
   check(p.kind==='acorn'&&vector(p.origin)&&number(p.radius,c.minRadius,c.maxRadius),p.id+' shape');
   check(clock(p.at)&&clock(p.stop)&&p.stop>p.at&&vector(p.rest,2)&&p.origin[1]>p.radius,p.id+' drop');
   check(number(p.spin??0,-c.maxPosition,c.maxPosition),p.id+' initial spin');
   let available=p.stop;
   if(p.pass){
     const m=p.pass;
     check(people.has(m.by)&&clock(m.at)&&m.at>=p.stop&&clock(m.release)&&m.at<m.release&&clock(m.stop)&&m.stop>m.release&&vector(m.to,2),p.id+' nudge');
     available=m.stop;
   }
   if(p.take)check(people.has(p.take.by)&&clock(p.take.at)&&p.take.at>=available,p.id+' pickup');
 }
 function camera(v){
   if(vector(v))return true;
   if(!record(v)||!vector(v.offset)||typeof v.follow!=='string')return false;
   const parts=v.follow.split('.');
   if(!ids.has(parts[0])||!number(v.damp??0,0,c.maxDamping)||(v.damp&&people.has(parts[0])))return false;
   return people.has(parts[0])?parts.length===2&&anchors.includes(parts[1]):parts.length===1;
 }
 const cuts=new Set();
 let total=0;
 for(const shot of story.shots){
   check(record(shot)&&identifier(shot.id)&&!cuts.has(shot.id),'unique shot ID');
   cuts.add(shot.id);
   const id=shot.id;
   check(readable(shot.title,c.maxTitle)&&readable(shot.note,c.maxText),id+' text');
   check(clock(shot.from)&&clock(shot.to)&&shot.to>shot.from&&number(shot.duration,c.minDuration,c.maxDuration),id+' time');
   check(camera(shot.eye)&&camera(shot.target)&&(!shot.endEye||camera(shot.endEye))&&(!shot.endTarget||camera(shot.endTarget)),id+' camera');
   check((!shot.focus||camera(shot.focus))&&(!shot.endFocus||camera(shot.endFocus)),id+' focus point');
   check(number(shot.lens,c.minLens,c.maxLens)&&number(shot.endLens??shot.lens,c.minLens,c.maxLens),id+' field of view');
   check(Object.hasOwn(settings.woods.sky,shot.light??story.light),id+' light');
   if(shot.trim!==undefined){
     check(list(shot.trim,2,2)&&shot.trim.every(x=>number(x,0,1))&&shot.trim[1]>shot.trim[0],id+' camera interval');
   }
   check(number(shot.aperture??1,0,2)&&number(shot.ease??1,0,1),id+' lens or easing');
   total+=shot.duration;
 }
 check(total<=c.maxSeconds,'total duration');
 return story;
}

// A cut retains the original time interval for an unedited camera move.
// Use the same curve across both sides, even with two moving anchors.
export function cameraProgress(shot,u){
 const q=shot.trim?lerp(shot.trim[0],shot.trim[1],u):u;
 return lerp(q,smooth(q),shot.ease??1);
}

export function timeline(doc){
 let duration=0;
 const shots=doc.shots.map((shot,index)=>{
   const start=duration;
   duration+=shot.duration;
   return {start,end:duration,index,shot};
 });
 function sample(seconds){
   if(!Number.isFinite(seconds))throw Error('Expected a finite time');
   const t=clamp(seconds,0,duration);
   const item=shots.find(s=>t<s.end)??shots.at(-1);
   const {start,shot}=item;
   const u=clamp((t-start)/shot.duration);
   const time=lerp(shot.from,shot.to,u);
   return {...item,t,u,time,mix:cameraProgress(shot,u),light:shot.light??doc.light};
 }
 return {duration,shots,sample};
}

export function view(item,locate){
 const {shot,mix}=item;
 const point=a=>Array.isArray(a)?vec(...a):locate(a.follow,a.damp).add(vec(...a.offset));
 const blend=(a,b)=>b?point(a).lerp(point(b),mix):point(a);
 const eye=blend(shot.eye,shot.endEye),target=blend(shot.target,shot.endTarget);
 if(eye.distanceToSquared(target)<Number.EPSILON)throw Error('Camera coincides with target');
 const focalPoint=blend(shot.focus??shot.target,shot.endFocus??(shot.focus?null:shot.endTarget));
 const focus=focalPoint.sub(eye).dot(target.clone().sub(eye).normalize());
 return {eye,target,focus:focus>0?focus:eye.distanceTo(target),lens:lerp(shot.lens,shot.endLens??shot.lens,mix),aperture:shot.aperture??1};
}

// Analytic vertical flight with a bounded series of rebounds. Tangential
// speed is constant through the initial drop and then decays to zero.
function fall(record,c){
 const height=record.origin[1]-record.radius;
 const first=Math.sqrt(2*height/c.gravity),duration=record.stop-record.at;
 if(first>duration)throw Error('The drop of '+record.id+' needs more time');
 const air=elapsed=>{
   if(elapsed<first)return height-.5*c.gravity*elapsed*elapsed;
   let dt=elapsed-first,speed=c.gravity*first*c.bounce;
   for(let n=0;n<c.impacts;n++){
     const period=2*speed/c.gravity;
     if(dt<=period)return Math.max(0,dt*(speed-.5*c.gravity*dt));
     dt-=period;speed*=c.bounce;
   }
   return 0;
 };
 return time=>{
   const elapsed=clamp(time-record.at,0,duration);
   const ground=Math.max(0,elapsed-first),roll=duration-first;
   const distance=elapsed-.5*ground*ground/Math.max(roll,Number.EPSILON);
   return {height:air(elapsed),progress:clamp(distance/(first+.5*roll))};
 };
}

export function support(rotation,r,c){
 const up=Y.clone().applyQuaternion(rotation);
 const y=clamp(up.y,-1,1),x=Math.sqrt(1-y*y);
 let bottom=Infinity;
 for(const [h,w] of c.shell)bottom=Math.min(bottom,h*y-w*x);
 for(const [i,[h,w]] of c.cup.entries()){
   const grow=i>0&&i<=c.capRows?c.contact.scale:0;
   bottom=Math.min(bottom,h*y-(w+grow)*x);
 }
 for(const coord of c.stalk)bottom=Math.min(bottom,vec(...coord).applyQuaternion(rotation).y-c.contact.stem);
 return -bottom*r;
}

function propMotion(p,settings,socket){
 const c=settings.woods.seedBody;
 const drop=fall(p,c),r=p.radius;
 const start=vec(p.origin[0],0,p.origin[2]),m=p.pass;
 const flat=v=>vec(v[0],0,v[1]);
 const spin=(from,to,prior)=>{
   const delta=to.clone().sub(from);
   const axis=vec(delta.z,0,-delta.x).normalize();
   if(delta.lengthSq()<Number.EPSILON)return prior.clone();
   return quat().setFromAxisAngle(axis,delta.length()/r).multiply(prior);
 };
 const firstQ=quat().setFromAxisAngle(vec(0,0,1),p.spin??0);
 const constrain=pushConstraint(c,support,spin);
 const stop=m?constrain(socket(m.by,'nose',m.at,r),r,start,firstQ):flat(p.rest);
 const stopQ=spin(start,stop,firstQ);
 const push=t=>constrain(socket(m.by,'nose',t,r),r,stop,stopQ);
 const released=m?push(m.release):stop;
 const finish=p.take?socket(p.take.by,'mouth',p.take.at,r):m?flat(m.to):stop;
 const releaseQ=spin(stop,released,stopQ);
 const pickupQ=spin(released,finish,releaseQ);
 return (t,locate)=>{
   const descent=drop(t);
   let at=start.clone().lerp(stop,descent.progress),rotation=spin(start,at,firstQ);
   let action=t<p.at?'hanging':t<p.stop?'falling':'rest';
   if(m&&t>=m.at){
     if(t<m.release){
       at=push(t);
       rotation=spin(stop,at,stopQ);action='push';
     }else{
       const f=clamp((t-m.release)/(m.stop-m.release));
       at=released.clone().lerp(finish,1-(1-f)*(1-f));rotation=spin(released,at,releaseQ);
       action=f<1?'return':'rest';
     }
   }else if(p.take&&!m){
     at=start.clone().lerp(finish,descent.progress);rotation=spin(start,at,firstQ);
   }
   const floor=support(rotation,r,c);
   const h=descent.height;
   at.y=lerp(floor,r,ramp(0,r,h))+h;
   if(p.take&&t>=p.take.at){
     const k=ramp(0,c.final,t-p.take.at);
     const socketNow=socket(p.take.by,'mouth',t,r,true);
     at.lerp(socketNow,k);at.y=Math.max(at.y,floor);
     rotation=p.take&&m?pickupQ.clone():rotation;
     action='carry';
   }
   return {position:at,rotation,action,floor};
 };
}

// Compile the interactions against lightweight copies of the bone chains.
// This keeps seeks pure, even when a contact endpoint depends on a future pose.
export function castPerformance(story,settings,animals){
 validate(story,settings);
 const clock=timeline(story),cast=new Map(),props=new Map();
 for(const a of story.cast){
   const animal=animals.get(a.id),s=settings.profiles[a.species];
   if(!animal||animal.asset.id!==a.species)throw Error('Mismatched cast for '+a.id);
   const shadow={s,root:new T.Group(),rig:articulation(s,animal.asset,settings)};
   const cues=block(a,settings),take=story.props.find(p=>p.take?.by===a.id);
   const track=t=>{
     const cue=cues(t);
     if(take&&t>=take.take.at)cue.input.grip=take.radius/a.scale;
     return cue;
   };
   cast.set(a.id,{actor:a,animal,shadow,track});
 }
 function socket(id,name,t,r,carry=false){
   const {actor,track,shadow,animal}=cast.get(id);
   poseActor(shadow,actor,track(t),'sample');
   const point=jointPosition(shadow,name);
   const head=shadow.rig.pose.drive.head;
   const dir=vec(0,0,-1).transformDirection(head).transformDirection(shadow.root.matrixWorld);
   dir.y=0;dir.normalize();
   const seed=settings.woods.seedBody;
   const distance=name==='mouth'?r*seed.grip:r+actor.scale*settings.acting.gesture.noseForward;
   point.addScaledVector(dir,distance);
   point.y=carry?point.y-r*seed.seat:0;
   if(name!=='nose')return point;
   const nose=animal.face.nose,patch=nose.userData.bind;
   const frame=shadow.root.matrixWorld.clone().multiply(head);
   const probes=[];
   for(let j=0;j<patch.length;j+=3*seed.contact.stride)
     probes.push(vec().fromArray(patch,j).add(nose.position).applyMatrix4(frame));
   return {point,dir,probes};
 }
 for(const prop of story.props)props.set(prop.id,propMotion(prop,settings,socket));
 function locateAt(time,name,damp=0,players=null,objects=null){
     const [id,part]=name.split('.');
     if(cast.has(id)){
       if(players)return jointPosition(players.get(id).animal,part);
       const {actor,track,shadow}=cast.get(id);
       poseActor(shadow,actor,track(time),'sample');
       return jointPosition(shadow,part);
     }
     if(!props.has(id))throw Error('Unavailable target '+name);
     if(!damp)return (objects?.get(id)??props.get(id)(time)).position.clone();
     // Zero-phase smoothing of a prop-follow camera. A symmetric window
     // anticipates a bounce, and gives the same view after a random seek.
     const n=settings.acting.limits.shutterTaps,pos=vec();
     let total=0;
     for(let i=-n;i<=n;i++){
       const w=.5+.5*Math.cos(Math.PI*i/(n+1));
       total+=w;
       pos.addScaledVector(props.get(id)(time+damp*i/n).position,w);
     }
     return pos.divideScalar(total);
 }
 function sample(seconds,method='sample'){
   const item=clock.sample(seconds),time=item.time;
   const objects=new Map(),players=new Map();
   for(const [id,{actor,track,animal}] of cast){
     const cue=track(time);
     const pose=poseActor(animal,actor,cue,method);
     players.set(id,{actor,animal,cue,pose});
   }
   const locate=(name,damp=0)=>locateAt(time,name,damp,players,objects);
   for(const [id,track] of props)objects.set(id,track(time,locate));
   return {...item,players,objects,locate,camera:view(item,locate)};
 }
 return {clock,cast,props,sample,locateAt};
}
