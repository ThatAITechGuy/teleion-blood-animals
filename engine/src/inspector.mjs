import {timeline,anchors,modes} from './sequence.mjs';
import {channels,block,positive} from './acting.mjs';
import {copy,cameraEnds,changeShots,cueAt,addMove,addActor} from './edits.mjs';
import {vec,clamp} from './common.mjs';

const $=id=>document.getElementById(id);
const cap=x=>x[0].toUpperCase()+x.slice(1);
const names=items=>items.map(x=>[x,cap(x)]);
const titles={x:'Turn head',y:'Look up',tilt:'Tilt',ears:'Ears',blink:'Blink',lower:'Sniff',nudge:'Nudge',tail:'Tail',crouch:'Crouch',rise:'Sit up',jaw:'Part jaw',closeLeft:'Left eyelid',closeRight:'Right eyelid',foldLeft:'Left ear fold',foldRight:'Right ear fold'};
const sceneIds=['eye','target','focus'];
const text=(tag,value,host)=>{
 const child=document.createElement(tag);
 if(value!=null)child.textContent=value;
 if(host)host.append(child);
 return child;
};
const group=(host,style='inline')=>{
 const node=text('div',null,host);node.className=style;return node;
};
function button(host,title,fn,style='',disabled=false){
 const b=text('button',title,host);
 b.type='button';b.disabled=disabled;b.className=style;b.addEventListener('click',fn);
 return b;
}
function detail(host,title,opened=false){
 const elem=text('details',null,host);
 text('summary',title,elem);
 elem.open=opened;return elem;
}
function input(host,title,value,fn,opts={}){
 const label=text('label',title,host);
 const node=text(opts.list?'select':opts.long?'textarea':'input',null,label);
 node.setAttribute('aria-label',opts.accessible??title);
 if(opts.list)for(const [key,t] of opts.list)node.add(new Option(t,key));
 else if(!opts.long)node.type=typeof value==='number'?'number':'text';
 if(node.type==='number')node.step=opts.step??'any';
 if(opts.min!=null)node.min=opts.min;
 if(opts.max!=null)node.max=opts.max;
 if(opts.limit)node.maxLength=opts.limit;
 node.value=value;
 if(fn)node.onchange=()=>fn(node.type==='number'?node.valueAsNumber:node.value);
 return node;
}
function slider(host,label,x,lo,hi,change){
 const row=text('label',label,host);
 row.className='control';
 const node=text('input',null,row),output=text('output',x.toFixed(2),row);
 node.type='range';node.min=lo;node.max=hi;node.step=.01;node.value=x;
 node.setAttribute('aria-label',label);
 node.oninput=()=>{output.value=node.valueAsNumber.toFixed(2)};
 node.onchange=()=>change(node.valueAsNumber);
 return node;
}
function triple(host,name,values,update,keys=['X','Y','Z']){
 const g=group(host);
 return values.map((v,i)=>input(g,keys[i],Number(v.toFixed(4)),update?(x=>update(i,x)):null,
   {step:'any',accessible:name+' '+keys[i]}));
}
const choices=host=>group(host,'choices');

export function fillPanel(api,reset=false){
 const {film,frame:cur,doc,state,cfg,change,seek,renderPanel}=api;
 const area=$('inspector'),position=reset?0:area.scrollTop;
 const expanded=[...area.querySelectorAll('details[open]')].map(d=>d.firstChild.textContent);
 area.replaceChildren();
 const c=cfg.acting.edit,limits=cfg.acting.limits;
 const round=v=>+v.toFixed(c.digits);
 const {index,u,time}=cur;
 const trimmed=state.tab==='camera'&&cur.shot.trim;
 const shot=trimmed?cameraEnds(cur.shot,film.system.locateAt):cur.shot;
 const head=v=>text('h3',v,area),note=v=>text('p',v,area);
 const clock=timeline(doc);
 const alter=fn=>change(d=>{
   if(trimmed)d.shots[index]=copy(shot);
   const row=d.shots[index];fn(row,d);
   const item=timeline(d).shots[index];return item.start+row.duration*u;
 });
 const set=(key,value)=>alter(shot=>shot[key]=value);
 const focusTime=t=>{
   const item=clock.shots.find(r=>r.shot.from<=t&&r.shot.to>=t);
   if(!item)return api.tell('That time is outside every shot.');
   seek(Math.min(item.end-c.epsilon,item.start+item.shot.duration*(t-item.shot.from)/(item.shot.to-item.shot.from)));
 };
 const swatches=Object.keys(cfg.woods.sky).map(x=>[x,cap(x)]);
 if(state.tab==='shot'){
   head('Shot '+(index+1)+' of '+doc.shots.length);
   input(area,'Shot title',shot.title,v=>set('title',v),{limit:limits.maxTitle});
   input(area,'Scene caption',shot.note,v=>set('note',v),{long:true,limit:limits.maxText});
   const line=group(area);
   input(line,'Length (s)',round(shot.duration),v=>set('duration',v),{min:limits.minDuration,max:limits.maxDuration});
   input(line,'Light',shot.light??'',v=>alter(s=>{if(v)s.light=v;else delete s.light}),
     {list:[['','Film light'],...swatches]});
   const g=group(area);
   input(g,'Story in (s)',round(shot.from),v=>set('from',v),{min:0});
   input(g,'Story out (s)',round(shot.to),v=>set('to',v),{min:0});
   note('At this frame the story clock reads '+time.toFixed(2)+'s. Changing the shot length speeds up or slows down its action.');
   head('Cut list');
   const cmd=key=>()=>change(d=>changeShots(d,cur,key,cfg,film.system.locateAt));
   const order=choices(area);
   button(order,'Move left',cmd('earlier'),'',index===0);
   button(order,'Move right',cmd('later'),'',index===doc.shots.length-1);
   const more=choices(area);
   button(more,'Split here',cmd('split'));button(more,'Duplicate',cmd('duplicate'));
   const cuts=choices(area);
   button(cuts,'Add next shot',cmd('extend'),'primary');button(cuts,'Remove',cmd('delete'),'danger',doc.shots.length===1);
   times(area);
 }
 function times(host){
   const ends=choices(host);
   button(ends,'Start',()=>seek(cur.start));
   button(ends,'Middle',()=>seek((cur.start+cur.end)*.5));
   button(ends,'End',()=>seek(cur.end-c.epsilon));
 }
 if(state.tab==='camera'){
   head(shot.title);
   if(trimmed)note('This cut preserves the original camera move. Changing the camera here starts a separate move from the displayed endpoints.');
   note('Drag to orbit, Shift and drag to pan, or scroll to zoom. Save the view to an end of the shot.');
   times(area);
   const views=choices(area);
   const anchorKeys=[['','Fixed point'],...doc.cast.flatMap(a=>anchors.map(x=>[a.id+'.'+x,cap(a.id)+' · '+x])),
     ...doc.props.map(p=>[p.id,cap(p.id)])];
   const pairs=sceneIds.map(k=>[k,'end'+cap(k)]);
   const capture=end=>alter(s=>{
     const active=film.camera,goal=film.now.camera;
     const eye=active.position.toArray().map(round),target=goal.target.toArray().map(round);
     if(!end){
       s.eye=eye;s.target=target;s.lens=round(active.fov);
     }else{
       s.endEye=eye;s.endTarget=target;s.endLens=round(active.fov);
     }
   });
   button(views,'Set start view',()=>capture(false),'primary');
   button(views,'Set end view',()=>capture(true),'primary');
   const line=group(area);
   input(line,'Start FOV (°)',shot.lens,v=>set('lens',v),{min:limits.minLens,max:limits.maxLens});
   input(line,'End FOV (°)',shot.endLens??shot.lens,v=>set('endLens',v),{min:limits.minLens,max:limits.maxLens});
   slider(area,'Background blur',shot.aperture??1,0,2,v=>set('aperture',v));
   slider(area,'Ease in/out',shot.ease??1,0,1,v=>set('ease',v));
   head('Tracking');
   note('Pick an animal or object to follow. Adjust the offset to change the framing.');
   for(const [i,key] of sceneIds.entries()){
     const box=detail(area,['Position','Aim','Focus'][i]);
     for(const j of [0,1]){
       const field=pairs[i][j],orig=shot[field]??shot[key]??shot.target;
       const pos=Array.isArray(orig)?vec(...orig):cur.locate(orig.follow,orig.damp).add(vec(...orig.offset));
       const title=(j?'End ':'Start ')+['position','aim','focus'][i];
       input(box,title,orig.follow??'',key=>{
         if(!key)return set(field,pos.toArray().map(round));
         set(field,{follow:key,offset:(i===0?pos.sub(cur.locate(key)):vec()).toArray().map(round)});
       },{list:anchorKeys});
       triple(box,title,orig.offset??orig,(axis,value)=>{
         const now=copy(orig);(now.offset??now)[axis]=value;set(field,now);
       });
       if(orig.follow&&!orig.follow.includes('.'))input(box,'Smooth (s)',orig.damp??0,v=>set(field,{...orig,damp:v}),{min:0,max:limits.maxDamping});
     }
     button(choices(box),'Clear end '+['position','aim','focus'][i],()=>alter(s=>delete s[pairs[i][1]]));
   }
   button(choices(area),'Use aim for focus',()=>alter(s=>{delete s.focus;delete s.endFocus}));
 }
 if(state.tab==='cast'){
   const ids=doc.cast.map(a=>[a.id,cap(a.id)+' · '+cfg.profiles[a.species].label]);
   let j=doc.cast.findIndex(a=>a.id===state.actor);
   if(j<0)j=0;
   const actor=doc.cast[j],track=block(actor,cfg),cue=track(time);
   const modify=fn=>change(d=>{fn(d.cast[j],d);return cur.t});
   const kinds=Object.entries(cfg.profiles).map(([k,p])=>[k,p.label]);
   state.actor=actor.id;
   input(area,'Actor',actor.id,key=>{state.actor=key;renderPanel()},{list:ids});
   const how=group(area);
   input(how,'Species',actor.species,key=>modify(a=>{a.species=key;a.coat=0}),{list:kinds});
   input(how,'Scale',actor.scale,k=>modify(a=>a.scale=k),{min:limits.minScale,max:limits.maxScale});
   const what=group(area);
   input(what,'Coat',actor.coat,i=>modify(a=>a.coat=Number(i)),{list:cfg.profiles[actor.species].styles.map((s,i)=>[i,s.name])});
   input(what,'Finish',actor.finish,v=>modify(a=>a.finish=v),{list:Object.entries(cfg.finish.coats).map(([k,v])=>[k,v.title])});
   head('Pose at '+time.toFixed(2)+'s');
   note('Move a slider to set a cue here. The animal blends into it from the previous pose.');
   for(const key of channels){
     slider(area,titles[key],cue.input.performance[key],positive.includes(key)?0:-1,1,
       v=>modify(a=>cueAt(a,time,cfg,{[key]:v})));
   }
   const figures=detail(area,'Pose cues ('+actor.gestures.length+')');
   if(!actor.gestures.length)text('p','No cues yet.',figures);
   for(const [k,v] of actor.gestures.entries()){
     const line=choices(figures);
     button(line,v.at.toFixed(2)+'s',()=>focusTime(v.at));
     button(line,'Remove cue',()=>modify(a=>a.gestures.splice(k,1)),'danger');
   }
   head('Path');
   const steps=['X','Z','Heading (°)'];
   text('p','Starting point',area);
   triple(area,'Starting point',actor.start,(i,v)=>modify(a=>a.start[i]=v),steps);
   for(const [k,v] of actor.moves.entries()){
     const box=detail(area,cap(v.gait)+' · '+v.at.toFixed(2)+' – '+v.end.toFixed(2)+' s');
     const edit=fn=>modify(a=>fn(a.moves[k]));
     const pair=group(box);
     input(pair,'From (s)',v.at,t=>edit(m=>m.at=t));
     input(pair,'To (s)',v.end,t=>edit(m=>m.end=t));
     input(box,'Gait',v.gait,t=>edit(m=>m.gait=t),{list:names(modes)});
     triple(box,'Destination',v.to,(i,t)=>edit(m=>m.to[i]=t),steps);
     const commands=choices(box);
     button(commands,'Go to start',()=>focusTime(v.at));
     button(commands,'Remove move',()=>modify(a=>a.moves.splice(k,1)),'danger');
   }
   const box=detail(area,'Add a move',actor.moves.length===0);
   const line=group(box),at=round(time),end=round(Math.max(at+limits.minDuration,Math.min(shot.to,at+c.direct.move)));
   const a=input(line,'From (s)',at),b=input(line,'To (s)',end),gait=input(box,'Gait','walk',null,{list:names(modes)});
   const dest=triple(box,'New destination',[cue.root.x-c.direct.pace*Math.sin(cue.root.yaw)*actor.scale,
      cue.root.z-c.direct.pace*Math.cos(cue.root.yaw)*actor.scale,-cue.root.yaw*180/Math.PI],null,steps);
   button(choices(box),'Add move',()=>modify(a0=>addMove(a0,{at:a.valueAsNumber,end:b.valueAsNumber,gait:gait.value,to:dest.map(x=>x.valueAsNumber)},cfg)),'primary');
   head('Cast');
   const kind=input(area,'New animal','squirrel',null,{list:kinds});
   const alterCast=choices(area);
   button(alterCast,'Add actor',()=>change(d=>{state.actor=addActor(d,kind.value,cfg);return cur.t}),'primary',doc.cast.length>=limits.actors);
   button(alterCast,'Remove actor',()=>modify((a,d)=>d.cast.splice(j,1)),'danger',doc.cast.length===1);
   note('Clear any camera or prop references before removing their actor.');
 }
 if(state.tab==='film'){
   head('Project');
   const project=fn=>change(d=>{fn(d);return cur.t});
   input(area,'Film title',doc.title,v=>project(d=>d.title=v),{limit:limits.maxTitle});
   input(area,'Subtitle',doc.subtitle??'',v=>project(d=>d.subtitle=v),{limit:limits.maxText});
   input(area,'Default light',doc.light,v=>project(d=>d.light=v),{list:swatches});
   head('Playback');
   input(area,'Detail',state.quality,v=>api.quality(v),{list:[['compact','Preview'],['studio','Studio'],['cinema','Cinema']]});
   input(area,'Titles',state.titles?'on':'off',v=>{state.titles=v==='on';api.display()},{list:names(['on','off'])});
   input(area,'Depth of field',state.depth?'on':'off',v=>{state.depth=v==='on';api.display()},{list:names(['on','off'])});
   input(area,'Paused occlusion',state.rays,v=>{state.rays=v;api.display()},{list:[['off','Off'],['face','Face'],['joints','Joints'],['near','Face and joints'],['all','Full surface']]});
   head('Scene data');
   note('Edit the full story file for custom camera anchors, prop physics, contact times and additional cues.');
   button(choices(area),'Edit JSON',api.source);
   button(choices(area),'Save story',api.save,'primary');
   note('Your edits stay in this tab. Save a file before leaving.');
 }
 if(!reset)for(const row of area.querySelectorAll('details'))if(expanded.includes(row.firstChild.textContent))row.open=true;
 area.scrollTop=position;
}
