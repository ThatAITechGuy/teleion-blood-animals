import {walkPlan,advance as followCurve,home} from './footfall.mjs';
import {travelAt} from './signals.mjs';
import {direct} from './acting.mjs';
import {T,vec,quat,mat,clamp,lerp,ramp,smooth,fract,TAU,pathAt} from './common.mjs';
import {eyelids} from './attention.mjs';
import {reflex} from './palpebral.mjs';

function curve(keys,t){
 const u=fract(t);
 let i=1;
 while(i<keys.length-1&&keys[i][0]<u)i++;
 const a=keys[i-1],b=keys[i];
 return lerp(a[1],b[1],ramp(a[0],b[0],u));
}

export function temporal(s,settings,time,mode,input={}){
 const c=settings.dynamics.flow,d=settings.display.detail,g=s.gait;
 time=input.signal?.clock??time;
 let period=time/c.lookPeriod;
 const gait=mode==='slope'?'walk':mode;
 const active=['walk','trot','run'].includes(gait);
 const quick=gait==='trot', fast=gait==='run';
 let duty=quick?c.trotDuty:fast?c.fastDuty:c.walkDuty;
 let rate=active?(quick?g.trotHz:fast?g.trotHz*c.runRate:g.walkHz):0;
 const walk=(!input.signal||input.plant||input.signal.cycle!=null)?walkPlan(settings,input.profile,gait,input.transfer,input.signal?.arrival):null;
 const bound=(settings.mechanics.projection.strideScale[input.profile]??1);
 let step=g.step*(quick?c.trotStep:fast?c.gallopStep*bound:1);
 if(walk){duty=walk.hind.support;step=walk.step}
 let phase=rate*time,distance=step*phase,speed=step*rate,energy=active?1:0,activity=null;
 const signal=input.signal;
 const orientationMix=signal?.axial?clamp(input.transfer??1):1;
 if(signal){
   ({phase,distance,speed,energy,duty,step,activity}=signal);
   if(signal.cycle!=null){
     duty=walk?.hind.support??c.walkDuty;
     step=walk?.step??g.step;
     phase=signal.cycle-duty*.5;
     speed=step*signal.speed;
     distance=step*signal.distance;
   }
 }
 const walkMix=clamp(signal?.walk??0);
 if(walkMix)duty=lerp(duty,c.walkDuty,walkMix);
 const theta=TAU*phase;
 const slope=mode==='slope'?c.slope:0;
 const stride=slope?step*Math.cos(slope):step;
 distance*=Math.cos(slope);
 const breathing=Math.sin(TAU*c.breathHz*time);
 const jumpTime=(time%c.arcPeriod+c.arcPeriod)%c.arcPeriod;
 const flight=mode==='jump'?clamp((jumpTime-c.jumpStart)/c.jumpLength):0;
 const crouch=mode==='jump'?
   ramp(c.jumpStart-c.jumpRecovery,c.jumpStart-c.jumpRecovery*.34,jumpTime)*ramp(c.jumpStart,c.jumpStart-c.jumpRecovery*.34,jumpTime)+
   ramp(c.jumpStart+c.jumpLength,c.jumpStart+c.jumpLength+c.jumpRecovery*.26,jumpTime)*ramp(c.jumpStart+c.jumpLength+c.jumpRecovery,c.jumpStart+c.jumpLength+c.jumpRecovery*.26,jumpTime):0;
 const rest=mode==='rest'?ramp(.042,.293,fract(time/settings.dynamics.clock.duration))*ramp(.986,.753,fract(time/settings.dynamics.clock.duration)):0;
 const jump=4*flight*(1-flight);
 const lift=jump*c.jumpHeight*g.step;
 const nose=mode==='sniff'?ramp(.061,.307,fract(time/c.sniffPeriod))*ramp(.947,.668,fract(time/c.sniffPeriod)):0;
 const sniff=nose*(.5+.5*Math.sin(TAU*3.134*time));
 const amount=mode==='look'?1:mode==='sniff'?.286:active?.238:.527;
 const target=clamp(input.lookX??0,-1,1),vertical=clamp(input.lookY??0,-1,1);
 const headSignal=curve(c.scan,period);
 const glance=curve(c.scan,period+c.eyeLeads/c.lookPeriod);
 const yaw=g.look*(amount*headSignal+target*.65)+(signal?.turn??0);
 const gazeX=clamp((glance-headSignal)*2.41+glance*amount*.26+target*.786+(signal?.eyes??0)+Math.sin(17*time)*d.gazeDrift,-1,1);
 const gazeY=clamp(.263*Math.sin(4.25*time)+vertical+.088*Math.cos(9*time),-1,1);
 const attentive=mode==='look'?1:.46;
 const pitch=c.baseAngle+attentive*(.047*Math.sin(3.53*time)+.083*Math.cos(1.04*time))+.249*vertical
   -.335*nose+.021*sniff-.068*rest+energy*(.017*Math.cos(2*theta-.36)-.043)-.083*fast;
 const fit=settings.transfer?.[input.profile];
 const received=fit&&gait===fit.action&&(!signal?.limbs||signal.support==='activity');
 const advance=received?fit.advance*clamp(input.transfer??1)*clamp(input.roll??1)*clamp(energy):0;
 const carried=received?
    pathAt(fit.pitch,fract(phase))*clamp(input.transfer??1)*clamp(energy):0;
 const dip=carried*(fit?.neckShare??0)+(.024*breathing-.55*nose-.023*sniff-.32*rest+.098*vertical-.134*fast-.079*quick)+
   (energy*.037*Math.sin(2*theta-.41))+orientationMix*(signal?.neck??0);
 const fitted=settings.coordination?.[input.profile];
 const automatic=input.guide!==false&&gait===fitted?.action&&(!signal||input.plant);
 const guide=signal?.guide??(automatic?fitted:null);
 const weight=guide?clamp(input.transfer??1)*clamp(energy):0;
 const inclination=weight?(guide.rest-pathAt(guide.curves.tilt.samples,fract(phase)))*weight*guide.gain.body:0;
 const change=weight?clamp(inclination,-guide.limits.maxPitch,guide.limits.maxPitch):0;
 const nod=pitch+carried+orientationMix*(signal?.pitch??0);
 const tilt=(fast?1.36:1)*g.lean*energy*Math.sin((fast?1:2)*theta-.15);
 const arch=g.spring*energy*Math.cos((fast?1:2)*theta+.154);
 const groundLift=lift;
 let down=s.fore[0][1]*(c.crouch*rest+g.compression*crouch);
 const bob=c.bodyPulse*breathing+arch*(fast?1.68:.621)+groundLift-down+orientationMix*(signal?.bob??0);
 const roll=g.roll*energy*Math.sin(theta-.341);
 const pitchAxis=slope+change-(input.bias??0)*settings.structures.mass.bodyTransfer+tilt*.524-.056*nose+.17*Math.sin(TAU*flight)*jump+orientationMix*(signal?.spine??0);
 const yawAxis=g.lean*energy*Math.cos(theta-.741);
 const bodySway=c.sway*Math.sin(theta-.53)*energy+c.lateral*rest;
 const blink=input.blink??Math.max(reflex(time,mode,settings,input),rest*(settings.gaze?.timing.halfLidded??.593));
 const state=direct({advance,walk,walkMix,clearance:fast?(settings.mechanics.projection.clearanceScale[input.profile]??1):1,controls:input,time,gait,mode,phase,theta,distance,speed,step:stride,duty,signal,energy,
   breathing,crouch,flight,jump,lift,rest,nose,sniff,quick,fast,activity,
   guide,weight,face:{yaw,pitch:nod,dip:dip-(guide?guide.limits.neck*change:0),gazeX,gazeY,blink,dilation:1+.043*Math.sin(time*1.39),sniff},
   slope,bob,roll,pitchAxis,yawAxis,bodySway,arch},input,s,settings.acting);
 eyelids(state,input);
 if(signal?.support==='trail'&&!input.performance){
   state.earTurn=signal.earTurn;
   state.earBend=signal.prick;
 }
 // A moving actor enters this pose continuously through the plant planner.
 // Recorded contacts and fixed-speed cycles keep their absolute landmarks.
 const stance=settings.mechanics.stance[input.profile];
 if(stance&&(input.plant||(!signal&&(mode==='look'||mode==='sniff')))){
   const strength=clamp(input.stance??1);
   const still=strength*(1-clamp(energy));
   const free=still*ramp(stance.reach,0,state.nose)*(1-(state.rise??0));
   state.posture={stance,strength,still,free};
   state.bob+=stance.height*free;
   state.face.dip+=stance.alert*free;
   // Registration already supplies absolute pitch relative to a calibrated camera.
   if(!input.headPose)state.face.pitch-=stance.retract*free;
 }
 return state;
}

// A recovering forepaw passes just inside the incoming hind foot.
// A side view cannot determine this lateral component. It is a
// smooth geometric prior in paw widths, zero at both ends of a swing.
export function lane(guide,index,width,down,q){
 const fore=index<2,role=fore?0:1;
 const [a,b,c,d]=fore?guide.fore:guide.hind;
 const air=down?0:ramp(a,b,q)*ramp(d,c,q);
 const side=index%2?1:-1;
 return side*(fore?-1:1)*width*(guide.stanceWidths[role]+guide.widths[role]*air);
}

export function contact(index,p,s,c){
 const fore=index<2,front=fore?-1:1,side=index%2?1:-1;
 const delay=!fore&&p.guide?p.guide.gain.delay*(p.controls.plant?clamp(p.controls.transfer??1):p.weight):0;
 const leg=p.walk?.[fore?'fore':'hind'];
 const offset=p.fast?c.canterPhase[index]:delay+(fore?(p.quick?lerp(.5,s.gait.walkPhase,p.walkMix):(p.walk?.lag??s.gait.walkPhase)):0)+(side===1?.5:0);
 const duty=leg?.support??(fore?p.duty-2*p.advance:p.duty);
 let h=fract(p.phase-offset+duty*.5);
 let loaded=h<duty, dz=0,raise=0,fold=0,ankle=0;
 if(p.energy>0){
   // Contact points travel back at exactly the root speed. A fifth-order
   // swing has the same velocity and zero acceleration at both endpoints.
   const q=clamp((h-duty)/(1-duty));
   const follow=leg?followCurve(q,leg.swing):q*q*q*(q*(6*q-15)+10);
   const bend=Math.sin(Math.PI*q)**2;
   dz=p.step*(h-duty*.5-follow)*p.energy;
   if(p.signal?.travel){
     const path=p.signal.travel;
     const mid=p.phase-h+duty*.5;
     dz=travelAt(p.phase,path)-lerp(travelAt(mid,path),travelAt(mid+1,path),follow);
     if(fore)dz+=path.anchor;
     else if(p.guide)dz+=p.guide.gain.anchor*p.weight;
   }else if(p.guide)dz+=(fore?p.guide.fore:p.guide.gain.anchor)*p.weight;
   raise=p.clearance*s.gait.clearance*bend*p.energy*(p.fast?1.53:p.quick?1.18:1);
   if(leg){dz+=leg.bias*p.energy;raise*=leg.lift}
   fold=bend*p.energy;
 }else loaded=true;
 if(p.signal?.limbs){
   const input=p.signal.limbs[index];
   dz=input.offset;raise=input.height;loaded=input.down;
   fold=clamp(raise/s.gait.clearance);
   if(p.signal.support)h=loaded?input.progress*duty:duty+input.progress*(1-duty);
 }
 if(p.jump>0){
   loaded=false;
   fold=p.jump;
   raise+=p.lift+p.jump*s.gait.clearance*(fore?.745:.533);
   dz+=p.jump*(fore?-.216:.179)*Math.cos(Math.PI*p.flight-.684);
 }
 if(p.rest>0)dz-=p.rest*c.restTuck*(fore?1.38:.79)*s.gait.step;
 if(p.posture&&!p.controls.plant)dz+=home(p.posture.stance,fore,side)*p.posture.strength;
 const place=leg?leg.bias:p.guide?(fore?p.guide.fore:p.guide.gain.anchor)*clamp(p.controls.transfer??1):0;
 const track=p.controls.plant?.(index,h,duty,sidePointFor(s,fore,side),place,leg);
 const space=p.signal?.passage;
 const dx=space?lane(space,index,s.pads.width,loaded,p.signal.limbs[index].progress):0;
 return {id:index,phase:h,duty,loaded,fore,front,side,dz,raise,fold,ankle,dx,...track};
}

function sidePointFor(s,fore,side){
 const [x,y,z]=(fore?s.fore:s.hind).at(-1);
 return vec(side*x,y,z);
}
