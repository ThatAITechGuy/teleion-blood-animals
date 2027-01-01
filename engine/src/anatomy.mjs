import {viscera} from './viscera.mjs';
import {wall,sectionAt} from './wall.mjs';
import {formMeshes} from './forms.mjs';
import {insertions} from './insertions.mjs';
import {T,vec,mat,quat,mix,lerp,color,clamp,finish,mapPoint,sidePoint,X,Y,Z,SIDES} from './common.mjs';

export function sectionMaterial(options,plane,instanced=false){
 const m=new T.MeshStandardMaterial({roughness:.792,...options});
 m.customProgramCacheKey=()=>instanced?'cross:bundles':'cross:surface';
 m.onBeforeCompile=shader=>{
   shader.uniforms.sliceAt=plane;
   shader.uniforms.sliceEnd=plane.end??{value:Infinity};
   shader.vertexShader='varying float depthInRig;\n'+shader.vertexShader.replace('#include <project_vertex>',`
     #ifdef USE_INSTANCING
       depthInRig=(instanceMatrix*vec4(transformed,1.)).z;
     #else
       // Surface vertices are already posed in rig space. Keep the
       // cut attached when the entire animal turns or travels.
       depthInRig=transformed.z;
     #endif
     #include <project_vertex>`);
   shader.fragmentShader='varying float depthInRig; uniform float sliceAt, sliceEnd;\n'+shader.fragmentShader.replace(
     '#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\n if(depthInRig<sliceAt||depthInRig>=sliceEnd) discard;');
 };
 return m;
}
function batch(group,settings,plane,i){
 const c=settings.dynamics.joints;
 const mesh=finish(new T.InstancedMesh(new T.SphereGeometry(1,...c.segments),sectionMaterial({},plane,true),
   c.bundleBudget[i]),group.name+' attachments',group);
 const q=quat(),d=vec(),v=vec(),m=mat(),shade=color(0);
 mesh.castShadow=true;mesh.count=0;
 const volumes=[],names=[],center=vec();
 let total=0;
 function link(a,b,rx,rz,paint,stretch=1.08,name=group.name){
   const len=d.subVectors(b,a).length();
   if(len<=Number.EPSILON)return;
   if(mesh.count>=c.bundleBudget[i])throw Error('Attachment budget exceeded');
   q.setFromUnitVectors(Y,d.normalize());
   m.compose(v.copy(a).lerp(b,.5),q,d.set(rx,len*.5*stretch,rz));
   const mass=volumes[mesh.count]??=rx*rz*len*stretch;
   names[mesh.count]=name;
   center.addScaledVector(v,mass);total+=mass;
   mesh.setMatrixAt(mesh.count,m);
   mesh.setColorAt(mesh.count++,shade.set(paint));
 }
 return {mesh,link,volumes,names,center,begin(){mesh.count=0;center.set(0,0,0);total=0},end(){
   center.divideScalar(total||1);
   mesh.instanceMatrix.needsUpdate=true;
   if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
 }};
}

export function anatomy(s,settings,layers,planes,forms){
 const c=settings.dynamics.joints,m=settings.material.mesh;
 const batches=layers.slice(0,3).map((layer,i)=>batch(layer,settings,planes[i],i));
 const [{link:bone},{link:band},{link:muscle}]=batches;
 const f=settings.structures.framework;
 const shells=formMeshes(forms,layers[0],sectionMaterial({color:c.bone,side:T.DoubleSide},planes[0]),s,settings);
 const organs=viscera(s,settings,layers[6],sectionMaterial({roughness:.527},planes[6],true));
 const wrap=wall(s,settings,layers[2],()=>sectionMaterial({vertexColors:true,side:T.DoubleSide},planes[2]));
 const details=insertions(s,settings,...batches);
 const offset=(p,...xyz)=>p.clone().add(vec(...xyz)),width=s.torso[0].radii[0],scale=width/.229;
 const tendon=c.ligamentRadius*scale;
 function shaft(a,b,r){
   bone(a,b,r,r,c.bone,c.boneEnd);
   for(const site of [a,b])bone(offset(site,0,-r,0),offset(site,0,r,0),r*1.36,r*1.36,c.marrow);
 }
 function draw(pose,display=true){
   shells?.update(pose);
   const weight=organs.update(pose);
   if(display&&layers[2].visible)wrap.draw(pose,!!pose.state.controls.deep);
   batches.forEach(x=>x.begin());
   const {axis,collar,tail,links,drive}=pose;
   const head=vec(...s.neck.origin),nose=vec(...s.nose.center);
   const atHead=(x,y,z)=>offset(head,x,y,z).applyMatrix4(drive.head);
   const vertebra=(a,b,w)=>{
     shaft(a,b,w);
     for(const side of SIDES){
       band(offset(a,side*w,w,0),offset(b,side*w,w,0),tendon,tendon,c.ligament,1.31);
       muscle(offset(a,side*w*1.9,0,0),offset(b,side*w*1.9,0,0),w*1.183,w*1.28,c.deep,1.84);
     }
   };
   for(let i=1;i<axis.length;i++){
     const half=mix(axis[i-1],axis[i],.5);
     vertebra(axis[i-1],half,width*f.spine);
     vertebra(half,axis[i],width*f.spine);
     for(const p of [half,axis[i]]){
       for(const sign of SIDES){
         bone(p,offset(p,sign*width*f.transverse,width*.042,width*.039),width*f.pedicle,width*f.pedicle,c.bone,1.31,'Transverse process');
         band(offset(p,sign*width*.204,0,0),offset(p,0,width*f.spinous,0),tendon*.4,tendon*.547,c.ligament,1.15,'Dorsal fascia');
       }
       muscle(offset(p,0,width*f.spinous,0),offset(p,0,-width*.069,0),width*.171,width*.328,c.deep,1.273,'Multifidus');
     }
     bone(axis[i],offset(axis[i],0,width*.279,width*.083),width*.065,width*.065,c.bone);
   }
   const rib=s.torso.at(-4),end=s.torso.at(-3);
   let previous=null,sternum=null;
   for(let i=0;i<f.ribs;i++){
     const t=i/(f.ribs-1);
     const z=lerp(s.fore[0][2]-.027,end.center[2]+end.radii[2]*.298,t);
     const cut=sectionAt(s,z,settings.structures.wall);
     const r=clamp((z/m.torsoSpan+1)*.5)*m.bodyCount,slot=Math.floor(r);
     const center=mix(axis[slot],axis[Math.ceil(r)],r-slot);
     const pulse=1+pose.state.breathing*f.breath;
     const size=cut.width*f.depth*pulse,extent=(center.y-cut.y+cut.height*f.depth*pulse)*.5;
     const ring=[],lastRib=1-clamp((t-.68)/.32);
     let keel;
     for(const sign of SIDES){
       let last=center;
       for(let k=1;k<=c.ribSteps;k++){
         const angle=k*Math.PI/c.ribSteps*(.784+.216*lastRib);
         const x=sign*Math.sin(angle)*size;
         const y=0;
         const next=offset(center,x,(Math.cos(angle)-1)*extent+y,c.ribSweep*k/c.ribSteps);
         const radius=width*f.ribRadius;
         const ventral=k>=c.ribSteps-1;
         bone(last,next,radius,radius,ventral?f.cartilage:c.bone,f.rung,'Rib '+(i+1));
         if(previous){
           const old=previous[ring.length];
           if(k<c.ribSteps-1)muscle(old,next,radius*1.15,radius*1.39,c.muscle,1.18,'Intercostal');
         }
         if(ventral&&lastRib>.995)keel=next;
         ring.push(next);
         last=next;
       }
     }
     if(keel&&sternum)shaft(sternum,keel,width*f.sternum);
     sternum=keel;previous=ring;
   }
   vertebra(axis[1],collar[0],width*.112);
   for(let i=1;i<collar.length;i++)vertebra(collar[i-1],collar[i],width*.1);
   const [h,d,l]=s.skull;
   if(!shells){
     bone(atHead(0,0,l*.737),atHead(0,.006,-l*.824),h*.726,d*.681,c.bone,1.1);
     bone(atHead(0,-d*.19,-l*.41),atHead(0,nose.y,nose.z*.916),s.nose.radii[0]*1.187,d*.298,c.marrow);
   }
   details.head(pose);
   for(const side of SIDES){
     muscle(offset(axis[0],side*width*.401,-.032,0),offset(axis.at(-1),side*width*.38,-.051,0),
       width*.293,width*.324,c.deep,1.14,'Longissimus');
   }
   for(const link of links){
     details.limb(link,pose);
     const {chain,side,fore,id,bands,load}=link;
     const [a,b,h,q]=chain,anchor=axis[fore?1:axis.length-2],r=s.widths[link.name];
     if(!fore)shaft(anchor,a,r[0][0]*.216);
     band(offset(anchor,side*.019,0,.021),offset(a,0,0,.017),tendon*1.461,tendon,c.ligament);
     for(let k=0;k<link.flex.length;k++){
       const arc=link.flex[k],p=chain[k],q=chain[k+1],radius=r[k][1]*.393;
       const pt=arc.midpoint;
       for(const corner of [p,q]){
         bone(corner,pt,radius,radius,c.bone,1.39);
         bone(offset(corner,0,-radius,0),offset(corner,0,radius,0),radius*1.36,radius*1.36,c.marrow);
       }
     }
     shaft(offset(b,.018*side,0,.013),offset(h,.014*side,0,.012),r[1][1]*.247);
     const pad=s.pads;
     for(const {knuckle,middle,tip} of link.paw.digits){
       shaft(q,knuckle,pad.width*.154);
       shaft(knuckle,middle,pad.width*.128);
       shaft(middle,tip,pad.width*.093);
       const tension=clamp(Math.abs(link.phase.bend)+link.phase.pressure*.23);
       const tint=color(c.ligament).lerp(color(c.stress),tension);
       band(offset(q,0,-tendon,0),offset(knuckle,0,-tendon,0),tendon*.51,tendon*.57,tint);
       band(offset(knuckle,0,-tendon,0),offset(tip,0,-tendon,0),tendon*.447,tendon*.416,tint);
     }
     for(const rb of bands){
       const tint=color(c.ligament).lerp(color(c.stress),rb.tension);
       band(rb.a,rb.b,tendon,tendon,tint,1.21);
       for(const [endpoint,k] of [[rb.a,-1],[rb.b,1]]){
         const center=mix(chain[rb.joint],chain[rb.joint+k],c.bandAnchor);
         band(center,endpoint,tendon,tendon,tint,1.39);
       }
       band(chain[rb.joint],mix(rb.a,rb.b,.5),tendon,tendon,tint,1.21);
     }
     const w=r[0][0]*c.upperScale*(1+load*settings.material.tissue.pressure);
     muscle(mix(anchor,a,.476),mix(a,b,.923),w,w*1.09,c.deep,1.29);
     muscle(offset(a,side*.026,0,-w*.47),offset(b,0,0,-w*.362),w*.671,w*.592,c.muscle,1.14);
     muscle(offset(a,side*.039,.028,w*.49),offset(b,side*.019,0,w*.34),w*.677,w*.654,c.muscle,1.16);
     muscle(b,h,r[1][0]*(.611+load*.146),r[1][0]*.583,c.muscle,1.12);
     muscle(h,q,r[2][0]*.587,r[2][0]*.546,c.deep);
   }
   let prev=axis.at(-1);
   for(let i=0;i<tail.length;i++){
     const width=lerp(s.tail.rootWidth,s.tail.tipWidth,i/tail.length);
     const here=tail[i];
     shaft(prev,here,width*.255);
     band(offset(prev,0,width*.344,0),offset(here,0,width*.344,0),width*.157,width*.168,c.ligament,1.36);
     muscle(prev,here,width*.775,width*.694,c.deep,1.494);
     prev=here;
   }
   batches.forEach(x=>x.end());
   return weight;
 }
 return {draw,batches,wrap,organs,shells};
}
