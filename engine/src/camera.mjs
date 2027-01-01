import {articulation} from './articulation.mjs';
import {T,vec,clamp,lerp,TAU,SIDES,mat,quat,mapPoint,X,Y,Z} from './common.mjs';

export function cameraRig(settings){
 const c=settings.stage.camera;
 const camera=new T.PerspectiveCamera(c.fov,1,c.near,c.far);
 const target=vec(),position=vec();
 let azimuth=0,elevation=0,zoom=1,id='study',tween=false;
 function set(name,immediate=false){
   if(!c.angles[name])throw Error('Unknown camera');
   id=name;[azimuth,elevation]=c.angles[name];zoom=1;tween=!immediate;
 }
 function orbit(dx,dy){
   azimuth+=dx*c.orbitGain;elevation=clamp(elevation+dy*c.orbitGain,c.polarMin,c.polarMax);
   tween=false;
 }
 function scale(gain){
   zoom=clamp(zoom*gain,c.minZoom,c.maxZoom);
 }
 // Accumulate conservative projected extents over the whole action,
 // including tail curvature. Keep a fixed camera between samples.
 const cache=new WeakMap();
 function volume(animal){
   let entries=cache.get(animal);
   if(!entries){entries=new Map();cache.set(animal,entries)}
   const {s,asset,mode}=animal;
   if(entries.has(mode))return entries.get(mode);
   const rig=articulation(s,asset,settings),points=[];
   const push=(p,r)=>points.push(p.x,p.y,p.z,r+c.extraMargin);
   const tip=s.tail;
   for(let f=0;f<c.fitCount;f++){
     const time=settings.dynamics.clock.duration*f/c.fitCount;
     const p=rig.sample(time,mode);
     push(p.head,Math.max(...s.skull)+s.hair.cheek);
     push(vec(...s.neck.origin).add(vec(...s.nose.center)).applyMatrix4(p.drive.head),Math.max(...s.nose.radii));
     for(const [,end] of p.ears)push(end,s.ears.tipWidth+s.hair.length*c.furTrim);
     for(const joint of p.collar)push(joint,s.neck.throatWidth+s.hair.chest);
     for(const part of s.torso){
       const index=Math.round(clamp(.5+.5*part.center[2]/settings.material.mesh.torsoSpan)*settings.material.mesh.bodyCount);
       push(vec(...part.center).applyMatrix4(p.drive['axis'+index]),Math.max(part.radii[0],part.radii[1])+s.hair.length);
     }
     for(const limb of p.links){
       const end=limb.foot.clone().addScaledVector(Z,-s.pads.length);
       push(end,s.pads.radius);push(limb.foot,s.pads.width);
       push(limb.chain[1],s.widths[limb.name][0][1]);
     }
     for(let i=0;i<p.tail.length;i++){
       const q=i/(p.tail.length-1);
       const r=lerp(tip.rootWidth,tip.tipWidth,q)+tip.fullness*Math.sin(Math.PI*Math.pow(q,tip.peak));
       push(p.tail[i],r+s.hair.tail*c.furTrim);
     }
   }
   const cloud=Float32Array.from(points);
   entries.set(mode,cloud);
   return cloud;
 }
 let last=null,lastFit=0,base=vec();
 function fit(animal,axis){
   const x=vec().crossVectors(Y,axis).normalize(),y=vec().crossVectors(axis,x).normalize();
   const up=Math.tan(Math.PI*camera.fov/360),side=up*camera.aspect;
   const sig=[animal.asset.id,animal.mode,axis.x,axis.y,axis.z,camera.aspect].join('/');
   if(last!==sig){
     let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity;
     const cloud=volume(animal),anchor=vec(0,animal.s.fore[0][1],0),v=vec();
     for(let i=0;i<cloud.length;i+=4){
       v.fromArray(cloud,i).sub(anchor);
       const h=v.dot(x),k=v.dot(y),z=v.dot(axis),rho=cloud[i+3];
       const hw=rho*Math.sqrt(1+side*side)+z*side,hh=rho*Math.sqrt(1+up*up)+z*up;
       l=Math.min(l,h-hw);r=Math.max(r,h+hw);
       b=Math.min(b,k-hh);t=Math.max(t,k+hh);
     }
     base.copy(anchor).addScaledVector(x,(l+r)*.5).addScaledVector(y,(b+t)*.5);
     last=sig;
     lastFit=Math.max((r-l)/camera.aspect,t-b)*c.framing;
   }
   target.copy(base);
   return lastFit;
 }
 function update(animal,delta=0,reset=false){
   const s=animal.s,p=animal.pose;
   const angle=azimuth+(id==='orbit'?p.state.time*TAU/settings.dynamics.clock.duration:0);
   const dx=Math.sin(angle)*Math.cos(elevation),dy=Math.sin(elevation),dz=-Math.cos(angle)*Math.cos(elevation);
   let height;
   if(id==='portrait'){
     target.copy(p.head);
     target.add(vec(0,s.ears.tip[1]*.186,s.nose.center[2]*.321).transformDirection(p.drive.head)
       .multiplyScalar(Math.hypot(s.ears.tip[1]*.186,s.nose.center[2]*.321)));
     height=Math.max(s.skull[1]*4.27+s.ears.tip[1]*.464,(s.skull[0]*2.92-s.nose.center[2]*.85)/camera.aspect);
   }else if(id==='paws'||id==='hocks'){
     const limb=p.links[id==='paws'?1:3],pad=s.pads,base=limb.points[3];
     const z=base.z-pad.length*.5+c.pawOrbit*limb.phase.dz;
     const center=limb.foot.y+z*Math.tan(p.state.slope);
     target.set(base.x,pad.radius*c.pawSpace+s.gait.clearance*.38-z*Math.tan(p.state.slope)+
       Math.max(0,center-s.gait.clearance)*.55,z);
     height=Math.max(pad.length*c.pawHeight+s.gait.clearance*.24,(p.state.step*(1-c.pawOrbit)*.825+pad.length*c.pawWidth)/camera.aspect);
   }else if(id==='belly'||id==='ventral'){
     target.copy(p.axis[Math.floor(p.axis.length*.5)]);
     target.y-=s.torso[0].radii[1];target.z+=s.hind[0][2]*.419;
     height=Math.max(s.fore[0][1],c.abdomenSpan/camera.aspect);
   }else{
     height=fit(animal,vec(dx,dy,dz));
   }
   const back=height/(2*zoom*Math.tan(Math.PI*camera.fov/360));

   position.set(dx,dy,dz).multiplyScalar(back).add(target);
   if(tween&&!reset&&delta>0){
     const alpha=1-Math.exp(-delta*c.focusEase/c.transition);
     camera.position.lerp(position,alpha);
     if(camera.position.distanceTo(position)<c.snap)tween=false;
     const direction=new T.Matrix4().lookAt(position,target,camera.up);
     camera.quaternion.slerp(new T.Quaternion().setFromRotationMatrix(direction),alpha);
   }else{
     camera.position.copy(position);camera.lookAt(target);
     tween=false;
   }
   camera.updateMatrixWorld();
 }
 set(id,true);
 return {camera,set,orbit,scale,update,get id(){return id},get zoom(){return zoom},get elevation(){return elevation},
   get moving(){return tween},get target(){return target}};
}
