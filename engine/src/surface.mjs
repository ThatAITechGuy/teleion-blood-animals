import {T,vec,clamp,attributes,finish} from './common.mjs';

// Project triangles into an orthographic chart of the desired facial region.
// Outermost hit wins. The returned site is a barycentric attachment that can
// follow the live dermis instead of floating in front of the bind surface.
export function chart(asset,center,u,v,n,radius){
 const rest=asset.positions,faces=asset.triangles;
 const coords=new Float64Array(rest.length),p=vec(),rows=[];
 for(let i=0;i<rest.length;i+=3){
   p.fromArray(rest,i).sub(center);
   coords[i]=u.dot(p);coords[i+1]=v.dot(p);coords[i+2]=n.dot(p);
 }
 for(let k=0;k<faces.length;k+=3){
   const a=3*faces[k],b=3*faces[k+1],c=3*faces[k+2],x=coords[a],y=coords[a+1];
   const lowX=Math.min(x,coords[b],coords[c]),highX=Math.max(x,coords[b],coords[c]);
   const lowY=Math.min(y,coords[b+1],coords[c+1]),highY=Math.max(y,coords[b+1],coords[c+1]);
   if(lowX>radius||lowY>radius||highX< -radius||highY< -radius)continue;
   const bx=coords[b]-x,cx=coords[c]-x,by=coords[b+1]-y,cy=coords[c+1]-y;
   const det=bx*cy-by*cx;
   if(Math.abs(det)<=Number.EPSILON)continue;
   rows.push({a,b,c,x,y,lowX,highX,lowY,highY,bx:bx/det,cx:cx/det,by:by/det,cy:cy/det});
 }
 return (x,y,required=true)=>{
   let best=-Infinity,point=null;
   for(const r of rows){
     if(x<r.lowX||x>r.highX||y<r.lowY||y>r.highY)continue;
     const dx=x-r.x,dy=y-r.y,mb=r.cy*dx-r.cx*dy,mc=r.bx*dy-r.by*dx,ma=1-mb-mc;
     if(Math.min(ma,mb,mc)<-Number.EPSILON)continue;
     const {a,b,c}=r,depth=ma*coords[a+2]+mb*coords[b+2]+mc*coords[c+2];
     if(depth<=best)continue;
     best=depth;
     point={depth,ids:[a/3,b/3,c/3],weights:[ma,mb,mc],
       at(source,out=vec()){
         return out.set(ma*source[a]+mb*source[b]+mc*source[c],
           ma*source[a+1]+mb*source[b+1]+mc*source[c+1],
           ma*source[a+2]+mb*source[b+2]+mc*source[c+2]);
       }};
   }
   if(required&&!point)throw Error('An attachment misses the skin. Inspect the face profile.');
   return point;
 };
}

export function grid(parent,name,width,height,material){
 const geo=new T.BufferGeometry(),count=(width+1)*(height+1);
 const pos=new Float32Array(count*3),color=new Float32Array(count*3),uv=new Float32Array(count*2);
 const faces=[];
 for(let j=0;j<height;j++)for(let i=0;i<width;i++){
   const id=j*(width+1)+i;
   faces.push(id,id+1,id+width+1,id+1,id+width+2,id+width+1);
 }
 attributes(geo,{position:pos,color,uv:[uv,2]},true);
 geo.setIndex(faces);
 const mesh=finish(new T.Mesh(geo,material),name,parent);
 function mutate(fn){
   for(let j=0;j<=height;j++)for(let i=0;i<=width;i++)fn(i/width,j/height,j*(width+1)+i);
   for(const a of Object.values(geo.attributes))a.needsUpdate=true;
   geo.computeVertexNormals();
 }
 return {pos,color,uv,mutate,mesh};
}
