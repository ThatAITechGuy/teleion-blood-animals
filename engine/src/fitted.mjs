// Refit the published choices in memory. The inputs here are restricted to
// early observations. Later toe marks enter the viewer only for comparison.
import {samples} from './windows.mjs'

function solve(rows){
 // Gauss-Jordan elimination on a short augmented matrix, two output columns.
 for(let i=0;i<rows.length;i++){
  let pivot=i
  for(let j=i+1;j<rows.length;j++)if(Math.abs(rows[j][i])>Math.abs(rows[pivot][i]))pivot=j
  const scale=rows[pivot][i]
  if(!Number.isFinite(scale)||scale===0)throw Error('Singular motion fit')
  const line=rows[pivot].map(x=>x/scale)
  rows[pivot]=rows[i]
  rows[i]=line
  rows.forEach((r,j)=>{if(j!==i)rows[j]=r.map((v,k)=>v-r[i]*line[k])})
 }
 return rows.map(r=>r.slice(rows.length))
}

export function refit({examples,penalty,features,...origin}){
 const sum=values=>values.reduce((a,b)=>a+b,0)
 const means=features.map((_,i)=>sum(examples.map(row=>row[i]))/examples.length)
 const center=Object.fromEntries(features.map((key,i)=>[key,means[i]]))
 const values=examples.map(row=>[1,...means.map((v,i)=>row[i]-v),...row.slice(features.length)])
 const columns=values[0].map((_,i)=>values.map(row=>row[i]))
 const gram=columns.slice(0,1+features.length).map((x,i)=>columns.map((y,j)=>{
  const product=sum(x.map((v,k)=>v*y[k]))
  return i===j&&i>0?product*(1+penalty):product
 }))
 return {...origin,features,center,coefficients:solve(gram)}
}

export const models=Object.fromEntries(samples.map(sample=>[sample.frames,refit(sample)]))
