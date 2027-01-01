// One WebAssembly instance per rig. Store offsets instead of views across
// growth, since growing a linear memory invalidates its typed-array views.
export async function compileSurface(load){
 if(!globalThis.WebAssembly)return null;
 try{return await WebAssembly.compile(await load())}
 catch(error){
   console.warn('Surface acceleration unavailable. Using JavaScript.',error);
   return null;
 }
}

export function accelerator(module){
 if(!module)return null;
 const fn=new WebAssembly.Instance(module,{}).exports;
 const memory=fn.memory;
 const align=Float64Array.BYTES_PER_ELEMENT,page=65536;
 let top=fn.__heap_base.value;
 const refs=new WeakMap(),scratch=new Map();
 function allocate(array){
   const ptr=top;
   top+=Math.ceil(array.byteLength/align)*align;
   const gap=top-memory.buffer.byteLength;
   if(gap>0)memory.grow(Math.ceil(gap/page));
   return ptr;
 }
 function input(array,immutable=false){
   if(!ArrayBuffer.isView(array))throw Error('Expected a typed array');
   const existing=refs.get(array);
   if(existing!==undefined&&immutable)return existing;
   const ptr=existing??allocate(array);
   refs.set(array,ptr);
   new array.constructor(memory.buffer,ptr,array.length).set(array);
   return ptr;
 }
 function output(array,tag){
   const current=scratch.get(tag);
   if(current&&current.size>=array.byteLength)return current.ptr;
   const ptr=allocate(array);
   scratch.set(tag,{ptr,size:array.byteLength});
   return ptr;
 }
 function copy(out,ptr){out.set(new out.constructor(memory.buffer,ptr,out.length));return out}
 const fixed=a=>input(a,true);
 function normals(geo){
   const p=geo.attributes.position.array,t=geo.index.array,n=geo.attributes.normal.array;
   if(n.length!==p.length||!(t instanceof Uint16Array))throw Error('Unsupported topology');
   const dst=output(n,'norm');
   fn.normals(n.length/3,t.length/3,input(p),fixed(t),dst);
   copy(n,dst);
   geo.attributes.normal.needsUpdate=true;
 }
 function subdivision(index,ids,edges,opposite,rule,fraction){
   const args=[index,ids,edges,opposite,rule,fraction].map(fixed);
   return (src,out)=>{
     const dst=output(out,'subdivision');
     if(src.length!==3*rule.length||out.length!==3*(rule.length+fraction.length))throw Error('Wrong subdivision buffer');
     fn.subdivide(rule.length,fraction.length,input(src),dst,...args);
     return copy(out,dst);
   };
 }
 function prepare(asset,graph,mass,norm,skin,c){
   const {triangles}=asset,{area,edges,lengths}=graph;
   const args=[triangles,edges,area,lengths].map(fixed);
   const config=fixed(new Float64Array([c.shorten,c.stretch,c.relaxation,c.minimumArea,c.areaRecovery,c.passes,c.orientationPasses]));
   return ()=>{
     const ptr=input(skin);
     fn.relax(area.length,lengths.length,...args,input(mass),input(norm),ptr,config);
     copy(skin,ptr);
   };
 }
 function atlas(asset){
   const n=asset.vertices;
   const primary=Uint8Array.from({length:n},(_,i)=>asset.indices[i*asset.influences]);
   const frames=new Float64Array(asset.drivers.length*16);
   const index=fixed(primary);
   return (skin,normal,comb,matrices,directions,raw)=>{
     if(raw.length<12*n||skin.length!==3*n||normal.length!==3*n||matrices.length!==asset.drivers.length)
       throw Error('Wrong atlas dimensions');
     for(let i=0;i<matrices.length;i++)matrices[i].toArray(frames,16*i);
     const dir=output(directions,'hair'),tex=output(raw,'texture');
     fn.pack(n,input(skin),input(normal),index,input(comb),input(frames),dir,tex);
     copy(directions,dir);copy(raw,tex);
   };
 }
 return {normals,prepare,subdivision,atlas,fn,input,fixed,output,copy,get bytes(){return memory.buffer.byteLength}};
}
