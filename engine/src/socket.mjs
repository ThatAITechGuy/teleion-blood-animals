import {T,SIDES,clamp,lerp,ramp,vec,eyeBasis,color,finish} from './common.mjs';
import {chart,grid} from './surface.mjs';
import {margins} from './palpebral.mjs';
import {relief} from './relief.mjs';
import {fringe} from './fringe.mjs';
import {glass} from './cornea.mjs';
import {pigment} from './pigment.mjs';

// The globe is carried by the skull. A strip of skin starts tangent to
// the dome and ends on live barycentric attachments. The final row is
// shared with the hide. The upper and lower rims meet along one curve.
export function socket(parent,s,asset,sign,detail,measured){
 const c=measured.design;
 const {margin,tilt,width:w,aspect}=margins(s,detail,asset.id,measured);
 const basis=eyeBasis(s,sign),{center,n,u,v}=basis;
 const cols=c.samples,span=c.feather+c.ring;
 const group=finish(new T.Group(),'Orbit '+sign,parent);
 const map=chart(asset,center,u,v,n,w*(1+2*span));
 const home=map(0,0);
 const support=relief(asset,basis,w*c.support.radius,c.support);
 let lost=0,raised=0;
 function fit(point,r){
   const weight=Math.sin(Math.PI*r)**c.support.falloff;
   const amount=support.project(point,w*c.support.clearance*weight,w*c.support.softness*weight);
   if(amount==null)lost++;
   else raised=Math.max(raised,amount/w);
 }
 const lens=glass(s,c,detail,basis,sign);
 const globe=grid(group,'Corneal aperture '+sign,cols,c.heightSteps,lens.material);
 const edges=new T.BufferAttribute(new Float32Array(globe.uv.length),2);
 globe.mesh.geometry.setAttribute('edges',edges);
 const frame=Array.from({length:cols+1},(_,i)=>{
   const x=2*i/cols-1;
   const q=Math.sqrt(clamp(1-x*x)),t=ramp(-1+c.inner,-1,x);
   const wing=span*(1+c.tear*t);
   const beyond=x*(1+wing),top=margin(x,1,0),bottom=margin(x,-1,0);
   const chord=tilt*x;
   const closed=margin(x,1,1);
   const open=[bottom+chord,top+chord];
   const rim=SIDES.map((side,k)=>{
     const shoulder=lerp(c.canthus[1],c.canthus[0],t);
     const curve=Math.sqrt(shoulder**2+(1-shoulder**2)*q*q);
     const height=open[k]+side*span*curve+tilt*(beyond-x)-c.tear*t;
     const site=map(w*beyond,w*height);
     return {site,rest:site.at(asset.positions),point:vec(),shade:color(0),height,beyond};
   });
   return {x,t,closed:closed+chord,open,rim,now:[0,0]};
 });
 const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:c.outer,side:T.DoubleSide});
 mat.onBeforeCompile=shader=>{
   shader.vertexShader='varying vec2 borderUV;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nborderUV=uv;');
   shader.fragmentShader='varying vec2 borderUV;\n'+shader.fragmentShader
     .replace('#include <color_fragment>',`
       #include <color_fragment>
       vec2 local=borderUV*vec2(86.,37.);
       float fade=1.-smoothstep(.55,2.28,length(fwidth(local)));
       float grooves=sin(local.y*3.9+.92*sin(local.x*.19)+.57*cos(local.x*1.72));
       float spots=fract(52.982*fract(dot(floor(local*2.8),vec2(.0671,.00584))));
       diffuseColor.rgb*=1.+fade*(.019*grooves+.188*(spots-.5));
     `)
     .replace('#include <roughnessmap_fragment>',`
       #include <roughnessmap_fragment>
       roughnessFactor=mix(.354,roughnessFactor,smoothstep(.011,.1,borderUV.y));
     `);
 };
 const borders=SIDES.map(side=>grid(group,(side<0?'Lower':'Upper')+' eyelid '+sign,cols,c.rimSteps,mat));
 const lashes=SIDES.map((side,k)=>fringe(group,borders[k],basis,w,c,side,sign,measured.quality));
 // Give each canthus a fan of its own. Pulling the last upper and
 // lower columns to the same outer point inverts faces late in a blink.
 const corners=SIDES.map((end,side)=>{
   const label=end<0?'Medial':'Lateral',j=end<0?0:cols;
   const q=grid(group,label+' canthus '+sign,c.contactSteps,c.rimSteps,mat);
   const geo=q.mesh.geometry;
   // Triangles at the apex have a common inner vertex.
   const indices=Array.from(geo.index.array).filter((_,index)=>index>=6*c.contactSteps||index%6>=3);
   geo.setIndex(indices);
   const [low,high]=frame[j].rim;
   const arc=Array.from({length:c.contactSteps+1},(_,i)=>{
     const a=i/c.contactSteps;
     if(i===0||i===c.contactSteps)return i===0?low:high;
     const x=low.beyond+end*c.tubercle[side]*Math.sin(Math.PI*a);
     const y=lerp(low.height,high.height,a)+tilt*(x-low.beyond);
     const site=map(w*x,w*y);
     return {site,rest:site.at(asset.positions),point:vec(),shade:color(0)};
   });
   lashes.push(fringe(group,q,basis,w,c,0,sign,measured.quality,end));
   return {q,arc,end,j};
 });
 const rimSites=[...frame.flatMap(f=>f.rim),...corners.flatMap(p=>p.arc.slice(1,-1))];
 const point=vec(),delta=vec(),pig=color(0),wet=color(c.film),lid=color(c.lid),shade=color(c.rimShade);
 let dark,skin,tone,blink=-1,height=0;
 const deviation=(x,y)=>s.eyes.rise+w*(detail.mound+c.offset-c.taper*(x*x+y*y)*c.hollow);
 function dome(x,y,z=0){
   return point.copy(center).addScaledVector(u,w*x).addScaledVector(v,w*y).addScaledVector(n,deviation(x,y)+z*w);
 }
 function paint(style){
   const sampler=pigment(s,style,detail,asset.id);
   dark=color(style.dark);tone=color(style.low);skin=tone.clone().lerp(color(style.body),c.underlight);
   for(const r of rimSites){
     r.shade.copy(sampler(...r.rest.toArray()).shade);
   }
 }
 function build(){
   for(const f of frame)for(let k=0;k<2;k++)f.now[k]=blink===1?f.closed:lerp(f.open[k],f.closed,blink);
   globe.mutate((a,r,i)=>{
     const f=frame[Math.round(a*cols)],y=lerp(f.now[0],f.now[1],r);
     dome(f.x,y).toArray(globe.pos,i*3);
     globe.uv.set([f.x,y],2*i);
     edges.setXY(i,f.now[1]-y,y-f.now[0]);
   });
   edges.needsUpdate=true;
   height=margin(0,1,blink)-margin(0,-1,blink);
   globe.mesh.visible=height>Number.EPSILON;
 }
 function sew(points,inverse){
   lost=0;raised=0;
   support.update(points,inverse);
   for(const row of rimSites)row.site.at(points,row.point).applyMatrix4(inverse);
   borders.forEach((band,k)=>{
     const side=SIDES[k];
     for(const f of frame){
       const row=f.rim[k];
       row.width=row.point.distanceTo(dome(f.x,f.now[k]))/w;
     }
     band.mutate((a,b,i)=>{
       const f=frame[Math.round(a*cols)],row=f.rim[k];
       const r=b*lerp(c.hollow,1,b);
       const distance=r*row.width;
       const border=ramp(c.liner,0,distance);
       const layer=c.rim*Math.sin(Math.PI*clamp(distance/c.liner))*(side>0?1:c.slope);
       const fold=c.fold*blink*Math.sin(r*Math.PI)*Math.sin(Math.PI*distance/c.liner);
       // Interpolate in the face plane. Keep the cushion curved beside
       // the eye while handing the outer edge back to the moving hide.
       delta.subVectors(row.point,center);
       const x=lerp(f.x,delta.dot(u)/w,r),y=lerp(f.now[k],delta.dot(v)/w,r);
       const depth=delta.dot(n);
       const curve=deviation(x,y);
       const start=deviation(f.x,f.now[k]);
       const ridge=lerp(start,depth,r);
       const vault=lerp(curve,ridge,ramp(c.locking,c.spread,r));
       const edge=lerp(vault,depth,ramp(c.outer,1,r));
       const rise=w*(layer+fold)*(1-r);
       if(b===0)point.fromArray(globe.pos,(k*c.heightSteps*(cols+1)+Math.round(a*cols))*3);
       else if(b===1)point.copy(row.point);
       else point.copy(center).addScaledVector(u,w*x).addScaledVector(v,w*y).addScaledVector(n,edge+rise);
       if(b>0&&b<1)fit(point,r);
       point.toArray(band.pos,i*3);
       band.uv.set([f.x,distance],2*i);
       {
         const line=ramp(c.ring,0,distance);
         const fold=ramp(c.liner+c.ring,c.ring,distance);
         const corner=f.t*border;
         pig.copy(skin).lerp(tone,fold).lerp(lid,fold*c.slope).lerp(shade,border)
           .lerp(dark,line).multiplyScalar(lerp(1,c.press,border));
         pig.lerp(wet,clamp((side<0?c.inner:c.split)*line+corner*c.soften));
         pig.lerp(row.shade,ramp(c.locking,1,r));
         pig.toArray(band.color,i*3);
       }
     });
   });
   const low=vec(),high=vec(),chord=vec(),from=color(0);
   for(const {q,arc,end,j} of corners){
     const [a,b]=frame[j].rim;
     q.mutate((t,f,i)=>{
       const h=Math.round(f*c.rimSteps)*(cols+1)+j;
       const row=arc[Math.round(t*c.contactSteps)];
       const r=f*lerp(c.hollow,1,f);
       const bulge=Math.sin(t*Math.PI),inside=end<0;
       low.fromArray(borders[0].pos,h*3);high.fromArray(borders[1].pos,h*3);
       chord.copy(a.point).lerp(b.point,t);
       const puff=c.lacrimal*bulge*Math.sin(r*Math.PI)*lerp(1,c.press,blink);
       point.copy(low).lerp(high,t).addScaledVector(delta.subVectors(row.point,chord),r)
         .addScaledVector(n,w*puff*(inside?1:c.inner));
       if(f===1)point.copy(row.point);
       if(t===0)point.copy(low);
       else if(t===1)point.copy(high);
       else if(f>0&&f<1)fit(point,r);
       point.toArray(q.pos,i*3);
       const distance=r*lerp(a.width,b.width,t);
       q.uv.set([end*(1+bulge*r*span),distance],i*2);
       pig.fromArray(borders[0].color,h*3).lerp(from.fromArray(borders[1].color,h*3),t);
       if(inside)pig.lerp(wet,bulge*ramp(c.outer,0,r)*c.flush);
       else pig.lerp(dark,bulge*ramp(c.outer,0,r)*c.flush);
       pig.lerp(row.shade,bulge*ramp(c.locking,1,r));
       pig.toArray(q.color,i*3);
     });
   }
   softenCorners();
 }
 // The two rims and each fan have separate UVs. Reconcile their
 // normals on the anatomical seam, including every copy of the apex.
 const tangent=vec(),smooth=vec(),tmp=vec();
 const normals=mesh=>mesh.mesh.geometry.attributes.normal;
 function softenCorners(){
   for(const {q,arc,end,j} of corners){
     const fan=normals(q),width=arc.length;
     for(let h=0;h<=c.rimSteps;h++){
       const edge=h*(cols+1)+j;
       const direction=end*sign;
       if(h===0){
         tangent.copy(n);
         for(let k=0;k<2;k++)tangent.addScaledVector(tmp.fromBufferAttribute(normals(borders[k]),edge),-sign*SIDES[k]);
         tangent.normalize();
         for(let k=0;k<2;k++)smooth.copy(tangent).multiplyScalar(-sign*SIDES[k]).toArray(normals(borders[k]).array,edge*3);
         for(let i=0;i<width;i++)smooth.copy(tangent).multiplyScalar(direction).toArray(fan.array,i*3);
         continue;
       }
       for(let k=0;k<2;k++){
         const a=normals(borders[k]),i=h*width+k*(width-1);
         const polarity=-end*SIDES[k];
         tangent.fromBufferAttribute(a,edge).addScaledVector(tmp.fromBufferAttribute(fan,i),polarity).normalize();
         tangent.toArray(a.array,edge*3);
         tangent.multiplyScalar(polarity).toArray(fan.array,i*3);
       }
       for(let k=1;k<width-1;k++){
         const i=h*width+k;
         tangent.fromBufferAttribute(fan,i);
         const blend=c.diffusion*(1-h/c.rimSteps);
         tangent.multiplyScalar(1-blend).addScaledVector(n,direction*blend).normalize().toArray(fan.array,i*3);
       }
     }
   }
 }
 function update(state,rotation,points,inverse,coat){
   const next=clamp(state.blink);
   if(next!==blink){blink=next;build()}
   lens.update(state);sew(points,inverse);
   for(const p of lashes){p.mesh.visible=coat;if(coat)p.update()}
 }
 return {update,illuminate:lens.illuminate,paint,globe,borders,center:home,group,sign,frame,w,aspect,margin,tilt,corners,rimSites,lashes,
   get correction(){return raised},get missed(){return lost+rimSites.reduce((count,row)=>count+Number(!Number.isFinite(row.point.lengthSq())),0)},get height(){return height*w}};
}
