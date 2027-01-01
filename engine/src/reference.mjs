// The reference is a local Blob and is never uploaded or persisted.
import {sourceFields} from './score.mjs';

export function referenceVideo(canvas,options,report,present=null){
 const panel=canvas.parentElement,ctx=canvas.getContext('2d');
 let video=null,identity='',url='',stamp=0,job=null,last=null,edition=null;
 function detach(){
   if(url)URL.revokeObjectURL(url);
   if(video){video.removeAttribute('src');video.load()}
   video=null;identity=url='';job=null;last=edition=null;stamp++;panel.hidden=true;
   ctx.clearRect(0,0,canvas.width,canvas.height);
 }
 function draw(){
   if(!video||!job||video.seeking||video.readyState<2)return;
   if(Math.abs(job.time-video.currentTime)>.5/job.fps){seek();return}
   const w=canvas.width,h=canvas.height;
   const width=video.videoWidth/(edition?.scale??1),height=video.videoHeight/(edition?.scale??1);
   const scale=job.focus?w/job.focus.width:Math.min(w/width,h/height);
   ctx.fillStyle='#071412';ctx.fillRect(0,0,w,h);
   ctx.save();
   ctx.translate(w/2,h/2);
   ctx.scale(scale,scale);
   if(job.focus){
     const {x,y,slope}=job.focus;
     ctx.rotate(-Math.atan(slope));
     ctx.translate(-x,-y);
   }else ctx.translate(-width/2,-height/2);
   ctx.drawImage(video,0,0,width,height);
   const {mark,part}=job;
   if(mark){
     const fields={...sourceFields,lids:['upper','lower'],fore:['carpus','toe','fore'],hind:['hock','end','hind'],extension:['hock','tail'],drop:['hock','back'],head:['withers','nose'],back:['back','withers']};
     for(const p of fields[part]??[part]){
       if(mark[p+'_x']==null)continue;
       ctx.beginPath();ctx.arc(mark[p+'_x'],mark[p+'_y'],5/scale,0,2*Math.PI);
       ctx.fillStyle='#fff';ctx.strokeStyle='#102118';ctx.lineWidth=2/scale;ctx.fill();ctx.stroke();
     }
   }
   ctx.restore();
   last=job.frame;
   present?.(last);
 }
 function seek(){
   if(!video||!job||!video.readyState||video.seeking)return;
   if(Math.abs(job.time-video.currentTime)<.5/job.fps){draw();return}
   video.currentTime=job.time;
 }
 async function attach(file,record){
   detach();
   if(!file)return;
   const id=stamp;
   if(!globalThis.crypto?.subtle)throw Error('File verification needs a local file, localhost or HTTPS.');
   if(file.size>options.maxFile)throw Error('This file is larger than the supported references.');
   const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
   const hash=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
   if(id!==stamp)return;
   edition=record.editions?.find(item=>item.sha256===hash)??null;
   if(hash!==record.sha256&&!edition)throw Error('This file differs from the marked video. Check the recording and edition below.');
   identity=record.sha256;url=URL.createObjectURL(file);
   video=document.createElement('video');video.muted=true;video.playsInline=true;video.preload='auto';
   video.onseeked=video.onloadeddata=()=>{if(id===stamp)draw()};
   video.onerror=()=>{if(id===stamp){detach();report('This browser could not decode the local video.')}};
   video.src=url;panel.hidden=false;
 }
 function render(study,frame,part,detail){
   if(!video)return;
   if(identity!==study.c.sha256){detach();return}
   const camera=study.c.view;
   let focus=null;
   if(camera){
     const [x,y,slope]=camera.positions[frame-study.start];
     focus={x,y:y+camera.drop,slope,width:camera.width};
   }
   if(detail)focus={...detail,slope:focus?.slope??0};
   const fps=edition?edition.rate[0]/edition.rate[1]:study.fps;
   const time=(frame*(edition?.frames??1)+options.sampleOffset)/fps;
   job={focus,time,fps,part,frame,mark:study.c.marks.find(r=>r.frame===frame)};
   seek();
 }
 return {attach,render,detach,get current(){return last}};
}
