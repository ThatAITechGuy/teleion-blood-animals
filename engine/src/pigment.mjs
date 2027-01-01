import {muzzleLine} from './jaw.mjs';
import {vec,eyeBasis,lerp,clamp,ramp,color,TAU} from './common.mjs';

// Artist-authored markings are evaluated once in bind space, so the markings
// and the roots use the same coordinates even when the neck twists.
export function pigment(s,style,detail=null,id=''){
 const view=detail?.variants[id];
 const crease=view?.labial?{...detail.lip,...view.labial}:detail?.lip,parting=view?.parting??0;
 const patch=view?.wool;
 const brush=detail?.variants[id]?.brush;
 const h=s.hair,o=s.neck.origin,eye=eyeBasis(s,1),a=s.ears,base=s.fore[0][1];
 const band=Object.fromEntries(Object.entries(style).filter(([,v])=>v.startsWith('#')).map(([k,v])=>[k,color(v)]));
 const {body,warm,low,dark,pale,ear,tips}=band;
 const cap=s.skull,plume=style.pattern==='plume',vixen=style.pattern==='tipped'||style.pattern==='cross';
 const v=vec(),comb=vec(),shade=color(0),skin=color(0);
 const result={shade,comb,skin,length:0};
 // Solid spots of uneven size, one at most in each cell of a jittered grid. Added in the Teleion fork.
 const chance=(i,j,k,n)=>{const v=Math.sin(i*127.1+j*311.7+k*74.7+n*53.3)*43758.5453;return v-Math.floor(v)};
 function spot(x,y,z,size){
   let best=0;const i=Math.floor(x/size),j=Math.floor(y/size),k=Math.floor(z/size);
   for(let a=-1;a<2;a++)for(let b=-1;b<2;b++)for(let c=-1;c<2;c++){
     const u=i+a,v=j+b,w=k+c,d=Math.hypot(x/size-u-.25-.5*chance(u,v,w,1),y/size-v-.25-.5*chance(u,v,w,2),z/size-w-.25-.5*chance(u,v,w,3));
     best=Math.max(best,ramp(.4+.1*chance(u,v,w,4),.3,d));
   }
   return best;
 }
 return function sample(x,y,z){
   const xx=Math.abs(x),side=x<0?-1:1,level=y/base,mx=xx/cap[0],dy=y-o[1],dz=z-o[2],hy=dy/cap[1],hz=dz/cap[2];
   const up=ramp(.63,1.33,level),ruff=ramp(-.08,-.58,z)*ramp(.57,.963,level);
   const top=ramp(.9,1.26,level),chest=ramp(-.37,-.68,z)*ramp(.413,.76,level);
   const belly=ramp(.904,.618,level)*ramp(.375,.73,level)*ramp(.064,.23,Math.abs(z+.37))*ramp(.064,.29,Math.abs(z-.39)),head=ramp(.141,-.063,dz)*ramp(-1.75,-.74,hy);
   const ventral=Math.max(belly,chest*ramp(-.16,-.39,hy),ramp(.12,.01,xx)*ramp(-.46,-.57,z)*ramp(.52,.83,level)*ramp(-.083,-.42,hy));
   const front=ramp(.13,-.18,z),dorsal=ramp(.74,1.25,level)*(.66+.34*ramp(.203,.018,xx));
   let length=h.length;
   comb.set(.134*side,-.494,.83);
   shade.copy(body).lerp(warm,clamp(.31*up+.08*Math.cos(z*21+level*4))).lerp(low,h.back*dorsal);
   if(style.pattern==='saddle'){
     const mantle=ramp(-.538,-.195,z)*ramp(.747,.323,z)*ramp(.753+.168*Math.cos(z*6.3),1.17,level);
     shade.lerp(dark,Math.max(mantle,ramp(.92,1.213,level)*.63));
   }else if(style.pattern==='cross'){
     shade.lerp(dark,.76*Math.max(ramp(.23,.05,Math.abs(z+.356)),ramp(.114,.017,xx)*top)*ramp(.46,.95,level));
   }else if(style.pattern==='tabby'){
     const stripe=Math.cos(35*z+1.9*Math.sin(10*z+3*level)+6*level);
     shade.lerp(dark,Math.max(ramp(.849,1.052,level)*ramp(.097,.017,xx),ramp(.346,.953,stripe)*ramp(.678,1.167,level))*h.stripe);
   }else if(style.pattern==='bristle'||style.pattern==='grizzled'){
     shade.lerp(warm,.22*top);comb.y-=.25;
   }
   const tux=style.pattern==='bicolor';
   shade.lerp(pale,clamp(ventral*(tux?1:h.bib)));
   shade.lerp(low,.16*belly);
   if(plume){
     const bib=ramp(.91,.78,level)*ramp(.128,.052,xx)*ramp(.39,.18,z);
     shade.lerp(body,.864*(1-bib)*ramp(.959,.614,level)).lerp(pale,bib*.78);
     shade.lerp(body,ramp(.08,.29,z)*ramp(.61,.26,level));
   }
   length=lerp(length,h.chest,ruff);
   if(level<.87){
     const legs=ramp(.87,.532,level);
     const boot=ramp(.675+.09*front,.413+.131*front,level);
     shade.lerp(body,legs*.687).lerp(dark,boot*h.socks);
     shade.lerp(dark,ramp(.274,.071,level)*(.43+.55*h.socks));
     if(tux)shade.lerp(pale,ramp(.353,.272,level));
     if(style.pattern==='tabby')shade.lerp(dark,ramp(.51,.91,Math.cos(54*y+front))*ramp(.73,.49,level)*ramp(.049,.357,level)*h.stripe);
     length*=1-.79*legs;
     length*=ramp(.047,.187,level);
     comb.set(.136*side,-1,-.093);
   }
   if(y<s.pads.radius*2){
     const foot=z<0?s.fore[3]:s.hind[3];
     const rhythm=Math.abs(Math.cos(Math.PI*((xx-foot[0])/s.pads.spread+(s.pads.digits-1)*.5)));
     const toe=ramp(.33,.94,(foot[2]-z)/s.pads.length)*ramp(0,.87,y/s.pads.radius);
     const wash=ramp(2,.54,y/s.pads.radius);
     shade.lerp(low,wash*.089).multiplyScalar(1+toe*(.47*rhythm-.286));
     length+=s.hair.length*.134*toe;

   }
   if(ruff){
     comb.y-=.48*ruff;comb.x+=.32*side*ruff;
   }
   if(head>0){
     const d=v.set(xx,y,z).sub(eye.center);
     const u=d.dot(eye.u)/s.eyes.width,vertical=d.y/s.eyes.width-u*s.eyes.tilt;
     const radius=Math.hypot(u,vertical*1.62,(d.dot(eye.n)-s.eyes.rise)/s.eyes.width);
     const nose=s.nose.center, snout=clamp(dz/nose[2]), muzzle=ramp(.24,.86,snout);
     const split=lerp(-.042,nose[1]-.009,ramp(.19,.95,snout));
     const cheek=ramp(split+.03+.022*mx,split-.026+.018*mx,dy)*ramp(.62,-.15,hz);
     const chin=ramp(-.21,-.66,hy)*ramp(-.385,-1,hz);
     const back=ramp(-.47,.25,hz)*ramp(.97,.42,hy);
     const mask=ramp(.019,.034,Math.abs(dy+.043))*ramp(0,.39,snout);
     shade.lerp(body,head*.925).lerp(warm,head*(.226+.338*muzzle));
     shade.lerp(low,head*clamp(h.crown*(.35+back*.53)+h.mask*muzzle*(style.pattern==='saddle'?.97:.18)));
     shade.lerp(pale,head*Math.max(cheek*.938,chin*.87)*clamp(h.bib+.3));
     if(style.pattern==='saddle'||style.pattern==='solid')shade.lerp(dark,h.mask*head*clamp(.79*muzzle+mask*.37));
     if(style.pattern==='saddle'){
       const orbit=ramp(2.63,.7,radius);
       const mask=ramp(-.11,.067,hy)*ramp(.04,.56,mx)*ramp(.77,-.14,hz);
       const lash=ramp(.34,.71,snout)*ramp(.18,-.28,hy);
       const light=ramp(.32,.711,mx)*ramp(-.18,-.56,hy);
       shade.lerp(dark,head*clamp(orbit*.811+.64*mask+.78*lash));
       shade.lerp(warm,head*light*ramp(.69,.41,snout)*.619);
     }
     if(style.pattern==='grizzled'){
       const triangle=ramp(.036,.64,snout)*ramp(1,.56,mx);
       shade.lerp(warm,triangle*head*.406);
       shade.lerp(low,head*ramp(1.67,.16,radius)*.752);
     }
     if(style.pattern==='bristle'){
       const bridge=ramp(.51,.86,snout);
       shade.lerp(low,head*bridge*.766).lerp(dark,head*ramp(.74,.951,snout)*.716);
       shade.lerp(pale,ramp(1.932,1.147,radius)*head*.445);
     }
     if(style.pattern==='mantle'){
       const streak=ramp(.421,.787,snout)*ramp(.16,-.163,hy);
       const light=ramp(.04,.48,mx)*ramp(0,-.301,hy);
       shade.lerp(pale,head*clamp(.68*streak+.466*light));
       shade.lerp(dark,head*ramp(.49,.9,snout)*ramp(.16,.29,hy)*.51);
     }
     if(style.pattern==='spotted'){
       // The dark line from the eye to the mouth.
       shade.lerp(dark,head*ramp(.3,.5,snout)*ramp(1.02,.9,snout)*ramp(.02,.008,Math.abs(xx-lerp(eye.center.x*.62,s.nose.radii[0]*1.5,snout)))*ramp(.4,-.1,hy)*.95);
       shade.lerp(dark,head*ramp(-.1,.3,hy)*spot(x,y,z,.045)*.8);
     }
     if(style.pattern==='tabby'){
       const line=Math.cos(86*xx+7*dy+15*dz);
       shade.lerp(dark,head*h.stripe*ramp(.18,.895,hy)*ramp(-.42,-.83,hz)*ramp(.32,.91,line));
       shade.lerp(dark,ramp(1.38,2.2,u)*ramp(.45,-.273,hz)*ramp(.12,.77,Math.cos((dy-.18*dz)*71))*ramp(-.74,-.24,hy)*.84);
     }
     if(tux)shade.lerp(pale,head*ramp(.078+snout*.106,.018,xx)*ramp(.36,-.257,hy));
     const brow=Math.hypot((u+.57)*.76,(vertical-.886)*2.51);
     shade.lerp(warm,head*ramp(1.172,.33,brow)*.69);
     shade.lerp(pale,head*ramp(.973,.225,brow)*.364*(patch?.brow??1));
     const tear=ramp(-.36,-1.095,u)*ramp(-2.99,-1.32,u)*ramp(.523,.016,Math.abs(vertical-.121*u));
     shade.lerp(low,head*ramp(2.46,.87,radius)*.722);
     shade.lerp(dark,head*clamp(ramp(1.433,.922,radius)*s.eyes.liner*(vixen?.62:1)+.705*tear));
     const streak=ramp(.34,.7,snout)*ramp(.028,.011,Math.abs(dy-split+.007))*ramp(1,.834,snout);
     shade.lerp(low,head*streak*.47);
     if(plume){
       const apron=ramp(-.095,-.171,dy)*ramp(.46,.113,snout);
       const edge=Math.hypot(u*.93,vertical*1.13);
       shade.lerp(body,clamp(head*(1-apron)*ramp(1,1.41,edge)*.89));
       shade.lerp(warm,head*.39*ramp(.51,.966,snout));
       shade.lerp(low,head*ramp(-.021,.096,dy)*.36);
       shade.lerp(pale,head*ramp(.734,.884,edge)*ramp(1.399,.934,edge)*.308);
       shade.lerp(dark,head*ramp(1.03,.84,edge)*.86);
     }
     if(vixen){
       const bridge=ramp(.5,.663,snout)*ramp(.96,.769,snout)*ramp(split-.019,split+.042,dy);
       const edge=ramp(.039,.083,xx)*ramp(.152,.092,xx);
       const shadow=ramp(.28,.57,snout)*ramp(.914,.616,snout);
       const blaze=ramp(.044,.001,Math.abs(dy-split-.019));
       const sweep=ramp(.54,.463,snout)*ramp(.04,.216,snout);
       const fleck=ramp(.09,.0,Math.abs(dy+.017+.08*snout))*sweep;
       shade.lerp(warm,head*fleck*.46);
       shade.lerp(low,head*(bridge*.673+tear*.165));
       shade.lerp(pale,head*ramp(.03,.0,Math.abs(dy+.035))*sweep*.121);
       shade.lerp(dark,head*shadow*edge*blaze*.354);
       const lid=ramp(-.058,-.004,dy)*ramp(.055,.006,dy)*ramp(.023,.11,xx);
       shade.lerp(low,head*lid*ramp(.41,.618,snout)*.31);
       const muzzleTip=ramp(.81,.928,snout)*ramp(.071,.024,Math.abs(dy-nose[1]));
       shade.lerp(pale,head*muzzleTip*(patch?.guard??.82));
       const streak=ramp(.195,.342,snout)*ramp(.657,.389,snout)*ramp(.037,.009,Math.abs(dy+.128+.015*Math.cos(12*dz)));
       shade.lerp(dark,head*streak*.716);
       const jaw=ramp(.39,.62,snout)*ramp(.036,.009,Math.abs(dy-s.mouth.end[0]+.003));
       shade.lerp(dark,jaw*head*ramp(.99,.714,snout)*.645);
       const guard=ramp(.59,1.12,mx)*ramp(.18,-.032,dy)*ramp(-.13,-.044,dz);
       shade.lerp(warm,head*guard*.314);
       shade.lerp(pale,head*guard*.126);
     }
     if(patch){
       // Keep the dark median bridge continuous with the nasal leather.
       // The white whisker pad rises to the cheek behind the dark lane.
       const lineY=-.01+.034*mx-.078*snout+.011*Math.sin(43*dz);
       const white=ramp(lineY+patch.soft*.62,lineY-patch.soft*.42,dy);
       const sidewall=ramp(.019,.066,xx)*ramp(.06,.33,snout);
       const top=ramp(.057,.013,xx)*ramp(.53,.84,snout)*ramp(nose[1],nose[1]+.021,dy);
       const furrow=ramp(.22,.36,snout)*ramp(.059,.003,Math.abs(dy-.018+.112*snout));
       const mantle=ramp(.29,.11,snout)*ramp(.098,-.049,dy);
       const narrow=.016+.012*ramp(.80,.64,snout);
       const rootline=ramp(.56,.671,snout)*ramp(.948,.827,snout)
         *ramp(narrow,.002,Math.abs(dy+.089-.037*(snout-.78)));
       const rail=ramp(.066,.002,xx)*ramp(.61,.93,snout)*ramp(nose[1]-.025,nose[1]+.022,dy);
       const eyeMask=ramp(-.122,.02,dy)*ramp(.055,-.02,dy)
         *ramp(.12,.50,snout)*ramp(.71,.44,snout)*ramp(.02,.088,xx);
       shade.lerp(low,head*eyeMask*patch.shadow);
       shade.lerp(low,head*furrow*patch.hollow);
       shade.lerp(warm,head*top*patch.tip);
       shade.lerp(low,head*top*patch.ridge*.38);
       shade.lerp(pale,head*white*patch.white*clamp(sidewall+mantle*patch.blaze));
       shade.lerp(pale,ramp(.732,.856,snout)*ramp(nose[1],nose[1]-.023,dy)*head*patch.join);
       shade.lerp(low,head*rail*patch.ridge).lerp(dark,head*rail*rail*patch.bridge);
       shade.lerp(dark,head*rootline*patch.whisker);
       shade.lerp(low,head*ramp(1.66,.72,radius)*patch.hollow);
       shade.lerp(dark,head*ramp(1.4,.793,radius)*patch.patch);
       shade.lerp(dark,head*tear*patch.salt);
       const wash=shade.r*.31+shade.g*.55+shade.b*.14;
       const grey=patch.cool*head*(.29+.53*ramp(.62,.27,snout));
       shade.r=lerp(shade.r,wash,grey);
       shade.g=lerp(shade.g,wash,grey);
       shade.b=lerp(shade.b,wash,grey);
     }
     length=lerp(length,h.cheek*lerp(.57,1.475,ramp(.626,1.114,mx))*lerp(1,.158,muzzle),head);
     length*=lerp(1,vixen?ramp(1.058,1.724,radius):ramp(1.183,2.193,radius),head);
     length*=ramp(1.042,.87,snout);
     length*=lerp(1,.625,ramp(-.74,-.257,hy)*muzzle);
     if(crease&&dz<0){
       const t=clamp((dz-nose[2]*crease.muzzle)/(s.mouth.end[1]-nose[2]*crease.muzzle));
       const line=(dy-muzzleLine(s,crease,t))/cap[1]+parting*(1-t)**2;
       const f=head*ramp(1,crease.transition,t);
       const shadow=ramp(crease.toneWidth,0,Math.abs(line))*f;
       const pocket=ramp(crease.toneWidth*2,0,Math.abs(line-crease.fade))*f*ramp(crease.transition,1,t);
       shade.lerp(dark,clamp(shadow*crease.rootShade+pocket*crease.streak));
       length*=1-(1-crease.cover)*ramp(crease.toneWidth*2,0,Math.abs(line))*f;
     }
     comb.x=side*lerp(.31,.724,ramp(.05,.92,mx));comb.y=lerp(-.353,.8,ramp(-.19,.7,hy));comb.z=1;
     if(patch){
       const trim=ramp(.56,.71,snout)*ramp(.99,.87,snout)*ramp(.051,.011,Math.abs(dy+.114));
       comb.y-=patch.direction*trim;
       comb.x+=side*patch.spiral*trim;
       length+=patch.guard*h.length*trim;
       const ruff=ramp(.558,.941,mx)*ramp(.033,-.038,dy)*ramp(-.147,-.094,dy)
         *ramp(-.195,-.073,dz)*ramp(.117,-.002,dz);
       length+=patch.cover*h.chest*ruff;
       comb.y-=patch.drift*ruff;
       comb.x+=side*patch.cheek*ruff;
     }
   }
   const q=(dy-a.root[1])/(a.tip[1]-a.root[1]),w=lerp(a.rootWidth,a.tipWidth,clamp(q))+a.convexity*Math.sin(Math.PI*clamp(q));
   if(q>-.4&&dz<.234&&level>1&&Math.abs(dz-a.root[2])<.115){
     const off=xx-lerp(a.root[0],a.tip[0],clamp(q)),baseZ=lerp(a.root[2],a.tip[2],clamp(q))+a.tilt*off;
     const inside=ramp(.0012,-.0095,dz-baseZ-.47*a.basin*Math.sin(Math.PI*clamp(q)))*ramp(.965,.614,Math.abs(off)/w)*ramp(1,.697,q);
     const root=patch?.auricle;
     const gate=root?ramp(root.crown,root.temple,xx)*ramp(root.base,root.flare,q):1;
     const pinna=gate*ramp(-.194,.21,q)*ramp(2.49,1.19,Math.abs(off)/w)*ramp(.112,.054,Math.abs(dz-baseZ));
     shade.lerp(dark,pinna*(root?.edge??.99)).lerp(ear,pinna*inside*(root?.inside??.42));
     const paleEdge=ramp(.959,.694,Math.abs(off)/w)*ramp(.278,.646,Math.abs(off)/w)*ramp(.015,-.011,dz-baseZ);
     shade.lerp(pale,pinna*(root?.light??.558)*paleEdge);
     if(root){
       const edge=ramp(root.face,root.back,dz-baseZ);
       const plumage=1-ramp(root.cavity,1,Math.abs(off)/w);
       const silk=clamp(plumage*root.veil+(1-edge)*root.rim);
       shade.lerp(pale,pinna*silk*inside).lerp(body,pinna*root.warmth*(1-edge));
       shade.lerp(dark,pinna*root.tip*edge);
     }
     length=lerp(length,h.length*(.16+.88*paleEdge+.36*inside),pinna);
     if(plume){
       const plumeRoot=ramp(.411,.826,q)*pinna;
       length+=.089*plumeRoot;
       shade.lerp(warm,pinna*.26).lerp(body,plumeRoot*.76);
     }
     comb.lerp(v.set(side*(.4-off/w),1,.31),root?gate:1);
   }
   if(style.pattern==='spotted'&&head<.5&&level>.12)shade.lerp(dark,h.stripe*(1-head*2)*spot(x,y,z,level<.6?.052:.072)*(1-.85*belly));
   const t=s.tail;
   if(t.length&&z>t.base[2]){
     const f=(z-t.base[2])/t.length,b=ramp(0,.12,f);
     shade.lerp(body,b).lerp(low,b*(.344+.385*ramp(0,.85,f)));
     if(style.pattern==='tipped'||style.pattern==='cross'){
       if(brush){
         const noise=.5+.252*Math.cos(71*x-43*y+8*z)+.247*Math.sin(68*z+33*x+45*y);
         const top=ramp(-1,1,(y-t.base[1])/t.fullness);
         const mantle=ramp(brush.stem,brush.bound,f);
         const slate=lerp(1-brush.mottle,1,noise)*lerp(brush.top,1,top);
         shade.lerp(dark,slate*brush.depth*mantle);
         shade.lerp(pale,brush.glaze*mantle*(1-top)*noise);
         shade.lerp(dark,brush.melanin*top*mantle*ramp(brush.point,brush.bound,f));
         const feather=f-brush.wave*(Math.sin(55*x)+Math.sin(y*49))+brush.wave*(noise-.5);
         shade.lerp(tips,ramp(brush.white,brush.point,feather));
       }else shade.lerp(tips,ramp(.732,.801,f-.026*Math.sin(55*x)-.023*Math.sin(y*49)));
     }else if(style.pattern==='tabby'){
       shade.lerp(dark,ramp(.051,.65,Math.cos(TAU*7*f))*b*.824).lerp(dark,ramp(.921,.972,f));
     }else if(style.pattern==='spotted'){
       shade.lerp(warm,b*.7).lerp(dark,b*ramp(.5,.62,f)*ramp(.1,.5,Math.cos(TAU*9*f))).lerp(dark,b*ramp(.05,0,Math.abs(f-.9)-.03)).lerp(pale,b*ramp(.955,.975,f)).lerp(dark,b*ramp(.5,.4,f)*spot(x,y,z,.05)*.9);
     }else if(style.pattern==='plume')shade.lerp(tips,ramp(.57,.992,f)*.83);
     else shade.lerp(tips,ramp(.51,.85,f));
     length=lerp(length,h.tail*(brush?.length??1),b);
     comb.set(side*.048,-.216,1);
   }
   skin.set('#c28172').lerp(color('#633b37'),clamp(.33*top+.21*head+.38*ramp(.429,.093,level)));
   result.length=Math.max(0,length);comb.normalize();
   return result;
 };
}
