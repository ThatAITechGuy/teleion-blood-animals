/** Added in the Teleion fork: the Blood walker moves the bones, and this engine keeps the muscle, fat, skin and fur.
 *  walker: {matrices, scale, contacts} from walker.mjs, in metres. Everything here is in the profile's own units. */
import {T,vec,mat,quat,clamp,lerp,smooth,SIDES} from './common.mjs';
import {curveLinks} from './contact.mjs';
const PELVIS=0,BACK=1,CHEST=2,NECK=3,NECK2=4,HEAD=5,LEG=13;
const part=()=>({m:mat(),q:quat()});
const bones=Array.from({length:29},part),scratch=vec(),one=vec(1,1,1);
function read({matrices,scale}){
 bones.forEach((b,i)=>{b.m.fromArray(matrices,i*16);b.m.elements[12]/=scale;b.m.elements[13]/=scale;b.m.elements[14]/=scale;b.q.setFromRotationMatrix(b.m)});
}
/** Moves a resting point with two bones at once and turns it by the blend of both. */
function between(out,rest,a,b,t){
 const p=rest.clone().applyMatrix4(bones[a].m).lerp(scratch.copy(rest).applyMatrix4(bones[b].m),t),q=bones[a].q.clone().slerp(bones[b].q,t);
 out.compose(p,q,one).multiply(mat().makeTranslation(-rest.x,-rest.y,-rest.z));
 return p;
}
export function follow(pose,s,asset,settings,walker){
 read(walker);pose.free=true;
 const {mesh:m}=settings.material,{drive}=pose,rear=s.hind[0][2],front=lerp(rear,s.fore[0][2],.85),middle=(rear+s.fore[0][2])/2;
 const oldHead=drive.head.clone(),tailZ=s.tail.base[2],near=Math.round(clamp((tailZ/m.torsoSpan+1)/2)*m.bodyCount),oldRump=drive['axis'+near].clone();
 const [height,curve]=s.spine;
 for(let i=0;i<=m.bodyCount;i++){
   const z=lerp(-m.torsoSpan,m.torsoSpan,i/m.bodyCount),u=z/m.torsoSpan,rest=vec(0,height+curve*(1-u*u),z);
   pose.axis[i]=z>middle?between(drive['axis'+i],rest,BACK,PELVIS,smooth((z-middle)/(rear-middle))):between(drive['axis'+i],rest,BACK,CHEST,smooth((middle-z)/(middle-front)));
 }
 const base=vec(...s.neck.base),end=vec(...s.neck.origin);
 for(let i=0;i<=m.neckCount;i++){
   const f=i/m.neckCount,rest=base.clone().lerp(end,f);
   pose.collar[i]=f<.25?between(drive['neck'+i],rest,CHEST,NECK,.5+f*2):f<.6?between(drive['neck'+i],rest,NECK,NECK2,smooth((f-.25)/.35)):between(drive['neck'+i],rest,NECK2,HEAD,smooth((f-.6)/.4));
 }
 drive.head.copy(bones[HEAD].m);pose.head.copy(end).applyMatrix4(drive.head);
 // Ears and tail keep their own small movements, carried by the new head and rump.
 const head=drive.head.clone().multiply(oldHead.invert()),rump=drive['axis'+near].clone().multiply(oldRump.invert());
 SIDES.forEach((_,i)=>{drive['ear'+i].premultiply(head);pose.ears[i]=pose.ears[i].map(p=>p.clone().applyMatrix4(head))});
 for(let i=0;i<=asset.tailCount;i++)if(drive['tail'+i]){drive['tail'+i].premultiply(rump);pose.tail[i]=pose.tail[i].clone().applyMatrix4(rump)}
 for(const link of pose.links){
   const on=(walker.contacts>>link.id)&1;
   link.points.forEach((p,k)=>{drive['limb'+link.id+k].copy(bones[LEG+link.id*4+k].m);link.chain[k]=p.clone().applyMatrix4(drive['limb'+link.id+k])});
   [link.hip,,link.wrist]=link.chain;
   // The whole paw follows the walker. As the heel lifts, the toes stay flat on the ground.
   const q=bones[LEG+link.id*4+3].q,tip=Math.atan2(2*(q.w*q.x+q.y*q.z),1-2*(q.x*q.x+q.y*q.y));
   link.flat=(link.flat??on)+(on-(link.flat??on))*.3;
   Object.assign(link.phase,{bend:clamp(-tip*link.flat,-.9,.9),compression:0,splay:0,fold:0,ankle:tip});
   link.paw.free(link.phase,link.chain[3],q);link.foot=link.paw.foot;link.toeRotation=link.paw.toeRotation;
   const reach=link.lengths[0]+link.lengths[1],bend=1-link.hip.distanceTo(link.wrist)/reach,load=clamp(2*bend+(on?.33:.15));
   link.load=load;link.phase.loaded=!!on;link.phase.pressure=on?1:0;
   link.points.forEach((_,k)=>{pose.activation['limb'+link.id+k]=settings.dynamics.joints.softTissue[k]*load});
   curveLinks(link);
 }
 return pose;
}
