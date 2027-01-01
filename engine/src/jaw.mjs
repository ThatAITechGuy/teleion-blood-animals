import {blinkFor} from './attention.mjs';
import {X,vec,mat,quat,clamp,lerp,ramp,relative,eyeBasis} from './common.mjs';

// The mandibular condyles set the hinge. Both the lower teeth and the
// shaped mandible use its exact matrix. The cheek interpolates toward it.
export function jawControl(s,c){
 const pivot=vec(...s.neck.origin).add(vec(...c.pivot).multiply(vec(...s.skull)));
 const jaw={pivot,angle:0,local:mat(),world:mat()};
 const q=quat();
 return (state,head)=>{
   const {breathing,energy,theta,face,controls}=state;
   const gait=energy*(1+c.alternate*Math.cos(theta+c.pulse));
   const relaxed=c.relaxed+c.breath*(1+breathing)/2+c.sniff*face.sniff+c.exertion*gait;
   const part=clamp(controls.jawAssist??controls.performance?.jaw??0);
   face.jaw=clamp(controls.jaw??lerp(relaxed,1,part));
   jaw.angle=c.angle*face.jaw;
   jaw.local.copy(relative(pivot,pivot,q.setFromAxisAngle(X,-jaw.angle)));
   jaw.world.multiplyMatrices(head,jaw.local);
   return jaw;
 };
}

export function muzzleLine(s,d,t){
 const n=s.nose,m=s.mouth;
 const lip=lerp(n.center[1]-n.radii[1],m.end[0],d.thickness);
 return lerp(lip,m.end[0],t)+m.curvature*Math.sin(Math.PI*t);
}

// Cache the muscle influences in bind space. The deformation is added
// before the skin constraint pass, which transmits it to fat and muscle.
export function facialTissue(s,asset,d){
 const c=d.mandible,variant=d.variants[asset.id],coords=asset.positions;
 const o=vec(...s.neck.origin),[w,h]=s.skull,reach=-s.nose.center[2];
 const start=s.nose.center[2]*d.lip.muzzle,end=s.mouth.end[1];
 const orbit=eyeBasis(s,1),e=s.eyes;
 const anchors=[],tmp=vec(),offset=vec();
 for(let i=0;i<asset.vertices;i++){
   if(asset.drivers[asset.indices[i*asset.influences]]!=='head')continue;
   const j=i*3,p=vec().fromArray(coords,j),q=p.clone().sub(o);
   const t=clamp((q.z-start)/(end-start)),u=-q.z/reach,v=q.y/h,x=Math.abs(q.x)/w;
   const line=(q.y-muzzleLine(s,d.lip,t))/h+(variant?.parting??0)*(1-t)**2;
   const rim=ramp(c.rear,c.front,u)*ramp(c.width,c.core,x);
   const hinge=ramp(c.dorsal,-c.ventral,line)*rim;
   const tuck=ramp(c.seam,0,Math.abs(line))*ramp(c.corner,1,u)*rim;
   const pouch=ramp(c.foldStart,c.foldEnd,Math.abs(u-c.front))*rim*ramp(c.ventral,0,Math.abs(line-c.dorsal));
   const cheek=Math.sign(q.x)*(c.pouch*pouch-c.narrow*tuck)*w;
   offset.set(cheek,0,0);
   if(variant){
     const bridge=ramp(c.corner,c.core,u)*ramp(1,c.front,u)*ramp(-c.ventral,c.ventral,v);
     const bridgeWidth=variant.cheekModel;
     if(bridgeWidth){
       const shape=bridgeWidth;
       const upper=ramp(shape.start,shape.rise,q.y)*ramp(shape.top,shape.fall,q.y);
       const [bottom,full,edge]=shape.jaw;
       const lower=ramp(bottom,full,q.y)*ramp(edge,full,q.y);
       const cheek=ramp(...shape.sides,x)*ramp(...shape.front,u)*ramp(...shape.rear,u);
       const fill=cheek*(upper+shape.cushion*lower);
       offset.x+=q.x*shape.width*fill;
       offset.y-=h*shape.chin*lower*cheek;
     }
     const chin=ramp(c.foldEnd,c.front,u)*ramp(-c.seam,-c.ventral,line);
     offset.y+=h*((variant.jowl??0)*chin-(variant.ridge??0)*bridge);
     offset.x-=q.x*(variant.pad??0)*ramp(c.corner,1,u)*ramp(c.ventral,-c.dorsal,line);
     offset.z+=(variant.bulb??0)*s.nose.radii[2]*chin;
   }
   tmp.set(Math.abs(p.x),p.y,p.z).sub(orbit.center);
   const a=tmp.dot(orbit.u)/e.width,b=tmp.y/e.width-a*e.tilt;
   const brow=ramp(1,0,Math.abs(a)*c.core)*ramp(1,0,Math.abs(b-1))*ramp(1,0,Math.abs(tmp.dot(orbit.n)-e.rise)/e.width);
   if(hinge||brow||offset.lengthSq())anchors.push({j,p,weight:hinge,brow,offset:offset.clone()});
 }
 const turn=quat(),delta=vec();
 function apply(pose,skin){
   const face=pose.state.face;
   turn.setFromRotationMatrix(pose.drive.head);
   for(const {p,j,weight,brow,offset} of anchors){
     delta.copy(p).applyMatrix4(pose.jaw.local).sub(p).multiplyScalar(weight).add(offset);
     delta.y-=brow*e.width*c.blink*blinkFor(face,p.x);
     delta.applyQuaternion(turn);
     skin[j]+=delta.x;skin[j+1]+=delta.y;skin[j+2]+=delta.z;
   }
 }
 return {anchors,apply};
}
