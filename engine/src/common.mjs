import * as T from '../vendor/three.module.js';

export {T};
export const AXES=['x','y','z'], SIDES=[-1,1], LIMBS=['fore','hind'], TAU=2*Math.PI;
export const vec=(...p)=>new T.Vector3(...p), mat=()=>new T.Matrix4(), quat=()=>new T.Quaternion();
export const X=vec(1,0,0),Y=vec(0,1,0),Z=vec(0,0,1);
export const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
export const lerp=(a,b,t)=>a+(b-a)*t;
export const mix=(a,b,t)=>a.clone().lerp(b,t);
export const smooth=q=>(q=clamp(q),q*q*(3-2*q));
export const ramp=(a,b,v)=>smooth((v-a)/(b-a));
export const fract=x=>x-Math.floor(x);
export const color=value=>new T.Color(value);
export const sidePoint=(coord,sign)=>vec(coord[0]*sign,...coord.slice(1));
export const mapPoint=(p,transform)=>p.clone().applyMatrix4(transform);
export function orient(up,along){
  const z=along.clone().normalize(),x=vec().crossVectors(up,z).normalize(),y=vec().crossVectors(z,x).normalize();
  return mat().makeBasis(x,y,z);
}
export function relative(rest,world,rotation){
  return mat().makeRotationFromQuaternion(rotation).setPosition(world)
    .multiply(mat().makeTranslation(-rest.x,-rest.y,-rest.z));
}
export function noise(seed){
  // Numerical Recipes LCG with the unsigned 32-bit state mapped to [0,1).
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}
export function pathAt(samples,t){
  const v=clamp(t)*(samples.length-1),j=Math.floor(v);
  return lerp(samples[j],samples[Math.ceil(v)],v-j);
}
export function eyeBasis(s,sign){
  const e=s.eyes, center=vec(...s.neck.origin).add(sidePoint(e.pivot,sign));
  const n=vec(sign*Math.sin(e.angle),0,-Math.cos(e.angle)),u=vec(sign*Math.cos(e.angle),0,Math.sin(e.angle));
  return {center,n,u,v:Y.clone()};
}
export function decode(input){
  const buf=input instanceof ArrayBuffer?input:input.buffer.slice(input.byteOffset,input.byteOffset+input.byteLength);
  const header=new DataView(buf).getUint32(0,true);
  let offset=Uint32Array.BYTES_PER_ELEMENT;
  const spec=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,offset,header)));
  offset+=header;
  const types={'<f4':Float32Array,'<u2':Uint16Array,'|u1':Uint8Array};
  if(spec.version!==1)throw Error('Unsupported mesh format');
  for(const [key,kind,n] of spec.files){
    if(!types[kind]||!Number.isInteger(n)||n<=0)throw Error('Invalid block descriptor');
    spec[key]=new types[kind](buf,offset,n);offset+=spec[key].byteLength;
  }
  const n=spec.vertices;
  if(offset!==buf.byteLength||spec.pin.length!==n||spec.positions.length!==n*AXES.length||
    spec.indices.length!==n*spec.influences||spec.weights.length!==spec.indices.length||
    spec.triangles.some(i=>i>=n)||spec.indices.some(i=>i>=spec.drivers.length))throw Error('Invalid skin arrays');
  return spec;
}
export function attributes(geometry,fields,dynamic=false){
  for(const [name,values] of Object.entries(fields)){
    const [array,dim]=Array.isArray(values)?values:[values,AXES.length];
    const att=new T.BufferAttribute(array,dim);
    if(dynamic)att.setUsage(T.DynamicDrawUsage);
    geometry.setAttribute(name,att);
  }
  return geometry;
}
export function finish(mesh,name,parent){
  mesh.name=name;
  mesh.frustumCulled=false;
  if(parent)parent.add(mesh);
  return mesh;
}
export function dispose(group){
  const objects=new Set();
  group.traverse(o=>{
    if(o.geometry)objects.add(o.geometry);
    if(o.material)for(const m of [o.material].flat()){
      objects.add(m);
      if(m.map)objects.add(m.map);
      for(const u of Object.values(m.uniforms??{}))if(u.value?.isTexture)objects.add(u.value);
    }
  });
  objects.forEach(o=>o.dispose());
  group.removeFromParent();
}
