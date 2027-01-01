import {T,finish,vec,mat,quat,attributes,clamp} from './common.mjs';
export function decodeForms(input){
 const buf=input instanceof ArrayBuffer?input:input.buffer.slice(input.byteOffset,input.byteOffset+input.byteLength);
 const txt=new DataView(buf).getUint32(0,true);
 let cursor=Uint32Array.BYTES_PER_ELEMENT;
 const header=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,cursor,txt)));
 cursor+=txt;
 const result={};
 for(const [key,name,n,f] of header){
   const elements=new Float32Array(buf,cursor,3*n);cursor+=elements.byteLength;
   const indices=new Uint16Array(buf,cursor,3*f);cursor+=indices.byteLength;
   cursor=Math.ceil(cursor/Float32Array.BYTES_PER_ELEMENT)*Float32Array.BYTES_PER_ELEMENT;
   if(indices.some(i=>i>=n)||elements.some(x=>!Number.isFinite(x)))throw Error('Invalid form '+name);
   (result[key]??={})[name]={elements,indices};
 }
 if(cursor!==buf.byteLength)throw Error('Invalid anatomy file length');
 return result;
}

export function formMeshes(forms,group,material,s,settings){
 if(!forms)return null;
 const objects={},pivot=vec(...s.neck.origin),map=mat(),q=quat();
 for(const [name,{elements,indices}] of Object.entries(forms)){
   const geo=attributes(new T.BufferGeometry(),{position:elements});
   geo.setIndex(new T.BufferAttribute(indices,1));geo.computeVertexNormals();geo.computeBoundingBox();
   const mesh=finish(new T.Mesh(geo,material),name,group);
   mesh.castShadow=true;mesh.matrixAutoUpdate=false;objects[name]=mesh;
 }
 const center=vec(0,...s.hind[0].slice(1)),cfg=settings.structures.framework;
 const i=Math.round(clamp((center.z/settings.material.mesh.torsoSpan+1)/2)*settings.material.mesh.bodyCount);
 const {cranium,mandible,pelvis}=objects;
 const refs=Object.values(objects).map(obj=>obj.geometry.boundingBox.getCenter(vec()));
 function update(pose){
   const head=pose.drive.head;
   cranium.matrix.copy(head);mandible.matrix.copy(pose.jaw.world);
   const rest=refs[2],hip=pose.links[2].hip,opposite=pose.links[3].hip;
   const mid=hip.clone().lerp(opposite,.5);
   pelvis.matrix.copy(pose.drive['axis'+i]);
   const change=mid.sub(center.clone().applyMatrix4(pelvis.matrix));
   pelvis.matrix.elements[14]+=change.z*cfg.girdle;
   pelvis.matrix.elements[13]+=change.y*cfg.girdle;
   for(const m of Object.values(objects))m.matrixWorldNeedsUpdate=true;
 }
 return {objects,refs,update};
}
