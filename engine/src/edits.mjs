// Data-only edits. Every command can be undone by restoring a document and
// a time. The camera and performance are derived from this state on demand.
import {timeline,validate,cameraProgress} from './sequence.mjs';
import {channels,block} from './acting.mjs';
import {clamp,lerp,vec,TAU} from './common.mjs';

export const copy=o=>structuredClone(o);
export function uniqueId(rows,stem){
 const ids=new Set(rows.map(r=>r.id));
 const name=stem.slice(0,36);
 for(let i=1;i<=ids.size+1;i++)if(!ids.has(name+i))return name+i;
 throw Error('Choose another name');
}
export function initialStory(settings,species='fox'){
 const c=settings.acting.edit.intro;
 return {version:1,title:'The clearing',subtitle:'A woodland study',light:'autumn',props:[],
    cast:[{id:species,species,coat:0,finish:'field',scale:1,start:[0,0,settings.acting.edit.direct.turn],
      gestures:[{at:0,x:0,y:0},{at:c.duration*.57,x:.61,y:.47,tilt:-.31},{at:c.duration,x:.17,y:0}],moves:[]}],
    shots:[{id:'opening',title:'First light',from:0,to:c.duration,duration:c.duration,
      eye:copy(c.offset),target:copy(c.target),lens:c.lens,aperture:c.aperture,note:'An animal looks past the trees.'}]};
}
export function editHistory(settings){
 const past=[],future=[],limit=settings.acting.edit.history;
 const snapshot=(doc,at)=>({doc,at});
 function commit(prev,t){
   past.push(snapshot(prev,t));
   if(past.length>limit)past.shift();
   future.length=0;
 }
 function move(from,to,doc,t){
   if(!from.length)return null;
   to.push(snapshot(doc,t));
   return from.pop();
 }
 return {commit,back:(doc,t)=>move(past,future,doc,t),forward:(doc,t)=>move(future,past,doc,t),
   get canUndo(){return past.length>0},get canRedo(){return future.length>0}};
}
// Return editable endpoints for a trimmed move. When both ends follow
// one anchor we preserve the attachment. Mixed anchors use their exact
// world coordinates at the two cut times.
export function cameraEnds(shot,locateAt){
 if(!shot.trim)return shot;
 const result=copy(shot);
 delete result.trim;
 for(const key of ['eye','target','focus','lens']){
   const end='end'+key[0].toUpperCase()+key.slice(1);
   if(shot[end]==null)continue;
   const a=shot[key]??shot.target,b=shot[end];
   function at(u){
     const t=u?shot.to:shot.from,q=cameraProgress(shot,u);
     if(q===0)return copy(a);
     if(q===1)return copy(b);
     if(key==='lens')return lerp(a,b,q);
     const vector=p=>Array.isArray(p)?p:locateAt(t,p.follow,p.damp).add(vec(...p.offset)).toArray();
     const mix=(x,y)=>x.map((v,k)=>lerp(v,y[k],q));
     if(a.follow&&a.follow===b.follow&&(a.damp??0)===(b.damp??0))
       return {...a,offset:mix(a.offset,b.offset)};
     return mix(vector(a),vector(b));
   }
   result[key]=at(0);result[end]=at(1);
 }
 return result;
}
export function changeShots(doc,frame,op,settings,locateAt){
 const {index:i,u}=frame,s=copy(frame.shot);
 const list=doc.shots,old=list[i],last=list.length-1;
 let next=i,fraction=u;
 if(op==='delete'){
   if(!last)throw Error('A film needs one shot. Add your next shot first.');
   list.splice(i,1);next=Math.min(i,last-1);fraction=0;
 }else if(op==='earlier'||op==='later'){
   next=clamp(i+(op==='earlier'?-1:1),0,last);
   const [move]=list.splice(i,1);list.splice(next,0,move);
 }else if(op==='duplicate'||op==='split'||op==='extend'){
   const other=copy(old);
   other.id=uniqueId(list,s.id.replace(/[0-9]+$/,'')||'shot');
   other.title=s.title.slice(0,settings.acting.limits.maxTitle-2)+' Ⅱ';
   if(op==='split'){
     const min=settings.acting.limits.minDuration;
     if(Math.min(u,1-u)*s.duration<min)throw Error('Move the playhead away from the cut to split this shot.');
     other.from=old.to=frame.time;
     old.duration=s.duration*u;other.duration=s.duration-old.duration;
     const [a,b]=s.trim??[0,1];
     const cut=lerp(a,b,u);
     old.trim=[a,cut];other.trim=[cut,b];
     fraction=0;
   }else if(op==='extend'){
     if(s.trim){
       const name=other.id,title=other.title;
       Object.assign(other,cameraEnds(s,locateAt),{id:name,title});
       delete other.trim;
     }
     const span=s.to-s.from;
     other.from=s.to;other.to=s.to+span;
     for(const key of ['eye','target','focus','lens']){
       const end='end'+key[0].toUpperCase()+key.slice(1);
       if(other[end]!=null)other[key]=other[end];
       delete other[end];
     }
     other.note='The scene continues.';fraction=0;
   }
   next=i+1;list.splice(next,0,other);
 }else throw Error('Unknown shot change');
 const newItem=timeline(doc).shots[next];
 return newItem.start+newItem.shot.duration*fraction;
}
export function cueAt(actor,t,settings,changes){
 const e=settings.acting.edit,d=e.digits,at=+t.toFixed(d);
 const find=v=>actor.gestures.find(k=>Math.abs(k.at-v)<e.epsilon);
 let row=find(at);
 const prior=block(actor,settings)(t).input.performance;
 if(!row){row={at};actor.gestures.push(row)}
 for(const [key,value] of Object.entries(changes)){
   if(!channels.includes(key)||!Number.isFinite(value))throw Error('Unknown pose control');
   const previous=[...actor.gestures].reverse().find(k=>k.at<at&&key in k);
   const guard=+(at-e.direct.cueSpan).toFixed(d);
   if(guard>0&&(!previous||previous.at<guard)){
     const keyframe=find(guard);
     if(keyframe)keyframe[key]=prior[key];
     else actor.gestures.push({at:guard,[key]:prior[key]});
   }
   row[key]=value;
 }
 actor.gestures.sort((a,b)=>a.at-b.at);
}
export function addMove(actor,spec,settings){
 const {at,end}=spec;
 if(![at,end,...spec.to].every(Number.isFinite)||end-at<settings.acting.limits.minDuration)
   throw Error('The end of the move must follow its start.');
 if(actor.moves.some(m=>at<m.end&&end>m.at))throw Error('This interval already has movement. Adjust the existing move or choose a later time.');
 actor.moves.push(spec);actor.moves.sort((a,b)=>a.at-b.at);
}
export function addActor(doc,species,settings){
 const a=initialStory(settings,species).cast[0];
 a.id=uniqueId([...doc.cast,...doc.props],species);
 const i=doc.cast.length;
 a.start=[(i%2?1:-1)*Math.ceil(i/2)*settings.acting.edit.direct.spread,
    -Math.floor(i/2)*settings.acting.edit.direct.spread,i%2?-90:90];
 doc.cast.push(a);return a.id;
}

export function inspect(doc,settings){
 validate(doc,settings);
 const max=settings.acting.limits.maxSource;
 if(new TextEncoder().encode(JSON.stringify(doc)).byteLength>max)throw Error('Story too large');
 return timeline(doc);
}
export function cameraControl(canvas,down,base,next,cfg){
 const drag=new Map();
 const size=()=>Math.min(canvas.clientWidth,canvas.clientHeight);
 const distance=()=>{
   const [a,b]=Array.from(drag.values());
   return a&&b?Math.hypot(a[0]-b[0],a[1]-b[1]):0;
 };
 function apply(dx=0,dy=0,zoom=1,pan=false){
   const ref=base();
   if(!ref)return;
   const target=ref.target.clone(),d=ref.eye.clone().sub(target),r=d.length();
   const az=Math.atan2(d.x,d.z),el=Math.asin(clamp(d.y/r,-1,1));
   const limit=TAU/4-cfg.endStop;
   const orbit=pan?az:az-dx*cfg.angle,pitch=pan?el:clamp(el+dy*cfg.angle,-limit,limit);
   const range=clamp(r*zoom,cfg.minDistance,cfg.maxDistance);
   const offset=vec(Math.sin(orbit)*Math.cos(pitch),Math.sin(pitch),Math.cos(orbit)*Math.cos(pitch));
   if(pan){
     const right=vec(Math.cos(az),0,-Math.sin(az)),up=offset.clone().cross(right);
     const delta=2*r*Math.tan(ref.lens*TAU/720)/Math.max(size(),1);
     target.addScaledVector(right,-dx*delta).addScaledVector(up,dy*delta);
   }
   next({eye:offset.multiplyScalar(range).add(target).toArray(),target:target.toArray(),lens:ref.lens});
 }
 canvas.addEventListener('contextmenu',e=>e.preventDefault());
 canvas.addEventListener('pointerdown',e=>{
   if(!down())return;
   drag.set(e.pointerId,[e.clientX,e.clientY]);canvas.setPointerCapture(e.pointerId);
 });
 for(const key of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(key,e=>drag.delete(e.pointerId));
 canvas.addEventListener('pointermove',e=>{
   const b=drag.get(e.pointerId);
   if(!b)return;
   const old=distance(),dx=e.clientX-b[0],dy=e.clientY-b[1];
   drag.set(e.pointerId,[e.clientX,e.clientY]);
   if(drag.size===1)apply(dx,dy,1,e.shiftKey||(e.buttons&2)!==0);
   else if(old&&distance())apply(0,0,old/distance());
 });
 canvas.addEventListener('wheel',e=>{
   e.preventDefault();if(down())apply(0,0,Math.exp(e.deltaY*cfg.wheel));
 },{passive:false});
}
