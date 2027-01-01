// Project the rig against a two-point image observation. The matched lens
// assumes a fixed distance to the nearer eye. It cannot recover depth.
import {clamp,lerp,vec,TAU} from './common.mjs';

function interpolate(keys,f){
 let i=1;
 while(i<keys.length-1&&keys[i][0]<f)i++;
 const a=keys[i-1],b=keys[i],r=clamp((f-a[0])/(b[0]-a[0]));
 return a.slice(1).map((x,j)=>lerp(x,b[j+1],r));
}
export function session(settings,take){
 const archive=settings.orientation;
 if(archive.source!==settings.blinks.source)throw Error('Check head and eyelid clocks');
 const row=Object.values(archive.sessions).find(r=>r.calibration.eyes.includes(take));
 if(!row)throw RangeError('Unregistered facial study');
 return row;
}
export function headshot(settings,take,f){
 const {keys,calibration:c}=session(settings,take);
 const [yaw,pitch,eyeX,eyeY]=interpolate(keys,f);
 const [hz,scale]=settings.blinks.rate;
 const lead=settings.gaze.portrait.lead;
 const [ahead,up]=interpolate(keys,f+lead*hz/scale);
 const t=(f-c.anchor)*scale/hz;
 return {yaw,pitch,eyeX,eyeY,ahead,up,t,c};
}
export function windowAt(settings,take,aspect,zoom){
 const [x,y,h]=session(settings,take).calibration.crop;
 const c=settings.gaze.portrait;
 const height=h*Math.max(1,c.minHeight/aspect)/clamp(zoom,...c.magnify);
 return {x,y,width:height*aspect,height};
}
export function align(camera,target,head,patch,actor,pose,eye,yaw=0,pitch=0){
 const c=head.c,root=actor.root.matrixWorld;
 const center=eye.center.clone().addScaledVector(eye.n,actor.s.eyes.rise).applyMatrix4(pose.drive.head).applyMatrix4(root);
 const a=(c.angle+yaw)*TAU/360,b=(c.above+pitch)*TAU/360;
 const dir=vec(Math.sin(a)*Math.cos(b),Math.sin(b),-Math.cos(a)*Math.cos(b)).transformDirection(root);
 target.copy(center);
 camera.position.copy(center).addScaledVector(dir,c.distance);camera.lookAt(target);
 camera.fov=Math.atan(patch.height/(2*c.focal))*720/TAU;
 camera.setViewOffset(patch.width,patch.height,patch.x-head.eyeX,patch.y-head.eyeY,patch.width,patch.height);
 camera.updateProjectionMatrix();camera.updateMatrixWorld();
 return c.distance;
}
