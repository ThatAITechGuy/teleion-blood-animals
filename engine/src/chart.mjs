import {clamp} from './common.mjs';
export const inks=['#ffb77e','#78e2bb','#eff2e9'];
export const display=(m,v,digits=1)=>v==null?'':(v*(m.unit==='%'?100:1)).toFixed(digits)+m.unit;
export function paint(node,study,curves,key,metric,frame){
 const w=node.clientWidth,h=node.clientHeight;
 const scale=window.devicePixelRatio;
 const width=Math.round(w*scale),height=Math.round(h*scale);
 if(node.width!==width||node.height!==height){node.width=width;node.height=height}
 const g=node.getContext('2d');
 g.setTransform(scale,0,0,scale,0,0);g.clearRect(0,0,w,h);
 const {start,end,c}=study;
 const range=curves.flatMap(row=>[row.observed[key],...row.values.map(v=>v[key])]).filter(Number.isFinite);
 const top=Math.max(...range),bottom=Math.min(...range),span=top-bottom||1;
 const x=f=>54+(w-72)*(f-start)/(end-start);
 const y=v=>h-28-(v-bottom)*(h-43)/span;
 function line(x1,y1,x2,y2,color,width=1){
   g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.strokeStyle=color;g.lineWidth=width;g.stroke();
 }
 g.font='11px ui-monospace, monospace';
 if(c.start>start){
   g.fillStyle='#98ddbc13';
   g.fillRect(x(c.start),6,x(end)-x(c.start),h-25);
   line(x(c.start),6,x(c.start),h-19,'#9bb9ad55');
 }
 for(let i=0;i<=3;i++){
   const value=bottom+i*span/3,pos=y(value);
   line(x(start),pos,x(end),pos,'#eff2e926');
   g.fillStyle='#acc6b8';g.textAlign='right';
   g.fillText(display(metric,value,metric.unit==='°'?0:1),x(start)-8,pos+4);
   const tick=Math.round(start+(end-start)*i/3);
   g.textAlign='center';g.fillText(tick,x(tick),h-3);
 }
 for(const [j,color] of inks.slice(0,2).entries()){
   g.beginPath();
   for(const [i,item] of curves.entries()){
     const point=[x(item.frame),y(item.values[j][key])];
     if(i)g.lineTo(...point);else g.moveTo(...point);
   }
   g.strokeStyle=color;g.lineWidth=2;g.lineJoin='round';g.stroke();
 }
 line(x(frame),5,x(frame),h-19,'#ffffffb6');
 function dot(x,y,r,color){
   g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.fillStyle=color;g.fill();
   g.strokeStyle='#11241f';g.lineWidth=1.1;g.stroke();
 }
 curves[frame-start].values.forEach((v,j)=>dot(x(frame),y(v[key]),4,inks[j]));
 for(const row of curves)if(row.observed[key]!=null)dot(x(row.frame),y(row.observed[key]),3.1,inks[2]);
 return event=>Math.round(start+clamp((event.clientX-node.getBoundingClientRect().left-54)/(w-72))*(end-start));
}

export function save(study,curves,settings){
 const {targets,sequence}=study;
 const list=[['frame','metric','unit','observed',...targets.map(t=>t.title)]];
 for(const row of curves)for(const key of sequence.metrics){
   const quantity=settings.metrics[key];
   const q=v=>v==null?'':v*(quantity.unit==='%'?100:1);
   list.push([row.frame,key,quantity.unit,q(row.observed[key]),...row.values.map(r=>q(r[key]))]);
 }
 download(list.map(line=>line.join(',')).join('\r\n')+'\r\n',sequence.species+'-'+targets[1].clip+'.csv');
}

export function download(body,filename){
 const uri=URL.createObjectURL(new Blob([body],{type:'text/csv;charset=utf-8'}));
 const link=document.createElement('a');
 link.href=uri;link.download=filename;link.click();
 setTimeout(()=>URL.revokeObjectURL(uri),0);
}
