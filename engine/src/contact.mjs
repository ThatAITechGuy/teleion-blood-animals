import {X,Y,Z,vec,quat,clamp,ramp,lerp,mix,SIDES,pathAt} from './common.mjs';

// Plane coordinates use +z toward the tail. Negative pitch rotates the
// fingertips down and raises the heel. All motion is relative to the slope.
export function rollPhase(phase,p,settings,key){
 const {paw:c,equilibrium:b,compliance:k}=settings.mechanics;
 const {fore,loaded,fold,side}=phase;
 const input=p.controls, h=phase.phase;
 const stance=clamp(h/phase.duty),q=clamp((h-phase.duty)/(1-phase.duty));
 const lift=ramp(c.release,1,stance),land=1-ramp(0,c.settle,stance);
 const rest=c.restPressure+c.landingPressure*p.crouch;
 const stride=clamp(p.energy),scale=(p.fast?c.fastScale:p.quick?1:c.walkScale)*c.styles[key];
 const share=clamp(b.base+(input.bias??0)+p.pitchAxis*b.pitch,b.minShare,b.maxShare);
 const fraction=fore?share/b.base:(1-share)/(1-b.base);
 const lateral=1+side*p.bodySway*b.gain;
 const footLoad=lerp(rest,Math.max(0,Math.sin(Math.PI*stance))**c.pressurePower,stride);
 let pressure=loaded?(p.signal?.limbs?lerp(rest,footLoad,c.replayBlend):footLoad):0;
 pressure=clamp(pressure*fraction*lateral*(fore?c.forePressure:c.hindPressure),0,k.peak);
 if(p.rise){
   const b=settings.acting.balance;
   const shift=ramp(0,b.release,p.rise);
   if(fore&&p.rise>b.riseStart)phase.loaded=false;
   pressure=clamp(pressure*(fore?1-shift:1+b.brace*shift),0,k.peak);
 }
 const gain=clamp(input.flex??k.amplitude,0,k.limit);
 const response=pressure*gain*k.species[key];
 const maxAngle=fore?c.foreFold:c.hindFold;
 let pitch=land*c.landing-lift*c.pushOff;
 // A roll across the toe pads, hanging carpus, reach, then a heel landing.
 if(q>0){
   pitch=lerp(-c.pushOff,-maxAngle,ramp(0,c.earlySwing,q));
   pitch=lerp(pitch,c.toeLift,ramp(c.earlySwing,c.lateSwing,q));
   pitch=lerp(pitch,c.landing,ramp(c.lateSwing,1,q));
 }
 let counter=c.toeCounter*c.pushOff*lift*(1-ramp(0,c.unroll,q))-c.toeCurl*fold;
 if(p.signal?.limbs&&p.signal.support!=='activity'&&p.signal.support!=='trail'){
   const hint=p.signal.limbs[phase.id];
   pitch=hint.pitch??(-maxAngle*fold+c.replaySlope*(1-fold)*Number(!loaded));
   counter=hint.bend??(-c.toeCurl*fold);
 }
 const joint=clamp(input.roll??1);
 pitch=joint*scale*(pitch*stride-p.jump*(fore?c.jumpFore:c.jumpHind));
 counter=joint*scale*(stride*counter-c.toeCurl*p.jump);
 if(fore&&p.signal?.swing&&!loaded){
   const f=settings.mechanics.extension.fold;
   const amount=ramp(f.start,f.full,q)*ramp(f.end,f.leave,q);
   pitch=lerp(pitch,-joint*stride*f.pitch,amount);
 }
 // A long trailing step rotates over the toe before the heel clears
 // the snow. Deceleration of the trunk alone would suppress this roll.
 if(!fore&&p.signal?.support==='trail'){
   const r=settings.mechanics.extension.release;
   const shift=joint*ramp(r.start,r.end,phase.dz)*ramp(r.endSwing,0,q);
   const tilt=Math.max(0,r.pitch+pitch)*shift;
   pitch-=tilt;
   counter+=r.counter*tilt;
 }
 const drive=clamp(pressure*gain);
 const splay=joint*(c.toeSpread*drive-c.toeSqueeze*fold);
 Object.assign(phase,{ankle:pitch,bend:counter,pressure,response,compression:c.compression*drive,
   splay,stance,swing:q,sign:fore?1:-1});
 return phase;
}

// Sample actual sole vertices once. The most ventral hit sets the normal
// translation. Tangential translation fixes a material point during roll.
export function pawRig(s,asset,link,settings){
 const c=settings.mechanics.paw, a=s.pads, m=settings.material.mesh;
 const {positions,drivers,indices,influences}=asset;
 const rocker=c.rocker[asset.id];
 const sole=[],anchor=link.points.at(-1),h=a.radius,d=a.length;
 const jointY=c.hingeHeight*h,jointZ=-c.hingeReach*d;
 const foot=vec(),slopeQ=quat(),toeRotation=quat(),scratch=vec(),zero=vec();
 const pivot=vec(),balance=vec(),point=vec(),at=vec();
 const digits=Array.from({length:a.digits},(_,i)=>{
   const u=i-(a.digits-1)*.5,z=d*(1-m.rollOff*(u/(a.digits*.5))**2);
   return {x:u*a.spread,z,knuckle:vec(),middle:vec(),tip:vec(),claw:vec(),pad:vec(),base:vec()};
 });
 for(let i=0;i<asset.vertices;i++){
   if(positions[i*3+1]>=c.soleBand*h)continue;
   const name=drivers[indices[i*influences]];
   if(!name.startsWith('limb'+link.id))continue;
   sole.push(vec().fromArray(positions,i*3).sub(anchor));
 }
 if(!sole.length)throw Error('No sole surface for foot '+link.id);
 let sn=0,cs=1,pressure=0,splay=0,fold=0;
 // Proximal and distal phalanges share a continuous skin field.
 function local(x,y,z,out){
   const q=-z/d;
   const u=ramp(c.hingeReach-c.hingeSoft,c.hingeReach+c.hingeSoft,q);
   const extent=clamp(Math.abs(x)/a.width);
   const rise=c.digitRise*extent*fold*h;
   x*=1+splay*u;
   y-=pressure*Math.min(0,y);
   const dy=y-jointY,dz=z-jointZ;
   return out.set(x,y+u*((cs-1)*dy-sn*dz+rise),z+u*(sn*dy+(cs-1)*dz));
 }
 function world(x,y,z,out){
   return local(x,y,z,out).applyQuaternion(toeRotation).add(foot);
 }
 function setDigits(phase){
   sn=Math.sin(phase.bend);cs=Math.cos(phase.bend);
   pressure=phase.compression;splay=phase.splay;fold=phase.fold;
 }
 function place(p,phase){
   setDigits(phase);
   slopeQ.setFromAxisAngle(X,p.slope);toeRotation.setFromAxisAngle(X,phase.ankle);
   if(phase.twist)toeRotation.premultiply(scratchYaw.setFromAxisAngle(Y,phase.twist));
   const reach=lerp(-d*(rocker?.front??c.pivotToe),a.rear*(rocker?.rear??c.pivotRear),ramp(-c.replaySlope,c.replaySlope,phase.ankle));
   local(0,-h,reach,pivot).applyQuaternion(toeRotation);
   let lo=Infinity;
   for(const v of sole){
     local(v.x,v.y,v.z,scratch).applyQuaternion(toeRotation);
     if(scratch.y<lo){lo=scratch.y;at.copy(v)}
   }
   // Keep distance along the substrate independent of the changing roll
   // radius. The slope transform acts on both support axes.
   const z=anchor.z+phase.dz+h*Math.sin(p.slope);
   zero.set(anchor.x+(phase.dx??0)+link.side*p.rest*settings.dynamics.flow.restWidth,-z*Math.tan(p.slope)+phase.raise,z);
   balance.set(0,-lo,reach-pivot.z).applyQuaternion(slopeQ);
   foot.copy(zero).add(balance);toeRotation.premultiply(slopeQ);
   world(0,-h,reach,pivot);
   world(at.x,at.y,at.z,point);
   return updateDigits();
 }
 function free(phase,target,q){
   setDigits(phase);
   foot.copy(target);toeRotation.copy(q);
   world(0,-h,jointZ,pivot);
   world(0,-h,0,point);
   return updateDigits();
 }
 function updateDigits(){
   for(const digit of digits){
     const {x,z}=digit;
     world(x*c.knuckle,jointY,-d*c.knuckle,digit.knuckle);
     world(x*c.phalanx,jointY,-z*c.phalanx,digit.middle);
     world(x,jointY,-z*c.tip,digit.tip);
     world(x,jointY,-z*c.clawReach,digit.base);
     world(x,jointY-a.claw,-z*c.clawReach-a.claw,digit.claw);
     world(x,-h,-z,digit.pad);
   }
   return {foot,toeRotation};
 }
 // The fitted rotation is about the carpus, not the toe. The rolling
 // contact solution remains unchanged in stance. Transform all attachments
 // together so the skeleton, contact tests, pads, claws and skin agree.
 const delta=quat(),scratchYaw=quat();
 const fit=settings.transfer?.[asset.id];
 function swing(p,phase,wrist){
   const q=phase.swing;
   if(!fit||!phase.fore||phase.loaded||p.gait!==fit.action||(p.signal?.limbs&&p.signal.support!=='activity')||p.slope||!(q>0&&q<1))return;
   const weight=clamp(p.controls.transfer??1)*clamp(p.controls.roll??1)*clamp(p.energy)*
       ramp(0,fit.enter,q)*ramp(1,fit.leave,q);
   if(!weight)return;
   const source=(q-.5)*(1-phase.duty)/(1-p.duty)+.5;
   const tip=digits[Math.floor(digits.length/2)].tip;
   const angle=Math.atan2(wrist.y-tip.y,wrist.z-tip.z);
   const open=p.guide?.opening;
   if(open){
     // Straighten the metacarpal-to-digit angle about the heel, then
     // compensate at the wrist to retain the fitted line of sight.
     const k=ramp(open.from,open.peak,q)*ramp(open.to,open.release,q)*p.weight*clamp(p.controls.roll??1);
     const upper=Math.atan2(wrist.z-foot.z,wrist.y-foot.y);
     const lower=Math.atan2(foot.z-tip.z,foot.y-tip.y);
     const extra=k*Math.min(0,open.angle-(lower-upper));
     if(extra){
       const rotate=(v,around)=>v.sub(around).applyQuaternion(delta).add(around);
       delta.setFromAxisAngle(X,extra);
       const here=rotate(tip.clone(),foot);
       const returnAngle=Math.atan2(wrist.y-here.y,wrist.z-here.z)-angle;
       const target=foot.clone();
       delta.setFromAxisAngle(X,returnAngle);
       rotate(target,wrist);
       delta.setFromAxisAngle(X,extra+returnAngle);
       const rotation=toeRotation.clone().premultiply(delta);
       lift(target,rotation);phase.ankle+=extra+returnAngle;
     }
   }
   const difference=clamp(angle-pathAt(fit.angle,source),-fit.maxRotation,fit.maxRotation);
   const rotation=weight*fit.angleGain*difference;
   delta.setFromAxisAngle(X,rotation);
   const desired=(pathAt(fit.height,source)-wrist.y)*fit.liftGain*weight;
   const shift=v=>v.sub(wrist).applyQuaternion(delta).add(wrist);
   shift(foot);toeRotation.premultiply(delta);
   phase.ankle+=rotation;
   phase.transfer=rotation;
   let lo=Infinity;
   for(const v of sole){
     world(v.x,v.y,v.z,scratch);
     if(scratch.y<lo){lo=scratch.y;point.copy(scratch)}
   }
   const dy=Math.max(desired,fit.clearance*weight*Math.sin(q*Math.PI)**fit.floorPower-lo);
   shift(pivot);pivot.y+=dy;
   for(const digit of digits)
     for(const v of [digit.knuckle,digit.middle,digit.tip,digit.base,digit.claw,digit.pad]){
       shift(v);v.y+=dy;
     }
   wrist.y+=dy;foot.y+=dy;point.y+=dy;
 }
 // Place an articulated paw in space with the same joint offsets that
 // drive the pads and skin on the ground. No free-floating fingertip targets.
 function lift(goal,q){
   delta.copy(toeRotation).invert().premultiply(q);
   const move=v=>v.sub(foot).applyQuaternion(delta).add(goal);
   move(pivot);move(point);
   for(const finger of digits)
     for(const v of [finger.knuckle,finger.middle,finger.tip,finger.base,finger.claw,finger.pad])move(v);
   foot.copy(goal);toeRotation.copy(q);
 }
 function translate(y,z){
   const move=v=>{v.y+=y;v.z+=z};
   move(foot);move(pivot);move(point);
   for(const finger of digits)
     for(const v of [finger.knuckle,finger.middle,finger.tip,finger.base,finger.claw,finger.pad])move(v);
 }
 return {foot,toeRotation,place,free,swing,lift,translate,world,digits,pivot,point,anchor,sole};
}

export function bendLinks(link,settings){
 const c=settings.mechanics.compliance;
 const {phase,lengths}=link;
 const response=phase.response;
 link.flex=lengths.map((span,k)=>{
   const axial=span*c.axial[k]*response,cartilage=span*c.joint[k]*response;
   const shortened=span-axial-cartilage;
   const bow=span*c.bow[k]*response*phase.sign*(k%2?-1:1);
   return {span,axial,cartilage,shortened,bow,midpoint:vec(),shift:vec(),deflection:vec()};
 });
 return link.loadedLengths=link.flex.map(b=>b.shortened);
}

export function curveLinks(link){
 for(let k=0;k<link.flex.length;k++){
   const arc=link.flex[k],a=link.chain[k],b=link.chain[k+1];
   const axis=arc.shift.subVectors(b,a).normalize();
   const deflect=arc.deflection.crossVectors(axis,X).normalize().multiplyScalar(arc.bow);
   arc.midpoint.lerpVectors(a,b,.5).add(deflect);
   arc.shift.multiplyScalar(arc.shortened-arc.span);
 }
}
