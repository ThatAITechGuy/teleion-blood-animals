// Lift a 2D observation into the sagittal plane occupied by the same
// landmark on this pose. Depth always comes from the animal.
import {vec} from './common.mjs';
import {recorded,toeKey,heightKey,tracks,bearingParts} from './score.mjs';

export function register(p,s,c,r,part,points){
 if(!r)return [];
 const nose=vec(...s.neck.origin).add(vec(...s.nose.center)).applyMatrix4(p.drive.head);
 const tail=p.tail[0],span=tail.z-nose.z,center=(tail.z+nose.z)/2;
 const at=(q,y,z)=>vec(q.x,y,z);
 if(c.kind==='walk'&&Object.hasOwn(bearingParts,part)){
   const value=recorded(r,c)[bearingParts[part]];
   if(value==null)return [];
   const a=points[0];
   if(part==='skull'){
     // This measurement fixes the direction only. The ring rotates
     // around the model ear at the model's visible ear-to-tip length.
     const b=points[1],distance=Math.hypot(b.y-a.y,b.z-a.z);
     const angle=Math.atan2(r.tip_y-r.ear_y,c.carry*(r.tip_x-r.ear_x));
     return [a,at(b,a.y-distance*Math.sin(angle),a.z-distance*Math.cos(angle))];
   }
   if(part==='tail')return [at(a,value*c.span,a.z)];
   if(part==='upper'){
     const b=points[1],tangent=(r.rearEdge_y-r.frontEdge_y)/(r.frontEdge_x-r.rearEdge_x);
     return [a,at(b,a.y+(a.z-b.z)*tangent,b.z)];
   }
   return [at(a,p.tail[0].y-c.span*value,a.z)];
 }
 if(tracks(c)){
   const obs=recorded(r,c),x=obs[toeKey(part)],h=obs[heightKey(part)];
   if(x==null)return [];
   const y=h==null?points[0].y:c.neutral+c.span*h;
   return [at(points[0],y,-c.span*x)];
 }
 if(c.kind==='stripe'){
   const value=recorded(r,c).crossing;
   // The study has a horizontal reading only.
   return [at(points[0],points[0].y,center-value*span)];
 }
 if(c.kind==='travel'){
   const v=recorded(r,c),x=part==='fore'?'front':'hind',y=part==='fore'?'liftFront':'liftHind';
   return v[x]==null?[]:[at(points[0],span*v[y],center-span*v[x])];
 }
 const fields={fore:['carpus','toe'],hind:['hock','end'],extension:['hock','tail'],drop:['hock','back'],head:['withers','nose'],back:['back','withers']}[part];
 if(!fields||fields.some(k=>r[k+'_x']==null||r[k+'_y']==null))return [];
 const scale=span/(c.carry*(r.nose_x-r.tail_x));
 const collar=vec(...c.withers).applyMatrix4(p.drive[c.neck]);
 const pivot={hind:'tail',extension:'tail',drop:'back'}[part]??'withers';
 const base=pivot==='tail'?tail:pivot==='back'?points[1]:collar;
 return fields.map((k,i)=>at(points[i],base.y-(r[k+'_y']-r[pivot+'_y'])*scale,
     base.z-c.carry*(r[k+'_x']-r[pivot+'_x'])*scale));
}

export function drawMatch(g,view,targets,mode,p,part,project,ink,style){
 if(mode==='none')return;
 g.save();
 g.lineJoin=g.lineCap='round';
 function line(list,width,color,dash=[]){
   if(list.length<2)return;
   g.setLineDash(dash);
   g.beginPath();g.moveTo(...list[0]);
   for(const point of list.slice(1))g.lineTo(...point);
   g.strokeStyle=color;g.lineWidth=width;g.stroke();
   g.setLineDash([]);
 }
 function dot(xy,r,fill,stroke,width){
   g.beginPath();g.arc(...xy,r,0,Math.PI*2);
   if(fill){g.fillStyle=fill;g.fill()}
   g.lineWidth=width;g.strokeStyle=stroke;g.stroke();
 }
 const lineInk=style.shadow,weight=style.weight;
 const leg={fore:0,otherFore:1,hind:2,otherHind:3,extension:2,drop:2}[part];
 if(mode==='chain'&&leg!=null){
   const l=p.links[leg],digits=l.paw.digits;
   const chain=[...l.chain,digits[Math.floor(digits.length/2)].tip].map(project);
   line(chain,weight*2,lineInk);line(chain,weight,ink);
   for(const pt of chain.slice(0,-1))dot(pt,style.joint,ink,lineInk,weight/2);
 }
 line(view,weight*2,lineInk);line(view,weight,ink);
 if(mode!=='pins'&&targets.length){
   const mapped=targets.map(project);
   for(const i of mapped.keys()){
     const link=[view[i],mapped[i]];
     line(link,weight*1.5,lineInk);line(link,weight*.7,style.light);
   }
   line(mapped,weight*1.65,lineInk,style.dashes);
   line(mapped,weight*.74,style.light,style.dashes);
   for(const xy of mapped){
     dot(xy,style.ring,null,lineInk,weight*1.63);
     dot(xy,style.ring,null,style.light,weight*.86);
   }
 }
 for(const xy of view)dot(xy,style.core,ink,lineInk,weight*.62);
 g.restore();
}
