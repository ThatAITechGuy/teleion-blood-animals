// Reproject just a patch of a live shell onto a small chart. Each bin
// holds candidate triangles. Their barycentric weights, not a sampled
// height grid, set the contact surface. All lengths use the same units.
import {clamp,mat,vec} from './common.mjs';

export function relief(asset,basis,radius,options){
 const {u,v,n,center}=basis;
 const {cells,padding}=options;
 const chart=mat().makeBasis(u,v,n).setPosition(center).invert();
 const frame=mat(),p=vec(),extent=radius*padding;
 const local=[],selected=[],lookup=new Map();
 const tri=asset.triangles,rest=asset.positions;
 const inside=new Set();
 for(let i=0;i<rest.length;i+=3){
   p.fromArray(rest,i).applyMatrix4(chart);
   if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<extent)inside.add(i/3);
 }
 function add(id){
   if(!lookup.has(id)){
     lookup.set(id,selected.length);
     selected.push(3*id);
     local.push(vec());
   }
   return local[lookup.get(id)];
 }
 const patch=[];
 for(let j=0;j<tri.length;j+=3){
   const a=tri[j],b=tri[j+1],c=tri[j+2];
   if(inside.has(a)||inside.has(b)||inside.has(c))patch.push({a:add(a),b:add(b),c:add(c)});
 }
 if(!patch.length)throw Error('No skin under the selected chart');
 const buckets=Array.from({length:cells*cells},()=>[]);
 const bin=q=>clamp(Math.floor((q/radius+1)*cells/2),0,cells-1);
 function update(coordinates,inverse){
   frame.multiplyMatrices(chart,inverse);
   for(let i=0;i<selected.length;i++)local[i].fromArray(coordinates,selected[i]).applyMatrix4(frame);
   for(const bin of buckets)bin.length=0;
   for(const r of patch){
     const {a,b,c}=r;
     const x0=Math.min(a.x,b.x,c.x),y0=Math.min(a.y,b.y,c.y);
     const x1=Math.max(a.x,b.x,c.x),y1=Math.max(a.y,b.y,c.y);
     if(x1< -radius||y1< -radius||x0>radius||y0>radius)continue;
     const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y;
     const d=bx*cy-by*cx;
     if(Math.abs(d)<Number.EPSILON)continue;
     r.bx=bx/d;r.by=by/d;r.cx=cx/d;r.cy=cy/d;
     const right=bin(x1),high=bin(y1),left=bin(x0);
     for(let j=bin(y0);j<=high;j++)for(let i=left;i<=right;i++)buckets[j*cells+i].push(r);
   }
 }
 function depth(x,y){
   if(Math.max(Math.abs(x),Math.abs(y))>radius)return null;
   let best=-Infinity;
   for(const r of buckets[bin(y)*cells+bin(x)]){
     const dx=x-r.a.x,dy=y-r.a.y;
     const wb=dx*r.cy-dy*r.cx,wc=dy*r.bx-dx*r.by;
     if(wb>=0&&wc>=0&&wb+wc<=1)best=Math.max(best,r.a.z+wb*(r.b.z-r.a.z)+wc*(r.c.z-r.a.z));
   }
   return Number.isFinite(best)?best:null;
 }
 function project(point,cushion,soften){
   p.copy(point).applyMatrix4(chart);
   const floor=depth(p.x,p.y);
   if(floor==null)return null;
   const deficit=floor+cushion-p.z;
   const blend=Math.max(0,soften-Math.abs(deficit));
   const correction=Math.max(deficit,0)+(soften>0?blend*blend/(4*soften):0);
   point.addScaledVector(n,correction);
   return correction;
 }
 return {update,depth,project,count:patch.length};
}
