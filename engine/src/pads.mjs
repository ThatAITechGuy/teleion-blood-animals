import {T,vec,quat,mat,finish,clamp,lerp,ramp,X,Y,Z} from './common.mjs';
import {chart} from './surface.mjs';

// Sample the actual sole and front surfaces, including the webbing between
// toes. The contact contour stays above the same plane used by the solver.
export function pads(root,s,asset,rig,settings){
 const a=s.pads,c=settings.mechanics.sole,ref=asset.positions;
 const parent=finish(new T.Group(),'Toe pads and claws',root);
 const gum=new T.MeshStandardMaterial({color:c.pad,roughness:c.roughness});
 const horn=new T.MeshStandardMaterial({color:c.claw,roughness:c.polish});
 const down=vec(0,-1,0),forward=vec(0,0,-1);
 const o=vec(),scratch=vec(),q=quat(),step=vec(),normal=vec();
 const groups=[];
 for(const limb of rig.links){
   const center=limb.paw.anchor;
   const sole=chart(asset,center,X,Z,down,a.length*c.chart);
   const rows=[];
   function attach(site,rx,ry,rz,long,angle){
     if(!site)throw Error('Digital cushion misses the sole');
     const obj=new T.SphereGeometry(1,c.width,c.height);
     const attr=obj.attributes.position;
     for(let i=0;i<attr.count;i++){
       let x=attr.getX(i),y=attr.getY(i),z=attr.getZ(i);
       if(long){
         // Curved keratin plate with a wider embedded root.
         const taper=1+z*c.taper;
         x*=taper;y=y*taper-c.curvature*z*z-c.slope*z*(-1);
       }else{
         x*=1+z*c.lobe;
         y+=Math.max(0,-y)*c.flat;
       }
       attr.setXYZ(i,rx*x,ry*y,rz*z);
     }
     const mesh=finish(new T.Mesh(obj,long?horn:gum),long?'Claw':'Cushion',parent);
     mesh.castShadow=true;
     rows.push({mesh,rest:attr.array.slice(),site,long,angle,attr});
   }
   attach(sole(0,-a.length*c.ball),a.width*c.breadth,a.radius*c.thick,a.length*c.heel,false,0);
   // Only the local toe triangles can supply claw attachments. The other
   // pair of legs might be directly in front when seen along the muzzle.
   const faces=[];
   for(let f=0;f<asset.triangles.length;f+=3){
     const i=asset.triangles[f],d=asset.drivers[asset.indices[i*asset.influences]];
     if(d.startsWith('limb'+limb.id))faces.push(asset.triangles[f],asset.triangles[f+1],asset.triangles[f+2]);
   }
   const tip=chart({...asset,triangles:faces},center,X,Y,forward,a.length*c.chart);
   for(const {x,z} of limb.paw.digits){
     const base=sole(x,-z*c.place,false)??sole(x*c.place,-z*c.place);
     attach(base,a.spread*c.widthRatio,a.radius*c.depth,a.length*c.stretch,false,1);
     if(a.claw>c.minClaw){
       const anchor=tip(x,-a.radius*c.knuckle,false)??tip(x*c.place,-a.radius*c.knuckle);
       const width=Math.min(a.spread*c.clawWidth,a.claw*c.clawHeight);
       attach(anchor,width,width,a.claw*c.length,true,1);
     }
   }
   groups.push({limb,rows});
 }
 function update(skin,p){
   const tan=Math.tan(p.state.slope);
   let floor=Infinity;
   for(const {limb,rows} of groups){
     const phase=limb.phase;
     for(const {mesh,rest,site,long,angle,attr} of rows){
       site.at(skin,o);
       if(p.state.swim)q.setFromAxisAngle(X,angle*phase.bend).premultiply(limb.toeRotation);
       else q.setFromAxisAngle(X,p.state.slope+phase.ankle+angle*phase.bend);
       const shift=long?-a.claw*c.expose:a.radius*c.seat;
       o.addScaledVector(step.copy(long?Z:Y).applyQuaternion(q),shift);
       for(let j=0;j<rest.length;j+=3){
         scratch.fromArray(rest,j);
         if(!long){
           scratch.y*=1-phase.compression;
           scratch.x*=1+phase.splay;
         }
         scratch.applyQuaternion(q).add(o);
         if(!p.state.swim)scratch.y=Math.max(-scratch.z*tan,scratch.y);
         floor=Math.min(floor,scratch.y+scratch.z*tan);
         scratch.toArray(attr.array,j);
       }
       attr.needsUpdate=true;
       mesh.geometry.computeVertexNormals();
     }
   }
   p.overlay.padClearance=floor;
 }
 return {parent,groups,update};
}
