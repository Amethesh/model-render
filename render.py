"""Render a city assembly. Run inside Blender with a JSON job after --."""
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

job = json.loads(Path(sys.argv[-1]).read_text())
tabletop = job.get('style') == 'Tabletop'
if tabletop:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import tabletop_scene as desk
sunlit = job.get('style') == 'Sunlight'
out = Path(job['out'])
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = job.get('samples', 32)
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 3
scene.cycles.diffuse_bounces = 2
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.018
if job.get('gpu', True) and sys.platform == 'darwin':
    prefs = bpy.context.preferences.addons["cycles"].preferences
    if 'METAL' in {device.type for device in prefs.get_devices_for_type("METAL")}:
        prefs.compute_device_type = 'METAL'
        for device in prefs.devices:
            device.use = device.type == 'METAL'
        scene.cycles.device = 'GPU'
scene.render.resolution_x, scene.render.resolution_y = job['size']
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.image_settings.compression = 20
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.render.use_persistent_data = True

def linear(color):
    return tuple(((x / 255 + .055) / 1.055) ** 2.4 for x in bytes.fromhex(color.strip('#'))) + (1,)

def material(name, color):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = linear(color)
    shader.inputs['Roughness'].default_value = .76
    if (sunlit or tabletop) and name in {'landmark', 'buildings','model'}:
        # Bevel the shading normals only. The original triangle positions stay intact.
        bevel = mat.node_tree.nodes.new('ShaderNodeBevel')
        bevel.samples = 4
        bevel.inputs['Radius'].default_value = .004
        mat.node_tree.links.new(bevel.outputs[0], shader.inputs['Normal'])
    if tabletop and name not in {'Matte black','Frame backing','Backdrop','Plain frame','Wireframe'}:
        desk.filament(mat)
    return mat

def wireframe():
    """Draw the edges of the original STL triangles over a pale surface."""
    mat = material('Wireframe', '#e9e8e4')
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    wire = tree.nodes.new('ShaderNodeWireframe')
    wire.use_pixel_size = True
    # Keep the same relative line weight in previews and full-size renders.
    wire.inputs['Size'].default_value = job['size'][0] / 1500
    ink = tree.nodes.new('ShaderNodeMixRGB')
    ink.inputs[1].default_value = shader.inputs['Base Color'].default_value
    ink.inputs[2].default_value = linear('#222225')
    tree.links.new(wire.outputs[0], ink.inputs[0])
    tree.links.new(ink.outputs[0], shader.inputs['Base Color'])
    shader.inputs['Specular IOR Level'].default_value = .1
    return mat

def vertices(obj):
    points = np.empty(len(obj.data.vertices)*3, dtype=np.float32)
    obj.data.vertices.foreach_get("co",points)
    return points.reshape(-1,3)

def bounds(pts):
    return pts.min(axis=0), pts.max(axis=0)

def report(**data):
    print('CITY ' + json.dumps(data), flush=True)

daylight = job.get('style','Studio') != 'Studio'
tiles = []
def assembly(files, primary=True, fit_width=None):
    parts = []
    for file in files:
        report(importing=file['name'])
        path = Path(file['path'])
        bpy.ops.wm.stl_import(filepath=str(path), use_mesh_validate=True)
        obj = bpy.context.active_object
        if not obj or not len(obj.data.polygons) or obj in [part[0] for part in parts]:
            raise ValueError('No valid triangles in ' + file['name'])
        obj.data.materials.append(material(file['role'], file['color']))
        pts = vertices(obj)
        if not np.isfinite(pts).all():
            raise ValueError('Invalid vertex in ' + file['name'])
        parts.append((obj, file['role'], pts))

    # One transformation for the entire assembly keeps every layer registered.
    lo, hi = bounds(np.concatenate([np.array(bounds(p)) for _,_,p in parts]))
    center = (lo+hi)*.5
    center[2] = lo[2]
    extent = float(max(hi-lo))
    if not extent:
        raise ValueError('Model has no measurable size')
    scale = 6.0 / extent
    span = float(max((hi-lo)[:2]))
    if tabletop and not span:
        raise ValueError('Tabletop needs a nonzero city footprint.')
    if fit_width is not None:
        scale = fit_width / span
    if not math.isfinite(scale) or scale <= 0:
        raise ValueError('Model has no measurable size')
    if primary: report(triangles=sum(len(o.data.polygons) for o,_,_ in parts), extent=(hi-lo).tolist())
    for obj, _, pts in parts:
        pts -= center
        pts *= scale
        obj.data.vertices.foreach_set("co",pts.ravel())
        obj.data.update()

    if job.get('frame'):
        # The supplied STL has a 200.6 mm square pocket and a 1.5 mm support lip.
        # Use the same uniform conversion for all city pieces, keeping the frame intact.
        unit = max(hi[0]-lo[0], hi[1]-lo[1]) * scale / 200.0
        if unit <= 0:
            raise ValueError('A frame needs a nonzero city footprint.')
        terrain = [p for _,r,p in parts if r=='terrain']
        ground = max((float(p[:,2].max()) for p in terrain), default=0)
        lift = max(1.5*unit, 18*unit-ground) if terrain else 18*unit
        for obj, _, pts in parts:
            pts[:,2] += lift
            obj.data.vertices.foreach_set("co",pts.ravel())
            obj.data.update()
        report(importing='frame.stl')
        bpy.ops.wm.stl_import(filepath=job['frame'], use_mesh_validate=True)
        surround = bpy.context.active_object
        black = material('Matte black','#18181a')
        black.node_tree.nodes.get('Principled BSDF').inputs['Specular IOR Level'].default_value=.12 if sunlit else .22
        if tabletop:
            desk.ebony(black)
        edge = vertices(surround) * unit
        surround.data.vertices.foreach_set("co",edge.ravel())
        surround.data.update()
        surround.data.materials.append(black)
        # Recessed matte backing closes the open back of the supplied picture frame.
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0,0,lift/2))
        back = bpy.context.object
        back.dimensions=(200.5*unit,200.5*unit,lift-.0001)
        back.data.materials.append(material('Frame backing', job['backing']))
        parts.append((surround,'frame',edge))
        tiles.append((back,'frame'))

    tiles.extend((obj,kind) for obj,kind,_ in parts)
    return parts, span*scale

parts, footprint = assembly(job['files'])
points = np.concatenate([p for _,_,p in parts])
landmarks = [p for _,role,p in parts if role == 'landmark']
focus = np.concatenate(landmarks) if landmarks else points
bpy.ops.mesh.primitive_plane_add(size=500, location=(0,0,-.001))
floor = bpy.context.object
floor.data.materials.append(material('Backdrop', job['background']))
if tabletop:
    desk.oak(floor.data.materials[0])
elif daylight:
    # Fine plaster texture, scaled in scene units to stay consistent across tiles.
    tree = floor.data.materials[0].node_tree
    noise = tree.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 78
    noise.inputs['Detail'].default_value = 3
    noise.inputs['Roughness'].default_value = .75
    bump = tree.nodes.new('ShaderNodeBump')
    bump.inputs['Distance'].default_value = .003
    bump.inputs['Strength'].default_value = .32
    tree.links.new(tree.nodes.new('ShaderNodeTexCoord').outputs['Object'],noise.inputs['Vector'])
    tree.links.new(noise.outputs['Fac'],bump.inputs['Height'])
    tree.links.new(bump.outputs['Normal'],tree.nodes.get('Principled BSDF').inputs['Normal'])
    if sunlit:
        # Tighten contact shading just on the tabletop. Avoid crushing narrow streets.
        occlusion = tree.nodes.new('ShaderNodeAmbientOcclusion')
        occlusion.samples = 6
        occlusion.inputs['Distance'].default_value = 1.45
        falloff = tree.nodes.new('ShaderNodeMath')
        falloff.operation = 'POWER'
        falloff.inputs[1].default_value = 2.65
        tree.links.new(occlusion.outputs['AO'], falloff.inputs[0])
        table = tree.nodes.get('Principled BSDF')
        color = tree.nodes.new('ShaderNodeVectorMath')
        color.operation = 'SCALE'
        color.inputs[0].default_value = table.inputs['Base Color'].default_value[:3]
        tree.links.new(falloff.outputs[0],color.inputs['Scale'])
        tree.links.new(color.outputs[0], table.inputs['Base Color'])
        table.inputs['Specular IOR Level'].default_value = .10
    # A high studio flag gives the far corner a soft window-like shadow.
    bpy.ops.mesh.primitive_plane_add(size=40)
    flag = bpy.context.object
    scrim = bpy.data.materials.new('Window shade')
    scrim.use_nodes = True
    tree = scrim.node_tree
    tint = tree.nodes.new('ShaderNodeBsdfTransparent')
    tint.inputs[0].default_value = (.38,.38,.38,1)
    tree.links.new(tint.outputs[0],tree.nodes.get('Material Output').inputs['Surface'])
    flag.data.materials.append(scrim)
    flag.visible_camera = flag.visible_diffuse = flag.visible_glossy = False
    if sunlit:
        # The diffuser shades one corner of the tabletop, away from the model.
        tint.inputs[0].default_value = (.095,.095,.095,1)
        bump.inputs['Distance'].default_value = .006
        bump.inputs['Strength'].default_value = .44
scene.world = bpy.data.worlds.new('Studio')
scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.85,.91,1,1)
scene.world.node_tree.nodes['Background'].inputs[1].default_value = .23 if daylight else .36

if sunlit:
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.99,1,.90,1)
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = .16

def area(name, pos, size, energy, color):
    data = bpy.data.lights.new(name,'AREA')
    data.shape = 'DISK'
    data.size = size
    data.energy = energy
    data.color = color
    light = bpy.data.objects.new(name,data)
    scene.collection.objects.link(light)
    light.location = pos
    light.rotation_euler = Vector([-v for v in pos]).to_track_quat('-Z','Y').to_euler()
    return light

key = area('Softbox',(-5,-4,7),3,1100,(1,.92,.82))
rim = area('Strip',(3,5,6),5,380,(.93,.96,1))
bpy.ops.object.camera_add()
cam = scene.camera = bpy.context.object
cam.data.type = 'ORTHO'
aspect = job['size'][0]/job['size'][1]

def frame(shot):
    angle, elevation = shot['angle'],shot['elevation']
    if sunlit and shot['id']=='hero':
        angle,elevation=-41,40
    elif daylight:
        angle,elevation = {'hero':(-45,41),'reverse':(135,38),'profile':(45,26)}.get(shot['id'],(angle,elevation))
    az = math.radians(angle + job.get("rotation",0))
    el = math.radians(elevation)
    direction = Vector((math.sin(az)*math.cos(el),-math.cos(az)*math.cos(el),math.sin(el)))
    # Explicit basis also defines the roll of a straight-down camera.
    cam.rotation_euler = (math.pi/2-el,0,az)
    basis = cam.rotation_euler.to_matrix()
    target = focus if shot.get('detail') else points
    projected = np.einsum('ij,jk->ik', target, np.array(basis, dtype=np.float32))
    if not np.isfinite(projected).all():
        raise ValueError('The camera could not fit the model.')
    low, high = bounds(projected)
    origin = basis @ Vector((high+low)*.5)
    width, height, _ = high-low
    span = max(width, height*aspect)
    if shot.get('detail'):
        span = max(1.5, min(span*1.28, max(4.3,4.3*aspect)))
        if target is points or width > span:
            # A merged STL has no semantic layers. Aim at its tallest feature.
            top = points[points[:,2] >= points[:,2].max()*.92].mean(axis=0)
            origin = Vector((top[0],top[1],top[2]*.55))
    else:
        span *= 1.14
    if daylight and not shot.get('detail') and shot['id'] != 'plan':
        # Fit the projected silhouette, including the front of the rim in perspective.
        cam.data.type = 'PERSP'
        cam.data.sensor_fit = 'HORIZONTAL'
        cam.data.lens = 88 if sunlit else 75
        focal = cam.data.lens / cam.data.sensor_width
        rel = projected - (high+low)*.5
        distance = float(span) * focal
        for _ in range(4):
            uv = rel[:,:2] * (focal/(distance-rel[:,2:3]))
            a,b = bounds(uv)
            fill = max(b[0]-a[0], (b[1]-a[1])*aspect)
            distance *= float(fill)/(.86 if sunlit else .885)
        cam.data.shift_x = float(a[0]+b[0])*.5
        margin = min((.063 if sunlit else .05)/aspect, max(0, (.92/aspect - (b[1]-a[1]))*.5)) if aspect<1 else 0
        cam.data.shift_y = float(a[1]+b[1])*.5 + float(margin)
        cam.location = origin + distance * direction
    else:
        cam.data.type = 'ORTHO'
        cam.data.sensor_fit = 'HORIZONTAL'
        cam.data.shift_x = cam.data.shift_y = 0
        cam.data.ortho_scale = float(span) * shot.get('zoom',1)
        cam.location = origin + 20 * direction
    if sunlit:
        # Move the source far enough away to keep the daylight direction consistent.
        key.data.color=(.96,1,.838)
        key.data.energy=44000
        key.data.size=5.8
        rim.data.energy=74
        rim.data.size=10
        lights = [(key,2.51,23,32),(rim,-.27,9,10)]
        flag.rotation_euler.z = az+.48
        normal = Vector((-math.sin(az+.48), math.cos(az+.48), 0))
        flag.location = normal * 32.62 + Vector((0,0,13))
    elif daylight:
        key.data.color=(1,.96,.88)
        key.data.energy=4200
        key.data.size=2.7
        rim.data.energy=140
        rim.data.size=8
        # Adjust flag height in plan when the key is on the left.
        flag.rotation_euler.z = az+.45
        normal = Vector((-math.sin(az+.45), math.cos(az+.45), 0))
        flag.location = normal * (28.85 if job['style']=='Daylight left' else 23.80) + Vector((0,0,5))
        lights = [(key,2.14,8,11),(rim,-.5,6,6)]
    else:
        lights = [(key,-1.28,5.5,6),(rim,2.6,6,6)]
    for lamp,offset,z,radius in lights:
        if job.get('style')=='Daylight left':
            offset = -offset
        lamp.location = (radius*math.sin(az+offset),-radius*math.cos(az+offset),z)
        lamp.rotation_euler = (-lamp.location).to_track_quat('-Z','Y').to_euler()

def photographic_finish():
    """Add restrained local contrast in linear light, then apply AgX for display."""
    scene.use_nodes = True
    tree = scene.node_tree
    tree.nodes.clear()
    def node(name):
        return tree.nodes.new('CompositorNode' + name)
    def mix(mode, a, b, amount):
        op = node('MixRGB')
        op.blend_type = mode
        op.inputs[0].default_value = amount
        tree.links.new(a, op.inputs[1])
        tree.links.new(b, op.inputs[2])
        return op.outputs[0]
    source = node('RLayers').outputs['Image']
    # A ratio preserves fine details without clipping the darker side of an edge.
    blur = node('Blur')
    blur.filter_type = 'GAUSS'
    radius = max(2, scene.render.resolution_x * .003)
    blur.inputs['Size'].default_value = (radius, radius)
    tree.links.new(source, blur.inputs[0])
    ratio = mix('DIVIDE', source, blur.outputs[0], 1)
    crisp = mix('MULTIPLY', source, ratio, .19)
    # A little texture after denoising keeps broad flat surfaces from looking waxy.
    grain = node('Texture')
    grain.texture = bpy.data.textures.new('Fine grain', type='CLOUDS')
    grain.texture.noise_scale = .001
    grain.texture.noise_depth = 1
    grain.inputs[1].default_value = (2,)*len(grain.inputs[1].default_value)
    finish = mix('MULTIPLY', crisp, grain.outputs[0], .092)
    tree.links.new(finish, node('Composite').inputs[0])
    scene.view_settings.exposure = .58

if tabletop:
    photographic_finish()
    scene.view_settings.exposure = .2
    setup = desk.Tabletop(job, scene, cam, key, rim, floor, points, focus, footprint, assembly)
elif sunlit:
    photographic_finish()
scene.view_settings.exposure += job.get('exposure', 0)

def workbench():
    """Match Blender's Solid viewport: neutral gray, cavity shading, plain backdrop."""
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.use_compositing = False
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0
    scene.world.color = linear('#3b3b3b')[:3]
    scene.display.render_aa = '16'
    shading = scene.display.shading
    shading.light = 'STUDIO'
    shading.color_type = 'SINGLE'
    shading.single_color = (.8,.8,.8)
    shading.show_cavity = True
    shading.cavity_type = 'BOTH'
    shading.show_shadows = False
    shading.show_object_outline = False

photo = (scene.render.engine, scene.view_settings.view_transform, scene.view_settings.look,
         scene.view_settings.exposure)
city_objects = {obj for obj,_ in tiles}
props = [obj for obj in scene.objects if obj.type == 'MESH' and obj not in city_objects]
originals = [(obj, kind, obj.data.materials[0]) for obj,kind in tiles]
finish = 'color'
for shot in job["shots"]:
    report(rendering=shot['name'])
    if shot['finish'] != finish:
        finish = shot['finish']
        city = surround = None
        if finish == 'clay':
            workbench()
        else:
            scene.render.engine, scene.view_settings.view_transform, scene.view_settings.look, \
                scene.view_settings.exposure = photo
            scene.render.use_compositing = True
        for obj in props:
            obj.hide_render = finish == 'clay'
        if finish == 'wireframe':
            # The frame's dense wood grain would fill in solid, so leave it plain.
            city, surround = wireframe(), material('Plain frame', '#b8b3aa')
        for obj, kind, original in originals:
            obj.data.materials[0] = (surround if kind == 'frame' else city) or original
    if tabletop:
        setup.compose(shot)
    else:
        frame(shot)
    if finish == 'clay':
        # Tabletop shows its book for close-ups. Keep the clay backdrop empty.
        for obj in props:
            obj.hide_render = True
    scene.render.filepath = str(out / (shot['name']+'.png'))
    bpy.ops.render.render(write_still=True)
    report(finished=shot['name'])
