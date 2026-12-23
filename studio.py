"""Presets shared by the local app and the command line."""
from pathlib import Path
import json
import os
import shutil
import subprocess
import re

ROOT = Path(__file__).resolve().parent
WORK = ROOT / ".work"
EXPORTS = ROOT / "exports"
FRAME = ROOT / 'assets/frame.stl'
SAMPLE = Path.home() / 'Documents/projects/FrameCity2/Models/barcelona/sagrada-familia'
BLENDER = os.environ.get('BLENDER_PATH') or shutil.which('blender') or '/Applications/Blender.app/Contents/MacOS/Blender'
RATIOS = ['4:5','3:2','4:3','1:1','16:9']
STYLES = ['Sunlight', 'Daylight', 'Daylight left', 'Studio', 'Tabletop']
ROLES = {'landmark':'Landmark','buildings':'Buildings','terrain':'Terrain','roads':'Roads',
         'trees':'Trees','grass':'Grass','water':'Water','model':'Model'}
NAMES = {'main-building':'landmark','small-building':'buildings','building':'buildings',
         'tree':'trees','road':'roads',**{r:r for r in ROLES}}
PALETTES = {
    'Harbour': 'fff7e9 fff7e9 c7a77c fdf4dd 378451 27984a 29bedb fff7e9',
    'Terracotta': 'de7046 f5eee2 d9caba 86878a 54775c a4b68c 73aabd efe5d6',
    'Porcelain': 'f8f6ef f8f6ef f8f6ef f8f6ef f8f6ef f8f6ef f8f6ef f8f6ef',
    'Coastal': '2c7387 f4f0dd c6c3b1 878d90 538878 9eb393 619bb3 558fa2',
    'Graphite': 'd2a466 50575d 3a4147 858887 363c3e 697376 6392a3 44494f'
}
PALETTES = {k:dict(zip(ROLES,['#'+c for c in v.split()])) for k,v in PALETTES.items()}
BACKGROUNDS = {'Chalk':'#edeee9','Sand':'#d4cfc7','Stone':'#b2b7bb','White':'#ffffff','Slate':'#353c45','Charcoal':'#212023'}
SHOTS = [
    dict(id='hero', label='Hero',angle=21,elevation=34),
    dict(id='detail',label='Close-up',angle=-27,elevation=23,detail=True),
    dict(id='plan',label='Top view',angle=0,elevation=90),
    dict(id='reverse',label='Rear',angle=155,elevation=29),
    dict(id='profile',label='Profile',angle=90,elevation=12),
    dict(id='aerial',label='Aerial',angle=-61,elevation=55,detail=True,zoom=1.62),
]
# Extra finishes reuse each camera. Color images keep the plain view name.
FINISHES = {'color':'Color','clay':'Clay','wireframe':'Wireframe'}
VIEW_LIMITS = {'clay':2, 'wireframe':2}
DEFAULTS = dict(colors=PALETTES['Harbour'],background=BACKGROUNDS['Chalk'],width=2400,ratio='4:5',
                frame=True,style='Sunlight',exposure=0,backing='#222225',
                rotation=0, shots=[s['id'] for s in SHOTS], finishes=['color'])

def outputs(opts):
    # Keep the same order as the camera strip, regardless of checkbox order.
    selected = [s for s in SHOTS if s['id'] in opts['shots']]
    return [dict(s, finish=f, name=s['id'] if f=='color' else s['id']+'-'+f)
            for f in FINISHES if f in opts['finishes'] for s in selected[:VIEW_LIMITS.get(f)]]

def landmark_folder(name):
    return re.sub(r'[ _]+','-',name.lower())=='main-building'

def part_name(path):
    if landmark_folder(path.parent.name):
        return 'main-building/'+path.name
    return path.name

COLOR_SUFFIX = re.compile(r'(?:^|[-_ #])#?([0-9a-fA-F]{6})$')

def part_color(path):
    match = COLOR_SUFFIX.search(path.stem)
    if match:
        return '#'+match[1].upper()

def part_stem(path):
    return COLOR_SUFFIX.sub('',path.stem) or path.stem

def role(name):
    path = Path(name)
    if landmark_folder(path.parent.name):
        return 'landmark'
    key = re.sub(r'[ _]+','-',part_stem(path).lower())
    return NAMES.get(key, 'model')

def title(name):
    return re.sub(r'[-_+]+', ' ',name).strip().title().replace('Sagrada Familia','Sagrada Família')

def slug(name):
    import unicodedata
    ascii_name = unicodedata.normalize('NFKD',name).encode('ascii','ignore').decode().lower()
    return re.sub('[^a-z0-9]+','-',ascii_name).strip('-')[:70] or 'city'

def city_file(path):
    return (path.suffix.lower()=='.stl' and not path.name.startswith('.')
            and part_stem(path).lower() not in {'boolean_cube','frame'})

def get_files(folder):
    entries = list(folder.iterdir())
    files = [f for f in entries if f.is_file() and city_file(f)]
    parts = [f for d in entries if landmark_folder(d.name) and d.is_dir() and not d.is_symlink()
             for f in d.iterdir() if f.is_file() and city_file(f)]
    if parts:
        files = parts+[f for f in files if role(f)!='landmark']
    return sorted(files,key=lambda f:(list(ROLES).index(role(f)),f.name))

def layers(files, opts, primary=True):
    overrides = opts.get('partColors',{}) if primary else {}
    result = []
    for f in files:
        if city_file(f):
            name,kind = part_name(f),role(f)
            color = overrides.get(name) or part_color(f) or opts['colors'][kind]
            result.append(dict(name=name,path=str(f.resolve()),role=kind,color=color))
    return result

def make_job(files, opts, out, preview=False, neighbors=()):
    files = [f for f in files if city_file(f)]
    if not files:
        raise ValueError('Choose a city STL. The frame and boolean cutter are excluded.')
    table = opts['style']=='Tabletop'
    if len(neighbors)>2 or (neighbors and not table):
        raise ValueError('Choose up to two neighboring tiles in Tabletop mode.')
    shots = outputs(opts)
    cameras = {s['id'] for s in shots}
    extra = []
    if neighbors and {'hero','plan'}.intersection(cameras):
        for tile in neighbors[:2 if 'hero' in cameras else 1]:
            parts = layers(tile,opts,primary=False)
            if not parts:
                raise ValueError('The neighboring tile has no city geometry.')
            extra.append(parts)
    width = 960 if preview else opts['width']
    a,b = map(int,opts['ratio'].split(':'))
    exposure = opts.get('exposure',0)
    if type(exposure) not in (int,float) or not -1 <= exposure <= 1:
        raise ValueError('Choose an exposure between -1 and +1 EV.')
    return dict(exposure=exposure,frame=str(FRAME) if opts['frame'] else None,style=opts['style'],backing=opts['backing'],
                files=layers(files,opts), neighbors=extra,
                size=[width,round(width*b/a)],out=str(out.resolve()),background=opts['background'],
                samples=(10 if preview else 40) if table else (8 if preview else 32),rotation=opts['rotation'],
                shots=shots,
                gpu=os.getenv('CITY_CPU')!='1')

def render(job, progress=lambda msg:None, cancelled=lambda:False):
    out = Path(job['out'])
    out.mkdir(parents=True,exist_ok=True)
    spec = out / 'job.json'
    spec.write_text(json.dumps(job))
    cmd = [BLENDER,'-b','--factory-startup','--disable-autoexec','--python-exit-code','1',
           '-P',str(ROOT/'render.py'),'--',str(spec)]
    with (out/'render.log').open('w') as log, subprocess.Popen(
        cmd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,errors='replace') as proc:
        for line in proc.stdout:
            log.write(line)
            if cancelled():
                proc.terminate()
                break
            if line.startswith('CITY '):
                progress(json.loads(line[5:]))
        if proc.wait() and not cancelled():
            raise RuntimeError('Blender could not render this model. Check the STL files and render.log in '+ str(out))

def package(job, name, destination):
    """Put only numbered, marketplace-ready images in the ZIP."""
    import zipfile
    destination.mkdir(parents=True,exist_ok=True)
    prefix = slug(name)
    archive = destination / (prefix+'.zip')
    with zipfile.ZipFile(archive, 'w') as z:
        for i,shot in enumerate(job['shots'],1):
            filename = f"{prefix}-{i:02}-{shot['name']}.png"
            shutil.copyfile(Path(job['out'])/(shot['name']+'.png'),destination/filename)
            z.write(destination/filename,filename)
    return archive
