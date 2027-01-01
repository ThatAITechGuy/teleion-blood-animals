import {T,vec,TAU,clamp,lerp,ramp,sidePoint,SIDES} from './common.mjs';

// Split the longest centroid axis. Emit both children immediately after
// the parent, then the first index past that subtree for stackless traversal.
export function hierarchy(asset,leaf){
 const v=asset.positions,f=asset.triangles;
 const data=Float32Array.from(f,(_,k)=>{
   const j=k-k%3,d=k%3;
   return (v[3*f[j]+d]+v[3*f[j+1]+d]+v[3*f[j+2]+d])/3;
 });
 const tree=[],ordered=[];
 function split(ids){
   const offset=tree.length;
   tree.push(0,ordered.length,0);
   if(ids.length<=leaf){
     for(const k of ids)ordered.push(f[k],f[k+1],f[k+2]);
     tree[offset+2]=ids.length*3;
   }else{
     let widest=-Infinity,axis=0;
     for(let d=0;d<3;d++){
       let lo=Infinity,hi=-Infinity;
       for(const k of ids){lo=Math.min(lo,data[k+d]);hi=Math.max(hi,data[k+d])}
       if(hi-lo>widest){widest=hi-lo;axis=d}
     }
     ids.sort((a,b)=>data[a+axis]-data[b+axis]||a-b);
     const mid=ids.length>>1;
     split(ids.slice(0,mid));split(ids.slice(mid));
   }
   tree[offset]=tree.length/3;
 }
 split(Array.from({length:f.length/3},(_,i)=>3*i));
 return {ranges:Uint32Array.from(tree),triangles:Uint16Array.from(ordered)};
}

export function visibility(s,asset,high,solver,accel,c,quality){
 const {positions:rest,vertices:n}=asset;
 const light=new Float32Array(high?.surface.vertices??n).fill(1);
 const neutral=()=>{light.fill(1);return {rays:0,hits:0,vertices:0,available:!!accel,focus:'off'}};
 let nodes,tree,triangles,bounds,options,samples,count;
 const chosen=new Uint16Array(n),out=new Float32Array(n),a=new Float32Array(n),b=new Float32Array(n);
 const joint=new Float32Array(n),face=new Float32Array(n);
 const normal=vec(),view=vec(),pos=vec(),direction=vec();
 const sites=['fore','hind'].flatMap(key=>SIDES.flatMap(side=>
   s[key].map((row,i)=>[sidePoint(row,side),s.widths[key][Math.min(i,s.widths[key].length-1)][0]])));
 function setup(){
   const data=hierarchy(asset,c.leaf);
   nodes=data.ranges.length/3;
   tree=accel.fixed(data.ranges);triangles=accel.fixed(data.triangles);
   bounds=accel.output(new Float32Array(6*nodes),'bounds');
   options=accel.fixed(new Float64Array([c.epsilon,c.bias,s.skull[1]*c.reach,c.maxCoordinate,c.pole]));
   count=quality==='cinema'?c.cinema:c.samples;
   const matrix=new Float32Array(3*count);
   for(let i=0;i<count;i++){
     const q=(i+.5)/count,r=Math.sqrt(q),phi=TAU*(i*c.turn+c.phase);
     matrix.set([r*Math.cos(phi),r*Math.sin(phi),Math.sqrt(1-q)],3*i);
   }
   samples=accel.fixed(matrix);
   for(let i=0;i<n;i++){
     pos.fromArray(rest,3*i);
     const name=asset.drivers[asset.indices[i*asset.influences]];
     face[i]=name==='head'||name.startsWith('ear')?1:
       ramp(s.neck.origin[2]+s.skull[2],s.neck.origin[2],pos.z);
     for(const [point,width] of sites){
       const scale=Math.max(width,s.pads.radius);
       joint[i]=Math.max(joint[i],ramp(c.outside,c.near,point.distanceTo(pos)/scale));
     }
   }
 }
 function trace(focus='all',camera=null){
   if(!accel||focus==='off')return neutral();
   if(!['all','face','joints','near'].includes(focus))throw Error('Unsupported occlusion mask');
   if(!nodes)setup();
   let used=0;
   const selected=focus==='face'?face:focus==='joints'?joint:null;
   for(let i=0;i<n;i++){
     if(!((selected?selected[i]:focus==='all'?1:Math.max(face[i],joint[i]))>c.min))continue;
     if(camera){
       view.subVectors(camera,vec().fromArray(solver.skin,3*i)).normalize();
       if(view.dot(normal.fromArray(solver.norm,3*i))<c.dot)continue;
     }
     chosen[used++]=i;
   }
   const dst=accel.output(out,'rays');
   const hits=accel.fn.shadow(nodes,tree,triangles,accel.input(solver.skin),accel.input(solver.norm),
     accel.input(chosen),used,samples,count,options,bounds,dst);
   accel.copy(out,dst);
   a.fill(0);
   for(let i=0;i<used;i++){
     const j=chosen[i],strength=selected?selected[j]:(focus==='all'?1:Math.max(joint[j],face[j]));
     a[j]=out[i]*strength;
   }
   const {index,ids}=solver.graph;
   let src=a,dest=b;
   for(let pass=0;pass<c.passes;pass++){
     for(let i=0;i<n;i++){
       let sum=0;
       for(let j=index[i];j<index[i+1];j++)sum+=src[ids[j]];
       dest[i]=lerp(src[i],sum/(index[i+1]-index[i]),c.blur);
     }
     [src,dest]=[dest,src];
   }
   for(let i=0;i<n;i++)src[i]=clamp(1-c.gain*src[i],c.floor,1);
   if(high)high.apply(src,light,1);else light.set(src);
   return {rays:used*count,hits,vertices:used,available:true,focus};
 }
 return {light,trace,neutral};
}

// Three.js visibility masks can be different for two cameras in one scene.
// Short and long fibers share a draw call. Their shader sees the camera mask.
export function viewPasses(animal,settings,trace){
 const {fur,face,soles,balance,layers}=animal;
 const names=Object.fromEntries(settings.passes.map(p=>[p.id,p.layer]));
 const filters=new WeakMap();
 let installed=false,stats=trace.neutral(),cache='';
 const classify=(obj,name)=>obj.traverse(child=>child.layers.set(names[name]));
 function install(){
   if(installed)return;
   classify(fur.velvetMesh,'undercoat');
   fur.hairs.layers.set(names.down);fur.hairs.layers.enable(names.guards);
   classify(soles.parent,'paws');classify(balance.display.group,'overlay');
   classify(layers[6],'organ');
   for(const layer of layers.slice(0,5))classify(layer,'anatomy');
   for(const child of face.parent.children){
     classify(child,child.name.startsWith('Orbit')?'eyes':/Vibrissa|Whisker/.test(child.name)?'vibrissae':'nose');
   }
   for(const eye of face.eyes.eyes)for(const fringe of eye.lashes??[]){
     // Follow the short-fiber camera mask, even inside a visible eye.
     // The eye group supplies the first condition. Render each
     // hair only if this camera also includes the short coat.
     const mesh=fringe.mesh;
     mesh.onBeforeRender=(_,__,camera)=>mesh.geometry.setDrawRange(0,camera.layers.isEnabled(names.down)?Infinity:0);
   }
   fur.hairs.onBeforeRender=(_,__,camera)=>fur.select(camera.layers.isEnabled(names.down),camera.layers.isEnabled(names.guards));
   installed=true;
 }
 function set(camera,flags={}){
   install();
   for(const [key,lane] of Object.entries(names))camera.layers[flags[key]===false?'disable':'enable'](lane);
   filters.set(camera,{...flags});
 }
 function shade(camera,focus='auto',view='study',still=false,version=0,eye=camera.position){
   if(!filters.has(camera))set(camera);
   let selection=focus;
   if(focus==='auto')selection=view==='portrait'?'face':['paws','hocks','belly','ventral'].includes(view)?'joints':'near';
   if(!still||!layers[5].visible)selection='off';
   const key=selection==='off'?'off':[selection,version,...eye.toArray()].join('/');
   if(cache===key)return stats;
   cache=key;
   stats=trace.trace(selection,eye);
   fur.shade(trace.light);
   return stats;
 }
 return {set,shade,trace,get stats(){return stats},get flags(){return filters}};
}
