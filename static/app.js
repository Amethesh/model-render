'use strict'
const $ = s=>document.querySelector(s)
const icons = {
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
let cfg,model,opts,active=0,zoom=1,x=0,y=0,drag,images={},previewId,version=0,debounce,toastTimer,finalJob,busy=false
const show=(el,visible)=>el.hidden=!visible
const url=(job,view)=>'/api/image/'+job.id+'/'+view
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
let previousFinish
function finish(options){
  const {colors,backing,ratio}=options
  return {colors,backing,ratio}
}
function tabletopOptions(options){
  return {...options,style:'Tabletop',colors:{...cfg.palettes.Porcelain},backing:cfg.palettes.Porcelain.model,ratio:'1:1',neighbors:[]}
}
function loadModel(m,options=cfg.defaults){
  previousFinish=null
  model=m;opts={exposure:0,style:'Studio',frame:false,backing:'#222225',...structuredClone(options)};images={};active=0
  show($('main'),!!m);show($('#empty'),!m)
  if(!m)return
  cfg.tiles[m.id]??=m.name
  $('h1').textContent=m.name
  $('#files span').textContent=m.files.length+' STL file'+(m.files.length===1?'':'s')
  settings()
  buildStrip()
  useView(0)
  preview(0)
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
  const roles=[...new Set(model.files.map(f=>f.role))]
  $('#layers').innerHTML=roles.map(r=>'<label title="Change '+cfg.roles[r].toLowerCase()+' color"><span class="swatch" style="background:'+opts.colors[r]+'"><input type="color" data-role="'+r+'" value="'+opts.colors[r]+'"></span>'+cfg.roles[r]+'</label>').join('')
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
function summary(){
  const n=opts.shots.length
  const [w,h]=opts.ratio.split(':').map(Number)
  $('#summary').textContent=opts.width+' × '+Math.round(opts.width*h/w)+' px  ·  PNG  ·  ZIP download'
  $('#count').textContent=n+' selected'
  $('#all').textContent=n===cfg.shots.length?'Deselect all':'Select all'
  $('#render').disabled=!n||!cfg.blender
  $('#render').innerHTML=busy?icon('x')+'Cancel render':icon('images')+'Render '+n+' image'+(n===1?'':'s')
  $('#render').classList.toggle('cancel',busy)
}
function buildStrip(){
  $('#strip').innerHTML=cfg.shots.map((s,i)=>'<div class="tile"><button class="thumb" data-view="'+i+'"><div><img hidden alt=""></div>'+s.label+'</button><button class="tick" aria-label="Include '+s.label+'" role="checkbox"></button></div>').join('')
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
  document.querySelectorAll('.tick').forEach((el,i)=>{
    let on=opts.shots.includes(cfg.shots[i].id)
    el.setAttribute('aria-checked',on);el.innerHTML=on?icon('check'):''
    el.disabled=busy
  })
  summary()
}
function display(){
  cfg.shots.forEach((s,i)=>{
    const thumb=$('[data-view="'+i+'"] img')
    if(images[s.id]&&thumb.getAttribute('src')!==images[s.id])thumb.src=images[s.id]
    show(thumb,images[s.id])
  })
  const src=images[cfg.shots[active].id]
  if(src&&img.getAttribute('src')!==src)img.src=src
  show(img,src)
}
function useView(i){
  active=(i+cfg.shots.length)%cfg.shots.length
  document.querySelectorAll('.thumb').forEach((b,j)=>{b.classList.toggle('active',active===j);b.setAttribute('aria-pressed',active===j)})
  $('.caption span').textContent=cfg.shots[active].label
  img.alt=model.name+' · '+cfg.shots[active].label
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
  clearTimeout(debounce);version++
  if(previewId)api('cancel',{id:previewId}).catch(()=>{})
  previewId=null
}
function preview(delay=350){
  stopPreview()
  if(!cfg.blender)return toast('Install Blender 4.5 or set BLENDER_PATH before rendering.')
  const current=version
  progress('Updating previews')
  debounce=setTimeout(async()=>{
    try{
      let job=await api('render',{model:model.id,name:model.name,options:{...opts,shots:cfg.defaults.shots},preview:true})
      while(current===version){
        previewId=job.id
        for(const id of job.finished)images[id]=url(job,id)
        display()
        if(job.state==='done'){
          previewId=null;progress('');break
        }
        if(job.state==='error'||job.state==='cancelled')throw Error(job.error||'Preview cancelled.')
        progress('Previewing '+(job.finished.length+1)+' of '+cfg.shots.length)
        await wait(500)
        if(current===version)job=await api('job/'+job.id)
      }
    }catch(e){if(current===version){progress('');toast(e.message)}}
  },delay)
}
function lock(yes){
  busy=yes
  for(const s of ['fieldset','#reset','#rename','#import','#all','#history'])$(s).disabled=yes
  ticks()
}
async function render(){
  if(busy){
    if(finalJob)await api('cancel',{id:finalJob})
    return
  }
  stopPreview();lock(true);progress('Starting render')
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
      progress((job.cancel?'Cancelling':job.state==='queued'?'In queue':'Rendering')+' · '+job.finished.length+' / '+opts.shots.length)
      await wait(650)
      job=await api('job/'+job.id)
    }
  }catch(e){toast(e.message)}
  finally{
    lock(false);finalJob=null;progress('')
    if(Object.keys(images).length!==cfg.shots.length)preview()
  }
}
function results(job){
  dialog('Your renders are ready','<p>'+esc(job.name)+' · '+job.options.width+' px wide · PNG</p><a class="primary" download href="/api/zip/'+job.id+'">'+icon('download')+'Download ZIP</a>'+job.finished.map((id,i)=>{
    const label=cfg.shots.find(s=>s.id===id).label
    return '<a class="row" download="'+job.zip.slice(0,-4)+'-0'+(i+1)+'-'+id+'.png" href="'+url(job,id)+'"><img alt="" src="'+url(job,id)+'"><div>'+label+'</div>'+icon('download')+'</a>'
  }).join(''))
}
$('#history').onclick=async()=>{
  try{
    const jobs=(await api('config')).history
    dialog('My renders',jobs.length?jobs.map((j,i)=>'<div class="row"><img alt="" src="'+url(j,j.finished[0])+'"><div><b>'+esc(j.name)+'</b><small>'+j.finished.length+' PNG · '+j.options.width+' px · '+(j.options.frame?'Framed':'Unframed')+' · '+new Date(j.created).toLocaleDateString()+'</small></div><button data-open="'+i+'" class="secondary">Open</button><a download aria-label="Download ZIP" class="icon" href="/api/zip/'+j.id+'">'+icon('download')+'</a></div>').join(''):'<p>Finished sets will appear here. They are saved in the local exports folder.</p>')
    content.querySelectorAll('[data-open]').forEach(b=>b.onclick=async()=>{
      try{
        const j=jobs[b.dataset.open],m=await api('model/'+j.model)
        modal.close();loadModel({...m,name:j.name},j.options)
        for(const id of j.finished)images[id]=url(j,id)
        if(j.finished.length===cfg.shots.length){stopPreview();progress('')}
        useView(cfg.shots.findIndex(s=>s.id===j.finished[0]))
      }catch(e){modal.close();toast(e.message)}
    })
  }catch(e){toast(e.message)}
}
function importer(){
  dialog('Import model','<div class="zone">'+icon('folder')+'<b>Drop a folder or STL files here</b><br><small>One city per import · Up to 1 GB</small></div><div class="row importbtns"><button class="dark" id="chooseFolder">Choose folder</button><button class="secondary" id="chooseFiles">Select STL files</button></div><p>Use aligned parts. Cityform recognizes water.stl and skips boolean_cube.stl. The optional frame is already included. Files stay on this Mac.</p>')
  $('#chooseFolder').onclick=()=>$('#folder').click()
  $('#chooseFiles').onclick=()=>$('#stls').click()
}
async function upload(files,folder){
  files=files.filter(f=>/^[^.].*\.stl$/i.test(f.name)&&!/^(boolean_cube|frame)\.stl$/i.test(f.name))
  if(!files.length)return dialog('No model found','<p>Choose a city STL or folder. The cutter and frame files are skipped automatically.</p>')
  const dirs=new Set(files.map(f=>f.webkitRelativePath?.split('/').slice(0,-1).join('/')).filter(Boolean))
  if(dirs.size>1)return dialog('Choose a single model folder','<p>There are STL files in several subfolders. Select one city model at a time.</p>')
  const name=folder||[...dirs][0]?.split('/').pop()||files[0].name.slice(0,-4)
  const meta=JSON.stringify({name,files:files.map(f=>({name:f.name,size:f.size}))})+'\n'
  const body=new Blob([meta,...files])
  if(body.size>1024**3)return dialog('Model too large','<p>Choose a set under 1 GB.</p>')
  dialog('Importing model','<div class="row"><span class="spinner"></span>Reading '+files.length+' STL file(s)…</div>')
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
async function entries(dir){
  const reader=dir.createReader(),result=[]
  while(true){
    const batch=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject))
    if(!batch.length)break
    result.push(...batch.filter(e=>e.isFile&&/\.stl$/i.test(e.name)))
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
      const files=await Promise.all(list.map(f=>new Promise((resolve,reject)=>f.file(resolve,reject))))
      await upload(files,items[0].name)
    }else await upload([...e.dataTransfer.files])
  }catch(err){dialog('Import failed','<p>'+esc(err.message)+'</p>')}
}
$('#import').onclick=$('#start').onclick=importer
$('#rename').onclick=()=>{
  dialog('Rename model','<input type="text" maxlength="100" aria-label="Model name"><button id="save" class="primary">Save name</button>')
  const input=$('#content input');input.value=model.name;input.select()
  $('#save').onclick=()=>{
    if(!input.value.trim())return
    model.name=input.value.trim();$('h1').textContent=model.name;modal.close()
  }
  input.onkeydown=e=>{if(e.key==='Enter')$('#save').click()}
}
$('#files').onclick=()=>dialog('Model parts',model.files.map(f=>'<div class="row"><b class="swatch" style="background:'+opts.colors[f.role]+'"></b><div>'+esc(f.name)+'<small>'+cfg.roles[f.role]+'</small></div><small>'+(f.size/1048576).toFixed(2)+' MB</small></div>').join(''))
$('#frame').onchange=e=>{opts.frame=e.target.checked;settings();preview(0)}
$('#style').onchange=e=>{
  const style=e.target.value
  if(style==='Tabletop'){
    previousFinish=finish(opts)
    opts=tabletopOptions(opts)
  }else{
    if(opts.style==='Tabletop'){
      Object.assign(opts,previousFinish||structuredClone(finish(cfg.defaults)))
      delete opts.neighbors
    }
    opts.style=style
  }
  settings();preview()
}
$('#rearTile').onchange=$('#frontTile').onchange=()=>{
  const rear=$('#rearTile').value,front=$('#frontTile').value
  opts.neighbors=rear?[rear,...(front&&front!==rear?[front]:[])]:[]
  settings();preview()
}
$('#backing').onchange=e=>{opts.backing=e.target.value;settings();preview()}
$('#palette').onchange=e=>{opts.colors={...cfg.palettes[e.target.value]};settings();preview()}
$('#layers').onchange=e=>{opts.colors[e.target.dataset.role]=e.target.value;settings();preview()}
$('#colors').onclick=e=>{const b=e.target.closest('button');if(b){opts.background=cfg.backgrounds[b.title];background();preview()}}
$('#colors').onchange=e=>{opts.background=e.target.value;background();preview()}
$('#exposure').oninput=showExposure
$('#exposure').onchange=e=>{opts.exposure=Number(e.target.value);preview()}
$('#rotate').oninput=rotation
$('#rotate').onchange=e=>{opts.rotation=Number(e.target.value);preview()}
$('#width').onchange=e=>{opts.width=Number(e.target.value);summary()}
$('#ratio').onchange=e=>{opts.ratio=e.target.value;settings();preview()}
$('#reset').onclick=()=>{opts=structuredClone(cfg.defaults);settings();ticks();useView(0);preview(0)}
$('#all').onclick=()=>{opts.shots=opts.shots.length===cfg.shots.length?[]:[...cfg.defaults.shots];ticks()}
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
  if(e.key==='ArrowLeft')useView(active-1)
  if(e.key==='ArrowRight')useView(active+1)
}
async function init(){
  cfg=await api('config')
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
      images.hero=url(demo,'hero');display()
    }else loadModel(cfg.sample,tabletopOptions(cfg.defaults))
  }else loadModel(cfg.sample)
}
init().catch(e=>toast(e.message))
