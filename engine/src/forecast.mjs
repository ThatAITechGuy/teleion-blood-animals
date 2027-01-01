// Each endpoint comes from a recorded comparison. No tween generates a new mark.
import {models} from './fitted.mjs'
import {edit,endpoint} from './coefficients.mjs'
let experiment
const $ = id => document.getElementById(id)
const cfg = JSON.parse($('displayOptions').textContent)
const {labels} = cfg
const dist = (p,q) => Math.hypot(...p.map((v,i)=>v-q[i]))
const px = v => v.toFixed(cfg.digits)+' px'
const error = (r,name) => dist(r.actual,r[name])
const middle = (a,b) => (a+b)/2
const plot = $('plot')
function draw(row, control) {
  const {width:w,height:h} = plot.getBoundingClientRect()
  if (!w || !h) return
  const points = [row.previous, row.start, row.actual, row.learned, row[control]]
  if(experiment)points.push(endpoint(experiment,row))
  const xs = points.map(p=>p[0]), ys = points.map(p=>p[1])
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
  const s = Math.min(cfg.maxMagnification,(w-2*cfg.xPad)/(right-left||1),(h-2*cfg.yPad)/(bottom-top||1))
  if(!(s>0))return
  const [past,a,b,c,d,edited] = points.map(([x,y])=>[w/2+s*(x-middle(left,right)),h/2+s*(y-middle(top,bottom))])
  const spacing = Math.max(1,Math.ceil(cfg.minTick/s))*s
  const major = spacing*cfg.majorEvery
  const ink='var(--fg)', orange='var(--tangerine)', aqua='var(--lagoon)', quiet='var(--quiet)'
  const line = (p,q,color,width=1,dash='') =>
    `<line x1="${p[0]}" x2="${q[0]}" y1="${p[1]}" y2="${q[1]}" stroke="${color}" stroke-width="${width}" stroke-dasharray="${dash}"/>`
  const circle = ([x,y],r,fill,stroke='none') =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="2.25"/>`
  let svg = `<defs>
    <pattern id="minor" width="${spacing}" height="${spacing}" patternUnits="userSpaceOnUse"><path d="M${spacing} 0H0V${spacing}" stroke="#bcefe9" stroke-opacity=".085" fill="none"/></pattern>
    <pattern id="major" x="${a[0]}" y="${a[1]}" width="${major}" height="${major}" patternUnits="userSpaceOnUse"><rect width="100%" height="100%" fill="url(#minor)"/><path d="M${major} 0H0V${major}" stroke="#bcefe9" stroke-opacity=".16" fill="none"/></pattern>
  </defs><rect width="100%" height="100%" fill="url(#major)"/>`
  // Reserve separate rows for labels above and below the actual points.
  function captions(items, below) {
    items.sort((p,q)=>p[0][0]-q[0][0])
    const y = below ? h-cfg.fontPx*1.7 : cfg.fontPx*2
    return items.map(([[x0,y0],name,color],i)=>{
      const x = Math.max(cfg.xPad,Math.min(w-cfg.xPad,x0))
      const minSpan = cfg.xPad*2
      const gap = items[1][0][0]-items[0][0][0]
      const shift = Math.max(0,(minSpan-gap)/2)
      const tx = i ? Math.min(w-cfg.xPad,Math.max(x+shift,cfg.xPad+minSpan))
                   : Math.max(cfg.xPad,Math.min(x-shift,w-cfg.xPad-minSpan))
      const target = y+(below ? -cfg.fontPx : cfg.fontPx)
      const bend = middle(y0,target)
      return `<path d="M${x0} ${y0} V${bend} L${tx} ${target}" stroke="${color}" stroke-opacity=".6" fill="none"/><text x="${tx}" y="${y}" fill="${color}" text-anchor="middle" dominant-baseline="middle" font-size="${cfg.fontPx}" font-weight="600">${name}</text>`
    }).join('')
  }
  svg += captions([[a,'Start',quiet],[b,'Observed',ink]],false)
  svg += captions([[c,labels.learned,orange],[d,labels[control],aqua]],true)
  svg += line(past,a,quiet,2)+line(a,d,aqua,2,'4 5')+line(a,c,orange,2.5)+line(c,b,ink,1.5,'3 3')
  svg += circle(past,3,quiet)+circle(a,5,quiet,'var(--panel)')
  svg += `<path d="M0 -8L8 0L0 8L-8 0Z" transform="translate(${d})" fill="none" stroke="${aqua}" stroke-width="2.5"/>`
  svg += circle(c,5.5,orange,'var(--panel)')+circle(b,10,'none',ink)+circle(b,1.6,ink)
  if(edited){
    const tint='var(--edit)'
    svg+=line(a,edited,tint,2,'2 4')+`<rect x="${edited[0]-7}" y="${edited[1]-7}" width="14" height="14" stroke="${tint}" stroke-width="2.25" fill="none"/>`
  }
  plot.setAttribute('viewBox',`0 0 ${w} ${h}`)
  plot.setAttribute('aria-label',`From ${row.start.join(', ')} to observed ${row.actual.join(', ')}. Forecast misses by ${px(error(row,'learned'))}. ${labels[control]} misses by ${px(error(row,control))}.`)
  plot.innerHTML=svg
  let length=cfg.rulerPx
  while (length*s > w/4) length/=cfg.majorEvery
  while (length*s < cfg.xPad) length*=2
  $('ruler').style.width=length*s+'px'
  $('ruler').textContent=Number(length.toFixed(cfg.digits))+' px'
}

function start(data) {
  let horizon, index, control, timer
  const state = ()=>horizon.rows[index]
  const names = Object.keys(labels)
  const markLabel = r => `${data.legs[r.leg]} · ${r.frame}`
  const best = (values,score)=>values.reduce((a,b)=>score(b)>score(a)?b:a)
  const gain = r => error(r,'velocity')-error(r,'learned')
  const strongest = ()=>best(names.filter(k=>k!=='learned'),k=>-horizon.maePx[k])
  const button=(text,handler)=>{
    const el=document.createElement('button')
    el.type='button'
    el.textContent=text
    el.onclick=handler
    return el
  }
  const stop=()=>{
    clearInterval(timer)
    timer=null
    $('playIcon').setAttribute('d','M6 3v18l14-9z')
    $('play').title='Play marks'
    $('play').setAttribute('aria-label','Play marks')
  }
  function show(i) {
    const {rows}=horizon
    index=(i+rows.length)%rows.length
    const row=state()
    $('leg').textContent=data.legs[row.leg]
    $('frame').textContent=`${row.origin} → ${row.frame}`
    $('number').textContent=`${index+1} / ${rows.length}`
    $('scrub').value=index
    $('scrub').setAttribute('aria-valuetext',markLabel(row))
    $('pick').value=index
    $('distance').innerHTML=`Forecast missed by <b>${px(error(row,'learned'))}</b>`
    for(const [j,el] of [...$('bars').children].entries()){
      el.setAttribute('aria-pressed',j===index)
      el.toggleAttribute('data-worse',error(rows[j],'learned')>=error(rows[j],control))
    }
    for(const name of names){
      $(name+'Score').textContent=px(error(row,name))
      $(name+'Mean').textContent=px(horizon.maePx[name])
      if(name!=='learned') $(name+'Choice').setAttribute('aria-pressed',name===control)
    }
    $('other').textContent=labels[control].toLowerCase()
    $('explanation').textContent=cfg.definitions[control]
    const driver=strongest()
    $('result').textContent=`${labels[driver]} was the closest baseline on average. The forecast did worse on ${horizon.worseThan[driver]} of ${horizon.count} targets.`
    if(experiment){
      const miss=r=>dist(r.actual,endpoint(experiment,r))
      const mean=rows.reduce((sum,r)=>sum+miss(r),0)/rows.length
      $('edited').textContent='This mark '+px(miss(row))+' · Mean '+px(mean)
      $('trial').hidden=false
      $('trialScore').textContent=px(miss(row))
      $('trialMean').textContent=px(mean)
    }else $('trial').hidden=true
    draw(row,control)
  }
  function rebuild(){
    const model=models[horizon.frames]
    if(model.selection!==data.selectionSha256)throw Error('Mismatched forecast selection')
    const {inputs,min,max,step,digits}=cfg.editor
    const gains={}
    const adjust=()=>{
      stop()
      experiment=$('weights').open?edit(model,gains):null
      show(index)
    }
    $('inputs').replaceChildren()
    for(const key of model.features){
      const field=document.createElement('label'),line=document.createElement('input'),out=document.createElement('output')
      field.textContent=inputs[key]
      Object.assign(line,{type:'range',min,max,step,value:1,name:key})
      const read=()=>{
        gains[key]=line.valueAsNumber
        out.textContent=gains[key].toFixed(digits)+'×'
      }
      line.oninput=()=>{read();adjust()}
      read()
      field.append(line,out)
      $('inputs').append(field)
    }
    $('weights').ontoggle=adjust
    $('reset').onclick=()=>{rebuild();show(index)}
    $('save').onclick=()=>{
      const contents={purpose:cfg.editor.purpose,model:experiment,scales:gains}
      const url=URL.createObjectURL(new Blob([JSON.stringify(contents,null,2)],{type:'application/json'}))
      const a=document.createElement('a')
      a.href=url;a.download='paw-'+model.frames+'-frames.json';a.click()
      setTimeout(()=>URL.revokeObjectURL(url),cfg.msPerSecond)
    }
    experiment=$('weights').open?edit(model,gains):null
  }
  function choose(h) {
    stop()
    const old=horizon && state()
    horizon=h
    rebuild()
    control=strongest()
    const {rows}=h
    for(const [i,b] of [...$('times').children].entries()) b.setAttribute('aria-pressed',data.horizons[i]===h)
    const max=Math.max(...rows.map(r=>error(r,'learned')))
    $('bars').replaceChildren()
    $('pick').replaceChildren()
    for(const [i,row] of rows.entries()){
      const el=button('',()=>{stop();show(i)})
      const diff=error(row,'learned')
      el.title=markLabel(row)+' · '+px(diff)
      el.setAttribute('aria-label',el.title)
      el.style.height=cfg.seriesHeight+'px'
      const bar=document.createElement('i')
      bar.style.height=Math.max(cfg.minHeight,cfg.seriesHeight*diff/max)+'px'
      el.append(bar)
      $('bars').append(el)
      $('pick').add(new Option(markLabel(row),i))
    }
    $('first').textContent='Frame '+rows[0].frame
    $('last').textContent=rows.at(-1).frame
    $('scrub').max=rows.length-1
    const similar=old && rows.filter(r=>r.leg===old.leg)
    const target=similar?.length?best(similar,r=>-Math.abs(r.frame-old.frame)):best(rows,gain)
    show(rows.indexOf(target))
  }
  for(const name of names){
    const tr=$('scores').insertRow(), th=document.createElement('th')
    th.scope='row'
    if(name==='learned'){
      th.innerHTML='<span class="forecast">Forecast</span>'
    }else{
      const el=button(labels[name],()=>{stop();control=name;show(index)})
      el.id=name+'Choice'
      th.append(el)
    }
    tr.append(th)
    tr.insertCell().id=name+'Score'
    tr.insertCell().id=name+'Mean'
  }
  const trial=$('scores').insertRow()
  trial.id='trial'
  trial.innerHTML='<th scope="row">□ &nbsp; Edited</th><td id="trialScore"></td><td id="trialMean"></td>'
  for(const h of data.horizons) {
    const ms=Math.round(h.frames*cfg.msPerSecond/data.fps)
    $('times').append(button(ms+' ms',()=>choose(h)))
  }
  $('gain').onclick=()=>{stop();control='velocity';show(horizon.rows.indexOf(best(horizon.rows,gain)))}
  $('worst').onclick=()=>{stop();show(horizon.rows.findIndex(r=>r.frame===horizon.worst.frame && r.leg===horizon.worst.leg))}
  $('next').onclick=()=>{stop();show(index+1)}
  $('back').onclick=()=>{stop();show(index-1)}
  $('scrub').oninput=event=>{stop();show(Number(event.target.value))}
  $('pick').onchange=event=>{stop();show(Number(event.target.value))}
  $('play').onclick=()=>{
    if(timer) return stop()
    $('playIcon').setAttribute('d','M5 4h5v16H5zM14 4h5v16h-5z')
    $('play').title='Pause marks'
    $('play').setAttribute('aria-label','Pause marks')
    timer=setInterval(()=>show(index+1),cfg.intervalMs)
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
  document.addEventListener('keydown',e=>{
    if(e.altKey || e.ctrlKey || e.metaKey || e.target.closest('button,select,input,summary,a'))return
    const el={ArrowLeft:'back',ArrowRight:'next',' ':'play'}[e.key]
    if(el){e.preventDefault();$(el).click()}
  })
  $('source').href=data.source.url
  $('source').textContent=data.source.name+' by '+data.source.credit
  $('credit').append(` · ${data.fps} fps · Hand-marked video coordinates`)
  $('method').textContent=`We fit a separate rule for each time interval with ${data.selection.observations} earlier toe marks. The rule uses the latest movement and whether the paw is in front or behind. One version also uses elapsed time since the first visible mark. We checked it against the eligible targets among ${data.laterMarks} later marks.`
  $('loading').hidden=true
  $('study').hidden=false
  choose(data.horizons.at(-1))
  new ResizeObserver(()=>draw(state(),control)).observe(plot)
}
try {
  const data=window.fieldworkBundle ? window.fieldworkBundle().forecast :
    await fetch('./studies/forecast.json').then(r=>{if(!r.ok)throw Error(r.status);return r.json()})
  start(data)
}catch(error){
  $('study').hidden=true
  $('loading').hidden=false
  $('loading').textContent='The measurements did not load. Open this page with the Fieldwork server or use the offline edition.'
  console.error(error)
}
