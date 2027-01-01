import {T,X,Y,Z,vec,mat,quat,clamp,lerp,smooth,ramp,fract,relative,mapPoint,pathAt,sidePoint,SIDES,LIMBS,TAU} from './common.mjs';
import {pawRig,rollPhase,bendLinks,curveLinks} from './contact.mjs';
import {paddling,paddleLimb,paddleTail} from './paddling.mjs';
import {jawControl} from './jaw.mjs';
import {contact,temporal} from './rhythm.mjs';

const orientation=(pitch=0,yaw=0,roll=0)=>quat().setFromEuler(new T.Euler(pitch,yaw,roll,'YXZ'));
const line=(a,b)=>b.clone().sub(a);
const length=(a,b)=>a.distanceTo(b);
const aligned=(a,b,u,v)=>quat().setFromUnitVectors(line(a,b).normalize(),line(u,v).normalize());
const location=(pose,x,y,z)=>vec(x,y,z).applyMatrix4(pose);
const relativeAngle=(p,q)=>Math.atan2(p.z-q.z,p.y-q.y);
const indexOf=(axis,z)=>Math.round(clamp((z/axis.torsoSpan+1)*.5)*axis.bodyCount);
const sumSq=(a,b)=>a*a+b*b;

// Solve a bilateral hinge from two lengths and a pole. The pose controller
// lowers the proximal anchor first. No bone is scaled to reach the ground.
function hinge(a,b,upper,lower,sign,rock=0,twist=0){
 const dir=line(a,b),d=dir.length();
 const e=dir.multiplyScalar(1/Math.max(d,Number.EPSILON));
 const x=(upper*upper-lower*lower+d*d)/(2*d);
 const h=Math.sqrt(Math.max(0,upper*upper-x*x));
 const tangent=Z.clone().addScaledVector(e,-e.z).normalize();
 if(rock)tangent.lerp(vec(0,e.z,-e.y).normalize(),rock).normalize();
 if(twist)tangent.applyAxisAngle(e,twist);
 return a.clone().addScaledVector(e,x).addScaledVector(tangent,h*sign);
}

// A sliding shoulder and rotating metapodial share the last portion of
// reach. Constrain rotation by the available distance to the wrist. The
// cap on correction leaves extreme poses to the whole-body support solve.
export function extendLimb(hip,foot,yaw,distal,reach,limb,rule){
 const y=hip.y-foot.y,z=hip.z-foot.z,x=hip.x-foot.x;
 const arm=Math.hypot(y,z);
 if(arm<=Number.EPSILON)return yaw;
 const toward=Math.atan2(z,y);
 const cos=(arm*arm+x*x+distal*distal-(reach-limb.reserve)**2)/(2*distal*arm);
 // Smooth the distance to the zero-width cone. The full-body solve
 // retains the strict reach limit where a straight limb is insufficient.
 const slack=1-cos;
 const angle=Math.acos(clamp(1-(slack+Math.hypot(slack,rule.edge))/2,-1,1));
 const delta=Math.atan2(Math.sin(yaw-toward),Math.cos(yaw-toward));
 const error=Math.abs(delta)-angle;
 const correction=Math.min(limb.angle,Math.max(0,error)*ramp(0,rule.fade,error));
 return yaw-Math.sign(delta)*correction;
}

function restraint(points,k,side,c){
 const joint=points[k];
 const ends=[points[k-1],points[k+1]];
 const thickness=Math.min(...ends.map(p=>p.distanceTo(joint)))*c.brace;
 const through=line(ends[0],ends[1]).normalize();
 const transverse=through.cross(X).normalize();
 return ends.map((p,i)=>joint.clone().lerp(p,c.bandAnchor).addScaledVector(X,side*thickness)
    .addScaledVector(transverse,side*(i===0?1:-1)*thickness));
}

export function articulation(s,asset,settings){
 const {mesh:m,tissue:t}=settings.material,{flow:c,joints:j}=settings.dynamics;
 const balance=settings.acting.balance,anatomical=settings.mechanics.anatomical;
 const haunches=vec(0,s.hind[0][1],s.hind[0][2]);
 const restPivot=vec(0,(s.fore[0][1]+s.hind[0][1])/2,0);
 const bindings=asset.drivers.map(()=>mat()),drive=Object.fromEntries(asset.drivers.map((key,i)=>[key,bindings[i]]));
 const activation={},strain={};
 const links=LIMBS.flatMap((name,k)=>SIDES.map((side,i)=>{
   const points=s[name].map(point=>sidePoint(point,side));
   const lengths=points.slice(1).map((p,k)=>length(points[k],p));
   const bands=[1,2].flatMap(joint=>SIDES.map(face=>{
     const [p,q]=restraint(points,joint,face,j);
     return {joint,face,rest:length(p,q),tension:0};
   }));
   return {name,id:k*SIDES.length+i,side,points,lengths,bands,fore:k===0};
 }));
 for(const link of links)link.paw=pawRig(s,asset,link,settings);
 const axis=[],collar=[],tail=[],ears=[],headRest=vec(...s.neck.origin);
 const jaw=jawControl(s,settings.display.detail.mandible);
 const spineZ=Array.from({length:m.bodyCount+1},(_,i)=>lerp(-m.torsoSpan,m.torsoSpan,i/m.bodyCount));
 const heart=vec(),spine=vec();
 const pose={links,axis,collar,ears,tail,head:vec(),drive,bindings,activation,strain,overlay:{}};
 const spineMap=z=>drive['axis'+indexOf(m,z)];
 function back(p,lift){
   const angle=orientation(p.pitchAxis,p.yawAxis,p.roll);
   const pivot=p.rise?restPivot.clone().lerp(haunches,p.rise):restPivot;
   const torso=relative(pivot,pivot.clone().add(vec(p.bodySway,p.bob+lift,-(p.forward??0))),angle);
   const [height,curve,flex,turn]=s.spine;
   for(let i=0;i<=m.bodyCount;i++){
     const z=spineZ[i],u=z/m.torsoSpan;
     const rest=spine.set(0,height+curve*(1-u*u),z);
     const deform=1-u*u;
     const point=rest.clone().add(vec(turn*p.energy*deform*Math.sin(p.theta+.82),p.arch*deform*.72,0)).applyMatrix4(torso);
     const rotation=angle.clone().multiply(orientation(2*p.arch*u,2*turn*p.energy*u*Math.sin(p.theta+.82),-flex*u*p.energy*Math.cos(p.theta)));
     const key='axis'+i;
     drive[key].copy(relative(rest,point,rotation));
     axis[i]=point;activation[key]=.059+.114*p.energy*Math.abs(u)+.114*(p.breathing+1)*.5;
   }
   heart.copy(restPivot).applyMatrix4(torso);
 }
 // The animal rocks back on its haunches. Track a contact on each
 // side of the held object while keeping the forelimb lengths fixed.
 function cup(p,link,hip,wrist,limit){
   const c=balance,r=p.controls.grip??s.pads.length*c.chest;
   const seed=settings.woods.seedBody;
   const u=ramp(0,c.hands,p.rise);
   const hand=link.paw,side=link.side;
   const mouth=headRest.clone().add(vec(...s.nose.center));
   mouth.y-=s.nose.radii[1]*2;
   mouth.applyMatrix4(drive.head);
   const front=vec(0,0,-1).transformDirection(drive.head);
   front.y=0;front.normalize();
   const cross=vec(-front.z,0,front.x);
   const palm=mouth.addScaledVector(front,r*seed.grip-c.heel*s.pads.length)
      .addScaledVector(cross,side*r*c.width);
   palm.y-=r*(seed.seat+c.center);
   const aim=orientation(c.cup,side*c.gripAngle-p.face.yaw,side*c.open);
   const meta=link.loadedLengths[2];
   hip.y+=s.fore[0][1]*c.reach*u;
   hip.z-=s.fore[0][1]*c.stepUp*u;
   const target=palm.clone().addScaledVector(vec(0,-c.thumb,1).normalize(),meta);
   wrist.lerp(target,u);
   wrist.y+=Math.sin(u*Math.PI)*c.lift;
   const reach=line(hip,wrist).clampLength(c.limit,limit-c.limit);
   wrist.copy(hip).add(reach);
   // Use the rest orientation during the move so a nearly horizontal
   // wrist never causes a sudden reversal.
   const tangent=line(link.points[3],link.points[2]).normalize()
     .lerp(line(palm,target).normalize(),u).normalize();
   const contact=wrist.clone().addScaledVector(tangent,-meta);
   hand.lift(contact,hand.toeRotation.clone().slerp(aim,u));
   link.phase.ankle=lerp(link.phase.ankle,c.cup,u);
 }
 // Resolve the observed line in the current body's coordinate system.
 // The first solve supplies its nose-to-tail span and wither position.
 // Re-solve the chain after moving the wrist, keeping the live skin and
 // all of the paw's local contact points on the same transforms.
 function target(obs){
   const d=obs.driver;
   const collar=location(drive[d.bone],...d.anchor);
   const nose=vec(...s.neck.origin).add(vec(...s.nose.center)).applyMatrix4(drive.head);
   const span=tail[0].z-nose.z;
   return {driver:d,angle:obs.angle,weight:obs.weight,
     tip:collar.z-span*obs.reach,wrist:collar.y-span*obs.drop};
 }
 function guidePaw(p,link,wrist,hip,goal){
   const {phase,paw}=link,q=phase.swing,c=goal.driver;
   if(phase.loaded||link.id!==c.leg||!(q>0&&q<1))return;
   const a=ramp(0,c.gate,q)*ramp(1,1-c.gate,q)*goal.weight*clamp(p.controls.transfer??1)
     *clamp(p.controls.roll??1)*clamp(p.energy);
   if(!a)return;
   const tip=paw.digits[Math.floor(paw.digits.length/2)].tip;
   const angle=Math.atan2(wrist.y-tip.y,wrist.z-tip.z);
   const difference=angle-goal.angle;
   const error=Math.atan2(Math.sin(difference),Math.cos(difference));
   const rotation=clamp(error,-c.maxAngle,c.maxAngle)*c.angle*a;
   const turn=quat().setFromAxisAngle(X,rotation);
   const center=paw.foot.clone().sub(wrist).applyQuaternion(turn).add(wrist);
   paw.lift(center,paw.toeRotation.clone().premultiply(turn));phase.ankle+=rotation;
   const delta=clamp(goal.wrist-wrist.y,-c.maxY,c.maxY)*c.height*a;
   const dz=clamp(goal.tip-tip.z,-c.maxZ,c.maxZ)*c.position*a;
   let lo=Infinity;
   const out=vec();
   for(const v of paw.sole)lo=Math.min(lo,paw.world(v.x,v.y,v.z,out).y);
   const dy=Math.max(c.gap*a-lo,Math.min(delta,hip.y-wrist.y-c.reach));
   paw.translate(dy,dz);wrist.y+=dy;wrist.z+=dz;
   phase.track=a;
 }
 function legs(p,goal=null){
   const tan=Math.tan(p.slope);
   const reach=[];
   for(const link of links){
     const {fore,id,points,lengths,side}=link;

     const [restHip,,restWrist,heel]=points;
     if(p.swim){
       const hip=mapPoint(restHip,spineMap(restHip.z));
       paddleLimb(p,link,hip,settings);
       continue;
     }
     const phase=link.phase=rollPhase(contact(id,p,s,c),p,settings,asset.id);
     const [upper,lower,metapodial]=bendLinks(link,settings);
     const hip=mapPoint(restHip,spineMap(restHip.z));
     hip.z+=(fore?c.scapula:c.pelvis)*phase.dz;
     const rule=p.signal?.support==='trail'?settings.mechanics.extension:null;
     const limb=rule?.[link.name];
     if(limb){
       const arc=Math.tanh(phase.dz/limb.arc);
       hip.z+=limb.glide*arc;
       hip.y-=limb.sink*arc*arc;
       const sweep=p.signal.passage?.clearance;
       if(sweep&&fore&&phase.dz>0)hip.z-=sweep.shoulder*phase.fold*arc;
     }
     const posture=p.posture;
     const neutral=posture?.stance[link.name];
     if(neutral)hip.z+=neutral.shoulder*posture.free;
     hip.y+=phase.fold*s.gait.clearance*(fore?.084:.021);
     hip.x+=c.hinge*(phase.dx??0);
     hip.x+=side*(p.rest*.051+phase.fold*.012);
     const {foot,toeRotation}=link.paw.place(p,phase);
     const normal=relativeAngle(restWrist,heel);
     const toward=Math.atan2(hip.z-foot.z,hip.y-foot.y);
     let yaw=lerp(normal,toward,.128+phase.fold*c.footTilt)+
       (fore?-.138:.258)*phase.fold+p.slope*.71+p.rest*(fore?.483:.645);
     if(neutral)yaw=lerp(yaw,neutral.lever,posture.free);
     // In a high swing the hock can approach the hip line. Fold the
     // metatarsus caudally before the femur loses its bending plane.
     if(!fore&&!phase.loaded){
       const room=(hip.y-foot.y)/metapodial-anatomical.radius;
       const floor=Math.acos(clamp(room,-1,1)),a=anatomical.ease;
       if(yaw<floor+a){
         const gain=clamp((floor+a-yaw)/(2*a));
         yaw=Math.max(floor,yaw+a*gain*gain);
       }
     }
     // Use the measured lower segment as a rotating lever. While loaded
     // it pivots on the foot. During swing, carry the complete paw and
     // surface along the relative path, fading out at both ends.
     const guided=p.weight&&!fore&&p.guide;
     const u=fract(p.phase+(side>0?.5:0));
     if(guided){
       const {limits:l,curves,gain}=p.guide;
       const target=Math.PI/2-pathAt(curves.bend.samples,u);
       yaw+=clamp(target-yaw,-l.angle,l.angle)*gain.bend*p.weight;
     }
     // When the toe is loaded, the only available degree of freedom is
     // rotation of the distal lever about the planted foot. Use the same
     // rotation in swing, where translation also becomes available.
     const hind=guided&&p.signal?.hind;
     let guidedHock;
     if(hind&&id===hind.driver.leg&&!p.slope&&!p.controls.plant){
       const {tail,back,driver,span}=p.guide;
       const root=vec(...tail).applyMatrix4(spineMap(tail[2]));
       const top=vec(...back).applyMatrix4(drive[driver]);
       const z=root.z+span*hind.extension,y=top.y-span*hind.drop;
       const cfg=hind.driver,a=hind.weight*cfg.gain*p.weight*clamp(p.controls.roll??1);
       const turn=cfg.mode==='rotation'?hind.change:Math.atan2(z-foot.z,y-foot.y)-yaw;
       const delta=Math.atan2(Math.sin(turn),Math.cos(turn));
       yaw+=a*clamp(delta,-cfg.turn,cfg.turn)*cfg.blend;
       guidedHock={y,z,cfg,a};
     }
     const recovery=p.signal?.passage&&fore&&!phase.loaded?settings.mechanics.recovery:null;
     let tuck=0;
     if(recovery){
       const q=phase.swing,c=recovery;
       tuck=ramp(c.enter,c.fold,q)*ramp(c.land,c.reach,q);
       // Flex through the carpus as the digits point back. The heel and
       // toes keep their measured path while the wrist travels ahead.
       const opening=c.open*ramp(...c.unfold,toward);
       yaw=lerp(yaw,opening-c.tuck,tuck*ramp(c.from,c.to,-phase.ankle));
     }
     if(limb)yaw=extendLimb(hip,foot,yaw,metapodial,upper+lower-c.safety,limb,rule);
     const wrist=foot.clone().addScaledVector(vec(0,Math.cos(yaw),Math.sin(yaw)),metapodial);
     if(tuck>0){
       // Let the scapula slide up when the forearm would press through
       // the upper arm. The law of cosines gives the required vertical
       // span once lateral and forward wrist travel have been accounted for.
       const c=recovery;
       const span2=sumSq(upper,lower)-2*upper*lower*Math.cos(c.elbow);
       const rise=Math.sqrt(Math.max(0,span2-sumSq(hip.z-wrist.z,hip.x-wrist.x)))-(hip.y-wrist.y);
       const lift=clamp((rise+Math.hypot(rise,c.ease))/2,0,c.lift);
       hip.y+=lift*tuck;
     }
     if(guided&&!phase.loaded){
       const {limits:l,curves,gain,back,driver,tail,span}=p.guide;
       const q=phase.swing,w=ramp(0,l.blend,q)*ramp(1,1-l.blend,q)*p.weight;
       const base=vec(...tail).applyMatrix4(spineMap(tail[2]));
       const top=vec(...back).applyMatrix4(drive[driver]);
       const reach=base.z+span*pathAt(curves.extension.samples,u)-wrist.z;
       const height=top.y-span*pathAt(curves.hockDrop.samples,u)-wrist.y;
       const dz=clamp(reach,-l.shift,l.shift)*gain.swing*w;
       const dy=Math.max(l.clearance*w-link.paw.point.y,
         Math.min(clamp(height,-l.height,l.height)*gain.height*w,hip.y-wrist.y-l.hipReach));
       link.paw.translate(dy,dz);
       wrist.y+=dy;wrist.z+=dz;
       if(guidedHock){
         const {y,z,cfg,a}=guidedHock;
         const u=a*ramp(0,cfg.gate,q)*ramp(1,1-cfg.gate,q);
         const moveZ=u*clamp(z-wrist.z,-cfg.maxShift,cfg.maxShift);
         const moveY=Math.max(l.clearance*w-link.paw.point.y,
           Math.min(u*clamp(y-wrist.y,-cfg.maxLift,cfg.maxLift),hip.y-wrist.y-l.hipReach));
         link.paw.translate(moveY,moveZ);
         wrist.y+=moveY;wrist.z+=moveZ;
       }
     }
     link.paw.swing(p,phase,wrist);
     if(goal)guidePaw(p,link,wrist,hip,goal);
     const max=upper+lower-c.safety;
     if(p.rise&&fore)cup(p,link,hip,wrist,max);
     const dx=hip.x-wrist.x, dz=hip.z-wrist.z;
     const allowed=Math.sqrt(Math.max(0,max*max-sumSq(dx,dz)));
     if(!fore||!p.rise)reach.push(wrist.y+allowed-hip.y);
     Object.assign(link,{hip,foot,wrist,toeRotation,phase});
   }
   const shift=Math.min(0,...reach);
   pose.support=shift;
   if(shift!==0)back(p,shift);
   let worst=0,tight=0,contract=0,correction=0;
   for(const link of links){
     const {id,fore,hip,foot,wrist,toeRotation,points,lengths,phase}=link;
     hip.y+=shift;
     const [upper,lower]=link.loadedLengths;
     const dist=length(hip,wrist);
     const nearest=clamp(dist,Math.abs(upper-lower)+c.safety,upper+lower-c.safety);
     if(Math.abs(dist-nearest)>Number.EPSILON){
       correction=Math.max(correction,Math.abs(dist-nearest));
       const corrected=line(wrist,hip).normalize();
       hip.copy(wrist).addScaledVector(corrected,nearest);
     }
     const horizontal=1-(hip.y-wrist.y)/Math.max(nearest,Number.EPSILON);
     const plane=ramp(anatomical.limitStart,anatomical.limitEnd,horizontal);
     const clearance=p.signal?.passage?.clearance;
     let twist=p.swim?-link.side*phase.sign*p.swim.config[link.name].twist:0;
     if(clearance){
       // Turn the plane of flexion about the shoulder–wrist or hip–hock
       // line. This leaves both endpoints and both shaft lengths fixed.
       const pair=links[fore?id+2:id-2];
       const gap=Math.abs(link.foot.z-pair.foot.z)/s.pads.length;
       twist=link.side*(fore?clearance.medial:clearance.lateral)*ramp(clearance.far,clearance.near,gap);
     }
     const elbow=hinge(hip,wrist,upper,lower,fore?1:-1,Math.max(plane,fore&&p.rise?ramp(0,balance.elbow,p.rise):0),twist);
     const chain=link.chain=[hip,elbow,wrist,foot];
     curveLinks(link);
     const key='limb'+id;
     let peak=0;
     for(const band of link.bands){
       const [a,b]=restraint(chain,band.joint,band.face,j);
       const strain=length(a,b)/band.rest-1;
       const cfg=settings.mechanics.compliance;
       const ext=Math.max(0,strain-t.slack);
       const tension=clamp((ext*cfg.tensionScale+ext*ext*cfg.bandSpring)/t.bandLimit+phase.response*cfg.tendonGain);
       Object.assign(band,{a,b,tension,strain});
       peak=Math.max(peak,tension);
     }
     const bend=1-dist/(upper+lower);
     const load=link.load=clamp(2*bend+(phase.loaded?.327:.147)+.25*phase.fold)*(1-peak*t.reaction);
     tight=Math.max(tight,peak);contract=Math.max(contract,load);
     for(let k=0;k<points.length;k++){
       const q=k===points.length-1?toeRotation:aligned(points[k],points[k+1],chain[k],chain[k+1]);
       drive[key+k].copy(relative(points[k],chain[k],q));
       strain[key+k]=peak;activation[key+k]=j.softTissue[k]*load;
       if(k<lengths.length)worst=Math.max(worst,Math.abs(length(chain[k],chain[k+1])-link.loadedLengths[k]));
     }
   }
   Object.assign(pose.overlay,{chainError:worst,ligament:tight,muscle:contract,correction,
     shortening:Math.max(...links.flatMap(l=>l.flex.map(x=>x.axial/x.span))),
     compression:Math.max(...links.flatMap(l=>l.flex.map(x=>x.cartilage/x.span))),
     bending:Math.max(...links.flatMap(l=>l.flex.map(x=>Math.abs(x.bow)/x.span)))});
 }
 function cervical(p){
   const base=vec(...s.neck.base),restEnd=headRest,root=mapPoint(base,spineMap(base.z));
   const step=line(base,restEnd).multiplyScalar(1/m.neckCount);
   const face=p.face,lead=face.yaw*s.neck.reach;
   let anchor=root;
   for(let i=0;i<=m.neckCount;i++){
     const f=i/m.neckCount;
     const bind=base.clone().addScaledVector(step,i);
     const qa=orientation(p.pitchAxis+face.dip*(.72+.43*f)+.113*Math.sin(Math.PI*f)*p.nose,
       p.yawAxis-lead*(.21+.625*f),p.roll*(1-f)-lead*f*.126);
     const key='neck'+i;
     drive[key].copy(relative(bind,anchor,qa));
     collar[i]=anchor;
     activation[key]=clamp(.096+.213*p.energy+.34*Math.abs(face.yaw)+.22*p.nose);
     strain[key]=clamp(Math.abs(face.yaw)*f+Math.abs(face.dip)*(1-f));
     anchor=anchor.clone().add(step.clone().applyQuaternion(qa));
   }
   const pos=pose.head.copy(collar.at(-1));
   const qr=p.controls.headPose?orientation(face.pitch,-face.yaw,0):orientation(face.pitch+p.slope*.75,-face.yaw+p.yawAxis*.73,
     (face.roll??0)-face.yaw*.133+p.roll*.423+.041*Math.sin(p.time*2.278)*(.102+Math.abs(face.yaw)));
   drive.head.copy(relative(headRest,pos,qr));
   SIDES.forEach((side,i)=>{
     const f=p.time*.732+side*.354;
     const ear=sidePoint(s.ears.root,side).add(headRest),place=ear.clone().applyMatrix4(drive.head);
     const twitch=Math.pow(Math.max(0,Math.sin(f*2.866)),17)*Math.cos(f*18.407);
     const travel=s.gait.earTravel;
     const e=settings.gaze.ear;
     const fold=p.fold[i]*(e.species[asset.id]??e.general);
     const q=qr.clone().multiply(orientation((p.earBend??0)+fold*e.fold+travel*(.235*p.energy+.418*twitch+p.rest*.338),
       (p.earTurn??0)+side*fold*e.turn+travel*(-side*(.619+.215*Math.sin(f*1.863))-.85*face.yaw),-side*(fold*e.splay+(p.controls.pinna??0))+travel*side*(.116+.186*Math.cos(f*2.831)+.231*twitch)));
     drive['ear'+i].copy(relative(ear,place,q));
     ears[i]=[place,sidePoint(s.ears.tip,side).add(headRest).applyMatrix4(drive['ear'+i])];
   });
 }
 function extension(p){
   const tailShape=s.tail,count=asset.tailCount;
   if(!count)return;
   const base=vec(...tailShape.base),stride=tailShape.length/count;
   let center=mapPoint(base,spineMap(base.z));
   const start=center.z;
   const shape=p.guide?.sweep;
   const profile=shape?.components.map(c=>{
     let v=c[0];
     for(let i=1;i<=shape.order;i++){
       const phase=TAU*i*p.phase;
       v+=c[2*i-1]*Math.sin(phase)+c[2*i]*Math.cos(phase);
     }
     return v;
   });
   for(let i=0;i<=count;i++){
     const t=i/count;
     const sway=(1-Math.exp(-t*5.4))*(Math.sin(p.time*1.319-t*2.61)+.77*p.energy*Math.sin(p.theta-t*4.1));
     const quiet=p.posture?.stance,w=p.posture?.still??0;
     const swayGain=quiet?lerp(1,quiet.relax,w):1;
     let yaw=p.yawAxis*.7+tailShape.sweep*sway*swayGain+(p.tailSweep??0)*t-p.rest*t*1.724;
     let pitch=pathAt(tailShape.tangent,t)+tailShape.wave*(.474+p.energy)*Math.sin(2.72*p.time-4.76*t);
     if(quiet)pitch=lerp(pitch,pathAt(quiet.brush,t)+quiet.resting*(pitch-pathAt(tailShape.tangent,t)),w);
     pitch+=p.energy*.224*(1-t)+p.jump*.39+.21*p.rest*t;
     if(p.rise)pitch-=p.rise*(balance.turnTail*t+balance.curlTail*(1-t));
     if(shape){
       const [rise,line]=profile;
       const x=clamp((center.z-start+stride*.5*Math.cos(pitch)*Math.cos(yaw))/p.guide.span,0,shape.limit);
       const slope=clamp(rise*Math.exp(-x/shape.scale)+line,shape.minSlopeFit,shape.maxSlopeFit);
       const residual=(pitch-pathAt(tailShape.tangent,t)-p.energy*.224*(1-t))*shape.residual;
       pitch=lerp(pitch,-Math.atan(slope*Math.cos(yaw))+residual,p.weight*shape.flex);
     }
     const bearing=p.signal?.bearing;
     if(bearing){
       // Earlier brush samples set two tangents. Keep each link length
       // intact and let the distal brush ease up toward its free tip.
       const [a,b]=bearing.brush;
       const tangent=lerp(a,b,ramp(0,bearing.extension,t));
       const limit=lerp(tangent,bearing.tip,ramp(...bearing.taper,t));
       const wave=pitch-pathAt(tailShape.tangent,t)-p.energy*.224*(1-t);
       pitch=lerp(pitch,limit+wave*bearing.sway,bearing.brushBlend);
     }
     const radius=lerp(tailShape.rootWidth,tailShape.tipWidth,t)+tailShape.fullness*Math.sin(Math.PI*Math.pow(t,tailShape.peak));
     const room=center.y+center.z*Math.tan(p.slope)-radius-s.hair.tail*.47-c.tailClearance;
     if(Math.cos(pitch)>0&&pitch<.4)pitch=Math.max(pitch,-Math.atan2(Math.max(0,room),.26)-p.slope*.85);
     if(p.swim)({pitch,yaw}=paddleTail(p,t));
     const rotor=orientation(-pitch,yaw,0);
     const rest=base.clone().addScaledVector(Z,t*tailShape.length);
     tail[i]=center;
     const key='tail'+i;
     drive[key].copy(relative(rest,center,rotor));
     activation[key]=.127*(1-t);
     center=center.clone().addScaledVector(Z.clone().applyQuaternion(rotor),stride);
   }
 }
 function sample(time,mode='walk',input={}){
   const state=temporal(s,settings,time,mode,{...input,profile:asset.id});
   if(input.swim)paddling(state,asset.id);
   pose.state=state;
   back(state,0);
   const bearing=state.signal?.bearing;
   if(bearing){
     const origin=vec(...s.tail.base);
     origin.applyMatrix4(spineMap(origin.z));
     // Yield toward the measured height only where the posture can
     // compress. Raising the body can pull an extended paw off its site.
     const yieldBy=clamp(origin.y-state.signal.ridge,0,bearing.lower)*bearing.supportGain;
     if(yieldBy>0){state.bob-=yieldBy;back(state,0)}
   }
   if(state.rise)cervical(state);
   legs(state);cervical(state);extension(state);
   if(bearing&&state.signal.seen>0){
     // Distribute the observed nose height error between the articulated
     // neck and the skull. Tail-relative distances cancel camera pan.
     const tip=vec(...s.nose.center);
     const nose=()=>tip.clone().add(headRest).applyMatrix4(drive.head);
     const current=tail[0].y-nose().y;
     const goal=lerp(current,state.signal.drop,state.signal.seen*bearing.tracking);
     state.face.pitch=lerp(state.face.pitch,bearing.skull,state.signal.seen*bearing.skullGain);
     const initial=state.face.dip;
     cervical(state);
     for(let k=0;k<bearing.passes;k++){
       const muzzle=nose();
       const reach=collar[0].z-pose.head.z+(pose.head.z-muzzle.z)*bearing.bendShare;
       if(reach<=Number.EPSILON)break;
       const applied=state.face.dip-initial;
       const difference=tail[0].y-muzzle.y-goal;
       const delta=clamp(applied+difference/reach,-bearing.angle,bearing.angle)-applied;
       state.face.dip+=delta;
       state.face.pitch+=bearing.bendShare*delta;
       cervical(state);
     }
   }
   const track=state.signal?.paw;
   if(track&&state.quick&&!state.slope&&!state.controls.plant&&!links[track.driver.leg].phase.loaded){
     const aim=target(track);
     back(state,0);legs(state,aim);cervical(state);extension(state);
   }
   pose.jaw=jaw(state,drive.head);
   return pose;
 }
 return {sample,links,pose};
}
