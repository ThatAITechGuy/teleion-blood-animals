// A single virtual sensor window moves across both renderings. Plan it
// over the whole clip so a joint never changes scale as it bends, and
// seeking from either end produces exactly the same framing.
import {clamp,lerp,vec} from './common.mjs';
import {projected,tracks,sourceFields} from './score.mjs';
import {register} from './registration.mjs';
import {cameraRig} from './camera.mjs';

export function comparisonCamera(settings,v){
 const cam=cameraRig(settings);
 cam.camera.aspect=v.width/v.height;
 cam.camera.updateProjectionMatrix();
 orientCamera(cam,settings,v);
 return cam;
}

export function orientCamera(cam,settings,v,c){
 const cc=settings.stage.camera;
 const direction=tracks(c)?c.carry:-1;
 cam.set(v.pose,true);
 cam.orbit((direction*Math.PI/2-cc.angles[v.pose][0])/cc.orbitGain,(v.tilt-cc.angles[v.pose][1])/cc.orbitGain);
 cam.scale(v.zoom);
}

// Use the central sagittal plane as a scale ruler. Feed this crop to
// the local video only. The chart still uses the original coordinates.
export function matchedWindow(camera,view,c,index){
 if(!c.view?.axes)return null;
 const [base,snow,span]=c.view.axes[index],{width:w,height:h}=view;
 const origin=vec(0,0,0).project(camera);
 const front=vec(0,0,-c.span/2).project(camera);
 const rear=vec(0,0,c.span/2).project(camera);
 const width=2*span/(front.x-rear.x);
 if(!(width>0&&Number.isFinite(width+base+snow)))throw Error('Invalid camera registration');
 return {x:base-origin.x*width/2,y:snow+origin.y*width*h/(2*w),width,slope:0};
}

function bounds(points){
 const x=points.map(p=>p[0]),y=points.map(p=>p[1]);
 return {left:Math.min(...x),right:Math.max(...x),top:Math.min(...y),bottom:Math.max(...y)};
}

export function trackWindow(series,minWidth,aspect,c){
 const centers=series.map(r=>[(r.left+r.right)/2,(r.top+r.bottom)/2]);
 const kernel=c.smooth,half=Math.floor(kernel.length/2);
 const sum=kernel.reduce((a,b)=>a+b,0);
 if(!series.length||sum<=0||kernel.length!==half*2+1||Math.min(...kernel)<0||!(aspect>0)||
   !(c.padding>=0&&c.label>=0&&2*c.padding+c.label<1))throw Error('Invalid lens plan');
 const path=series.map((_,i)=>[0,1].map(j=>kernel.reduce((s,w,k)=>
   s+w*centers[clamp(i+k-half,0,centers.length-1)][j],0)/sum));
 const width=series.reduce((limit,r,i)=>{
   const [x,y]=path[i];
   const span=Math.max(x-r.left,r.right-x,(y-r.top)*aspect,(r.bottom-y)*aspect);
   return Math.max(limit,2*span/(1-2*c.padding-c.label));
 },minWidth);
 if(!(width>0&&Number.isFinite(width)))throw Error('Empty lens window');
 return path.map(([x,y])=>({x,y:y-width/aspect*c.label/2,width}));
}

export function recording(study,part,c,aspect){
 const fields=sourceFields[part]??(tracks(study.c)?[part]:{fore:['carpus','toe','fore'],hind:['hock','end','hind'],head:['nose','withers'],
              extension:['tail','hock'],drop:['back','hock'],back:['back','withers']}[part]);
 const line=study.c.marks.flatMap(r=>{
   const pts=fields.filter(k=>r[k+'_x']!=null&&r[k+'_y']!=null).map(k=>[r[k+'_x'],r[k+'_y']]);
   const b=bounds(pts);
   if(!pts.length)return [];
   // A single visible hock gives an incomplete segment. Use the next
   // pair for framing only. The observation table remains sparse.
   if(study.c.kind==='angle'&&pts.length<2)return [];
   return [{i:r.frame,span:r.span??Math.abs(r.tail_x-r.nose_x),...b}];
 });
 if(!line.length)return [];
 const widths=line.map(r=>r.span).sort((x,y)=>x-y);
 const width=widths[Math.floor(widths.length/2)]*c.width[part];
 const series=[];
 let cursor=0;
 for(let i=study.start;i<=study.end;i++){
   while(cursor<line.length-1&&line[cursor].i<i)cursor++;
   const b=line[cursor],a=line[Math.max(0,cursor-1)];
   const t=a===b?0:clamp((i-a.i)/(b.i-a.i));
   const box={};
   for(const k of ['left','right','top','bottom'])box[k]=lerp(a[k],b[k],t);
   series.push(box);
 }
 return trackWindow(series,width,aspect,c);
}

export function planDetail(actor,study,part,camera,view){
 const {width:w,height:h,detail:c}=view;
 const positions=recording(study,part,c,w/h);
 const records=new Map(study.c.marks.map(r=>[r.frame,r]));
 const series=[],spans=[];
 camera.clearViewOffset();
 function xy(point){
   const q=point.clone().project(camera);
   return [(q.x+1)*w/2,(1-q.y)*h/2];
 }
 for(let frame=study.start;frame<=study.end;frame++){
   const vertices=[];
   for(const j of [0,1]){
     const p=actor.rig.sample(...study.input(frame,j));
     const {points}=projected(p,actor.s,study.c),group=points[part];
     const anchors=register(p,actor.s,study.c,records.get(frame),part,group);
     vertices.push(...group.map(xy),...anchors.map(xy));
     const mouth=points.head?.[1]??vec(...actor.s.neck.origin).add(vec(...actor.s.nose.center)).applyMatrix4(p.drive.head);
     spans.push(Math.abs(xy(p.tail[0])[0]-xy(mouth)[0]));
   }
   series.push(bounds(vertices));
 }
 spans.sort((x,y)=>x-y);
 const scale=spans[Math.floor(spans.length/2)]*c.width[part];
 const track=trackWindow(series,scale,w/h,c);
 return track.map((r,i)=>({...r,source:positions[i]}));
}

export function aimDetail(camera,frame,view){
 camera.clearViewOffset();
 if(!frame)return;
 const h=frame.width*view.height/view.width;
 camera.setViewOffset(view.width,view.height,frame.x-frame.width/2,frame.y-h/2,frame.width,h);
}
