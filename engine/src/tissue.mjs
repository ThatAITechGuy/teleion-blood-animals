import {lamina} from './lamina.mjs';
import {clockStep} from './relaxation.mjs';
import {facialTissue} from './jaw.mjs';
import {movement} from './transport.mjs';
import {projection,residual} from './projection.mjs';
import {T,vec,quat,clamp,lerp,ramp,TAU,SIDES} from './common.mjs';

const floats=n=>new Float32Array(n);
export function topology(asset){
 const {triangles:f,positions:v,vertices:n}=asset;
 const around=Array.from({length:n},()=>new Set()),edge=[],area=floats(f.length/3);
 const p=vec(),q=vec(),r=vec();
 for(let j=0;j<f.length;j+=3){
   p.fromArray(v,3*f[j]);q.fromArray(v,3*f[j+1]);r.fromArray(v,3*f[j+2]);
   area[j/3]=q.sub(p).cross(r.sub(p)).length();
   for(let d=0;d<3;d++){
     const a=f[j+d],b=f[j+(d+1)%3];
     if(!around[a].has(b)){
       around[a].add(b);around[b].add(a);
       edge.push([a,b,p.fromArray(v,3*a).distanceTo(q.fromArray(v,3*b))]);
     }
   }
 }
 const index=new Uint32Array(n+1),ids=[];
 for(let i=0;i<n;i++){
   index[i]=ids.length;
   for(const j of around[i])ids.push(j);
 }
 index[n]=ids.length;
 edge.sort((a,b)=>b[2]-a[2]);
 return {index,ids:Uint16Array.from(ids),edges:new Uint16Array(edge.flatMap(row=>row.slice(0,2))),
   lengths:Float32Array.from(edge,row=>row[2]),area};
}

// An attachment stores a rigid transform as the real and dual parts of a
// quaternion. Sign agreement is per vertex, including highly curled tails.
function transforms(asset){
 const {drivers,weights,indices,influences}=asset;
 const packed=new Float64Array(drivers.length*8),rotation=quat(),real=quat(),dual=quat();
 const influence=floats(drivers.length),stress=floats(drivers.length);
 function bind(pose){
   for(let d=0;d<drivers.length;d++){
     const name=drivers[d],m=pose.bindings[d],e=m.elements;
     real.setFromRotationMatrix(m);
     dual.set(.5*e[12],.5*e[13],.5*e[14],0).multiply(real);
     real.toArray(packed,8*d);dual.toArray(packed,8*d+4);
     influence[d]=pose.activation[name]??0;
     stress[d]=pose.strain[name]??0;
   }
 }
 const result={rotation,translation:vec(),contraction:0,load:0};
 function at(i){
   let x=0,y=0,z=0,w=0,l=0,m=0,n=0,o=0,contraction=0,load=0;
   const k=i*influences,u=indices[k]*8;
   for(let j=k;j<k+influences;j++){
     const q=weights[j];
     if(!q)break;
     const id=indices[j],r=id*8,a=packed[r],b=packed[r+1],c=packed[r+2],d=packed[r+3];
     const weight=(a*packed[u]+b*packed[u+1]+c*packed[u+2]+d*packed[u+3])<0?-q:q;
     x+=weight*a;y+=weight*b;z+=weight*c;w+=weight*d;
     l+=weight*packed[r+4];m+=weight*packed[r+5];n+=weight*packed[r+6];o+=weight*packed[r+7];
     contraction+=q*influence[id];load+=q*stress[id];
   }
   const inv=1/(x*x+y*y+z*z+w*w),s=Math.sqrt(inv);
   rotation.set(x*s,y*s,z*s,w*s);
   result.translation.set(l*w-o*x+n*y-m*z,m*w-o*y+l*z-n*x,n*w-o*z+m*x-l*y).multiplyScalar(2*inv);
   result.contraction=contraction;result.load=load;
   return result;
 }
 return {bind,at,packed,influence,stress};
}

export function tissue(s,asset,settings,restNormals,accel){
 const cfg=settings.mechanics.projection;
 const c={...settings.material.tissue,passes:cfg.lengthPasses,orientationPasses:cfg.areaPasses};
 const {fps}=settings.dynamics.clock;
 const {positions:rest,triangles,vertices:n,pin,thickness,indices,influences,weights,drivers}=asset;
 const graph=topology(asset),{index,ids,edges,lengths,area}=graph;
 const size=n*3,skin=rest.slice(),fat=rest.slice(),inner=rest.slice(),norm=floats(size),goal=floats(size);
 const transport=floats(4*n);
 const inertia=floats(size),velocity=floats(size),history=floats(size),travel=floats(size),elastic=floats(size);
 const drift=floats(size),glide=floats(size),before=floats(size),warm=floats(size),correction=floats(size);
 const bands=floats(n),compliance=floats(n),mass=floats(n),thick=floats(n),joint=floats(n),shrink=floats(size);
 const skinning=transforms(asset),base=vec(),tmp=vec(),aux=vec();
 const feet=Array.from({length:SIDES.length*2},()=>[]),cuffs=feet.map(()=>[]),rails=floats(n),seams=[];
 const metric={};
 const {paw:pad}=settings.mechanics;
 const limbOf=new Int8Array(n).fill(-1),along=floats(n),legPart=new Int8Array(n),contactBlend=floats(n),toeBend=floats(n);
 const bind=vec(),axis=vec(),xAxis=vec(1,0,0),ref=vec();
 const bounds=s.pads;
 const offsets=[s.fore,s.fore,s.hind,s.hind].map((points,i)=>points.map(([x,y,z])=>vec(x*SIDES[i%2],y,z)));

 let cold=true,at=null,interval=0;
 for(let i=0;i<n;i++){
   const k=i*influences,name=drivers[indices[k]],j=3*i,y=rest[j+1];
   const part=name.startsWith('limb')?Number(name[4]):-1;
   if(part>=0){
     const h=bounds.radius,points=offsets[part],seg=legPart[i]=Number(name[5]);
     limbOf[i]=part;
     if(seg<points.length-1){
       const direction=axis.subVectors(points[seg+1],points[seg]);
       along[i]=clamp(bind.fromArray(rest,j).sub(points[seg]).dot(direction)/direction.lengthSq());
     }
     const dz=points.at(-1).z-rest[j+2],q=dz/bounds.length;
     contactBlend[i]=Math.max(ramp(pad.heelFade*h,pad.heelLock*h,y),
       ramp(pad.rootStart,pad.rootEnd,q)*ramp(h*pad.heelFade+2*h,h*pad.heelFade,y));
     toeBend[i]=ramp(pad.hingeReach-pad.hingeSoft,pad.hingeReach+pad.hingeSoft,q);

     const lock=ramp(h+c.cuff*s.fore[0][1],h*c.widthBias,y);
     rails[i]=Math.max(lock,contactBlend[i]);
     if(lock>0)cuffs[part].push(i);
     if(y<h*settings.dynamics.joints.soleContact)feet[part].push(i);
   }
   joint[i]=name.startsWith('tail')||name==='head'||name.startsWith('ear')?0:
     ramp(.964,.41,weights[k])*(1-rails[i]);
   if(joint[i])seams.push(i);
   tmp.set(0,0,0);
   for(let k=index[i];k<index[i+1];k++)tmp.add(aux.fromArray(rest,ids[k]*3));
   tmp.multiplyScalar(1/(index[i+1]-index[i])).sub(aux.fromArray(rest,j)).toArray(shrink,j);
 }
 if(feet.some(f=>!f.length))throw Error('A sole has no vertices within its contact band');
 const omega=c.fatHz*TAU/fps,skinOmega=c.slipHz*TAU/fps;
 function reset(){
   cold=true;at=null;interval=0;
   for(const a of [inertia,velocity,history,travel,elastic,drift,glide,warm])a.fill(0);
 }
 const transportStep=movement(accel,asset,graph,skinning,
   {transport,norm,goal,bands,thick,mass,inner,fat,skin,inertia,glide,before,history,travel,velocity,
     drift,elastic,correction,compliance,warm,metric},
   {restNormals,rails,joint,along,contactBlend,shrink,limbOf,legPart,toeBend},c);
 const memory={history,travel,velocity,drift,inertia,glide,warm};
 function capture(){
   if(cold)throw Error('Advance the tissue before saving');
   transportStep?.capture();
   const fields=Object.fromEntries(Object.entries(memory).map(([k,v])=>[k,v.slice()]));
   return {id:asset.id,at,interval,fields};
 }
 function resume(saved){
   if(saved?.id!==asset.id||!Number.isFinite(saved.at)||!Number.isFinite(saved.interval)||saved.interval<=0)
     throw Error('Incompatible tissue clock');
   for(const [key,field] of Object.entries(memory)){
     const x=saved.fields?.[key];
     if(!(x instanceof Float32Array)||x.length!==field.length||!x.every(Number.isFinite))
       throw Error('Invalid tissue buffer '+key);
   }
   for(const [key,field] of Object.entries(memory))field.set(saved.fields[key]);
   at=saved.at;interval=saved.interval;cold=false;
   transportStep?.resume();
 }
 function deform(pose,step){
   if(transportStep)return transportStep(pose,cold,step);
   const f=step.fat,g=step.skin;
   let maxSlip=0,maxFat=0;
   skinning.bind(pose);
   for(let i=0;i<n;i++){
     const j=3*i;
     const {rotation,translation,contraction,load}=skinning.at(i);
     rotation.toArray(transport,4*i);
     const lock=bands[i]=clamp(pin[i]+(1-pin[i])*c.stiffness*load);
     const soft=compliance[i]=(1-lock)*(1-rails[i]);
     mass[i]=Math.max(soft,joint[i]*c.relief);
     tmp.fromArray(restNormals,j).applyQuaternion(rotation).toArray(norm,j);
     base.fromArray(rest,j).applyQuaternion(rotation).add(translation);
     const part=limbOf[i];
     if(part>=0){
       const limb=pose.links[part],arc=limb.flex[legPart[i]],u=along[i];
       if(arc)base.addScaledVector(arc.shift,u).addScaledVector(arc.deflection,4*u*(1-u));
       const blend=contactBlend[i];
       if(blend){
         const {paw,phase,toeRotation}=limb,ctr=paw.anchor;
         base.lerp(paw.world(rest[j]-ctr.x,rest[j+1]-ctr.y,rest[j+2]-ctr.z,bind),blend);
         ref.fromArray(restNormals,j).applyAxisAngle(xAxis,phase.bend*toeBend[i]).applyQuaternion(toeRotation);
         tmp.lerp(ref,blend).normalize().toArray(norm,j);
       }
     }
     base.toArray(goal,j);
     aux.fromArray(shrink,j).applyQuaternion(rotation).toArray(correction,j);
     const bulge=c.gain*contraction*(1-rails[i]);
     const depth=c.skin+thickness[i]-bulge;
     const thicknessNow=thick[i]=thickness[i]*(1-contraction*c.pressure);
     const fatLimit=c.fatLimit*thicknessNow*soft,slipLimit=c.slipLimit*soft;
     for(let a=j;a<j+3;a++){
       const v=cold?0:(goal[a]-history[a])*step.inverse;
       const accel=(v-travel[a])*step.gain*soft;history[a]=goal[a];travel[a]=v;
       const u=inertia[a],speed=velocity[a];
       velocity[a]=f.vx*u+f.vv*speed-f.va*accel;
       inertia[a]=clamp(f.xx*u+f.xv*speed-f.xa*accel,-fatLimit,fatLimit);
       inner[a]=goal[a]-norm[a]*depth;
       fat[a]=inner[a]+norm[a]*thicknessNow+inertia[a];
       const y=glide[a],previous=drift[a];
       drift[a]=g.vx*y+g.vv*previous-g.va*accel;
       elastic[a]=clamp(g.xx*y+g.xv*previous-g.xa*accel,-slipLimit,slipLimit);
       maxFat=Math.max(maxFat,Math.abs(inertia[a]));
     }
   }
   for(let i=0;i<n;i++){
     const j=3*i;
     let x=0,y=0,z=0;
     for(let k=index[i];k<index[i+1];k++){
       const h=ids[k]*3;
       x+=elastic[h];y+=elastic[h+1];z+=elastic[h+2];
     }
     const d=step.shear*compliance[i],gain=d/(index[i+1]-index[i]);
     x=x*gain+(1-d)*elastic[j];y=y*gain+(1-d)*elastic[j+1];z=z*gain+(1-d)*elastic[j+2];
     const dot=norm[j]*x+norm[j+1]*y+norm[j+2]*z;
     glide[j]=x-dot*norm[j];glide[j+1]=y-dot*norm[j+1];glide[j+2]=z-dot*norm[j+2];
     for(let a=j;a<j+3;a++){
       before[a]=fat[a]+norm[a]*c.skin+glide[a];skin[a]=before[a]+step.warm*warm[a];
       maxSlip=Math.max(maxSlip,Math.abs(glide[a]));
     }
   }
   // Retain transformed mean curvature, with more tangential relaxation at
   // joints than along a straight bone. The cheek and muzzle stay rigid.
   for(const i of seams){
     const j=3*i;
     tmp.set(0,0,0);
     for(let k=index[i];k<index[i+1];k++)tmp.add(aux.fromArray(before,ids[k]*3));
     tmp.multiplyScalar(1/(index[i+1]-index[i])).sub(aux.fromArray(before,j)).sub(aux.fromArray(correction,j));
     const normal=base.fromArray(norm,j);
     tmp.addScaledVector(normal,-tmp.dot(normal)*c.volume);
     tmp.multiplyScalar(c.bending*joint[i]);
     tmp.add(aux.fromArray(skin,j)).toArray(skin,j);
   }
   metric.slip=maxSlip;metric.inertia=maxFat;
 }
 // Keep the triangle's signed area positive in its transported tangent
 // plane. Correct all corners with their local inverse masses.
 const a=vec(),b=vec(),normal=vec(),g0=vec(),g1=vec(),g2=vec();
 function orientation(){
   for(let k=0;k<triangles.length;k+=3){
     const i=triangles[k],j=triangles[k+1],h=triangles[k+2],u=i*3,v=j*3,w=h*3;
     const x=norm[u]+norm[v]+norm[w],y=norm[u+1]+norm[v+1]+norm[w+1],z=norm[u+2]+norm[v+2]+norm[w+2];
     const ax=skin[v]-skin[u],ay=skin[v+1]-skin[u+1],az=skin[v+2]-skin[u+2];
     const bx=skin[w]-skin[u],by=skin[w+1]-skin[u+1],bz=skin[w+2]-skin[u+2];
     const sign=(ay*bz-az*by)*x+(az*bx-ax*bz)*y+(ax*by-ay*bx)*z;
     if(sign>3*c.minimumArea*area[k/3])continue;
     const len=Math.sqrt(x*x+y*y+z*z);
     if(!len)continue;
     const delta=c.minimumArea*area[k/3]-sign/len;
     if(delta<=0)continue;
     a.set(ax,ay,az);b.set(bx,by,bz);normal.set(x,y,z).multiplyScalar(1/len);
     g1.crossVectors(b,normal);g2.crossVectors(normal,a);g0.addVectors(g1,g2).negate();
     const inv=g0.lengthSq()*mass[i]+g1.lengthSq()*mass[j]+g2.lengthSq()*mass[h];
     if(!inv)continue;
     const gain=c.areaRecovery*delta/inv;
     tmp.fromArray(skin,u).addScaledVector(g0,gain*mass[i]).toArray(skin,u);
     tmp.fromArray(skin,v).addScaledVector(g1,gain*mass[j]).toArray(skin,v);
     tmp.fromArray(skin,w).addScaledVector(g2,gain*mass[h]).toArray(skin,w);
   }
 }
 function edgesPass(){
   for(let k=0;k<lengths.length;k++){
     const a=edges[2*k],b=edges[2*k+1],i=3*a,j=3*b,ref=lengths[k],w=mass[a]+mass[b];
     const x=skin[i]-skin[j],y=skin[i+1]-skin[j+1],z=skin[i+2]-skin[j+2];
     const lengthsq=x*x+y*y+z*z;
     if((lengthsq>=ref*ref*c.shorten*c.shorten&&lengthsq<=ref*ref*c.stretch*c.stretch)||!w||!lengthsq)continue;
     const target=(lengthsq>ref*ref?c.stretch:c.shorten)*ref;
     const gain=c.relaxation*(target/Math.sqrt(lengthsq)-1)/w;
     const u=gain*mass[a],v=gain*mass[b];
     skin[i]+=u*x;skin[i+1]+=u*y;skin[i+2]+=u*z;
     skin[j]-=v*x;skin[j+1]-=v*y;skin[j+2]-=v*z;
   }
 }
 const recover=residual(asset,graph,skin,norm,mass,cfg);
 const straighten=projection(asset,graph,skin,transport,mass,cfg,accel);
 const nativeRelax=accel?.prepare(asset,graph,mass,norm,skin,c);
 // Move the inside of the upper sleeve away from the forearm as the
 // elbow closes. The taper follows the forearm radius. Pinned points
 // yield less. Solve the skin, fat and inner surface together below.
 const sleeves=offsets.map(()=>[]);
 const sleeveIds=offsets.map((_,id)=>drivers.indexOf('limb'+id+'0'));
 const contactLayer=settings.mechanics.recovery.cushion;
 for(let i=0;i<n;i++){
   for(let k=0;k<influences;k++){
     const j=i*influences+k,id=sleeveIds.indexOf(indices[j]);
     if(id<0||weights[j]<=contactLayer.influence[0])continue;
     sleeves[id].push([i,ramp(...contactLayer.influence,weights[j])]);
   }
 }
 function cushion(pose){
   if(!pose.state.signal?.passage)return;
   const c=settings.mechanics.recovery.cushion;
   for(const {fore,id,phase,chain} of pose.links){
     if(!fore||phase.loaded)continue;
     const [shoulder,elbow,wrist]=chain;
     const upper=shoulder.clone().sub(elbow).normalize(),lower=wrist.clone().sub(elbow);
     const span=lower.length();
     lower.normalize();
     const weight=ramp(c.begin,c.full,upper.angleTo(lower));
     if(!weight)continue;
     const outward=upper.addScaledVector(lower,-upper.dot(lower)).normalize();
     const cross=vec().crossVectors(lower,outward);
     const [wide,narrow,bulge]=s.widths.fore[1],rel=vec(),point=vec();
     for(const [i,share] of sleeves[id]){
       point.fromArray(skin,3*i);
       rel.subVectors(point,elbow);
       const along=rel.dot(lower),u=clamp(along/span);
       const radius=lerp(wide,narrow,u)+bulge*Math.sin(Math.PI*u);
       const gate=weight*share*ramp(...c.near,along/radius)*ramp(c.edge[1],c.edge[0],Math.abs(rel.dot(cross))/radius);
       if(!gate)continue;
       const overlap=(1+c.padding)*radius-rel.dot(outward);
       const amount=Math.min(c.cap*radius,(overlap+Math.hypot(overlap,c.soft*radius))/2);
       point.addScaledVector(outward,amount*gate*(1-c.pin*pin[i])).toArray(skin,3*i);
     }
   }
 }
 function solve(pose){
   const tan=Math.tan(pose.state.slope),floor=i=>skin[i*3+1]+tan*skin[i*3+2];
   const gaps=pose.links.map(({id,phase})=>{
     const bottom=feet[id].reduce((a,i)=>Math.min(a,floor(i)),Infinity);
     const shift=(pose.free||pose.state.swim)?0:clamp(c.pad-bottom,phase.loaded?-c.padCompression:0,c.padCompression);
     for(const i of cuffs[id])skin[3*i+1]+=shift*rails[i];
     return {before:bottom,loaded:phase.loaded};
   });
   let pushed=0;
   for(let i=0;i<n;i++){
     const correction=(pose.free||pose.state.swim)?0:Math.max(0,-floor(i));
     skin[3*i+1]+=correction;
     pushed=Math.max(pushed,correction);
   }
   cushion(pose);
   metric.active=straighten();
   if(nativeRelax)nativeRelax();else for(let i=0;i<Math.max(c.passes,c.orientationPasses);i++){
     if(i<c.passes)edgesPass();
     if(i<c.orientationPasses)orientation();
   }
   metric.repair=recover();
   for(let i=0;i<n;i++){
     const delta=(pose.free||pose.state.swim)?0:Math.max(0,-floor(i));
     skin[3*i+1]+=delta;
     for(let j=i*3;j<i*3+3;j++){
       const move=skin[j]-before[j];
       fat[j]+=move;inner[j]+=move;
       warm[j]=move*joint[i];
     }
   }
   gaps.forEach((row,h)=>row.after=feet[h].reduce((a,i)=>Math.min(a,floor(i)),Infinity));
   metric.gaps=gaps;metric.push=pushed;
   Object.assign(metric,pose.overlay);
 }
 const layers=lamina(s,asset,graph,restNormals,settings,{skin,fat,inner,norm,goal,rotation:transport});
 const face=facialTissue(s,asset,settings.display.detail);
 function step(pose){
   const now=pose.state.time;
   if(at!==null&&(now<=at||now-at>settings.dynamics.clock.maxElapsed))reset();
   const h=at===null?1:Math.max(Number.EPSILON,(now-at)*fps);
   deform(pose,clockStep(c,omega,skinOmega,h,interval));
   interval=cold?0:h;at=now;
   face.apply(pose,skin);
   solve(pose);
   layers.step(pose.state.signal?.passage);
   cold=false;
 }
 return {step,reset,capture,resume,face,metric,skin:layers.skin,fat:layers.fat,inner:layers.inner,envelope:skin,layers,graph,glide,bands,thick,norm,seams,feet,rails,inertia,goal,mass,rotation:transport};
}
