import {vec,quat} from './common.mjs';

// Equivalent JS path when a browser cannot instantiate the optional module.
export function projection(asset,graph,skin,rotation,mass,c,accel){
 const {edges,lengths}=graph,n=lengths.length,rest=asset.positions;
 const active=new Uint32Array(n),axis=new Float64Array(n*3);
 if(accel){
   const {fn,fixed,input,output,copy}=accel;
   const meta=fixed(new Float64Array([c.enter,c.leave,c.limit,c.minimum,c.maximum,c.relax]));
   const a=output(active,'active'),d=output(axis,'axes'),args=[edges,lengths,rest].map(fixed);
   return ()=>{
     const p=input(skin);
     const total=fn.straighten(n,...args,input(rotation),input(mass),p,meta,a,d);
     copy(skin,p);return total;
   };
 }
 const q=quat(),delta=vec(),e=vec(),v=vec(),w=vec(),dir=vec(),aux=vec();
 return ()=>{
   let total=0;
   for(let k=0;k<n;k++){
     const a=edges[2*k],b=edges[2*k+1];
     if(!mass[a]&&!mass[b])continue;
     delta.fromArray(skin,3*a).sub(aux.fromArray(skin,3*b));
     const span=lengths[k];
     e.fromArray(rest,3*a).sub(aux.fromArray(rest,3*b));
     v.copy(e).applyQuaternion(q.fromArray(rotation,4*a));
     w.copy(e).applyQuaternion(q.fromArray(rotation,4*b));
     dir.addVectors(v,w);
     const projection=delta.dot(dir);
     if(projection>0&&projection*projection>=span*span*c.enter*c.enter*dir.lengthSq()&&delta.lengthSq()<=span*span*c.leave*c.leave)continue;
     active[total]=k;
     dir.normalize().multiplyScalar(span).toArray(axis,3*total++);
   }
   for(let i=0;i<c.limit;i++){
     let changes=0;
     for(let j=0;j<total;j++){
       const k=active[j],a=edges[2*k],b=edges[2*k+1],span=lengths[k],r=span*span;
       v.fromArray(skin,a*3);w.fromArray(skin,b*3);
       dir.fromArray(axis,3*j);delta.subVectors(v,w);
       if(delta.dot(dir)>=c.minimum*r&&delta.lengthSq()<=r*c.maximum*c.maximum)continue;
       dir.sub(delta).multiplyScalar(c.relax/(mass[a]+mass[b]));
       v.addScaledVector(dir,mass[a]).toArray(skin,a*3);
       w.addScaledVector(dir,-mass[b]).toArray(skin,b*3);
       changes++;
     }
     if(!changes)break;
   }
   return total;
 };
}

// A face can have ample area at the start of a pass and still turn inside
// out when a neighboring face pushes a shared corner. Keep the incident
// triangles of every moved corner in the active set until convergence.
export function residual(asset,graph,skin,norm,mass,c,tangentOnly=false){
 const {triangles:f}=asset,{area}=graph;
 const queue=new Uint32Array(area.length),a=vec(),b=vec(),d=vec(),u=vec(),v=vec(),w=vec(),m=vec();
 const queued=new Uint8Array(area.length),visited=new Uint8Array(mass.length);
 const offsets=new Uint32Array(mass.length+1),faces=new Uint32Array(f.length);
 for(const i of f)offsets[i+1]++;
 for(let q=1;q<offsets.length;q++)offsets[q]+=offsets[q-1];
 const cursor=offsets.slice();
 for(let k=0;k<f.length;k++)faces[cursor[f[k]]++]=k-k%3;
 let count=0;
 function move(q,dir,gain){
   const step=mass[q]*gain;
   if(!step)return;
   a.fromArray(skin,q*3).addScaledVector(dir,step).toArray(skin,q*3);
   if(visited[q])return;
   visited[q]=1;
   for(let j=offsets[q];j<offsets[q+1];j++){
     const k=faces[j];
     if(queued[k/3])continue;
     queued[k/3]=1;queue[count++]=k;
   }
 }
 function flatten(v,q){
   const j=q*3,x=norm[j],y=norm[j+1],z=norm[j+2];
   const n=x*x+y*y+z*z;
   if(!n)return;
   const amount=(v.x*x+v.y*y+v.z*z)/n;
   v.x-=amount*x;v.y-=amount*y;v.z-=amount*z;
 }
 function ratio(k){
   const i=3*f[k],j=3*f[k+1],h=3*f[k+2];
   a.fromArray(skin,i);b.fromArray(skin,j).sub(a);d.fromArray(skin,h).sub(a);
   m.fromArray(norm,i).add(u.fromArray(norm,j)).add(v.fromArray(norm,h)).normalize();
   return a.crossVectors(b,d).dot(m)/area[k/3];
 }
 return (buffer=skin)=>{
   skin=buffer;
   count=0;
   let repair=false;
   for(let k=0;k<f.length;k+=3){
     const i=3*f[k],j=3*f[k+1],h=3*f[k+2];
     const x=norm[i]+norm[j]+norm[h],y=norm[i+1]+norm[j+1]+norm[h+1],z=norm[i+2]+norm[j+2]+norm[h+2];
     const ax=skin[j]-skin[i],ay=skin[j+1]-skin[i+1],az=skin[j+2]-skin[i+2];
     const bx=skin[h]-skin[i],by=skin[h+1]-skin[i+1],bz=skin[h+2]-skin[i+2];
     const value=(ay*bz-az*by)*x+(az*bx-ax*bz)*y+(ax*by-ay*bx)*z;
     if(value>=3*c.activeBelow*area[k/3])continue;
     if(value<3*c.repairBelow*area[k/3])repair=true;
     queue[count++]=k;
   }
   if(!repair)return 0;
   queued.fill(0);visited.fill(0);
   for(let j=0;j<count;j++)queued[queue[j]/3]=1;
   for(let pass=0;pass<c.residualPasses;pass++){
     let lowest=1;
     for(let t=0;t<count;t++){
       const k=queue[t],i=f[k],j=f[k+1],h=f[k+2];
       a.fromArray(skin,3*i);b.fromArray(skin,3*j).sub(a);d.fromArray(skin,3*h).sub(a);
       m.fromArray(norm,3*i).add(u.fromArray(norm,3*j)).add(v.fromArray(norm,3*h)).normalize();
       const target=area[k/3],current=a.crossVectors(b,d).dot(m);
       if(current>=c.target*target)continue;
       lowest=Math.min(lowest,current/target);
       v.crossVectors(d,m);w.crossVectors(m,b);u.addVectors(v,w).negate();
       if(tangentOnly){flatten(u,i);flatten(v,j);flatten(w,h)}
       const denom=u.lengthSq()*mass[i]+v.lengthSq()*mass[j]+w.lengthSq()*mass[h];
       if(!denom)continue;
       const gain=c.correction*(c.target*target-current)/denom;
       move(i,u,gain);move(j,v,gain);move(h,w,gain);
     }
     // The final correction can disturb an earlier face in this sweep.
     if(lowest>=c.repairBelow){
       let t=0;
       while(t<count&&ratio(queue[t])>=c.repairBelow)t++;
       if(t===count)return pass+1;
     }
   }
   return c.residualPasses;
 };
}
