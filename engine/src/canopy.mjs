import {T,Y,X,Z,vec,color,noise,TAU,finish,clamp,lerp} from './common.mjs';
import {leavesInWind} from './filter-light.mjs';
import {batch,weathered} from './terrain.mjs';

function wood(t,points,radii,base,sides,rng){
 const tube=new T.CatmullRomCurve3(points);
 const samples=(points.length-1)*3;
 const frames=tube.computeFrenetFrames(samples,false);
 let last=[];
 const ridges=Array.from({length:sides},()=>rng()*.18-.09);
 for(let i=0;i<=samples;i++){
   const s=i/samples,p=tube.getPointAt(s),f=s*(radii.length-1);
   const r=lerp(radii[Math.floor(f)],radii[Math.ceil(f)],f-Math.floor(f)),ids=[];
   for(let j=0;j<sides;j++){
     const u=TAU*j/sides+.061*Math.sin(s*5+ridges[j]);
     const depth=1+.087*Math.cos(5*u+s)+ridges[j]*(1+.6*Math.cos(u+4*s));
     const surface=p.clone().addScaledVector(frames.normals[i],r*depth*Math.cos(u))
       .addScaledVector(frames.binormals[i],r*depth*Math.sin(u));
     const tint=base.clone().multiplyScalar(.69+.28*rng()+2.19*ridges[j]+.19*s);
     ids.push(t.vertex(surface,tint));
   }
   if(i)for(let j=0;j<sides;j++){
     const next=(j+1)%sides;
     t.quad(last[j],last[next],ids[next],ids[j]);
   }
   last=ids;
 }
 const core=t.vertex(points.at(-1),base);
 for(let j=0;j<sides;j++)t.face(last[j],last[(j+1)%sides],core);
}

// A central vein, three pairs of lobes and a folded tip. The same outline
// is reused for litter, branches and a handful of wind-borne leaves.
function leafShape(){
 const rows=[[0,.01],[.14,.237],[.23,.162],[.38,.326],[.45,.205],[.62,.305],[.71,.142],[.84,.18],[1,.003]];
 const v=[],f=[],rgb=[];
 for(const [i,[t,w]] of rows.entries()){
   const y=.09*Math.sin(t*Math.PI)-.037*t;
   v.push(-w,y,t,.02*t,y+.044*Math.sin(Math.PI*t),t,w,y-.023*t,t-.056*t);
   rgb.push(.79,.76,.71,1.1,1.06,.92,.94,.91,.8);
   const j=i*3;
   if(i)f.push(j-3,j,j-2,j,j+1,j-2,j-2,j+1,j-1,j+1,j+2,j-1);
 }
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.Float32BufferAttribute(v,3));
 geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));geo.setIndex(f);geo.computeVertexNormals();
 return geo;
}

export function canopy(parent,config,props,rng,field){
 const c=config.oak,stems=batch(),trunks=batch(),leaves=[];
 const sample=colors=>color(colors[Math.floor(rng()*colors.length)]);
 const at=(x,y,z,a,l)=>vec(x+Math.cos(a)*l,y,z+Math.sin(a)*l);
 function leaf(p,l,a,b,k,tint){
   leaves.push({p,l,a,b,k,tint});
 }
 function cluster(p,size,n,palette){
   for(let k=0;k<n;k++){
     const angle=rng()*TAU,spread=Math.sqrt(rng())*size;
     const position=at(p.x,p.y+size*(rng()-.5)*.59,p.z,angle,spread);
     const tint=sample(palette).multiplyScalar(.56+rng()*.86);
     leaf(position,(.16+.33*rng())*Math.min(1,size*1.25),angle,rng()*1.72-.95,(rng()-.5)*2.55,tint);
   }
 }
 function tree([x,z,width],big){
   const tone=sample(c.wood),height=c.height*(.64+.71*rng());
   const bend=width*(rng()-.5),kink=width*(rng()-.5);
   const positions=[vec(x,-.31,z),vec(x,.179,z),vec(x+bend*.23,1.175,z+kink*.34),
       vec(x+bend,height*.49,z+kink),vec(x+bend*1.43,height*.77,z-kink*.45),vec(x+bend*2.16,height,z+kink*1.84)];
   wood(trunks,positions,[1.51,1.13,.903,.77,.59,.31].map(v=>width*v),tone,big?c.sides:c.rings,rng);
   if(big){
     for(let i=0;i<c.roots;i++){
       const a=TAU*(i+.325*rng())/c.roots;
       const r=width*(.27+rng()*.29),far=(2.01+1.64*rng())*width;
       let root=at(x,-.107,z,a,far);
       const toward=Math.sign(z);
       const adjust=p=>{p.z=toward*Math.max(.496+r*.63,p.z*toward);return p};
       const trace=[at(x,width*(.753+.55*rng()),z,a,width*.49),
         adjust(at(x,r*.23,z,a,width)),adjust(at(x,r*.084,z,a+.071,far*.694)),adjust(root)];
       wood(stems,trace,[r*.674,r,r*.55,r*.11],tone,c.rings,rng);
     }
   }
   const count=big?c.limbs:3;
   for(let i=0;i<count;i++){
     const a=TAU*(i/count+rng()*.22),y=2.15+rng()*height*.51;
     const r=width*(.215+.306*rng()),l=(1.07+2.17*rng())*(big?1:.78);
     const start=vec(x+bend*.64,y,z+kink*.42);
     const head=at(x,y+l*(.448+.236*rng()),z,a+.14,l);
     wood(stems,[start,at(x,y+.46,z,a,l*.4),at(x,head.y-.28,z,a+.19,l*.75),head],
         [r,r*.77,r*.42,r*.12],tone,big?10:6,rng);
     cluster(head,l*.49,big?145:41,rng()<.66?c.colors:c.moss);
   }
 }
 for(const record of c.stems)tree(record,true);
 for(let i=0;i<c.grove;i++){
   const x=(rng()-.5)*c.radius*2.43,z=-2.54-Math.pow(rng(),.784)*c.radius;
   tree([x,z,.102+Math.pow(rng(),1.46)*.61],false);
 }
 for(let i=0;i<c.understory;i++){
   const p=vec((rng()-.5)*30,.12+rng()*1.8,-2.83-rng()*10.9);
   cluster(p,.53+rng()*.58,63,rng()<.29?c.colors:c.moss);
 }
 for(const p of props){
   const start=vec(...p.origin);
   const stem=vec(...config.seedBody.stalk.at(-1)).multiplyScalar(p.radius).applyAxisAngle(Z,p.spin??0).add(start);
   const nearest=c.stems.reduce((a,b)=>Math.hypot(a[0]-start.x,a[1]-start.z)<Math.hypot(b[0]-start.x,b[1]-start.z)?a:b);
   const from=vec(nearest[0],start.y+.82,nearest[1]);
   const mid=from.clone().lerp(stem,.53);mid.y+=.123;
   const end=from.clone().lerp(stem,.79);end.y+=.12;
   wood(stems,[from,mid,end,stem],[.132,.086,.032,.012],color(c.bark),c.rings,rng);
   for(let i=0;i<11;i++){
     const t=(i+1)/12;
     const branch=mid.clone().lerp(end,t);
     const v=branch.clone().add(vec((rng()-.5)*.41,rng()*.29-.16,-.183+rng()*.3));
     wood(stems,[branch,branch.clone().lerp(v,.41),v],[.02,.011,.005],color(c.bark),6,rng);
     leaf(v,.127+rng()*.154,rng()*TAU,.61+rng()*.64,-.7+rng(),sample(c.leaves));
   }
   leaf(stem,.176,.9,.87,-.73,sample(c.leaves));
 }
 for(let i=0;i<c.leafCount;i++){
   const edge=rng()<.96;
   const x=(rng()-.5)*24,z=edge?(rng()<.6?-1:1)*(.342+rng()**1.7*5.42):(rng()-.5)*.86;
   const l=.043+rng()*.137;
   leaf(vec(x,.003,z),l*(edge?1:.5),rng()*TAU,-.047,.17*(rng()-.5),sample(c.leaves).multiplyScalar(.43+.71*rng()));
 }
 const bark=weathered(new T.MeshStandardMaterial({roughness:.96,vertexColors:true,side:T.DoubleSide}),'bark');
 trunks.build(parent,'Oaks',bark,true);stems.build(parent,'Branches and roots',bark,true);
 const geo=leafShape(),mat=new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true,emissive:'#160700'});
 leavesInWind(mat,field);
 const litter=new T.InstancedMesh(geo,mat,leaves.length),obj=new T.Object3D();
 leaves.forEach(({p,l,a,b,k,tint},i)=>{
   obj.position.copy(p);obj.rotation.set(b,a,k,'YXZ');obj.scale.setScalar(l);obj.updateMatrix();
   litter.setMatrixAt(i,obj.matrix);litter.setColorAt(i,tint);
 });
 finish(litter,'Oak leaves',parent);litter.receiveShadow=true;
 const drifting=new T.InstancedMesh(geo,mat,c.floaters);
 const seeds=Array.from({length:c.floaters},(_,i)=>{
   drifting.setColorAt(i,sample(c.leaves));
   return {x:(rng()-.45)*19,z:-6.13+5.81*rng(),y:rng(),speed:.35+.28*rng(),scale:.083+.105*rng(),w:TAU*rng()};
 });
 finish(drifting,'Falling leaves',parent);
 const points=[];
 for(let j=0;j<c.motes;j++)points.push((rng()-.47)*19,rng()*3.07,-2.31+3.57*rng());
 const motes=new T.BufferGeometry();
 motes.setAttribute('position',new T.Float32BufferAttribute(points,3));
 const dust=finish(new T.Points(motes,new T.PointsMaterial({color:'#ffe0a0',size:.0098,opacity:.43,transparent:true,depthWrite:false,
   blending:T.AdditiveBlending})),'Pollen',parent);
 return time=>{
   seeds.forEach(({x,y,z,speed,scale,w},i)=>{
     const lift=c.heightFall-((y*c.heightFall+speed*time)%c.heightFall),t=time*speed;
     obj.position.set(x+c.wind*Math.sin(t*2.1+w),lift,z+c.air*Math.sin(2.67*t+w));
     obj.rotation.set(.36*Math.cos(t*5.71+w),t*3.64+w,Math.sin(t*2.76+w)*1.26);
     obj.scale.setScalar(scale*rampSafe(lift));obj.updateMatrix();
     drifting.setMatrixAt(i,obj.matrix);
   });
   drifting.instanceMatrix.needsUpdate=true;
   dust.position.set(.37*Math.sin(time*.56),.11+.08*Math.sin(time*.839),.122*Math.cos(time*.741));
 };
}
const rampSafe=h=>clamp(h*3.5);
