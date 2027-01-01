import {T,vec,quat,clamp,lerp,ramp,SIDES,TAU,finish,color} from './common.mjs';
import {grid} from './surface.mjs';

// An elliptical section of the inner trunk. Use its own height at the
// waist so abdominal tissue cannot become a bridge down to the knee.
export function sectionAt(s,z,c){
 let maximum=0,height=0,sum=0,width=0;
 for(const {center:[,y,k],radii:[w,h,l]} of s.torso){
   const span=1-((z-k)/l)**2;
   if(span<=0)continue;
   const weight=span*span;
   const dist=Math.sqrt(span);
   sum+=weight;height+=y*weight;
   maximum=Math.max(maximum,h*dist);
   width=Math.max(width,w*dist);
 }
 if(!sum)throw Error('The trunk sections must overlap');
 return {y:height/sum,width,height:maximum,z};
}

export function wall(s,settings,group,makeMaterial){
 const {wall:c}=settings.structures,m=settings.material.mesh;
 const start=s.fore[0][2],end=s.hind[0][2];
 const samples=[],panels=[],out=vec(),other=vec(),normal=vec();
 const pigment=Object.fromEntries(['rectusTint','linea','oblique','external','deep','thorax','sheath','fiber','muscle','edge']
   .map(k=>[k,color(c[k])]));
 const tone=color(0);
 const at=(a,theta,side,depth)=>{
   const z=lerp(start,end,a);
   const cut=sectionAt(s,z,c);
   const h=cut.height*Math.cos(theta);
   const radial=vec(Math.sin(theta)*cut.width*side,h,0);
   const base=vec(0,cut.y,z);
   const t=clamp((z/m.torsoSpan+1)/2)*m.bodyCount;
   const i=Math.floor(t),j=Math.ceil(t);
   return {base,radial:radial.multiplyScalar(depth),i,j,frac:t-i,a};
 };
 function patch(name,side,under,position,paint){
   const mat=makeMaterial();
   const chart=grid(group,name,c.longitudinal,c.radial,mat);
   chart.mesh.castShadow=true;
   const sites=[];
   chart.mutate((u,t,i)=>{
     const [along,theta,depth]=position(u,t);
     const sample=at(along,theta,side,depth);
     const site=out.copy(sample.base).add(sample.radial);
     site.toArray(chart.pos,3*i);sites.push(sample);
     paint(u,t).toArray(chart.color,3*i);
   });
   panels.push({chart,sites,under,name});
 }
 for(const side of SIDES){
   // Inner transverse fibers, crossing obliques, and ventral rectus columns
   // occupy different surfaces. The latter stop at the central linea alba.
   patch('Transversus abdominis',side,true,(u,v)=>[
     lerp(c.start??c.front,c.end,u),lerp(c.back,Math.PI,v),c.deepAxis],
     (u,v)=>tone.copy(pigment.deep).lerp(pigment.muscle,.231+.17*Math.cos(c.stripe*u*2)));
   patch('Internal oblique',side,true,(u,v)=>[
     lerp(c.origin,c.end,u),lerp(.265,Math.PI-c.midline,v),c.depth-c.raise*2],
     (u,v)=>tone.copy(pigment.oblique).lerp(pigment.sheath,.177*(1+Math.sin((v-u)*c.stripe))));
   patch('External oblique and intercostals',side,false,(u,t)=>{
     const fade=ramp(.36,.764,u);
     const angle=lerp(c.back,Math.PI-c.rectus*(.86+.092*Math.sin(Math.PI*u)),t);
     const z=lerp(c.front,c.end,u);
     const fiber=t+u*(1-fade*.554);
     const groove=Math.sin(c.serrations*TAU*fiber);
     return [z,angle,c.depth+c.raise*Math.sin(Math.PI*t)+c.raise*groove*.551*(1-fade)];
   },(u,t)=>{
     const fade=ramp(.28,.746,u),stripe=(t+u*(1-fade*.554))*c.stripe;
     tone.copy(pigment.thorax).lerp(pigment.external,fade).lerp(pigment.sheath,
       .427*ramp(.214,.02,t)+.295*ramp(.83,.997,t));
     const seam=ramp(.944,.999,Math.cos((u+t*.054)*c.serrations*TAU));
     tone.lerp(pigment.edge,seam*(1-fade)*.71);
     return tone.multiplyScalar(.976+c.grain*(Math.cos(stripe*2)+.58*Math.cos(stripe*.8)));
   });
   patch('Rectus abdominis',side,false,(u,t)=>{
     const anterior=lerp(c.origin,c.end,u);
     const z=anterior+c.stagger*t*(1-anterior)*anterior;
     const axis=lerp(Math.PI-c.rectus,Math.PI-c.midline,t);
     const wave=Math.sin(c.septa*Math.PI*u);
     return [z,axis,c.depth+c.raise+c.contract*wave*wave*Math.sin(Math.PI*t)];
   },(u,t)=>{
     const band=Math.abs(Math.sin(Math.PI*c.septa*u));
     const mark=ramp(c.divisions,0,band);
     return tone.copy(pigment.rectusTint).lerp(pigment.linea,Math.max(mark*.79,ramp(.832,1,t)*.63))
       .multiplyScalar(1+c.grain*Math.sin(t*c.stripe+u));
   });
   patch('Pectoral wall',side,false,(u,t)=>[
      lerp(c.front,c.origin+c.stagger,u),lerp(Math.PI-c.rectus,Math.PI-c.midline,t),c.depth+c.raise],
     (u,t)=>tone.copy(pigment.edge).lerp(pigment.fiber,.366+.2*Math.cos(c.stripe*(u-t))));
   patch('Linea alba',side,false,(u,t)=>[
     lerp(c.front,c.end,u),Math.PI-t*c.midline,c.depth+c.raise],()=>tone.copy(pigment.linea));
 }
 const center=vec();
 function draw(pose,showDeep=false){
   const breath=pose.state.breathing,flex=pose.state.arch;
   center.set(0,0,0);
   for(const panel of panels){
     const {sites,chart,under}=panel;
     chart.mesh.visible=under===showDeep;
     if(!chart.mesh.visible)continue;
     for(let k=0;k<sites.length;k++){
       const {base,radial,i,j,frac,a}=sites[k];
       const factor=1+c.raise*breath*(1-a)+flex*c.contract;
       out.copy(base).addScaledVector(radial,factor);
       other.copy(out).applyMatrix4(pose.drive['axis'+j]);
       out.applyMatrix4(pose.drive['axis'+i]).lerp(other,frac);
       out.toArray(chart.pos,3*k);
     }
     chart.mesh.geometry.attributes.position.needsUpdate=true;
     chart.mesh.geometry.computeVertexNormals();
   }
 }
 return {panels,draw};
}
