'use strict'
const $ = s=>document.querySelector(s)
const icons = {
 document:'M5 3h9l5 5v13H5z M14 3v5h5 M9 12h6 M9 16h6',
 history:'M3 4v5h5 M3.7 8.5a9 9 0 1 1-.1 7 M12 7v5l3 2',
 upload:'M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4 M12 15V3 M7 8l5-5 5 5',
 download:'M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4 M12 3v12 M7 10l5 5 5-5',
 layers:'M12 3 2 8l10 5 10-5z M2 12l10 5 10-5 M2 16l10 5 10-5',
 pen:'m4 16 12-12q1-1 2 0l2 2q1 1 0 2L8 20l-5 1z M14 6l4 4',
 camera:'M3 7h4l2-3h6l2 3h4q1 0 1 1v11q0 1-1 1H3q-1 0-1-1V8q0-1 1-1 M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 minus:'M5 12h14',plus:'M5 12h14 M12 5v14',expand:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
 sliders:'M3 6h9m5 0h4 M3 12h3m5 0h10 M3 18h9m5 0h4 M17 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M11 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M17 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 reset:'M3 4v6h6 M3.5 9A9 9 0 1 1 4 16',x:'m6 6 12 12M6 18 18 6',check:'M4 12l5 5L20 6',
 images:'M7 3h13q1 0 1 1v13q0 1-1 1H7q-1 0-1-1V4q0-1 1-1 M6 15l5-5 3 3 2-2 5 5 M3 7v13q0 1 1 1h13 M16 7h.01',
 folder:'M2 7V5q0-1 1-1h6l2 3h10q1 0 1 1v11q0 1-1 1H3q-1 0-1-1z'
}
const icon = name=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>'
document.querySelectorAll('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i))
const esc = s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const modal=$('#modal'), content=$('#content'), stage=$('.stage'), img=$('#mainImage')
let cfg,model,opts,active=0,zoom=1,x=0,y=0,drag,images={},previewId,version=0,toastTimer,finalJob,busy=false,look='color'
const show=(el,visible)=>el.hidden=!visible
const url=(job,view)=>'/api/image/'+job.id+'/'+view
// Color images keep the plain camera name. Clay and wireframe add a suffix.
const shotName=(id,finish=look)=>finish==='color'?id:id+'-'+finish
function shotLabel(name){
  const [id,finish='color']=name.split('-')
  return cfg.shots.find(s=>s.id===id).label+(finish==='color'?'':' · '+cfg.finishes[finish])
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function toast(msg){
  $('#toast').textContent=msg;show($('#toast'),true)
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>show($('#toast'),false),6500)
}
async function api(path,data){
  const r = await fetch('/api/'+path,data?{method:'POST',headers:{'X-Cityform':'local'},body:data instanceof Blob?data:JSON.stringify(data)}:{})
  if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'Could not load the local render.')
  return r.json()
}
function dialog(title,html){
  $('.dialogtop h2').textContent=title
  content.innerHTML=html
  if(!modal.open)modal.showModal()
}
$('#dismiss').onclick=()=>modal.close()
modal.onclick=e=>{if(e.target===modal&&e.offsetX<0)modal.close()}
const ratioKey='cityform.aspectRatio'
let previousFinish,preferredRatio,previewTimer
function finish(options){
  const {colors,backing,ratio}=options
  return {colors,backing,ratio}
}
function tabletopOptions(options){
  return {...options,style:'Tabletop',colors:{...cfg.palettes.Porcelain},backing:cfg.palettes.Porcelain.model,ratio:preferredRatio||'1:1',neighbors:[]}
}
function loadModel(m,options=cfg.defaults,fromHistory=false){
  stopPreview()
  previousFinish=null
  model=m;opts={exposure:0,style:'Studio',frame:false,backing:'#222225',finishes:['color'],...structuredClone(options)};images={};active=0;look=opts.finishes[0]
  if(preferredRatio&&!fromHistory)opts.ratio=preferredRatio
  if(!fromHistory)delete opts.partColors
  show($('main'),!!m);show($('#empty'),!m)
  if(!m)return
  cfg.tiles[m.id]??=m.name
  $('h1').textContent=m.name
  $('#files span').textContent=m.files.length+' STL file'+(m.files.length===1?'':'s')
  settings()
  listingSummary()
  buildStrip()
  useView(0)
  if(!fromHistory)schedulePreview(0)
}
function fileColor(file){
  return opts.partColors?.[file.name]||file.color||opts.colors[file.role]
}
function partControls(){
  const parts=model.files.filter(f=>f.color||f.name.startsWith('main-building/'))
  show($('#landmarkParts'),parts.length)
  if(!parts.length)return
  const colors=[...new Set(parts.map(fileColor))]
  $('#partSwatches').innerHTML=colors.slice(0,4).map(c=>'<b style="background:'+c+'"></b>').join('')
  const group=parts.every(f=>f.role==='landmark')?'landmark':'model'
  $('#partCount').textContent=parts.length+' '+group+' part'+(parts.length===1?'':'s')
  $('#partList').innerHTML=parts.map(f=>{
    const color=fileColor(f),label=esc(f.name.split('/').pop())
    return '<label title="'+label+'"><span class="swatch" style="background:'+color+'">'+
      '<input type="color" data-part="'+esc(f.name)+'" value="'+color+'"></span>'+
      '<span>'+label+'</span><small>'+color.toUpperCase()+'</small></label>'
  }).join('')
  $('#resetParts').disabled=!Object.keys(opts.partColors||{}).length
}
function settings(){
  $('#frame').checked=opts.frame
  $('#style').value=opts.style
  const table=opts.style==='Tabletop'
  show($('#backdrop'),!table);show($('#tabletop'),table)
  if(table){
    const [rear='',front='']=opts.neighbors||[]
    const tiles=Object.entries(cfg.tiles)
    const choices=avoid=>'<option value="">None</option>'+tiles
      .filter(([id])=>id!==model.id&&id!==avoid)
      .map(([id,name])=>{
        const suffix=tiles.some(([k,v])=>k!==id&&v===name)?' · '+id.slice(0,5):''
        return '<option value="'+esc(id)+'">'+esc(name+suffix)+'</option>'
      }).join('')
    $('#rearTile').innerHTML=choices()
    $('#rearTile').value=rear
    $('#frontTile').innerHTML=choices(rear)
    $('#frontTile').value=front
    $('#frontTile').disabled=!rear
  }
  $('#exposure').value=opts.exposure;showExposure()
  show($('#mat'),opts.frame)
  $('#backing').value=opts.backing
  $('#mat .swatch').style.background=opts.backing
  $('main').classList.toggle('portrait',opts.ratio==='4:5')
  $('main').classList.toggle('square',opts.ratio==='1:1')
  const palette=Object.keys(cfg.palettes).find(k=>Object.keys(opts.colors).every(r=>cfg.palettes[k][r]===opts.colors[r]))
  $('#palette').value=palette||'Custom'
  $('#paletteColors').innerHTML=['landmark','terrain','trees','water'].map(r=>'<b style="background:'+opts.colors[r]+'"></b>').join('')
  partControls()
  const roles=[...new Set(model.files.filter(f=>!f.color).map(f=>f.role))]
  $('#layers').innerHTML=roles.map(r=>'<label title="Change '+cfg.roles[r].toLowerCase()+' color"><span class="swatch" style="background:'+opts.colors[r]+'"><input type="color" data-role="'+r+'" value="'+opts.colors[r]+'"></span>'+cfg.roles[r]+'</label>').join('')
  finishes()
  background()
  $('#rotate').value=opts.rotation;rotation()
  $('#width').value=opts.width;$('#ratio').value=opts.ratio
  stage.classList.toggle('wide',opts.ratio==='3:2')
  summary()
}
function background(){
  const name=Object.keys(cfg.backgrounds).find(k=>cfg.backgrounds[k]===opts.background)
  $('#bgName').textContent=name||opts.background.toUpperCase()
  $('#custom').value=opts.background
  $('#colors label').classList.toggle('active',!name)
  document.querySelectorAll('#colors button').forEach(b=>{
    b.classList.toggle('active',b.title===name);b.setAttribute('aria-pressed',b.title===name)
  })
}
function showExposure(){
  const v=Number($('#exposure').value)
  $('#ev').textContent=(v>0?'+':'')+v.toFixed(1)+' EV'
  $('#exposure').style.setProperty('--val',((v+1)*50)+'%')
}
function rotation(){
  $('#degrees').textContent=$('#rotate').value+'°'
  $('#rotate').style.setProperty('--val',(Number($('#rotate').value)+180)/3.6+'%')
}
function selectedViews(finish){
  return cfg.shots.filter(s=>opts.shots.includes(s.id)).slice(0,cfg.viewLimits[finish])
}
function visibleViews(){
  const selected=selectedViews(look)
  return look==='color'?cfg.shots:selected.length?selected:cfg.shots.slice(0,cfg.viewLimits[look])
}
function outputCount(){
  return opts.finishes.reduce((n,f)=>n+selectedViews(f).length,0)
}
function changeLook(view){
  if(view===look)return
  stopPreview()
  look=view
  useView(active)
  schedulePreview()
}
function finishes(){
  $('#finishes').innerHTML=Object.entries(cfg.finishes).map(([id,label])=>{
    const on=opts.finishes.includes(id)
    return '<div class="'+(look===id?'active':'')+'"><button class="look" data-look="'+id+'" aria-pressed="'+(look===id)+'">'+label+'</button><button class="tick" data-finish="'+id+'" role="checkbox" aria-checked="'+on+'" aria-label="Include '+label.toLowerCase()+' renders">'+(on?icon('check'):'')+'</button></div>'
  }).join('')
}
$('#finishes').onclick=e=>{
  const button=e.target.closest('button')
  if(!button)return
  const {look:view,finish}=button.dataset
  const include=(id,on)=>opts.finishes=Object.keys(cfg.finishes).filter(f=>f===id?on:opts.finishes.includes(f))
  if(view){
    include(view,true)
    changeLook(view)
  }else include(finish,!opts.finishes.includes(finish))
  finishes();summary()
  $('#finishes [data-'+(view?'look="'+view:'finish="'+finish)+'"]').focus()
}
// The latest finished set that matches the model, name and every current setting.
function finishedSet(){
  const list=v=>JSON.stringify([...(v||[])].sort())
  const same=o=>['background','width','ratio','frame','style','exposure','backing','rotation'].every(k=>o[k]===opts[k])&&
    Object.keys(opts.colors).every(r=>o.colors[r]===opts.colors[r])&&
    list(Object.entries(o.partColors||{}))===list(Object.entries(opts.partColors||{}))&&
    list(o.shots)===list(opts.shots)&&list(o.finishes||['color'])===list(opts.finishes)&&
    JSON.stringify(o.neighbors||[])===JSON.stringify(opts.neighbors||[])
  return cfg.history.find(j=>j.model===model.id&&j.name===model.name&&j.finished.length===outputCount()&&
    same({exposure:0,style:'Studio',frame:false,backing:'#222225',...j.options}))
}
function downloads(){
  const set=!busy&&finishedSet(),link=$('#downloadAll')
  link.classList.toggle('off',!set)
  if(set)link.href='/api/zip/'+set.id
  else link.removeAttribute('href')
  link.setAttribute('aria-disabled',!set)
  link.querySelector('span').textContent=set?'Download all '+set.finished.length+' (ZIP)':'Download ZIP'
  link.title=set?'':'Render these settings first'
  const name=shotName(cfg.shots[active].id)
  $('#saveImage').disabled=!images[name]
  $('#saveImage').title=set&&set.finished.includes(name)?'Download the full-size PNG'
    :'Download the PNG on screen. Previews are smaller than the final render.'
}
$('#saveImage').onclick=()=>{
  const name=shotName(cfg.shots[active].id),set=!busy&&finishedSet()
  const full=set&&set.finished.includes(name),link=document.createElement('a')
  link.href=full?url(set,name):images[name]
  const width=full?set.options.width:img.naturalWidth
  link.download=(cleanListingTitle(model.name).trim().toLowerCase().replaceAll(' ','-')||'city')+'-'+name+'-'+width+'px.png'
  link.click()
  if(width<opts.width)toast('Downloaded the '+width+' px preview. Click Render for the '+opts.width+' px version.')
}
function summary(){
  const n=outputCount()
  const [w,h]=opts.ratio.split(':').map(Number)
  $('#summary').textContent=opts.width+' × '+Math.round(opts.width*h/w)+' px  ·  PNG  ·  ZIP download'
  const extra=selectedViews('clay').map(s=>s.label).join(' and ')
  $('#finishHint').textContent=extra?'Clay and Wireframe use '+extra+'.':'Select camera views in Color.'
  $('#count').textContent=selectedViews(look).length+' selected'
  $('#all').textContent=look!=='color'?'Choose views':opts.shots.length===cfg.shots.length?'Deselect all':'Select all'
  $('#render').disabled=!n||!cfg.blender
  $('#render').innerHTML=busy?icon('x')+'Cancel render':icon('images')+'Render '+n+' final image'+(n===1?'':'s')
  $('#render').classList.toggle('cancel',busy)
  downloads()
}
function buildStrip(){
  $('#strip').innerHTML=cfg.shots.map((s,i)=>'<div class="tile"><button class="thumb" data-view="'+i+'"><div>'+icon('camera')+'<img hidden alt=""></div>'+s.label+'</button><button class="tick" aria-label="Include '+s.label+'" role="checkbox"></button></div>').join('')
  document.querySelectorAll('.tile').forEach((el,i)=>{
    el.querySelector('.thumb').onclick=()=>useView(i)
    el.querySelector('.tick').onclick=()=>{
      let id=cfg.shots[i].id
      opts.shots=opts.shots.includes(id)?opts.shots.filter(s=>s!==id):[...opts.shots,id]
      ticks()
    }
  })
  ticks()
}
function ticks(){
  document.querySelectorAll('#strip .tick').forEach((el,i)=>{
    let on=opts.shots.includes(cfg.shots[i].id)
    el.setAttribute('aria-checked',on);el.innerHTML=on?icon('check'):''
    el.disabled=busy
  })
  summary()
}
function display(){
  cfg.shots.forEach((s,i)=>{
    const thumb=$('[data-view="'+i+'"] img')
    const src=images[shotName(s.id)]
    if(src&&thumb.getAttribute('src')!==src)thumb.src=src
    show(thumb,src)
  })
  const src=images[shotName(cfg.shots[active].id)]
  if(src&&img.getAttribute('src')!==src)img.src=src
  show(img,src)
  const name=shotName(cfg.shots[active].id)
  const full=src&&(busy&&finalJob&&src===url({id:finalJob},name)||cfg.history.some(j=>url(j,name)===src))
  $('.caption span').textContent=shotLabel(name)+(full?' · Final':' · Preview')
  downloads()
}
function useView(i){
  const views=visibleViews()
  active=views.includes(cfg.shots[i])?i:cfg.shots.indexOf(views[0])
  document.querySelectorAll('.thumb').forEach((b,j)=>{
    show(b.parentElement,views.includes(cfg.shots[j]))
    show(b.nextElementSibling,look==='color')
    b.classList.toggle('active',active===j)
    b.setAttribute('aria-pressed',active===j)
  })
  const label=shotLabel(shotName(cfg.shots[active].id))
  img.alt=model.name+' · '+label
  setZoom(1);display()
}
function setZoom(v){
  zoom=Math.min(4,Math.max(1,v))
  if(zoom===1){x=0;y=0}
  $('#zoom').textContent=Math.round(zoom*100)+'%'
  $('#minus').disabled=zoom===1;$('#plus').disabled=zoom===4
  $('#canvas').style.cursor=zoom>1?'grab':'default'
  $('#canvas').style.touchAction=zoom>1?'none':'pan-y'
  const bound=(v,size)=>Math.sign(v)*Math.min(Math.abs(v),size*(zoom-1)*.5)
  x=bound(x,stage.clientWidth);y=bound(y,stage.clientHeight)
  img.style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')'
}
function progress(msg){
  $('#progress').innerHTML=msg?'<span class="spinner"></span>'+esc(msg):''
  show($('#progress'),!!msg)
}
function stopPreview(){
  clearTimeout(previewTimer)
  version++
  if(previewId)api('cancel',{id:previewId}).catch(()=>{})
  previewId=null
  progress('')
}
function invalidatePreviews(){
  stopPreview()
  images={}
  useView(active)
  schedulePreview()
}
function schedulePreview(delay=350){
  if(busy||!cfg.blender)return
  clearTimeout(previewTimer)
  progress('Preparing previews')
  previewTimer=setTimeout(preview,delay)
}
async function preview(){
  const shots=visibleViews().filter(s=>!images[shotName(s.id)]).map(s=>s.id)
  if(!shots.length){progress('');return}
  const current=++version
  try{
    const options={...opts,shots,finishes:[look]}
    let job=await api('render',{model:model.id,name:model.name,options,preview:true})
    if(current!==version){
      if(['queued','running'].includes(job.state))api('cancel',{id:job.id}).catch(()=>{})
      return
    }
    previewId=job.id
    while(current===version){
      for(const id of job.finished)images[id]=url(job,id)
      display()
      if(job.state==='done')break
      if(job.state==='error'||job.state==='cancelled')throw Error(job.error||'Preview cancelled.')
      progress('Previewing '+(job.finished.length+1)+' of '+shots.length)
      await wait(500)
      if(current===version)job=await api('job/'+job.id)
    }
  }catch(e){if(current===version)toast(e.message)}
  finally{
    if(current===version){previewId=null;progress('')}
  }
}
function lock(yes){
  busy=yes
  for(const s of ['fieldset','#reset','#rename','#import','#all','#history','#listing'])$(s).disabled=yes
  ticks()
}
async function render(){
  if(busy){
    if(finalJob)await api('cancel',{id:finalJob})
    return
  }
  stopPreview();lock(true);progress('Starting render')
  if(!opts.finishes.includes(look)){look=opts.finishes[0];finishes()}
  useView(opts.shots.includes(cfg.shots[active].id)?active:cfg.shots.findIndex(s=>opts.shots.includes(s.id)))
  try{
    let job=await api('render',{model:model.id,name:model.name,options:opts,preview:false})
    finalJob=job.id
    while(true){
      for(const id of job.finished)images[id]=url(job,id)
      display()
      if(job.state==='done'){
        cfg.history=[job,...cfg.history.filter(j=>j.id!==job.id)]
        results(job);break
      }
      if(job.state==='cancelled'){toast('Render cancelled.');break}
      if(job.state==='error')throw Error(job.error)
      progress((job.cancel?'Cancelling':job.state==='queued'?'In queue':'Rendering')+' · '+job.finished.length+' / '+outputCount())
      await wait(650)
      job=await api('job/'+job.id)
    }
  }catch(e){toast(e.message)}
  finally{
    lock(false);finalJob=null;progress('')
  }
}
function results(job){
  dialog('Your renders are ready','<p>'+esc(job.name)+' · '+job.options.width+' px wide · PNG</p><a class="primary" download href="/api/zip/'+job.id+'">'+icon('download')+'Download ZIP</a><button class="dark" id="listingAfterRender">'+icon('document')+'Edit CGTrader listing</button>'+job.finished.map((id,i)=>{
    const label=shotLabel(id)
    return '<a class="row" download="'+job.zip.slice(0,-4)+'-'+String(i+1).padStart(2,'0')+'-'+id+'.png" href="'+url(job,id)+'"><img alt="" src="'+url(job,id)+'"><div>'+label+'</div>'+icon('download')+'</a>'
  }).join(''))
  $('#listingAfterRender').onclick=editListing
}
function listingTags(name,roles){
  const place=name.toLowerCase().replace(/\.stl$/i,'').replace(/[_+]+/g,' ')
    .replace(/\s+(?:tabletop|sunlight|unframed|framed|v\d+)$/,'').trim()
  const known=[
    [/^(?:barcelona )?sagrada fam[ií]lia$/,['sagrada familia','barcelona','spain','gaudi','basilica']],
    [/^(?:london )?(?:the )?shard$/,['the shard','london','england','united kingdom','skyscraper']],
    [/^(?:new york )?lower manhattan$/,['lower manhattan','manhattan','new york city','usa','skyline']],
    [/^manhattan$/,['manhattan','new york city','usa','skyline']],
    [/^liverpool$/,['liverpool','england','united kingdom']]
  ]
  const tags=new Set(['3d printing','city model'])
  for(const part of place.split(/\s*[,|–—]\s*|\s+-\s+/)){
    if(!part||Object.hasOwn(cfg.roles,part)||['main building','small building','untitled'].includes(part))continue
    const match=known.find(([pattern])=>pattern.test(part))
    for(const tag of match?match[1]:[part])tags.add(tag)
  }
  if(roles.has('landmark'))tags.add('landmark')
  for(const tag of ['3d city map','3d printable','miniature city','architecture','architectural model',
    'cityscape','stl','3mf','multicolor printing','framed map','wall art','desk decor','travel souvenir'])tags.add(tag)
  return [...tags].join(', ')
}
function cleanListingTitle(text){
  const letters={'ø':'o','Ø':'O','ł':'l','Ł':'L','ß':'ss','æ':'ae','Æ':'AE','œ':'oe','Œ':'OE','đ':'d','Đ':'D','ı':'i'}
  return text.normalize('NFKD').replace(/\p{M}/gu,'')
    .replace(/[øØłŁßæÆœŒđĐı]/g,c=>letters[c])
    .replace(/['’]/g,'').replaceAll('&',' and ')
    .replace(/[^A-Za-z0-9]+/g,' ').trimStart()
}
function listingDraft({name,files}){
  const parts={landmark:'the main landmark',buildings:'surrounding buildings',terrain:'terrain',
    roads:'roads',trees:'trees',grass:'green spaces',water:'water'}
  const roles=new Set(files.map(f=>f.role))
  const features=Object.keys(parts).filter(role=>roles.has(role)).map(role=>parts[role])
  const details=features.length?'\n• Includes '+new Intl.ListFormat('en').format(features):''
  const stl=files.length===1?'City model':'Separate city parts'
  const locationLine=/^(?:Barcelona )?Sagrada Fam[ií]lia$/i.test(name)
    ? 'Bring a piece of **Barcelona, Spain**, into your space with this detailed 3D-printable miniature city map featuring the iconic **Sagrada Família** and its surrounding urban landscape.'
    : `Bring a piece of **${name}** into your space with this detailed 3D-printable miniature city map of its urban landscape.`
  return {
    title:cleanListingTitle(name+' 3D City Map with Frame 3D Printable STL and Color 3MF'),
    tags:listingTags(name,roles),
    description:`This 3D city model has been **specifically hand-modeled for 3D printing**, with careful attention to architectural details, printability, and the overall appearance of the finished miniature.

**If actual photographs of the printed model are unavailable in this listing, feel free to send me a direct message to request real print photos and confirm its printability before purchasing.**

${locationLine}

The model captures the unique character of the location through its architecture, surrounding buildings, street networks, and landscape features. It comes **with a 3D-printable frame**, making it ideal for creating a premium architectural display piece.

Whether printed in a single color for a minimalist architectural aesthetic or in multiple colors for a vibrant miniature cityscape, this model makes a beautiful addition to any home, office, or personal collection.

Model Features
• Print in one color or multiple colors
• Display with or without the frame${details}

Files Included
• ${stl} (.stl)
• Printable frame (.stl)
• Pre-colored city model (.3mf)

Printing Tips
${files.length>1?'Import the city STLs together as parts of one object to preserve their alignment. ':''}Check the scale and fine details in your slicer before printing.

Perfect For
Desk displays, travel keepsakes and gifts for architecture lovers.

Important Information
Digital download only. No physical item will be shipped. Preview images may include digital renders.`
  }
}
function listingHTML(text){
  // Only allow our own bold and line break tags, including for imported filenames.
  return esc(text).replace(/\*\*([^\n]+?)\*\*/g,'<strong>$1</strong>').replaceAll('\n','<br>')
}
const listingDrafts=new Map()
function savedListing(original){
  const key='cityform.listing.v1.'+model.id+'.'+model.name
  let draft=listingDrafts.get(key)
  if(!draft){
    try{draft=JSON.parse(localStorage.getItem(key))}catch{}
    // Upgrade only the unchanged introduction in drafts from the plain-text editor.
    const intro=original.description.split('\n\nModel Features')[0]
    const plain=intro.replaceAll('**','')
    if(!draft?.formatted&&typeof draft?.description==='string'&&draft.description.startsWith(plain+'\n\n')){
      draft.description=intro+draft.description.slice(plain.length)
    }
  }
  return [key,draft]
}
function listingSummary(){
  const original=listingDraft(model),draft=savedListing(original)[1]
  $('#listingSummary').textContent=draft?.title||original.title
}
function editListing(){
  const original=listingDraft(model),[key,draft]=savedListing(original)
  dialog('CGTrader listing',$('#listingTemplate').innerHTML)
  const title=$('#listingTitle'),description=$('#listingDescription'),status=$('#listingStatus')
  const tags=$('#listingTags')
  const tagList=()=>[...new Set(tags.value.split(/[,\n]/).map(s=>s.trim()).filter(Boolean))]
  const updateCount=()=>$('#tagCount').textContent=tagList().length
  const restore=$('#restoreListing')
  const preview=$('#listingPreview'),edit=$('#editDescription')
  function editing(active){
    show(description,active);show($('#formatHint'),active);show(preview,!active)
    edit.textContent=active?'Preview':'Edit'
    if(active)description.focus()
    else preview.innerHTML=listingHTML(description.value)
  }
  edit.onclick=()=>editing(description.hidden)
  function populate(data){
    title.value=cleanListingTitle(data?.title??original.title).trimEnd()
    description.value=data?.description??original.description
    tags.value=data?.tags??original.tags
    updateCount()
    editing(false)
    title.scrollTop=description.scrollTop=preview.scrollTop=modal.scrollTop=0
  }
  populate(draft)
  let undo
  const current=()=>({title:title.value,description:description.value,tags:tags.value,formatted:true})
  function save(){
    const data=current()
    listingDrafts.set(key,data)
    listingSummary()
    try{
      localStorage.setItem(key,JSON.stringify(data))
      status.textContent='Draft saved in this browser'
    }catch{status.textContent='Draft kept in this tab only. Save a text file before closing.'}
  }
  function changed(){
    undo=null;restore.textContent='Reset draft';updateCount();save()
  }
  description.oninput=tags.oninput=changed
  title.oninput=e=>{
    if(e.isComposing)return
    const raw=title.value,clean=cleanListingTitle(raw)
    if(raw!==clean){
      const pos=cleanListingTitle(raw.slice(0,title.selectionStart)).length
      title.value=clean
      title.setSelectionRange(pos,pos)
    }
    changed()
  }
  title.onchange=()=>{title.value=cleanListingTitle(title.value).trimEnd();save()}
  restore.onclick=()=>{
    const before=current()
    populate(undo||original)
    undo=undo?null:before
    restore.textContent=undo?'Undo reset':'Reset draft'
    save()
  }
  content.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{
    const field=$('#'+b.dataset.copy)
    try{
      if(field===description&&window.ClipboardItem&&navigator.clipboard?.write){
        await navigator.clipboard.write([new ClipboardItem({
          'text/html':new Blob([listingHTML(field.value)],{type:'text/html'}),
          'text/plain':new Blob([field.value],{type:'text/plain'})
        })])
        status.textContent='Description copied with formatting'
      }else{
        await navigator.clipboard.writeText(field===tags?tagList().join(', '):field.value)
        status.textContent=field===tags?'Tags copied':field===title?'Title copied':'Description copied as Markdown'
      }
    }catch{
      if(field===description){
        editing(false)
        const range=document.createRange()
        range.selectNodeContents(preview)
        const selection=window.getSelection()
        selection.removeAllRanges();selection.addRange(range)
      }else{field.focus();field.select()}
      status.textContent='Text selected. Press Ctrl+C or ⌘C to copy.'
    }
  })
  $('#downloadListing').onclick=()=>{
    const link=document.createElement('a')
    const tagSection=tagList().length?'\n\nTags\n'+tagList().join(', '):''
    link.href=URL.createObjectURL(new Blob([title.value+'\n\n'+description.value+tagSection+'\n'],{type:'text/plain;charset=utf-8'}))
    link.download=model.name.replace(/[\\/:*?"<>|]/g,'-')+' - CGTrader.txt'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  $('#closeListing').onclick=()=>modal.close()
}
$('#listing').onclick=editListing
$('#history').onclick=async()=>{
  try{
    const jobs=(await api('config')).history
    dialog('My renders',jobs.length?jobs.map((j,i)=>'<div class="row"><img alt="" src="'+url(j,j.finished[0])+'"><div><b>'+esc(j.name)+'</b><small>'+j.finished.length+' PNG · '+j.options.width+' px · '+(j.options.frame?'Framed':'Unframed')+' · '+(j.options.finishes||['color']).map(f=>cfg.finishes[f]).join(', ')+' · '+new Date(j.created).toLocaleDateString()+'</small></div><button data-open="'+i+'" class="secondary">Open</button><a download aria-label="Download ZIP" class="icon" href="/api/zip/'+j.id+'">'+icon('download')+'</a></div>').join(''):'<p>Finished sets will appear here. They are saved in the local exports folder.</p>')
    content.querySelectorAll('[data-open]').forEach(b=>b.onclick=async()=>{
      try{
        const j=jobs[b.dataset.open],m=await api('model/'+j.model)
        modal.close();loadModel({...m,name:j.name},j.options,true)
        for(const id of j.finished)images[id]=url(j,id)
        useView(cfg.shots.findIndex(s=>shotName(s.id)===j.finished[0]))
      }catch(e){modal.close();toast(e.message)}
    })
  }catch(e){toast(e.message)}
}
function importer(){
  dialog('Import model','<div class="zone">'+icon('folder')+'<b>Drop a folder or STL files here</b><br><small>One city per import · Up to 1 GB</small></div><div class="row importbtns"><button class="dark" id="chooseFolder">Choose folder</button><button class="secondary" id="chooseFiles">Select STL files</button></div><p>Add a hex color to any part, like terrain-6F5034.stl. Parts inside main-building replace main-building.stl. Cityform recognizes water.stl and skips boolean_cube.stl. Files stay on this device.</p>')
  $('#chooseFolder').onclick=()=>$('#folder').click()
  $('#chooseFiles').onclick=()=>$('#stls').click()
}
const isLandmarkFolder=name=>/^main[- _]+building$/i.test(name)
function partStem(name){
  const stem=name.slice(0,-4)
  return stem.replace(/[-_ #]#?[a-f0-9]{6}$/i,'')||stem
}
async function upload(files,folder,subfolders=[]){
  let parts=[]
  for(const [i,file] of files.entries()){
    if(!/^[^.].*\.stl$/i.test(file.name)||/^(boolean_cube|frame)$/i.test(partStem(file.name)))continue
    const dirs=file.webkitRelativePath?.split('/').slice(0,-1)||[]
    const root=folder||dirs[0]
    const sub=subfolders[i]||dirs[1]
    if(dirs.length>2||(sub&&!isLandmarkFolder(sub))){
      return dialog('Choose a single model folder','<p>Keep city STLs at the top level. Only main-building can contain additional STL parts.</p>')
    }
    const landmark=isLandmarkFolder(root)||isLandmarkFolder(sub)
    parts.push({file,root,landmark,name:(landmark?'main-building/':'')+file.name})
  }
  if(!parts.length)return dialog('No model found','<p>Choose a city STL or folder. The cutter and frame files are skipped automatically.</p>')
  if(parts.some(p=>p.landmark))parts=parts.filter(p=>p.landmark||!isLandmarkFolder(partStem(p.name)))
  const name=parts[0].root||partStem(parts[0].file.name)
  const meta=JSON.stringify({name,files:parts.map(p=>({name:p.name,size:p.file.size}))})+'\n'
  const body=new Blob([meta,...parts.map(p=>p.file)])
  if(body.size>1024**3)return dialog('Model too large','<p>Choose a set under 1 GB.</p>')
  dialog('Importing model','<div class="row"><span class="spinner"></span>Reading '+parts.length+' STL file(s)…</div>')
  try{
    const m=await api('import',body)
    modal.close()
    loadModel(m,opts?.style==='Tabletop'?{...opts,neighbors:[],shots:cfg.defaults.shots}:cfg.defaults)
  }
  catch(e){dialog('Import failed','<p>'+esc(e.message)+'</p>')}
}
for(const id of ['#folder','#stls'])$(id).onchange=e=>{
  const files=Array.from(e.target.files);e.target.value=''
  if(files.length)upload(files)
}
async function entries(dir,subfolder=''){
  const reader=dir.createReader(),result=[]
  while(true){
    const batch=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject))
    if(!batch.length)break
    for(const entry of batch){
      if(entry.isFile&&/\.stl$/i.test(entry.name))result.push({entry,subfolder})
      if(entry.isDirectory&&!subfolder&&isLandmarkFolder(entry.name)){
        result.push(...await entries(entry,entry.name))
      }
    }
  }
  return result
}
window.ondragover=e=>{
  e.preventDefault()
  if(!busy&&!modal.open)show($('#drop'),true)
}
window.ondragleave=e=>{if(!e.relatedTarget)show($('#drop'),false)}
window.ondrop=async e=>{
  e.preventDefault();show($('#drop'),false)
  if(busy)return
  try{
    const items=[...e.dataTransfer.items].map(i=>i.webkitGetAsEntry?.()).filter(Boolean)
    if(items.some(i=>i.isDirectory)){
      if(items.length!==1)throw Error('Drop one model folder at a time.')
      const list=await entries(items[0])
      const files=await Promise.all(list.map(({entry})=>new Promise((resolve,reject)=>entry.file(resolve,reject))))
      await upload(files,items[0].name,list.map(f=>f.subfolder))
    }else await upload([...e.dataTransfer.files])
  }catch(err){dialog('Import failed','<p>'+esc(err.message)+'</p>')}
}
$('#import').onclick=$('#start').onclick=importer
$('#rename').onclick=()=>{
  dialog('Rename model','<input type="text" maxlength="100" aria-label="Model name"><button id="save" class="primary">Save name</button>')
  const input=$('#content input');input.value=model.name;input.select()
  $('#save').onclick=()=>{
    if(!input.value.trim())return
    model.name=input.value.trim();$('h1').textContent=model.name;listingSummary();downloads();modal.close()
  }
  input.onkeydown=e=>{if(e.key==='Enter')$('#save').click()}
}
$('#files').onclick=()=>dialog('Model parts',model.files.map(f=>'<div class="row"><b class="swatch" style="background:'+fileColor(f)+'"></b><div>'+esc(f.name)+'<small>'+cfg.roles[f.role]+' · '+fileColor(f).toUpperCase()+'</small></div><small>'+(f.size/1048576).toFixed(2)+' MB</small></div>').join(''))
$('#frame').onchange=e=>{opts.frame=e.target.checked;settings();invalidatePreviews()}
$('#style').onchange=e=>{
  const style=e.target.value
  if(style==='Tabletop'){
    previousFinish=finish(opts)
    opts=tabletopOptions(opts)
  }else{
    if(opts.style==='Tabletop'){
      Object.assign(opts,previousFinish||structuredClone(finish(cfg.defaults)))
      if(preferredRatio)opts.ratio=preferredRatio
      delete opts.neighbors
    }
    opts.style=style
  }
  settings();invalidatePreviews()
}
$('#rearTile').onchange=$('#frontTile').onchange=()=>{
  const rear=$('#rearTile').value,front=$('#frontTile').value
  opts.neighbors=rear?[rear,...(front&&front!==rear?[front]:[])]:[]
  settings();invalidatePreviews()
}
$('#backing').onchange=e=>{opts.backing=e.target.value;settings();invalidatePreviews()}
$('#palette').onchange=e=>{opts.colors={...cfg.palettes[e.target.value]};settings();invalidatePreviews()}
$('#layers').onchange=e=>{opts.colors[e.target.dataset.role]=e.target.value;settings();invalidatePreviews()}
$('#partList').onchange=e=>{
  const name=e.target.dataset.part
  const part=model.files.find(f=>f.name===name)
  const overrides=opts.partColors??={}
  if(e.target.value===(part.color||opts.colors[part.role]).toLowerCase())delete overrides[name]
  else overrides[name]=e.target.value
  settings();invalidatePreviews()
}
$('#resetParts').onclick=()=>{delete opts.partColors;settings();invalidatePreviews()}
$('#colors').onclick=e=>{const b=e.target.closest('button');if(b){opts.background=cfg.backgrounds[b.title];background();invalidatePreviews()}}
$('#colors').onchange=e=>{opts.background=e.target.value;background();invalidatePreviews()}
$('#exposure').oninput=showExposure
$('#exposure').onchange=e=>{opts.exposure=Number(e.target.value);invalidatePreviews()}
$('#rotate').oninput=rotation
$('#rotate').onchange=e=>{opts.rotation=Number(e.target.value);invalidatePreviews()}
$('#width').onchange=e=>{opts.width=Number(e.target.value);summary()}
$('#ratio').onchange=e=>{
  preferredRatio=opts.ratio=e.target.value
  try{localStorage.setItem(ratioKey,preferredRatio)}catch{toast('Aspect ratio saved for this tab only.')}
  settings();invalidatePreviews()
}
$('#reset').onclick=()=>{previousFinish=null;opts=structuredClone(cfg.defaults);opts.ratio=preferredRatio||opts.ratio;look=opts.finishes[0];settings();ticks();useView(0);invalidatePreviews()}
$('#all').onclick=()=>{
  if(look!=='color'){
    changeLook('color');finishes();summary()
    return
  }
  opts.shots=opts.shots.length===cfg.shots.length?[]:[...cfg.defaults.shots]
  ticks()
}
$('#render').onclick=render
$('#minus').onclick=()=>setZoom(zoom-.25)
$('#plus').onclick=()=>setZoom(zoom+.25)
$('#zoom').onclick=()=>setZoom(1)
$('#expand').onclick=()=>{
  const full=stage.classList.toggle('full')
  $('#expand').innerHTML=icon(full?'x':'expand')
  $('#expand').title=full?'Close preview':'Expand preview'
  $('#expand').setAttribute('aria-label',$('#expand').title)
  setZoom(1)
}
$('#canvas').onpointerdown=e=>{
  if(zoom===1)return
  e.currentTarget.setPointerCapture(e.pointerId)
  drag=[e.clientX-x,e.clientY-y]
}
$('#canvas').onpointermove=e=>{if(drag){x=e.clientX-drag[0];y=e.clientY-drag[1];setZoom(zoom)}}
$('#canvas').onlostpointercapture=()=>drag=null
window.onkeydown=e=>{
  if(!model||modal.open||['SELECT','INPUT'].includes(e.target.tagName))return
  if(e.key==='Escape'&&stage.classList.contains('full'))$('#expand').click()
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    const views=visibleViews(),step=e.key==='ArrowLeft'?-1:1
    const next=(views.indexOf(cfg.shots[active])+step+views.length)%views.length
    useView(cfg.shots.indexOf(views[next]))
  }
}
async function init(){
  cfg=await api('config')
  try{
    const ratio=localStorage.getItem(ratioKey)
    if(cfg.ratios.includes(ratio))preferredRatio=ratio
  }catch{}
  if(!cfg.viewLimits)throw Error('Cityform was updated. Close its Terminal window and open the launcher again.')
  $('#style').innerHTML=cfg.styles.map(k=>'<option>'+k+'</option>').join('')
  $('#palette').innerHTML=Object.keys(cfg.palettes).map(k=>'<option>'+k+'</option>').join('')+'<option disabled>Custom</option>'
  $('#colors').innerHTML=Object.entries(cfg.backgrounds).map(([name,c])=>'<button title="'+name+'" aria-label="'+name+'" style="background:'+c+'"></button>').join('')+'<label title="Custom background">'+icon('plus')+'<input type="color" id="custom" aria-label="Custom background"></label>'
  $('#width').innerHTML=cfg.widths.map(n=>'<option value="'+n+'">'+n+' px</option>').join('')
  $('#ratio').innerHTML=cfg.ratios.map(r=>'<option>'+r+'</option>').join('')
  if(!cfg.blender){$('.local').classList.add('off');$('.local').textContent='Blender unavailable'}
  if(location.hash==='#tabletop'){
    const demo=cfg.history.find(j=>j.options.style==='Tabletop'&&j.finished.includes('hero')&&
      j.options.neighbors?.length===2&&[j.model,...j.options.neighbors].every(id=>cfg.tiles[id]))
    if(demo){
      const m=await api('model/'+demo.model)
      loadModel({...m,name:demo.name},{...demo.options,shots:cfg.defaults.shots})
      if(opts.ratio===demo.options.ratio){images.hero=url(demo,'hero');display()}
    }else loadModel(cfg.sample,tabletopOptions(cfg.defaults))
  }else loadModel(cfg.sample)
}
init().catch(e=>toast(e.message))
