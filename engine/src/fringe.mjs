// Each little tuft has its own barycentric root on the live lid. The
// triangles that carry those roots are independent of the coat surface.
import {T,noise,vec,attributes,finish,color,lerp,ramp} from './common.mjs';

export function fringe(parent,band,basis,width,design,side,sign,quality,endOfLid=0){
 const g=design.fringe,corner=endOfLid!==0;
 const cols=corner?design.contactSteps:design.samples;
 const rand=noise(g.seed+sign*g.salt+side+endOfLid*g.fan.seed);
 const n=corner?g.fan.count[quality]:g.count[quality],size=n*3,records=[];
 const pos=new Float32Array(size*3),shade=new Float32Array(size*3);
 const norm=new Float32Array(size*3);
 const geo=attributes(new T.BufferGeometry(),{position:pos,normal:norm,color:shade},true);
 const material=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:g.roughness,vertexColors:true});
 const mesh=finish(new T.Mesh(geo,material),'Short lid fibers',parent);
 const index=band.mesh.geometry.index.array,steps=design.rimSteps;
 const removed=2*steps*cols-index.length/3;
 const {n:out,u,v}=basis;
 const inner=corner?g.fan.inner:g.inner;
 if(Math.floor(inner*steps)<1||inner>=1)throw RangeError('Fibers must be outside the corner apex');
 for(let i=0;i<n;i++){
   const x=Math.floor(rand()*cols);
   const y=Math.floor(steps*lerp(inner,1,rand()));
   const tri=3*(2*(y*cols+x)+(rand()<.5?0:1)-removed);
   const a=index[tri]*3,b=index[tri+1]*3,c=index[tri+2]*3;
   const wb=Math.sqrt(rand()),wc=rand()*wb;
   const edge=2*x/cols-1;
   const sweep=corner?g.fan.arc*edge:side*(g.arc-edge*g.drop);
   const angle=(rand()-.5)*g.scatter+sweep;
   const guide=u.clone().multiplyScalar((endOfLid||1)*Math.cos(angle)).addScaledVector(v,Math.sin(angle));
   records.push({a,b,c,p:1-wb,q:wb-wc,r:wc,guide,
     length:width*(corner?g.fan.scale:1)*lerp(g.short,g.long,rand())*lerp(g.shortest,1,y/steps),
     bow:lerp(g.minRise,g.maxRise,rand()),size:width*lerp(g.thin,g.wide,rand()),
     light:lerp(g.dark,g.pale,rand()),t:taper(y/steps),origin:vec()});
 }
 function taper(age){return ramp(inner,g.part,age)}
 const org=vec(),axis=vec(),across=vec(),normal=vec(),end=vec();
 const tone=color(0);
 function at(coord,record,point){
   const {a,b,c,p,q,r}=record;
   return point.set(coord[a]*p+coord[b]*q+coord[c]*r,
     coord[a+1]*p+coord[b+1]*q+coord[c+1]*r,coord[a+2]*p+coord[b+2]*q+coord[c+2]*r);
 }
 function update(){
   const normals=band.mesh.geometry.attributes.normal.array;
   let j=0;
   for(const record of records){
     const root=at(band.pos,record,record.origin);
     at(normals,record,normal).normalize();
     if(normal.dot(out)<0)normal.negate();
     normal.lerp(out,g.steady).normalize();
     axis.copy(record.guide).addScaledVector(normal,record.bow-normal.dot(record.guide)).normalize();
     across.crossVectors(normal,axis).normalize().multiplyScalar(record.size);
     org.copy(root).add(across).toArray(pos,j);
     org.copy(root).sub(across).toArray(pos,j+3);
     end.copy(root).addScaledVector(axis,record.length).toArray(pos,j+6);
     at(band.color,record,org);
     tone.setRGB(org.x,org.y,org.z).multiplyScalar(record.light);
     tone.toArray(shade,j);tone.toArray(shade,j+3);
     tone.multiplyScalar(lerp(g.front,g.tip,record.t)).toArray(shade,j+6);
     normal.toArray(norm,j);normal.toArray(norm,j+3);normal.toArray(norm,j+6);
     j+=9;
   }
   for(const attr of Object.values(geo.attributes))attr.needsUpdate=true;
 }
 return {mesh,records,update,band,endOfLid};
}
