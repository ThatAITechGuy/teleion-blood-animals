// The intercept encodes mean movement. Scale only the centered features so
// removing them all gives the mean displacement measured in training.
export function edit(model,scales){
 const coefficients=model.coefficients.map((xy,i)=>{
  const scale=i===0?1:scales[model.features[i-1]]??1;
  if(!Number.isFinite(scale))throw Error('Invalid weight scale');
  return xy.map(v=>v*scale);
 });
 return {...model,coefficients};
}
export function endpoint(model,row){
 const {start,previous,leg,age}=row;
 const values={dx:start[0]-previous[0],dy:start[1]-previous[1],family:model.families[leg],age};
 const terms=[1,...model.features.map(k=>values[k]-model.center[k])];
 return start.map((p,j)=>terms.reduce((v,x,i)=>v+model.coefficients[i][j]*x,p));
}
