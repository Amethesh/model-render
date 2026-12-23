"""Cityform local studio. No external services or Python packages required."""
import argparse
import datetime
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import queue
import re
import shutil
import tempfile
import threading
import uuid
import webbrowser

from studio import (ROOT, WORK, EXPORTS, SAMPLE, FRAME, RATIOS, STYLES, city_file, BLENDER, SHOTS, PALETTES, BACKGROUNDS,
                    ROLES, DEFAULTS, FINISHES, VIEW_LIMITS, outputs, slug, get_files, title, role, part_name, part_color,
                    make_job, render, package)

MODELS = WORK/'models'
JOBS = WORK/'jobs'
jobs = {}
pending = queue.Queue()
lock = threading.RLock()
ratios = RATIOS
LIVERPOOL = SAMPLE.parents[1]/'liverpool-v2'
widths = [1200, 2400, 3840]

def require(condition, reason='Invalid input'):
    if not condition:
        raise ValueError(reason)

def description(folder, name, model_id):
    return dict(id=model_id, name=name, files=[dict(name=part_name(f), size=f.stat().st_size,
                role=role(f),color=part_color(f)) for f in get_files(folder)])

def valid_part_name(name):
    # Allow exactly one known directory. All other path components are rejected.
    return (isinstance(name,str) and len(name.encode())<240 and
            re.fullmatch(r'(?:main-building/)?[^./\\:\x00-\x1f][^/\\:\x00-\x1f]*\.[sS][tT][lL]',name))

def folder_for(model_id):
    require(isinstance(model_id,str) and re.fullmatch('sample|liverpool|[a-f0-9]{32}',model_id))
    folder = {'sample':SAMPLE,'liverpool':LIVERPOOL}.get(model_id,MODELS/model_id)
    require(folder.is_dir() and get_files(folder),'Model is unavailable. Import the STL files again.')
    return folder

def import_model(stream, length):
    require(0 < length <= 1024**3,'Select up to 1 GB of STL files per model.')
    head = stream.readline(min(length,32768))
    require(head.endswith(b'\n'))
    meta = json.loads(head)
    files = meta['files']
    require(1 <= len(files) <= 100,'Choose between 1 and 100 STL files.')
    require(sum(f['size'] for f in files)==length-len(head),'Incomplete upload')
    name = title(meta['name'][:100]) or 'Untitled'
    with tempfile.TemporaryDirectory(dir=MODELS) as tmp:
        digest = hashlib.sha256()
        for file in files:
            fname = file['name']
            require(valid_part_name(fname),'Use simple STL filenames at the top level or inside main-building.')
            if not city_file(Path(fname)):
                remaining = file['size']
                require(isinstance(remaining,int) and remaining >= 0)
                while remaining:
                    chunk=stream.read(min(remaining,1024**2))
                    require(chunk,'Upload interrupted')
                    remaining-=len(chunk)
                continue
            dst = Path(tmp)/fname
            dst.parent.mkdir(exist_ok=True)
            require(not dst.exists(),'Duplicate STL names. Import one model folder at a time.')
            remaining = file['size']
            require(isinstance(remaining,int) and remaining > 15,'Empty or invalid STL file.')
            digest.update(fname.encode()+b'\0'+str(remaining).encode()+b'\0')
            with dst.open('xb') as output:
                while remaining:
                    chunk = stream.read(min(remaining,1024**2))
                    require(chunk,'Upload interrupted')
                    digest.update(chunk)
                    output.write(chunk)
                    remaining -= len(chunk)
            with dst.open('rb') as f:
                header=f.read(84)
            require(header.lstrip().lower().startswith(b'solid') or
                    (len(header)==84 and 84+int.from_bytes(header[80:84],'little')*50==file['size']),
                    f'{fname} does not look like a complete STL file.')
        require(get_files(Path(tmp)), 'Choose at least one city STL.')
        model_id = digest.hexdigest()[:32]
        folder = MODELS/model_id
        with lock:
            if not folder.exists():
                (Path(tmp)/'title.txt').write_text(name)
                os.rename(tmp,folder)
    return description(folder,name,model_id)

def normalize(opts):
    opts = dict({'exposure':0,'style':'Studio','frame':False,'backing':'#222225','finishes':['color']},**opts)
    require(type(opts['frame']) is bool and opts['style'] in STYLES)
    require(not opts['frame'] or FRAME.is_file(), 'Missing assets/frame.stl.')
    require(type(opts['exposure']) in (int,float) and -1 <= opts['exposure'] <= 1,'Exposure must be between -1 and +1 EV.')
    require(opts['width'] in widths and opts['ratio'] in ratios)
    require(isinstance(opts['rotation'],int) and -360<=opts['rotation']<=360)
    require(isinstance(opts['shots'],list) and len(opts['shots'])>0 and
            set(opts['shots'])<=set(DEFAULTS['shots']),'Choose at least one view.')
    require(isinstance(opts['finishes'],list) and len(opts['finishes'])>0 and
            set(opts['finishes'])<=set(FINISHES),'Choose at least one render type.')
    require(set(opts['colors'])==set(ROLES))
    for color in [opts['background'],opts['backing'],*opts['colors'].values()]:
        require(re.fullmatch(r'#[0-9a-fA-F]{6}', color))
    result = {k:opts[k] for k in DEFAULTS}
    overrides=opts.get('partColors',{})
    require(isinstance(overrides,dict) and len(overrides)<=100)
    for name,color in overrides.items():
        require(valid_part_name(name) and (name.startswith('main-building/') or part_color(Path(name)))
                and isinstance(color,str) and re.fullmatch(r'#[0-9a-fA-F]{6}',color))
    if overrides:
        result['partColors']=overrides
    result['finishes']=[f for f in FINISHES if f in opts['finishes']]
    if opts['style']=='Tabletop':
        neighbors=opts.get('neighbors',[])
        require(isinstance(neighbors,list) and len(neighbors)<=2)
        for mid in neighbors:
            folder_for(mid)
        result['neighbors']=neighbors
    return result

def save(item):
    path=JOBS/item['id']/'status.json'
    path.parent.mkdir(exist_ok=True,parents=True)
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(item))
    tmp.replace(path)

def complete(item,job):
    if not item['preview']:
        folder = slug(item['name'])+'-'+item['id'][:8]
        archive = package(job,item['name'],EXPORTS/folder)
        item.update(folder=folder,zip=archive.name)
    item.update(state='done',finished=[s['name'] for s in job['shots']])
    save(item)

def file_signature(files):
    # Invalidate old renders that treated color-suffixed city layers as generic meshes.
    return [(part_name(f),f.stat().st_mtime_ns,role(f),part_color(f))
            if part_color(f) and f.parent.name!='main-building'
            else (part_name(f),f.stat().st_mtime_ns) for f in files]

def submit(data):
    model_id = data['model']
    folder = folder_for(model_id)
    files = get_files(folder)
    opts = normalize(data['options'])
    preview = bool(data['preview'])
    name = data['name'].strip()[:100] or 'Untitled'
    if preview:
        opts.update(width=1200)
    signature = [model_id, file_signature(files),opts,
                 preview, name if not preview else '',(ROOT/'render.py').stat().st_mtime_ns, SHOTS]
    if any(len(opts['shots'])>VIEW_LIMITS.get(f,len(SHOTS)) for f in opts['finishes']):
        signature.append([s['name'] for s in outputs(opts)])
    neighbors = [get_files(folder_for(mid)) for mid in opts.get('neighbors',[])]
    if opts['style']=='Tabletop':
        signature.append((ROOT/'tabletop_scene.py').stat().st_mtime_ns)
        signature.append([file_signature(tile) for tile in neighbors])
    if opts['frame']:
        signature.append(FRAME.stat().st_mtime_ns)
    key = hashlib.sha256(json.dumps(signature,sort_keys=True).encode()).hexdigest()[:32]
    with lock:
        old=jobs.get(key)
        if old and old['state'] not in ('error','cancelled') and not old.get('cancel'):
            if old['state']!='done' or preview or (EXPORTS/old['folder']/old['zip']).exists():
                return old
        item = dict(id=key,model=model_id,name=name,options=opts,preview=preview,state='queued',
                    finished=[],created=datetime.datetime.now().isoformat(timespec='seconds'))
        job = make_job(files,opts,JOBS/key,preview,neighbors)
        jobs[key]=item
        pending.put((item,job))
        return item

def worker():
    while True:
        item,job = pending.get()
        def cancelled():
            return item.get('cancel',False)
        def progress(msg):
            with lock:
                if 'finished' in msg:
                    item['finished'].append(msg['finished'])
                else:
                    item.update(msg)
        try:
            if not cancelled():
                item['state']='running'
                render(job,progress,cancelled)
            if cancelled():
                item['state']='cancelled'
            else:
                complete(item,job)
        except Exception as error:
            item.update(state='error',error=str(error))
        finally:
            pending.task_done()

def init():
    for d in [JOBS,MODELS,EXPORTS]:
        d.mkdir(parents=True,exist_ok=True)
    for path in JOBS.glob('*/status.json'):
        item=json.loads(path.read_text())
        if item['preview'] or (EXPORTS/item['folder']/item['zip']).is_file():
            jobs[item['id']]=item

def tile_library():
    # Only expose model names and IDs. The renderer resolves paths on the server.
    titles = {}
    if LIVERPOOL.is_dir() and get_files(LIVERPOOL): titles['liverpool']='Liverpool'
    if SAMPLE.is_dir() and get_files(SAMPLE): titles['sample']='Sagrada Família'
    for label in sorted(MODELS.glob('*/title.txt')):
        if re.fullmatch('[a-f0-9]{32}',label.parent.name) and get_files(label.parent):
            titles[label.parent.name]=label.read_text()[:100]
    # Older imports only have names in the render history.
    for j in sorted(jobs.values(),key=lambda j:j['created']):
        if j['model'] not in titles and (MODELS/j['model']).is_dir() and get_files(MODELS/j['model']):
            titles.setdefault(j['model'],j['name'])
    return titles

def history():
    return sorted([j for j in jobs.values() if not j['preview'] and j['state']=='done'],
                  key=lambda j:j['created'],reverse=True)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def respond(self, code, body, mime, attachment=None):
        file = isinstance(body,Path)
        if file and not body.is_file():
            return self.send_error(404)
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(body.stat().st_size if file else len(body)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'")
        self.send_header('Cache-Control','private, max-age=86400' if mime=='image/png' else 'no-store')
        if attachment:
            self.send_header('Content-Disposition','attachment; filename="'+attachment+'"')
        self.end_headers()
        if file:
            with body.open('rb') as f:
                shutil.copyfileobj(f,self.wfile)
        else:
            self.wfile.write(body)

    def send_json(self, value, code=200):
        self.respond(code,json.dumps(value).encode(),'application/json')

    def do_GET(self):
        if self.headers.get('Host') not in (f'127.0.0.1:{self.server.server_port}',f'localhost:{self.server.server_port}'):
            return self.send_error(403)
        if self.path in ['/', '/style.css','/app.js','/logo.svg']:
            path = ROOT/'static'/(self.path[1:] or 'index.html')
            return self.respond(200,path,mimetypes.guess_type(path)[0])
        if self.path=='/api/config':
            sample = description(SAMPLE,'Sagrada Família','sample') if SAMPLE.is_dir() and get_files(SAMPLE) else None
            if LIVERPOOL.is_dir() and get_files(LIVERPOOL):
                sample=description(LIVERPOOL,'Liverpool','liverpool')
            with lock:
                return self.send_json(dict(sample=sample,tiles=tile_library(),styles=STYLES,palettes=PALETTES,roles=ROLES,shots=SHOTS,finishes=FINISHES,
                    viewLimits=VIEW_LIMITS,backgrounds=BACKGROUNDS,defaults=DEFAULTS,ratios=ratios,widths=widths,
                    blender=bool(shutil.which(BLENDER)),history=history()))
        match=re.fullmatch(r'/api/(job|model|image|zip)/([0-9a-f]{32}|sample|liverpool)(?:/([a-z-]+))?',self.path)
        if match:
            action,key,view=match.groups()
            if action=='model':
                try:
                    return self.send_json(description(folder_for(key),'',key))
                except ValueError as e:
                    return self.send_json(dict(error=str(e)),404)
            with lock:
                item=jobs.get(key)
                if item and action=='job':
                    return self.send_json(item)
            if item and action=='image' and view in item['finished']:
                return self.respond(200,JOBS/key/(view+'.png'),'image/png')
            if item and action=='zip' and 'zip' in item:
                return self.respond(200,EXPORTS/item['folder']/item['zip'],'application/zip',item['zip'])
        self.send_error(404)

    def do_POST(self):
        if self.headers.get('X-Cityform')!='local' or self.headers.get('Host') not in (
                f'127.0.0.1:{self.server.server_port}',f'localhost:{self.server.server_port}'):
            return self.send_error(403)
        try:
            n=int(self.headers['Content-Length'])
            if self.path=='/api/import':
                return self.send_json(import_model(self.rfile,n))
            require(0<n<65536)
            data=json.loads(self.rfile.read(n))
            if self.path=='/api/render':
                return self.send_json(submit(data))
            if self.path=='/api/cancel':
                with lock:
                    item=jobs[data['id']]
                    if item['state'] in ('queued','running'):
                        item['cancel']=True
                return self.send_json(dict(ok=True))
            self.send_error(404)
        except (KeyError,TypeError,ValueError,OSError) as e:
            self.send_json(dict(error=str(e)),400)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8742)
    parser.add_argument('--open',action='store_true')
    args=parser.parse_args()
    init()
    url=f'http://127.0.0.1:{args.port}/'
    try:
        server=ThreadingHTTPServer(('127.0.0.1',args.port),Handler)
    except OSError:
        if args.open:
            import urllib.request
            with urllib.request.urlopen(url+'api/config',timeout=2) as r:
                if 'palettes' in json.load(r):
                    webbrowser.open(url)
                    raise SystemExit
        raise
    threading.Thread(target=worker,daemon=True).start()
    print('Cityform is running at '+url+'   (Control-C stops the studio)',flush=True)
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
