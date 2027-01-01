import {footprints,printCsv} from './prints.mjs';
import {download} from './chart.mjs';

const paw='<svg aria-hidden="true" viewBox="-12 -12 24 24" fill="currentColor"><path d="M-6 2Q-1-5 4 .3Q10 7 4 8Q1 7-3 9Q-10 10-6 2Z"/><ellipse cx="-8" cy="-3" rx="2" ry="3.2" transform="rotate(-20 -8 -3)"/><ellipse cx="-3" cy="-7" rx="2.1" ry="3.6"/><ellipse cx="2.6" cy="-7.5" rx="2.1" ry="3.6"/><ellipse cx="7.6" cy="-4" rx="2" ry="3.2" transform="rotate(21 7.6 -4)"/></svg>';
const caption={early:'First steps',transition:'Turn',later:'After pause'};
const id=k=>document.getElementById(k);
const sides=['fore','hind'];
const signed=x=>(x>0?'+':'')+x.toFixed(1)+' px';
const side=p=>p.leg?'B':'A';

export function trailStrip(jump){
 const panel=id('trail'),list=id('printlist'),labels=id('printlabels');
 const fore=id('matchFore'),hind=id('matchHind'),save=id('printCsv');
 const values=id('offsets');
 let groups=[],current=null,active=null,buttons=[];
 function bind(study,curves){
   panel.hidden=save.hidden=study.c.kind!=='trail';
   current=active=null;
   list.replaceChildren();labels.replaceChildren();values.replaceChildren();
   groups=footprints(study,curves);buttons=[];save.onclick=null;
   if(!groups.length)return;
   save.onclick=()=>download(printCsv(study,groups),study.sequence.species+'-'+study.targets[1].clip+'-pairs.csv');
   for(const [i,name] of ['Seen',...study.targets.map(t=>t.title)].entries()){
     const span=document.createElement('span');
     span.className=['reference','before','after'][i];
     const text=document.createElement('strong');
     span.append(document.createTextNode(name+' '),text);
     values.append(span);
   }
   for(const p of groups){
     const b=document.createElement('button');
     b.innerHTML=paw;
     b.append(document.createTextNode(String(p.pair)));
     b.dataset.side=side(p);
     b.title='Pair '+p.pair+' · side '+side(p)+' · '+signed(p.gaps[0])+' observed';
     b.setAttribute('aria-label',b.title);
     b.onclick=()=>jump(p.hind);
     buttons.push(b);list.append(b);
   }
   for(const [key,word] of Object.entries(caption)){
     const count=groups.filter(p=>p.interval===key).length;
     const label=document.createElement('span');
     label.textContent=word;label.style.gridColumn='span '+count;
     labels.append(label);
   }
   list.style.gridTemplateColumns=labels.style.gridTemplateColumns='repeat('+groups.length+',minmax(0,1fr))';
   fore.onclick=()=>jump(current.fore);hind.onclick=()=>jump(current.hind);
 }
 function update(frame,key){
   if(!groups.length)return;
   // Follow the closest recorded event for the chosen paw. Choosing a
   // button always lands on a visible sample even in a long occlusion.
   let distance=Infinity,next,part;
   for(const p of groups)for(const leg of sides){
     const mark=p[leg];
     if(mark.key!==key)continue;
     const d=Math.min(...mark.samples.map(s=>Math.abs(s.frame-frame)));
     if(d<distance){distance=d;next=p;part=leg}
   }
   if(!next||next===current&&part===active)return;
   current=next;active=part;
   for(const [i,p] of groups.entries())buttons[i].setAttribute('aria-pressed',String(p===current));
   for(const [i,b] of [fore,hind].entries()){
     const k=sides[i];
     b.textContent=(i?'Rear ':'Front ')+current[k].frame;
     b.setAttribute('aria-pressed',String(part===k));
   }
   id('gapheading').textContent='Pair '+current.pair+' · '+side(current)+' · Rear minus front';
   for(const [i,cell] of Array.from(values.children).entries())cell.lastElementChild.textContent=signed(current.gaps[i]);
 }
 return {bind,update};
}
