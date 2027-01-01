import {T,vec,lerp,clamp,ramp,X,Y,Z,color,SIDES} from './common.mjs';
import {chart,grid} from './surface.mjs';
import {muzzleLine} from './jaw.mjs';

// Unwrap both sides in one chart around the muzzle. The old front and
// side projections disagreed at the whisker pad. The angular coordinate
// increases from the philtrum to the commissure. The second coordinate
// follows the curved line of closure. Keep only forward-facing sections
// of the atlas to avoid wrapping triangles behind the jaw onto the face.
function around(asset,s,o,l,parting){
 const {positions:rest,triangles}=asset,n=s.nose;
 const end=s.mouth.end[1],start=n.center[2]*l.muzzle;
 const scaled=new Float64Array(rest.length),faces=[];
 const v=vec();
 for(let j=0;j<rest.length;j+=3){
   const p=v.fromArray(rest,j).sub(o);
   const t=clamp((p.z-start)/(end-start));
   const bend=Math.atan2(p.x/n.radii[0],(end-p.z)/(end-start))/(Math.PI/2);
   const groove=n.radii[1]*l.rise*ramp(l.setback,0,Math.abs(bend));
   const line=muzzleLine(s,l,t)-s.skull[1]*parting*(1-t)**2+groove;
   scaled[j]=bend;
   scaled[j+1]=p.y-line;
   scaled[j+2]=Math.hypot(p.x,end-p.z);
 }
 for(let j=0;j<triangles.length;j+=3){
   const i=triangles[j],k=triangles[j+1],m=triangles[j+2];
   const a=scaled[3*i],b=scaled[3*k],c=scaled[3*m];
   if(Math.max(a,b,c)-Math.min(a,b,c)>2)continue;
   if(Math.min(rest[3*i+2],rest[3*k+2],rest[3*m+2])>end+o.z)continue;
   faces.push(i,k,m);
 }
 return chart({positions:scaled,triangles:faces},vec(),X,Y,Z,1);
}

export function lips(parent,s,asset,d){
 const o=vec(...s.neck.origin),m=s.mouth,n=s.nose,style=d.variants[asset.id];
 const fold=style?.labial,l=fold?{...d.lip,...fold}:d.lip;
 const count=l.mouthSteps??d.mouthSteps;
 const start=n.center[2]*l.muzzle,end=m.end[1];
 const front=chart(asset,o,X,Y,vec(0,0,-1),Math.abs(n.center[2]));
 const local=vec(),dark=color(l.tone),sides=[],strips=[];
 const locate=around(asset,s,o,l,style?.parting??0);
 for(const side of SIDES){
   const axis=X.clone().multiplyScalar(side);
   const map=chart(asset,o,Z,Y,axis,Math.abs(n.center[2]));
   const rows=[];
   for(let i=0;i<=count;i++){
     const u=i/count,site=locate(side*u,0);
     const {y,z}=site.at(asset.positions).sub(o);
     const f=clamp((z-start)/(end-start)),fade=ramp(1,l.transition,f);
     // Leave the final column one vertical sample wide. Its color and
     // relief merge into the cheek without a line of collapsed triangles.
     const h=s.skull[1]*l.border*(l.blend+l.side*Math.sin(Math.PI*f))*Math.max(1/l.steps,fade);
     const anchors=Array.from({length:l.steps+1},(_,j)=>{
       const a=2*j/l.steps-1,b=Math.pow(Math.abs(a),l.taper);
       const mark=a===0?site:locate(side*u,Math.sign(a)*h*b);
       return {a,b,mark};
     });
     rows.push({site,anchors,f,fade,y,z,normal:vec(),point:vec()});
   }
   const edge=grid(parent,'Vermilion border '+side,rows.length-1,l.steps,
     new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:l.blend}));
   const indices=edge.mesh.geometry.index.array;
   if(side>0)for(let j=0;j<indices.length;j+=3)[indices[j],indices[j+1]]=[indices[j+1],indices[j]];
   const high=color(l.upper),low=color(l.lower),pigment=color(0);
   sides.push({rows,map});
   strips.push({rows,edge,high,low,pigment,side});
 }
 function paint(style){
   if(!fold)return;
   for(const {high,low} of strips){
     high.set(style.pale).lerp(color(style.low),fold.tip);
     low.copy(high).lerp(color(style.dark),fold.shade);
   }
 }
 paint(s.styles[0]);
 const tangent=vec();
 function draw(positions,inverse,state){
   for(const {rows} of strips)for(const row of rows){
     row.site.at(positions,row.point).applyMatrix4(inverse);
   }
   for(const {rows,edge,high,low,pigment,side} of strips){
     for(let i=0;i<rows.length;i++){
       const a=rows[Math.max(0,i-l.smooth)],b=rows[Math.min(count,i+l.smooth)];
       tangent.subVectors(b.point,a.point);
       const normal=rows[i].normal;
       // The live tangent can turn inward over a compressed coarse
       // triangle. Bias the roll toward the outward fan of this row.
       const theta=Math.PI*i/(2*count);
       local.set(side*Math.sin(theta),0,-Math.cos(theta));
       normal.set(side*Math.max(0,tangent.z),0,-Math.abs(tangent.x)).normalize();
       normal.lerp(local,i===0?1:l.stability).normalize();
       normal.y=-l.middle;normal.normalize();
     }
     edge.mutate((u,v,i)=>{
       const row=rows[i%rows.length],{a,b,mark}=row.anchors[Math.floor(i/rows.length)];
       const width=l.gap+state.jaw*l.pad*row.fade;
       const roll=Math.sin(Math.PI*clamp((b-width)/(1-width)));
       const lobe=a>0?1:l.fall;
       const ratio=l.depth*lerp(l.tip,1,row.f);
       const relief=row.fade*(d.offset*l.side+m.depth*(lobe*roll+l.blend));
       const rise=ratio*(relief-m.depth*l.tuft*ramp(l.blend,1,b))*ramp(1,l.blend,b);
       mark.at(positions,local).applyMatrix4(inverse);
       local.addScaledVector(row.normal,rise).toArray(edge.pos,3*i);
       pigment.copy(dark).lerp(a>0?high:low,ramp(width,width+l.arch,b));
       const shadow=l.shadow*ramp(1,width,b)*ramp(l.gap,l.gap+l.arch,b);
       pigment.lerp(dark,shadow).multiplyScalar(1+l.shine*lobe*roll);
       if(fold) pigment.lerp(high,1-row.fade);
       pigment.toArray(edge.color,3*i);
     });
   }
 }
 return {draw,sides,front,paint,strips};
}
