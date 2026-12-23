"""Render one or more STL assemblies sequentially from the terminal."""
import argparse
from pathlib import Path
import tempfile
import uuid

from studio import (DEFAULTS, FINISHES, RATIOS, STYLES, city_file, BACKGROUNDS, EXPORTS, PALETTES, WORK, get_files,
                    make_job, package, part_stem, render, slug, title)


def inputs(path):
    if path.is_file() and city_file(path):
        return part_stem(path), [path]
    if path.is_dir():
        files = get_files(path)
        if files:
            return path.name, files
    raise ValueError('Expected an STL or a model folder containing STL files')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('models', nargs='+', type=Path, help='One folder or single STL per model')
    parser.add_argument('--palette',choices=PALETTES)
    parser.add_argument('--background',choices=BACKGROUNDS, default='Chalk')
    parser.add_argument('--width',type=int,choices=[1200,2400,3840], default=2400)
    parser.add_argument('--ratio',choices=RATIOS)
    parser.add_argument('--style',choices=STYLES,default=DEFAULTS['style'])
    parser.add_argument('--exposure',type=float,default=0,help='Exposure adjustment in stops, -1 to +1')
    parser.add_argument('--frame',action=argparse.BooleanOptionalAction,default=True)
    parser.add_argument('--backing',help='Frame backing color in #RRGGBB')
    parser.add_argument('--neighbor',action='append',type=Path,default=[],
                        help='Optional Tabletop tile, first behind and then in front')
    parser.add_argument('--rotation',type=int,default=0)
    parser.add_argument('--views',nargs='+',choices=DEFAULTS['shots'],default=DEFAULTS['shots'])
    parser.add_argument('--finishes',nargs='+',choices=FINISHES,default=DEFAULTS['finishes'],
                        help='Color uses all selected views. Clay and wireframe each use the first two in camera order.')
    args = parser.parse_args()
    table = args.style=='Tabletop'
    if len(args.neighbor)>2 or (args.neighbor and not table):
        parser.error('Use up to two --neighbor paths with --style Tabletop.')
    try:
        neighbors=[inputs(path.resolve())[1] for path in args.neighbor]
    except (OSError,ValueError) as error:
        parser.error(str(error))
    palette=args.palette or ('Porcelain' if table else 'Harbour')
    backing=args.backing or (PALETTES['Porcelain']['model'] if table else DEFAULTS['backing'])
    ratio=args.ratio or ('1:1' if table else DEFAULTS['ratio'])
    opts = dict(DEFAULTS, colors=PALETTES[palette],background=BACKGROUNDS[args.background],
                exposure=args.exposure,frame=args.frame,backing=backing,style=args.style,
                width=args.width,ratio=ratio,rotation=args.rotation,shots=args.views,finishes=args.finishes)
    failures = 0
    WORK.mkdir(exist_ok=True)
    for path in args.models:
        try:
            name, files = inputs(path.resolve())
            print(title(name),flush=True)
            dest=EXPORTS/(slug(name)+'-'+uuid.uuid4().hex[:8])
            with tempfile.TemporaryDirectory(dir=WORK) as folder:
                job=make_job(files,opts,Path(folder),neighbors=neighbors)
                try:
                    render(job,lambda msg: print('  Rendering',msg['rendering'],flush=True)
                           if 'rendering' in msg else None)
                except RuntimeError:
                    log=Path(folder)/'render.log'
                    if log.exists():
                        print(log.read_text()[-1500:])
                    raise RuntimeError('Blender failed. Check the STL files.')
                print(package(job,name,dest),flush=True)
        except (OSError, RuntimeError, ValueError) as e:
            failures += 1
            print(f'{path} — {e}',flush=True)
    return int(bool(failures))


if __name__ == '__main__':
    raise SystemExit(main())
