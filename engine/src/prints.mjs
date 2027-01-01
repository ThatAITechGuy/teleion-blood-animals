import {toeKey} from './score.mjs';

export function median(list){
 const s=[...list].sort((a,b)=>a-b),n=s.length;
 if(!n||!s.every(Number.isFinite))throw Error('Missing footprint measurements');
 return (s[Math.floor(n/2)]+s[Math.floor((n-1)/2)])/2;
}

// Compare both traces at exactly the instants when the source toe was
// visible. Unproject into the same pan-corrected image coordinates before
// taking a median. A second camera solution measures sensitivity to parallax.
export function footprints(study,curves){
 const c=study.c;
 if(c.kind!=='trail')return [];
 return c.pairs.map(r=>{
   const tracks=[r.leg,r.leg+2].map((leg,i)=>{
     const part=c.parts[leg],key=toeKey(part);
     const samples=c.marks.filter(m=>m[part+'_pair']===r.pair).map(m=>{
       const v=curves[m.frame-study.start];
       if(!v||v.frame!==m.frame||v.observed[key]==null)throw Error('Missing observation in the trail');
       const pixels=[v.observed[key],...v.values.map(set=>set[key])].map(x=>m.origin+c.carry*m.span*x);
       const at=axis=>pixels.map(x=>x-m[axis]);
       return {frame:m.frame,pan:at('pan'),lower:at('lower')};
     });
     if(samples.length!==r.samples[i])throw Error('Support sample count changed');
     const center=axis=>samples[0][axis].map((_,j)=>median(samples.map(s=>s[axis][j])));
     const frame=samples[Math.floor(samples.length/2)].frame;
     return {key,frame,samples,center:center('pan'),lower:center('lower')};
   });
   const [fore,hind]=tracks;
   const gap=kind=>hind[kind].map((h,i)=>h-fore[kind][i]);
   return {pair:r.pair,leg:r.leg,interval:r.interval,fore,hind,gaps:gap('center'),near:gap('lower')};
 });
}

export function summarize(groups){
 const mean=x=>x.reduce((s,v)=>s+v,0)/x.length;
 function error(samples,key){
   if(!samples.length)throw Error('No samples to compare');
   const results=samples[0][key].slice(1).map((_,i)=>{
     const delta=samples.map(s=>s[key][i+1]-s[key][0]);
     return {meanAbsolute:mean(delta.map(Math.abs)),meanSigned:mean(delta),peak:Math.max(...delta.map(Math.abs))};
   });
   return {count:samples.length,results};
 }
 const fore=groups.flatMap(p=>p.fore.samples),hind=groups.flatMap(p=>p.hind.samples);
 return {front:error(fore,'pan'),hind:error(hind,'pan'),both:error([...fore,...hind],'pan'),
         gap:error(groups,'gaps'),alternate:error(groups,'near')};
}

export function printCsv(study,groups){
 const lines=[['pair','side','interval','sample','frame','front_or_hind','camera',...['observed',...study.targets.map(t=>t.title)].map(k=>k+' (px)')]];
 for(const p of groups){
   const row=[p.pair,p.leg?'B':'A',p.interval];
   for(const k of ['fore','hind']){
     for(const s of p[k].samples)for(const axis of ['pan','lower'])
       lines.push([...row,'toe',s.frame,k,axis,...s[axis]]);
   }
   lines.push([...row,'median gap','','hind minus front','pan',...p.gaps],
              [...row,'median gap','','hind minus front','lower',...p.near]);
 }
 return lines.map(line=>line.join(',')).join('\r\n')+'\r\n';
}
