// Exact update for a damped oscillator under a piecewise constant
// acceleration. Time and velocity use nominal simulation ticks. Subframes,
// high-speed ramps and slow cameras may divide those ticks arbitrarily.
export function oscillator(rate,damping,response,h){
 if(!(rate>0&&damping>=0&&h>0))throw Error('Invalid oscillator rate, drag or interval');
 const a=rate*damping,delta=rate*rate-a*a;
 let cos,sine;
 if(delta>0){
   const b=Math.sqrt(delta),decay=Math.exp(-a*h);
   cos=decay*Math.cos(b*h);
   sine=decay*Math.sin(b*h)/b;
 }else if(delta===0){
   cos=Math.exp(-a*h);sine=h*cos;
 }else{
   const b=Math.sqrt(-delta);
   const slow=Math.exp((-a+b)*h),fast=Math.exp((-a-b)*h);
   cos=(slow+fast)/2;sine=(slow-fast)/(2*b);
 }
 const xx=cos+a*sine,xv=sine,vx=-rate*rate*sine,vv=cos-a*sine;
 return {xx,xv,vx,vv,xa:response*(1-xx)/(rate*rate),va:response*xv};
}

export function clockStep(c,omega,skinOmega,h,previous){
 return {
   inverse:1/h,
   // Speeds are secants centered on adjacent time intervals. There is
   // no acceleration estimate until both intervals have been observed.
   gain:previous>0?2/(h+previous):0,
   warm:c.warm**h,
   shear:1-(1-c.shear)**h,
   fat:oscillator(omega,c.fatDamping,c.fatResponse,h),
   skin:oscillator(skinOmega,c.slipDamping,c.slipResponse,h)
 };
}
