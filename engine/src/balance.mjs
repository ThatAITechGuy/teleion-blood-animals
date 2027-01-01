import {T,vec,finish,clamp,X,Y,Z,TAU,lerp} from './common.mjs';
import {pigment} from './pigment.mjs';

function footprints(links,s,c,slope){
 const points=[];
 for(const limb of links){
   if(!limb.phase.loaded)continue;
   const {phase,paw}=limb;
   const z=phase.ankle<0?paw.point.z:phase.ankle>0?paw.point.z:limb.foot.z-s.pads.length*.5;
   const h=(phase.ankle?s.pads.radius:s.pads.length)*.5;
   const w=s.pads.width*(1+phase.splay);
   for(const x of [-w,w])for(const y of [-h,h])points.push(vec(limb.foot.x+x,0,z+y));
 }
 const turn=(a,b,c)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
 function boundary(items){
   const out=[];
   for(const p of items){
     while(out.length>1&&turn(out.at(-2),out.at(-1),p)<=0)out.pop();
     out.push(p);
   }
   out.pop();return out;
 }
 points.sort((a,b)=>a.x-b.x||a.z-b.z);
 const hull=[...boundary(points),...boundary(points.reverse())];
 for(const point of hull)point.y=-Math.tan(slope)*point.z+c.reserve;
 return hull;
}

function visual(root,c){
 const group=finish(new T.Group(),'Load and support',root);
 const noDepth={depthWrite:false,depthTest:false,transparent:true};
 const line=(name,n,shade,loop=false)=>{
   const geo=new T.BufferGeometry();
   geo.setAttribute('position',new T.BufferAttribute(new Float32Array(n*3),3));
   const material=new T.LineBasicMaterial({color:shade,...noDepth});
   const mark=finish(loop?new T.LineLoop(geo,material):new T.Line(geo,material),name,group);
   mark.renderOrder=141;
   return points=>{
     points.forEach((v,i)=>v.toArray(geo.attributes.position.array,3*i));
     geo.setDrawRange(0,points.length);geo.attributes.position.needsUpdate=true;
     mark.visible=points.length>1;
   };
 };
 const dot=finish(new T.Mesh(new T.SphereGeometry(c.radius,...c.segments),
   new T.MeshBasicMaterial({color:c.highlight,...noDepth})),'Mass center',group);
 const circle=(size,tint,name)=>finish(new T.Mesh(new T.TorusGeometry(size,c.shaft,c.segments[1],c.ringSteps),
   new T.MeshBasicMaterial({color:tint,...noDepth})),name,group);
 const halo=circle(c.halo,c.highlight,'Center locator'),strike=circle(c.ring,c.vertical,'Ground projection');
 const plumb=line('Gravity',2,c.vertical),polygon=line('Support polygon',16,c.trace,true);
 for(const obj of [dot,halo,strike])obj.renderOrder=142;
 halo.onBeforeRender=(_,__,camera)=>{halo.quaternion.copy(camera.quaternion);halo.updateMatrixWorld()};
 group.visible=false;
 function update(result){
   const {center,projection,hull,slope}=result;
   dot.position.copy(center);halo.position.copy(center);strike.position.copy(projection);
   strike.rotation.x=slope-Math.PI/2;
   polygon(hull);plumb([center,projection]);
 }
 return {group,update};
}

// Rest area times layer thickness is a fixed quadrature weight. The same
// material points are followed through every pose, so breathing or bending
// cannot create mass by stretching a triangle.
function quadrature(asset,s,settings,solver){
 const {positions,triangles}=asset,c=settings.structures.mass;
 const n=asset.vertices,area=new Float64Array(n),coatArea=new Float64Array(n);
 const a=vec(),b=vec(),d=vec(),sample=pigment(s,s.styles[0]);
 for(const [surface,out] of [[positions,coatArea],[solver.layers.reference,area]])for(let j=0;j<triangles.length;j+=3){
   const i=triangles[j],k=triangles[j+1],h=triangles[j+2];
   a.fromArray(surface,3*i);b.fromArray(surface,3*k).sub(a);d.fromArray(surface,3*h).sub(a);
   const patch=b.cross(d).length()/6;
   out[i]+=patch;out[k]+=patch;out[h]+=patch;
 }
 const weights=[],total=vec();
 for(let i=0;i<n;i+=c.stride){
   const j=3*i;
   const density=sample(positions[j],positions[j+1],positions[j+2]).length;
   const q=vec(area[i]*asset.thickness[i]*solver.layers.factor[i],area[i],coatArea[i]*density);
   weights.push({q,j,density});total.add(q);
 }
 for(const {q} of weights)q.divide(total);
 function update(fat,skin,coat){
   fat.set(0,0,0);skin.set(0,0,0);coat.set(0,0,0);
   for(const {q,j,density} of weights){
     a.fromArray(solver.skin,j);
     skin.addScaledVector(a,q.y);
     a.fromArray(solver.envelope,j).addScaledVector(b.fromArray(solver.norm,j),density*c.furHeight);
     coat.addScaledVector(a,q.z);
     a.fromArray(solver.fat,j).lerp(b.fromArray(solver.inner,j),.5);
     fat.addScaledVector(a,q.x);
   }
 }
 return update;
}

export function equilibrium(root,s,asset,settings,solver,inners,rig){
 const cfg=settings.mechanics.equilibrium,c=settings.structures.mass;
 const display=visual(root,c),skinMoments=quadrature(asset,s,settings,solver);
 const centers=Object.fromEntries(cfg.tissues.map(k=>[k,vec()]));
 const center=vec(),projection=vec(),scratch=vec();
 const config=cfg.profiles[asset.id];
 const normalized={},raw={},result={centers,center,projection,normalized,raw,hull:[],slope:0};
 const baseline=rig.sample(0,'look'),restOrgans=inners.draw(baseline,false),reference=[];
 const span=s.hind[0][2]-s.fore[0][2];
 const frames=inners.shells,structures=inners.batches;
 // Cache a neutral-pose mass moment for feed-forward redistribution. The
 // actual displayed center uses this frame's deformed surface and organs.
 function weights(input,vol){
   let total=0;
   for(let i=0;i<cfg.tissues.length;i++){
     const key=cfg.tissues[i],gain=Number(input.masses?.[key]??1);
     if(!Number.isFinite(gain))throw Error('Invalid mass for '+key);
     total+=raw[key]=config[i]*clamp(gain,c.min,c.max)*(key==='organs'?vol/restOrgans:1);
   }
   for(const key of cfg.tissues)normalized[key]=raw[key]/total;
   result.total=total;
 }
 function measure(pose,organMass){
   const input=pose.state.controls;
   weights(input,organMass);
   centers.bone.copy(structures[0].center);
   if(frames){
     const {objects,refs}=frames;
     const shellCenter=vec();
     Object.values(objects).forEach((mesh,i)=>shellCenter.add(scratch.copy(refs[i]).applyMatrix4(mesh.matrix)));
     centers.bone.lerp(shellCenter.divideScalar(refs.length),c.share);
   }
   centers.ligament.copy(structures[1].center);
   const middle=pose.axis[Math.floor(pose.axis.length/2)];
   centers.muscle.copy(structures[2].center).lerp(scratch.copy(middle).addScaledVector(Y,-s.torso.at(-3).radii[1]),c.share);
   centers.organs.copy(inners.organs.center);
   skinMoments(centers.fat,centers.skin,centers.fur);
   center.set(0,0,0);
   for(const key of cfg.tissues)center.addScaledVector(centers[key],normalized[key]);
   const slope=result.slope=pose.state.slope;
   result.hull=footprints(pose.links,s,c,slope);
   projection.set(center.x,-Math.tan(slope)*center.z+c.reserve,center.z);
   let margin=Infinity;
   result.hull.forEach((a,k,hull)=>{
     const b=hull[(k+1)%hull.length];
     const signed=(b.x-a.x)*(center.z-a.z)-(b.z-a.z)*(center.x-a.x);
     margin=Math.min(margin,signed/Math.hypot(b.x-a.x,b.z-a.z));
   });
   result.margin=Number.isFinite(margin)?margin:null;
   result.bias=pose.state.controls.bias??0;
   result.frontLoad=pose.links.slice(0,2).reduce((v,l)=>v+l.phase.pressure,0);
   result.supportLoad=pose.links.reduce((v,l)=>v+l.phase.pressure,0);
   result.frontShare=result.supportLoad?result.frontLoad/result.supportLoad:null;
   display.group.visible=!!input.balance;
   if(display.group.visible)display.update(result);
   pose.balance=result;
   return result;
 }
 solver.reset();solver.step(baseline);measure(baseline,restOrgans);
 for(const name of cfg.tissues)reference.push(centers[name].z);
 const fixed=inners.organs.massPoints.map(item=>({name:item.name,mass:item.mass,z:item.point.z}));
 const origin=center.z;
 solver.reset();
 function input(data){
   if(!data.masses&&!data.fill&&!data.organWeights)return data;
   let volume=0,z=0;
   const digestive=settings.structures.viscera.digestive;
   for(const item of fixed){
     const amount=clamp(data.organWeights?.[item.name]??1,c.min,c.max);
     const value=item.mass*amount*(digestive.includes(item.name)?clamp(data.fill??1,c.min,c.max):1);
     volume+=value;z+=item.z*value;
   }
   weights(data,volume);
   let bias=origin;
   cfg.tissues.forEach((name,i)=>bias-=(name==='organs'?z/volume:reference[i])*normalized[name]);
   return {...data,bias:clamp(bias*c.moment/span,cfg.minShare-cfg.base,cfg.maxShare-cfg.base)};
 }
 return {input,measure,display,result,reference,restOrgans};
}
