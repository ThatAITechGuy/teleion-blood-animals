import {blinkFor} from './attention.mjs';
import {vec,TAU,clamp,SIDES,X,Y,Z,mix,eyeBasis,color} from './common.mjs';

// Reuse head coordinates for the orbit, brow, lips and muzzle attachments.
// This gives all of them the same neck motion as the visible face.
export function insertions(s,settings,bones,ligaments,muscles){
 const c=settings.structures.facial,f=settings.structures.framework;
 const [w,h,l]=s.skull,o=vec(...s.neck.origin),length=-s.nose.center[2];
 const off=(p,...xyz)=>p.clone().add(vec(...xyz));
 function head(pose){
   const drive=pose.drive.head;
   const at=(side,x,y,z,weight=0)=>{
     const site=off(o,side*x*w,y*h,z<0?z*length/2:z*l);
     if(weight)site.lerp(site.clone().applyMatrix4(pose.jaw.local),weight);
     return site.applyMatrix4(drive);
   };
   for(const [index,side] of SIDES.entries()){
     const basis=eyeBasis(s,side),e=s.eyes;
     for(const [name,start,end,rx,rz,tint] of c.fibers){
       const pair=settings.display.detail.mandible.insertion[name]??[0,0];
       muscles.link(at(side,...start,pair[0]),at(side,...end,pair[1]),w*rx,h*rz,c[tint],1.21,name);
     }
     const front=basis.center.clone().addScaledVector(basis.n,-e.width*c.slip);
     const eye=front.clone().addScaledVector(basis.n,-e.width*c.eyeDepth);
     const seat=eye.clone().applyMatrix4(drive);
     muscles.link(off(seat,0,-e.width*.884,0),off(seat,0,e.width*.884,0),e.width*.995,e.width*.977,c.sclera,1.08,'Globe');
     const orb=front.clone().applyMatrix4(drive);
     const iris=orb.clone().addScaledVector(orb.clone().sub(seat),c.slip);
     muscles.link(mix(iris,seat,.139),iris,e.width*.552,e.width*.552,c.globe,1.19,'Iris');
     let prev,prevSocket;
     for(let i=0;i<=c.segments;i++){
       const theta=TAU*i/c.segments,x=Math.cos(theta),y=Math.sin(theta);
       const blink=blinkFor(pose.state.face,side);
       const point=front.clone().addScaledVector(basis.u,e.width*c.orbital*x)
          .addScaledVector(Y,e.width*(c.lid*y*(1-.747*blink)+e.tilt*x)).applyMatrix4(drive);
       const rim=eye.clone().addScaledVector(basis.u,e.width*(c.orbital+c.ring)*x)
          .addScaledVector(Y,e.width*(1+c.ring)*y).applyMatrix4(drive);
       if(prev){
         muscles.link(prev,point,e.width*c.ring,e.width*c.ring,c.jaw,1.6,'Orbicularis oculi');
         if(x<.26||y<-.289)bones.link(prevSocket,rim,e.width*c.ring,e.width*c.ring,f.accent,1.86,'Orbital margin');
       }
       if(i%4===0)muscles.link(mix(seat,rim,.712),point,w*c.lip,w*c.lip,c.nasal,1.29,'Palpebral fascia');
       prev=point;prevSocket=rim;
     }
     const [root,tip]=pose.ears[index],r=s.ears.rootWidth;
     const middle=mix(root,tip,.53);
     for(const sign of SIDES){
       const fold=off(middle,sign*r*.538,0,sign*r*s.ears.tilt*.394);
       ligaments.link(root,fold,r*.147,r*.147,f.cartilage,1.41,'Auricular cartilage');
       ligaments.link(fold,tip,r*.096,r*.096,f.cartilage,1.29,'Pinna rim');
       muscles.link(off(root,sign*r*.37,-r*.4,0),fold,r*.213,r*.197,c.auricular,1.18,'Auricularis');
       muscles.link(fold,tip,r*.121,r*.11,c.fascia,1.123,'Intrinsic ear fibers');
     }
     const joint=at(side,.58,-.276,.017);
     ligaments.link(at(side,.628,.02,.017),joint,w*.063,w*.074,c.fascia,1.32,'Jaw capsule');
     for(let k=0;k<f.enamelSteps;k++){
       const along=k/(f.enamelSteps-1),z=-.84-along*.86,x=.385-.204*along;
       const tooth=at(side,x,-.481,z),lower=at(side,x,-.721,z+.047,1);
       const size=k===f.enamelSteps-2?f.canine:f.incisor;
       bones.link(tooth,at(side,x,-.515-size,z+.034),w*size*.366,w*size*.327,f.enamel,1.28,'Upper tooth');
       bones.link(lower,at(side,x,-.691+size*.743,z+.011,1),w*size*.285,w*size*.281,f.enamel,1.26,'Lower tooth');
     }
     const base=pose.collar[0];
     for(const direction of SIDES){
       const attach=off(base,side*s.neck.rootWidth*.538,direction*s.neck.rootWidth*.336,.022);
       const end=at(side,.472,direction*.28,.422);
       muscles.link(attach,end,s.neck.throatWidth*.442,s.neck.throatWidth*.517,
          direction>0?c.temporal:c.jaw,1.211,direction>0?'Splenius':'Sternocephalicus');
       muscles.link(off(pose.axis[2],side*s.neck.rootWidth*.406,0,0),mix(attach,end,.452),
          s.neck.rootWidth*.396,s.neck.rootWidth*.271,c.under,1.275,'Trapezius');
     }
     muscles.link(off(base,side*s.neck.rootWidth*.31,-s.neck.rootWidth*.66,0),at(side,.376,-.447,.35),
       s.neck.throatWidth*.254,s.neck.throatWidth*.276,c.nasal,1.11,'Brachiocephalicus');
   }
 }
 function limb(link,pose){
   const {side,chain,fore,paw,load,flex}=link;
   const [a,b,joint,ball]=chain,widths=s.widths[link.name],w=widths[0][0],r=widths[1][1];
   const anchor=pose.axis[fore?1:pose.axis.length-2],t=r*f.sinew;
   const paint=settings.dynamics.joints;
   const sideOf=(site,x,y,z)=>off(site,side*x*w,y*w,z*w);
   const tone=color(paint.ligament).lerp(color(paint.stress),clamp(link.phase.pressure));
   if(fore){
     const top=sideOf(anchor,f.plate*3,0,.276);
     const blade=sideOf(anchor,f.plate*3.68,-.32,1.91);
     for(let i=0;i<f.enamelSteps;i++){
       const end=mix(top,blade,i/(f.enamelSteps-1));
       bones.link(a,end,w*.087,w*.22,f.accent,1.089,'Scapular blade');
     }
     bones.link(a,mix(top,blade,.451),w*f.crest,w*f.crest,paint.marrow,1.17,'Scapular spine');
     muscles.link(sideOf(a,.337,-.454,0),top,w*.465,w*.452,c.jaw,1.156,'Supraspinatus');
     muscles.link(sideOf(a,.34,-.647,.364),blade,w*.498,w*.651,c.temporal,1.24,'Infraspinatus');
     muscles.link(sideOf(a,-.62,-1.83,.074),sideOf(a,-.72,-.059,1.09),w*.597,w*.551,c.under,1.261,'Pectoralis');
     muscles.link(sideOf(a,.39,-.234,.394),sideOf(pose.axis[4],1.548,-.559,.35),w*.47,w*.375,c.jaw,1.24,'Latissimus dorsi');
   }else{
     const cap=sideOf(a,.034,.512,-.667);
     muscles.link(sideOf(anchor,.5,.17,.217),sideOf(a,.286,-.531,0),w*.819,w*.912,c.jaw,1.58,'Gluteus medius');
     muscles.link(sideOf(anchor,.839,-.148,.721),sideOf(b,.282,.195,.478),w*.513,w*.642,c.under,1.167,'Semitendinosus');
     muscles.link(sideOf(cap,.362,-.456,0),sideOf(b,.431,.222,-.212),w*.328,w*.344,c.nasal,1.146,'Vastus lateralis');
     const kneecap=sideOf(b,0,.02,-.279);
     bones.link(sideOf(kneecap,0,-.182,0),sideOf(kneecap,0,.24,0),r*.55,r*.511,f.accent,1.11,'Patella');
     muscles.link(sideOf(mix(a,b,.383),.081,.213,-.476),kneecap,r*.846,r*.952,c.nasal,1.18,'Rectus femoris');
     muscles.link(kneecap,sideOf(mix(b,joint,.391),.091,.027,-.15),r*.686,r*.61,c.fascia,1.141,'Patellar retinaculum');
     muscles.link(sideOf(anchor,.171,.017,-.239),sideOf(a,-.457,-.363,-.554),w*.733,w*1.212,c.temporal,1.51,'Iliopsoas');
     ligaments.link(sideOf(mix(a,b,.783),0,0,-.36),kneecap,t*.945,t*.785,tone,1.394,'Patellar tendon');
     ligaments.link(kneecap,sideOf(mix(b,joint,.29),0,0,-.214),t,t,tone,1.334,'Patellar ligament');
   }
   const heel=sideOf(joint,0,f.heel,f.heel),along=mix(b,joint,.73);
   const calf=flex[1].midpoint;
   bones.link(joint,heel,r*.54,r*.676,f.accent,1.475,fore?'Accessory carpal':'Calcaneus');
   const muscleWidth=widths[1][0]*(.545+.134*load);
   for(const sign of SIDES){
     const origin=sideOf(b,.182*sign,.111,sign*.15);
     const insertion=sideOf(along,.076*sign,0,.109*sign);
     const tendon=sign>0?heel:sideOf(joint,0,0,-.116);
     muscles.link(origin,insertion,muscleWidth*.72,muscleWidth*.714,
       sign>0?c.jaw:c.temporal,1.329,fore?(sign>0?'Carpal flexors':'Digital extensors'):(sign>0?'Gastrocnemius':'Tibialis cranialis'));
     ligaments.link(insertion,tendon,t*.84,t*.799,tone,1.231,fore?'Carpal tendon':'Distal tendon');
     muscles.link(heel,sideOf(ball,.1*sign,.057,0),r*.427,r*.281,c.fascia,1.211,'Distal fascia');
     ligaments.link(sideOf(joint,.141*sign,0,.146),sideOf(ball,.099*sign,0,.031),t*.746,t*.644,tone,1.277,'Flexor tendon');
   }
   for(const digit of paw.digits){
     const {knuckle,middle,tip}=digit;
     const radius=s.pads.spread*.428;
     muscles.link(ball,knuckle,radius,radius,c.under,1.257,'Interosseous');
     muscles.link(knuckle,middle,radius*.848,radius*.751,c.jaw,1.164,'Digital flexor sheath');
     ligaments.link(off(ball,0,t,0),off(tip,0,t,0),t*.469,t*.35,tone,1.088,'Digital extensor tendon');
   }
 }
 return {head,limb};
}
