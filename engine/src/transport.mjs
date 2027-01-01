import {vec} from './common.mjs';

// Native and JS evaluate the same fit. Sparse articulated contact targets
// reuse the JS paw rig so changes to a sole need just one implementation.
export function movement(accel,asset,graph,skinning,state,data,c){
 if(!accel?.fn?.deformTime)return null;
 const {fn,fixed,input,copy}=accel;
 const {vertices:n,influences,drivers,indices}=asset;
 const {restNormals,rails,joint,along,contactBlend,shrink,limbOf,legPart,toeBend}=data;
 const {packed,influence,stress}=skinning;
 const pack=s=>[s.xx,s.xv,s.vx,s.vv,s.xa,s.va];
 const prefix=[c.stiffness,c.relief,c.skin,c.gain,c.pressure,c.fatLimit,c.slipLimit,c.volume,c.bending];
 const config=new Float64Array(prefix.length+4+2*pack({}).length);
 config.set(prefix);
 const segments=asset.drivers.filter(name=>name.startsWith('limb0')).length-1;
 const arcIndex=new Uint16Array(n),patchIndex=new Uint16Array(n),sparse=[];
 const arcMap=drivers.flatMap((key,index)=>key.startsWith('limb')?
   [{index,part:Number(key[4]),segment:Number(key[5])}]:[]);
 for(let i=0;i<n;i++){
   if(limbOf[i]>=0&&legPart[i]<segments)arcIndex[i]=1+indices[i*influences];
   if(contactBlend[i])patchIndex[i]=sparse.push(i);
 }
 const immutable=[asset.positions,restNormals,indices,asset.weights,asset.pin,asset.thickness,
   rails,joint,along,contactBlend,shrink,graph.index,graph.ids,arcIndex,patchIndex].map(fixed);
 const peaks=new Float64Array(2),local=vec(),axis=vec(1,0,0);
 const arcs=new Float64Array(6*drivers.length),targets=new Float64Array(6*sparse.length);
 const readback=[state.transport,state.norm,state.goal,state.bands,state.thick,state.mass,
   state.inner,state.fat,state.skin,state.inertia,state.glide,state.before];
 const internal=[state.history,state.travel,state.velocity,state.drift,state.elastic,state.correction,state.compliance,peaks];
 const buffers=readback.concat(internal).map(fixed);
 const rest=asset.positions;
 const step=(pose,cold,m)=>{
   config.set([m.inverse,m.gain,m.shear,m.warm,...pack(m.fat),...pack(m.skin)],prefix.length);
   skinning.bind(pose);
   for(const {index,part,segment} of arcMap){
     const arc=pose.links[part].flex[segment];
     if(!arc)continue;
     arc.shift.toArray(arcs,index*6);
     arc.deflection.toArray(arcs,index*6+3);
   }
   for(let k=0;k<sparse.length;k++){
     const i=sparse[k],j=3*i,link=pose.links[limbOf[i]];
     const {paw,phase,toeRotation}=link,p=paw.anchor;
     paw.world(rest[j]-p.x,rest[j+1]-p.y,rest[j+2]-p.z,local).toArray(targets,6*k);
     local.fromArray(restNormals,j).applyAxisAngle(axis,phase.bend*toeBend[i])
       .applyQuaternion(toeRotation).toArray(targets,6*k+3);
   }
   fn.deformTime(n,influences,cold?1:0,...immutable,input(config),input(packed),input(influence),input(stress),
      input(arcs),input(targets),input(state.warm),...buffers);
   for(let i=0;i<readback.length;i++)copy(readback[i],buffers[i]);
   copy(peaks,buffers.at(-1));
   state.metric.slip=peaks[0];state.metric.inertia=peaks[1];
 };
 // These buffers, including the previous two velocity estimates, live
 // inside WebAssembly between samples. Synchronize on a segment boundary.
 const persistent=[state.history,state.travel,state.velocity,state.drift,state.inertia,state.glide];
 step.capture=()=>{for(const field of persistent)copy(field,fixed(field))};
 step.resume=()=>{for(const field of persistent)input(field)};
 return step;
}
