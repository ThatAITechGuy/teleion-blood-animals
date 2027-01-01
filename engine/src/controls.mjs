import {clamp} from './common.mjs';

export function mechanics(settings,api){
 const id=key=>document.getElementById(key),panel=id('mechanicsPanel');
 const c=settings.mechanics.equilibrium,m=settings.structures.mass;
 const percent=value=>(value*100).toFixed(1)+'%';
 const weights={},organs={};
 let held=false,previous=false,ticket=0;
 function measure(){
   const a=api.animal();
   if(!a||panel.hidden)return;
   id('transferRow').hidden=![settings.transfer,settings.strides].some(table=>table?.[a.asset.id]?.action===a.mode);
   const p=a.pose,b=p.balance,t=p.overlay;
   for(const field of ['yield','roll','transfer','fill'])
     id(field+'Value').value=(held&&field!=='fill'?0:Number(id(field).value)).toFixed(2)+'×';
   id('jawValue').value=(p.jaw.angle*180/Math.PI).toFixed(1)+'°';
   const shift=100*(b.center.z-(a.s.fore[0][2]+a.s.hind[0][2])/2)/(a.s.hind[0][2]-a.s.fore[0][2]);
   const contact=b.frontShare==null?'In flight':percent(b.frontShare)+' front load';
   id('balanceStats').textContent=contact+' · '+Math.abs(shift).toFixed(1)+'% '+(shift<0?'forward':'back')+' of midpoint';
   const pct=v=>(v*100).toFixed(3)+'%';
   id('elasticStats').textContent='Peak shaft compression '+pct(t.shortening)+' · Joint compression '+pct(t.compression)+
     ' · Right forepaw '+Math.round(p.links[1].phase.ankle*180/Math.PI)+'°';
   for(const [name,item] of Object.entries(weights))item.value.value=percent(b.normalized[name]);
   for(const item of Object.values(organs))item.value.value=Number(item.slider.value).toFixed(2)+'×';
 }
 function change(){
   if(ticket)return;
   ticket=requestAnimationFrame(()=>{ticket=0;api.seek();measure()});
 }
 function control(key,list,parent){
   const slider=document.createElement('input'),row=document.createElement('label');
   const name=document.createElement('span'),value=document.createElement('output');
   name.textContent=key[0].toUpperCase()+key.slice(1);
   slider.type='range';slider.min=m.min;slider.max=m.max;slider.step='0.01';slider.value=1;
   slider.setAttribute('aria-label',name.textContent+' mass');
   slider.addEventListener('input',change);
   row.className='bar';row.append(name,slider,value);
   id(parent).append(row);list[key]={value,slider};
 }
 for(const key of c.tissues)control(key,weights,'massControls');
 for(const name of ['Brain','Heart','Stomach','Liver','Bowel','Bladder'])control(name,organs,'organControls');
 const values=items=>Object.fromEntries(Object.entries(items).filter(([,v])=>Number(v.slider.value)!==1)
      .map(([k,v])=>[k,Number(v.slider.value)]));
 function inputs(){
   const masses=values(weights),organWeights=values(organs),fill=+id('fill').value;
   return {balance:id('balance').checked,dissection:id('dissection').value,
     jaw:held?0:undefined,jawAssist:held?0:+id('jaw').value,
     transfer:held?0:+id('transfer').value,
     flex:held?0:+id('yield').value,roll:held?0:+id('roll').value,
     masses:Object.keys(masses).length?masses:null,organWeights:Object.keys(organWeights).length?organWeights:null,
     fill:fill===1?undefined:fill};
 }
 function visible(flag){
   panel.hidden=!flag;id('mechanics').setAttribute('aria-expanded',String(flag));
   if(flag){id('surfacePanel').hidden=true;measure()}
 }
 function restore(){
   for(const item of panel.querySelectorAll('input[type=range]'))item.value=item.id==='jaw'?0:1;
   id('balance').checked=false;change();
 }
 function hold(status){
   if(held===status)return;
   held=status;id('rigid').classList.toggle('pressed',status);
   if(held){previous=api.playing();api.toggle(false)}
   api.seek();measure();
   if(!status&&previous)api.toggle(true);
 }
 const rigid=id('rigid');
 rigid.onpointerdown=e=>{rigid.setPointerCapture(e.pointerId);hold(true)};
 rigid.onlostpointercapture=()=>hold(false);
 rigid.onkeydown=e=>{if(['Space','Enter'].includes(e.code)){e.preventDefault();hold(true)}};
 rigid.onkeyup=rigid.onblur=()=>hold(false);
 id('restore').onclick=restore;
 id('mechanics').onclick=()=>visible(panel.hidden);
 id('closeMechanics').onclick=()=>visible(false);
 id('organFocus').onclick=()=>{api.layer('organs');api.aim('side')};
 id('abFocus').onclick=()=>{id('dissection').value='bundles';api.layer('muscle');api.aim('ventral');change()};
 for(const key of ['yield','roll','transfer','fill','jaw','balance','dissection'])id(key).oninput=change;
 return {measure,inputs,visible,restore,get isOpen(){return !panel.hidden}};
}
