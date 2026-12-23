from io import BytesIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import server
import studio
import batch


class CityTests(unittest.TestCase):
    def test_names(self):
        for filename,key in [('main-building.stl','landmark'),('SMALL_building.STL','buildings'),
                             ('Grass.stl','grass'),('water.STL','water'),('my-city.stl','model')]:
            self.assertEqual(studio.role(filename),key)
        self.assertEqual(studio.slug('Sagrada Família'),'sagrada-familia')

    def test_camera_selection(self):
        opts=dict(studio.DEFAULTS,shots=['aerial','hero'],ratio='16:9')
        job=studio.make_job([Path('test.stl')],opts,Path('.'))
        self.assertEqual(job['size'],[2400,1350])
        self.assertEqual([s['id'] for s in job['shots']],['hero','aerial'])
        with self.assertRaises(ValueError):
            server.normalize(dict(opts,shots=['../../etc']))
        with self.assertRaises(ValueError):
            server.normalize(dict(opts,ratio='7:0'))

    def test_finishes(self):
        opts=server.normalize(dict(studio.DEFAULTS,shots=['plan','hero'],finishes=['wireframe','color','clay']))
        self.assertEqual(opts['finishes'],['color','clay','wireframe'])
        job=studio.make_job([Path('test.stl')],opts,Path('.'))
        self.assertEqual([s['name'] for s in job['shots']],['hero','plan','hero-clay','plan-clay',
                                                          'hero-wireframe','plan-wireframe'])
        legacy=dict(studio.DEFAULTS)
        legacy.pop('finishes')
        self.assertEqual(server.normalize(legacy)['finishes'],['color'])
        for value in [[],['glass'],'clay',None]:
            with self.assertRaises((TypeError,ValueError)):
                server.normalize(dict(opts,finishes=value))
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            job=studio.make_job([Path('test.stl')],dict(opts,shots=['hero'],finishes=['clay']),folder)
            (folder/'hero-clay.png').write_bytes(b'clay')
            with zipfile.ZipFile(studio.package(job,'City',folder/'output')) as f:
                self.assertEqual(f.namelist(),['city-01-hero-clay.png'])

    def test_import(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server,'MODELS',Path(tmp)):
            def upload(names):
                stl=b'solid test\nendsolid test\n'
                header=dict(name='test-city',files=[dict(name=f,size=len(stl)) for f in names])
                payload=json.dumps(header).encode()+b'\n'+stl*len(names)
                return server.import_model(BytesIO(payload),len(payload))
            m=upload(['roads.stl','main-building.stl'])
            self.assertEqual(m['name'],'Test City')
            self.assertEqual(server.tile_library()[m['id']],'Test City')
            self.assertEqual([f['role'] for f in m['files']],['landmark','roads'])
            self.assertEqual(upload(['roads.stl','main-building.stl'])['id'],m['id'])
            self.assertEqual(upload(['roads.stl','boolean_cube.stl','main-building.stl'])['id'],m['id'])
            with self.assertRaises(ValueError):
                upload(['boolean_cube.stl'])
            with self.assertRaises(ValueError):
                upload(['../outside.stl'])
            with self.assertRaises(ValueError):
                upload(['duplicate.stl','duplicate.stl'])
            with self.assertRaises(ValueError):
                upload(['not-a-model.blend'])
            self.assertEqual(len(list(Path(tmp).iterdir())),1)

    def test_portrait_and_frame(self):
        paths=[Path(n) for n in ('WATER.STL','boolean_cube.stl','frame.stl','terrain.stl')]
        job=studio.make_job(paths,studio.DEFAULTS,Path('.'))
        self.assertEqual(job['size'],[2400,3000])
        self.assertEqual([f['role'] for f in job['files']],['water','terrain'])
        self.assertEqual(job['frame'],str(studio.FRAME))
        self.assertTrue(studio.FRAME.is_file())
        plain=studio.make_job(paths,dict(studio.DEFAULTS,frame=False),Path('.'))
        self.assertIsNone(plain['frame'])
        self.assertEqual(plain['files'],job['files'])
        with self.assertRaises(ValueError):
            server.normalize(dict(studio.DEFAULTS,frame='false'))
        with self.assertRaises(ValueError):
            studio.make_job([Path('BOOLEAN_CUBE.STL')],studio.DEFAULTS,Path('.'))

    def test_sunlight_and_exposure(self):
        self.assertEqual(studio.DEFAULTS['style'],'Sunlight')
        self.assertEqual(studio.DEFAULTS['background'],studio.BACKGROUNDS['Chalk'])
        for preview in [True,False]:
            opts=server.normalize(dict(studio.DEFAULTS,exposure=-.4))
            job=studio.make_job([Path('main-building.stl')],opts,Path('.'),preview)
            self.assertEqual(job['exposure'],-.4)
            self.assertEqual(job['style'],'Sunlight')
        legacy=dict(studio.DEFAULTS,style='Studio')
        legacy.pop('exposure')
        self.assertEqual(server.normalize(legacy)['exposure'],0)
        for value in [True,'1',1.5,float('nan')]:
            with self.assertRaises(ValueError):
                server.normalize(dict(studio.DEFAULTS,exposure=value))

    def test_tabletop_tiles(self):
        files=[Path(n) for n in ('water.stl','boolean_cube.stl','frame.stl')]
        for view,expected in [('hero',2),('plan',1),('detail',0),('reverse',0)]:
            with self.subTest(view=view):
                opts=dict(studio.DEFAULTS,style='Tabletop',shots=[view],frame=False)
                job=studio.make_job(files,opts,Path('.'),neighbors=[files,files])
                self.assertIsNone(job['frame'])
                self.assertEqual(job['neighbors'],[job['files']]*expected)
                self.assertEqual([f['role'] for f in job['files']],['water'])
        with self.assertRaises(ValueError):
            studio.make_job(files,studio.DEFAULTS,Path('.'),neighbors=[files])
        with self.assertRaises(ValueError):
            studio.make_job(files,dict(opts,shots=['hero']),Path('.'),neighbors=[[Path('frame.stl')]])

    def test_tabletop_options(self):
        opts=dict(studio.DEFAULTS,style='Tabletop')
        self.assertEqual(server.normalize(opts)['neighbors'],[])
        for neighbors in [['../sample'],['sample']*3,'sample']:
            with self.assertRaises(ValueError):
                server.normalize(dict(opts,neighbors=neighbors))
        with tempfile.TemporaryDirectory() as tmp, patch.object(server,'SAMPLE',Path(tmp)):
            (Path(tmp)/'roads.stl').touch()
            self.assertEqual(server.normalize(dict(opts,neighbors=['sample']))['neighbors'],['sample'])
        self.assertNotIn('neighbors',server.normalize(dict(studio.DEFAULTS,neighbors=['sample'])))

    def test_batch_filters_helpers(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)
            for name in ('water.stl','frame.stl','Boolean_Cube.STL'):
                (path/name).touch()
            self.assertEqual(batch.inputs(path)[1],[path/'water.stl'])
            with self.assertRaises(ValueError):
                batch.inputs(path/'Boolean_Cube.STL')

    def test_packaging(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            (folder/'landmark.STL').touch()
            self.assertEqual(batch.inputs(folder)[1],batch.inputs(folder/'landmark.STL')[1])
            opts=dict(studio.DEFAULTS,shots=['detail'])
            job=studio.make_job([folder/'landmark.STL'],opts,folder)
            (folder/'detail.png').write_bytes(b'abc')
            (folder/'render.log').touch()
            archive=studio.package(job,'Sample Model',folder/'output')
            with zipfile.ZipFile(archive) as f:
                self.assertEqual(f.namelist(),['sample-model-01-detail.png'])
                self.assertEqual(f.read(f.namelist()[0]),b'abc')


if __name__=='__main__':
    unittest.main()
