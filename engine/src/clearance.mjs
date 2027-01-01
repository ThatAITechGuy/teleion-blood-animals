import {vec,clamp} from './common.mjs';

// Signed distance to the axial profile in units of fruit radius.
// Join the shell and cup at the first covered latitude. The stem uses
// capsules, while the little scales only contribute a radial allowance.
export function contactField(spec){
 const c=spec.contact;
 const rows=spec.shell.filter(([y])=>y<spec.cup[0][0]).concat(
  spec.cup.map(([y,w],i)=>[y,w+(i&&i<=spec.capRows?c.scale:0)]));
 const edges=[];
 for(let i=1;i<rows.length;i++){
   const [a,b]=rows[i-1],[u,v]=rows[i];
   const p=u-a,q=v-b;
   edges.push({a,b,p,q,u,inv:1/(p*p+q*q)});
 }
 const stalk=spec.stalk.slice(1).map((v,i)=>{
   const a=vec(...spec.stalk[i]),d=vec(...v).sub(a);
   return {a,d,inv:1/d.lengthSq()};
 });
 const q=vec();
 return (x,y,z)=>{
   const r=Math.sqrt(x*x+z*z);
   let best=Infinity,inside=false;
   for(const e of edges){
     const dy=y-e.a,dr=r-e.b;
     const f=clamp((dy*e.p+dr*e.q)*e.inv);
     const u=dy-f*e.p,v=dr-f*e.q;
     best=Math.min(best,u*u+v*v);
     if(dy>=0&&y<=e.u)inside=dr*e.p<=e.q*dy;
   }
   const sign=inside?-1:1;
   let distance=sign*Math.sqrt(best);
   if(y>c.checkStem){
     for(const {a,d,inv} of stalk){
       q.set(x,y,z).sub(a);
       q.addScaledVector(d,-clamp(q.dot(d)*inv));
       distance=Math.min(distance,q.length()-c.stem);
     }
   }
   return distance;
 };
}

// Find a horizontal contact correction with the shell on the floor. The
// probe clock depends only on the cue and the shaped bind patch. It never
// depends on the most recently rendered frame. The audit independently
// evaluates every vertex of the live, deformed patch.
export function pushConstraint(spec,support,spin){
 const c=spec.contact,field=contactField(spec);
 const q=vec();
 return (socket,r,origin,orientation)=>{
   const {point,dir,probes}=socket;
   const offset=amount=>point.clone().addScaledVector(dir,r*amount);
   const test=amount=>{
     const position=offset(amount),rotation=spin(origin,position,orientation);
     const inverse=rotation.clone().invert();
     position.y=support(rotation,r,spec);
     let minimum=Infinity;
     for(const p of probes){
       q.copy(p).sub(position).divideScalar(r).applyQuaternion(inverse);
       minimum=Math.min(minimum,field(q.x,q.y,q.z));
     }
     return minimum-c.separation;
   };
   let lo=-c.back,hi=c.front;
   if(test(lo)>0||test(hi)<0)return point;
   for(let k=0;k<c.steps;k++){
     const mid=(lo+hi)/2;
     if(test(mid)<0)lo=mid;
     else hi=mid;
   }
   return offset((lo+hi)/2);
 };
}
