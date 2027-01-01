// Predictions and observations stay in source coordinates. Only the
// comparison scale and crop are interpolated between observed points.
import {clamp,lerp} from './common.mjs';
import {response} from './palpebral.mjs';

export const clocks=['prior','turn','fitted'];
export function observation(settings,name){
 const data=settings.blinks,record=data.events[name];
 const set={...data,prior:settings.lids[settings.gaze.cast.fox.library].prior};
 const {samples,first,last,soft,excluded}=record;
 const values=new Map(samples.map(([frame,gap,scale,x,top,bottom])=>
   [frame,{frame,gap,scale,x,top,bottom,upper_x:x,lower_x:x,upper_y:top,lower_y:bottom}]));
 const notes=new Map(excluded);
 const fps=data.rate[0]/data.rate[1];
 function point(f){
   if(!(f>=first&&f<=last))throw RangeError('Frame outside this blink');
   const prev=samples.findLast(([frame])=>frame<=f)??samples[0];
   const next=samples.find(([frame])=>frame>=f)??samples.at(-1);
   const t=prev[0]===next[0]?0:(f-prev[0])/(next[0]-prev[0]);
   const value=i=>lerp(prev[i],next[i],t);
   const scale=value(2),mark=values.get(f);
   const state=mark?(soft.includes(f)?'soft':'clear'):(notes.get(f)??'between');
   const predicted=Object.fromEntries(clocks.map(key=>[key,scale*(1-response(set,name,f,key))]));
   return {frame:f,observed:mark?.gap??null,scale,mark,state,predicted,x:value(3),y:(value(4)+value(5))/2};
 }
 const rows=Array.from({length:last-first+1},(_,i)=>point(i+first));
 const scores=Object.fromEntries(clocks.map((key,i)=>[key,
   [record.prediction.prior,record.prediction.clock,record.fit][i].meanAbsolute]));
 const reference={fps,start:first,c:{sha256:data.source,marks:[...values.values()]}};
 return {name,record,samples,rows,scores,first,last,fps,point,reference};
}

export function census(settings){
 const digits=settings.gaze.viewer.chart.digits;
 const data=['event,frame,time_s,visibility,x_px,top_px,bottom_px,observed_gap_px,open_scale_px,prior_px,turn_px,fitted_px'];
 for(const name of Object.keys(settings.blinks.events)){
   const {rows,fps}=observation(settings,name);
   for(const {frame,state,mark,observed,scale,predicted} of rows){
     data.push([name,frame,(frame/fps).toFixed(6),state,mark?.x,mark?.top,mark?.bottom,
       observed,scale,...clocks.map(k=>predicted[k].toFixed(digits))].join(','));
   }
 }
 return data.join('\r\n')+'\r\n';
}

function element(root,name,attrs,label){
 const item=document.createElementNS('http://www.w3.org/2000/svg',name);
 for(const [k,v] of Object.entries(attrs))item.setAttribute(k,v);
 if(label!==undefined)item.textContent=label;
 root.append(item);
 return item;
}
export function chart(svg,c,study,clock){
 const {first,last,point,samples}=study;
 const maximum=Math.ceil(Math.max(...samples.flatMap(r=>r.slice(1,3)))/c.step)*c.step;
 const x=f=>lerp(c.x,c.end,(f-first)/(last-first));
 const y=n=>lerp(c.base,c.y,n/maximum);
 const add=(name,attrs,label)=>element(svg,name,attrs,label);
 svg.replaceChildren();
 for(const value of [0,maximum/2,maximum]){
   const t=y(value);
   add('path',{class:'grid',d:'M'+c.x+' '+t+'H'+c.end});
   add('text',{x:c.x-7,y:t+3,'text-anchor':'end'},value);
 }
 for(const f of [first,last])add('text',{x:x(f),y:c.base+16,'text-anchor':f===first?'start':'end'},f);
 const marks=Array.from({length:c.end-c.x+1},(_,i)=>point(lerp(first,last,i/(c.end-c.x))));
 for(const key of clock==='prior'?['prior']:['prior',clock]){
   add('path',{class:key==='prior'&&clock!=='prior'?'prior':'fit',
     d:marks.map(r=>x(r.frame)+','+y(r.predicted[key])).join(' ').replace(/^/,'M')});
 }
 for(const [f,gap] of samples){
   const {state}=point(f);
   const dot=add('circle',{class:'mark '+state,cx:x(f),cy:y(gap),r:2.12});
   element(dot,'title',{},'Frame '+f+' · '+gap+' px · '+state);
 }
 const line=add('line',{class:'indicator',y1:c.y,y2:c.base});
 const cursor=add('circle',{class:'estimate',r:4.3});
 function show(r){
   const t=x(r.frame);
   line.setAttribute('x1',t);line.setAttribute('x2',t);
   cursor.setAttribute('cx',t);cursor.setAttribute('cy',y(r.predicted[clock]));
 }
 function hit(e){
   const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
   return Math.round(lerp(first,last,clamp((p.x-c.x)/(c.end-c.x))));
 }
 return {show,hit};
}
