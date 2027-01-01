import {signalAt} from './signals.mjs';
import {vec,TAU} from './common.mjs';

const degrees=(y,x)=>Math.atan2(y,x)*360/TAU;
const tip=link=>link.paw.digits[Math.floor(link.paw.digits.length/2)].tip;

// Direction cosines along the stripe. The common projection factor
// cancels when the two lengths are divided.
export function along(r,c){
 const at=k=>c.carry*(r[k+'_x']+r.slope*r[k+'_y']);
 const a=at('tail'),b=at('nose'),p=at('fore');
 const length=b-a;
 if(![p,length].every(Number.isFinite)||length<c.minBody||length>c.maxBody)throw Error('Uncertain projected body axis');
 return {position:(p-(a+b)/2)/length,length};
}

export const tracks=c=>c?.kind==='trail'||c?.kind==='flight'||c?.kind==='walk';
export const bearingParts={skull:'headSlope',tail:'trunkHeight',nose:'trackingDrop',inner:'brushInner',outer:'brushOuter',upper:'dorsal'};
export const sourceFields={upper:['rearEdge','frontEdge'],skull:['ear','tip']};
const suffix=part=>part[0].toUpperCase()+part.slice(1);
export const toeKey=part=>'trail'+suffix(part);
export const heightKey=part=>'rise'+suffix(part);
export function recorded(r,c){
 if(tracks(c)){
   if(!(r.span>0&&Number.isFinite(r.origin)))throw Error('Missing body track');
   const out={};
   for(const k of c.parts){
     if(r[k+'_x']==null)continue;
     out[toeKey(k)]=c.carry*(r[k+'_x']-r.origin)/r.span;
     if(c.kind==='flight'){
       const floor=r[k+'_ground'],y=r[k+'_y'];
       if(![floor,y].every(Number.isFinite))throw Error('Missing swing height');
       out[heightKey(k)]=(floor-y)/r.span;
     }
   }
   if(c.kind==='walk'){
     for(const [marker,key] of Object.entries(bearingParts)){
       if(marker==='upper'||marker==='skull'||marker==='tail')continue;
       if(r[marker+'_y']!=null){
         if(!Number.isFinite(r.tail_y))throw Error('No tail-base reading');
         out[key]=(r[marker+'_y']-r.tail_y)/r.span;
       }
     }
     if(r.ear_y!=null)out.headSlope=degrees(r.tip_y-r.ear_y,c.carry*(r.tip_x-r.ear_x));
     if(r.tail_y!=null){
       if(!Number.isFinite(r.ground))throw Error('Missing ground estimate');
       out.trunkHeight=(r.ground-r.tail_y)/r.span;
     }
     if(r.frontEdge_y!=null)out.dorsal=degrees(r.rearEdge_y-r.frontEdge_y,r.frontEdge_x-r.rearEdge_x);
   }
   return out;
 }
 if(c.kind==='stripe')return {crossing:along(r,c).position};
 const h=c.carry,span=h*(r.nose_x-r.tail_x);
 if(!(span>0))throw Error('Check facing direction and head markers');
 if(c.kind==='travel'){
   const center=(r.nose_x+r.tail_x)/2,values={};
   for(const [key,x,y] of [['fore','front','liftFront'],['hind','hind','liftHind']]){
     if(r[key+'_x']==null)continue;
     values[x]=h*(r[key+'_x']-center)/span;
     values[y]=(c.floor+c.gradient*r[key+'_x']-r[key+'_y'])/span;
   }
   return values;
 }
 const data={muzzle:(r.nose_y-r.withers_y)/span};
 if(r.back_x!=null)data.back=degrees(r.withers_y-r.back_y,-h*(r.back_x-r.withers_x));
 if(r.hock_x!=null)data.hock=-h*(r.hock_x-r.tail_x)/span;
 if(r.hock_y!=null&&r.back_y!=null)data.hockHeight=(r.hock_y-r.back_y)/span;
 if(r.end_x!=null)data.rearAngle=degrees(h*(r.end_x-r.hock_x),r.end_y-r.hock_y);
 if(r.toe_x!=null){
   data.frontAngle=degrees(r.toe_y-r.carpus_y,h*(r.toe_x-r.carpus_x));
   data.reach=h*(r.toe_x-r.withers_x)/span;
   data.wristHeight=(r.carpus_y-r.withers_y)/span;
 }
 return data;
}

// Intersect the projected chain, retaining its own depth at the crossing.
// Each section lies a fixed number of source pixels behind the tail base.
export function brushAt(tail,offset){
 const z=tail[0].z+offset;
 const i=tail.findIndex(t=>t.z>=z);
 if(i<=0)throw Error('Missing tail section');
 const a=tail[i-1],b=tail[i];
 return a.clone().lerp(b,(z-a.z)/(b.z-a.z));
}

export function projected(p,s,c){
 if(tracks(c)){
   const points=Object.fromEntries(c.parts.map((k,i)=>[k,[tip(p.links[i])]]));
   const metrics={};
   for(const k of c.parts){
     metrics[toeKey(k)]=-points[k][0].z/c.span;
     if(c.kind==='flight')metrics[heightKey(k)]=(points[k][0].y-c.neutral)/c.span;
   }
   if(c.kind==='walk'){
     // Pose time starts at zero for the recorded walk. The camera scale
     // changes over the shot, independently of the articulated tail.
     const sample=c.marks[Math.round(p.state.time*c.rate)];
     const root=p.tail[0];
     const mouth=vec(...s.neck.origin).add(vec(...s.nose.center)).applyMatrix4(p.drive.head);
     const ear=p.ears[c.carry>0?1:0][0];
     points.skull=[ear,mouth];points.tail=[root];
     metrics.headSlope=degrees(ear.y-mouth.y,ear.z-mouth.z);
     metrics.trunkHeight=root.y/c.span;
     points.nose=[mouth];
     metrics.trackingDrop=(root.y-mouth.y)/c.span;
     for(const [k,dx] of Object.entries(c.offsets)){
       const point=brushAt(p.tail,dx*c.span/sample.span);
       points[k]=[point];
       metrics[bearingParts[k]]=(root.y-point.y)/c.span;
     }
     const [rear,front]=points.upper=[c.back,c.shoulder].map(v=>vec(...v.point).applyMatrix4(p.drive[v.driver]));
     metrics.dorsal=degrees(front.y-rear.y,rear.z-front.z);
   }
   return {points,metrics};
 }
 const nose=vec(...s.neck.origin).add(vec(...s.nose.center)).applyMatrix4(p.drive.head);
 const tail=p.tail[0],span=tail.z-nose.z,front=p.links[0],hind=p.links[2];
 const f=tip(front),r=tip(hind),w=front.wrist,h=hind.wrist,e=hind.foot;
 if(c.kind==='travel'){
   const center=.5*(nose.z+tail.z);
   return {metrics:{front:(center-f.z)/span,hind:(center-r.z)/span,liftFront:f.y/span,liftHind:r.y/span},
    points:{fore:[f],hind:[r]}};
 }
 if(c.kind==='stripe'){
   const digits=front.paw.digits;
   const pad=digits[Math.floor(digits.length/2)].pad;
   const center=front.foot.clone().lerp(pad,c.padFraction);
   return {metrics:{crossing:((nose.z+tail.z)/2-center.z)/span},points:{fore:[center]}};
 }
 const back=vec(...c.back).applyMatrix4(p.drive[c.spine]),collar=vec(...c.withers).applyMatrix4(p.drive[c.neck]);
 return {metrics:{
   frontAngle:degrees(w.y-f.y,w.z-f.z),rearAngle:degrees(h.z-e.z,h.y-e.y),
   back:degrees(back.y-collar.y,back.z-collar.z),reach:(collar.z-f.z)/span,
   hock:(h.z-tail.z)/span,hockHeight:(back.y-h.y)/span,wristHeight:(collar.y-w.y)/span,muzzle:(collar.y-nose.y)/span},
   points:{fore:[w,f],hind:[h,e],extension:[h,tail],drop:[h,back],back:[back,collar],head:[collar,nose]}};
}

export function setup(data,clips,id,index=0){
 const sequence=data.sequences[id],c=data.sets[sequence.set];
 const targets=[sequence.baseline,sequence.variants[index]].map(spec=>{
   const clip=clips.find(v=>v.id===spec.clip);
   if(!clip||clip.take!==c.sha256||clip.species!==sequence.species)throw Error('Wrong recording for this chart');
   return {...spec,record:clip};
 });
 const {fps,start,frames}=targets[0].record;
 const end=start+frames.length-1;
 if(!targets.every(({record:r})=>r.start===start&&r.fps===fps&&r.frames.length===frames.length))
   throw Error('Mismatched frame ranges');
 const marks=new Map(c.marks.map(row=>[row.frame,recorded(row,c)]));
 function input(frame,column){
   if(!Number.isInteger(frame)||frame<start||frame>end)throw Error('Invalid frame');
   const item=targets[column],time=(frame-start)/fps,clip=item.record;
   const signal=signalAt(clip,time);
   return [time,clip.action,{signal,transfer:item.weight,guide:false}];
 }
 function sample(animal){
   const curves=[];
   for(let frame=start;frame<=end;frame++){
     const values=targets.map((target,i)=>projected(animal.rig.sample(...input(frame,i)),animal.s,c).metrics);
     curves.push({frame,values,observed:marks.get(frame)??{}});
   }
   const rows=sequence.metrics.map(key=>{
     const points=curves.filter(r=>r.frame>=c.start&&r.observed[key]!=null);
     if(!points.length)throw Error('No visible landmarks');
     const errors=targets.map((_,j)=>points.reduce((sum,r)=>sum+Math.abs(r.values[j][key]-r.observed[key]),0)/points.length);
     if(!errors.every(Number.isFinite))throw Error('Invalid comparison');
     return {key,count:points.length,errors};
   });
   return {curves,rows};
 }
 return {sequence,c,targets,start,end,fps,marks,input,sample};
}
