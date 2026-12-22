"""Optional tabletop photography setup for the Blender worker."""
import math
import bpy
import numpy as np
from mathutils import Vector


class Surface:
    def __init__(self, mat):
        self.tree = mat.node_tree
        self.bsdf = self.tree.nodes.get('Principled BSDF')
        self.xyz = self.node('TexCoord').outputs['Object']

    def node(self, kind):
        return self.tree.nodes.new('ShaderNode' + kind)

    def plug(self, value, socket):
        if isinstance(value, bpy.types.NodeSocket):
            self.tree.links.new(value, socket)
        else:
            socket.default_value = value

    def op(self, operation, a, b):
        n = self.node('Math')
        n.operation = operation
        self.plug(a,n.inputs[0])
        self.plug(b,n.inputs[1])
        return n.outputs[0]

    def vector(self, operation, a, b):
        n = self.node('VectorMath')
        n.operation = operation
        self.plug(a,n.inputs[0])
        self.plug(b,n.inputs[1])
        return n.outputs[0]

    def noise(self, xyz, scale, detail=3):
        n = self.node('TexNoise')
        n.inputs['Scale'].default_value = 1
        n.inputs['Detail'].default_value = detail
        self.plug(self.vector('MULTIPLY',xyz,scale),n.inputs[0])
        return n.outputs[0]

    def ramp(self, value, stops):
        node = self.node('ValToRGB')
        self.plug(value,node.inputs[0])
        ramp = node.color_ramp
        ramp.elements.remove(ramp.elements[1])
        for k,(pos,rgb) in enumerate(stops):
            e = ramp.elements.new(pos) if k else ramp.elements[0]
            e.position = pos
            e.color = (*rgb,1)
        return node.outputs[0]

    def bump(self, height, strength, distance):
        bump = self.node('Bump')
        bump.inputs['Strength'].default_value = strength
        bump.inputs['Distance'].default_value = distance
        self.plug(height,bump.inputs['Height'])
        normal = self.bsdf.inputs['Normal']
        if normal.is_linked:
            self.plug(normal.links[0].from_socket,bump.inputs['Normal'])
        self.plug(bump.outputs[0],normal)


def oak(mat):
    """Quarter-sawn wood with board variation, bent growth lines and pores."""
    s = Surface(mat)
    x = s.node('SeparateXYZ')
    s.plug(s.xyz,x.inputs[0])
    across = s.op('MULTIPLY',x.outputs[0],.82)
    board = s.op('FLOOR',across,0)
    grain_offset = s.op('MULTIPLY',board,11.347)
    coord = s.vector('ADD',s.xyz,grain_offset)
    warp = s.noise(coord,(.95,.24,.1))
    bent = s.vector('ADD',coord,s.op('MULTIPLY',warp,.16))
    broad = s.noise(bent,(4,.26,1))
    streaks = s.noise(bent,(45,.95,1),4)
    pores = s.noise(bent,(210,14,1),2)
    rays = s.noise(bent,(13,2,1))
    tone = s.op('ADD',s.op('MULTIPLY',broad,.42),s.op('MULTIPLY',streaks,.40))
    tone = s.op('ADD',tone,s.op('MULTIPLY',pores,.18))
    tone = s.op('SUBTRACT',tone,s.op('MULTIPLY',s.op('LESS_THAN',rays,.27),.08))
    tone = s.op('SUBTRACT',tone,s.op('MULTIPLY',s.op('LESS_THAN',s.op('FRACT',across,0),.004),.08))
    grain = s.ramp(tone,[(.21,(.115,.037,.011)),(.40,(.32,.133,.046)),
                         (.54,(.53,.275,.117)),(.69,(.70,.414,.205)),(.85,(.77,.53,.26))])
    s.plug(grain,s.bsdf.inputs['Base Color'])
    s.plug(s.op('ADD',.28,s.op('MULTIPLY',broad,.29)),s.bsdf.inputs['Roughness'])
    s.bsdf.inputs['Specular IOR Level'].default_value = .32
    s.bump(s.op('ADD',tone,s.op('MULTIPLY',pores,.23)),.34,.003)


def ebony(mat):
    s = Surface(mat)
    s.bsdf.inputs['Base Color'].default_value=(.004,.0035,.0045,1)
    s.bsdf.inputs['Specular IOR Level'].default_value=.18
    n = s.noise(s.xyz,(115,12,60),2)
    grooves = s.op('MAXIMUM',.37,n)
    s.plug(s.op('ADD',.29,s.op('MULTIPLY',grooves,.48)),s.bsdf.inputs['Roughness'])
    s.bump(grooves,.55,.003)


def filament(mat):
    s = Surface(mat)
    z = s.node('SeparateXYZ')
    s.plug(s.xyz,z.inputs[0])
    # About 0.2 mm per layer on a tile rendered 200 mm across.
    layer = s.op('SINE',s.op('MULTIPLY',z.outputs[2],1047.2),0)
    s.bump(layer,.23,.0006)
    s.bsdf.inputs['Roughness'].default_value=.55


class Tabletop:
    def __init__(self,job,scene,cam,key,rim,floor,points,focus,footprint,assembly):
        self.job,self.scene,self.cam,self.key,self.rim,self.floor=job,scene,cam,key,rim,floor
        self.points,self.focus=points,focus
        self.unit=footprint/6
        self.spacing=(7.76 if job['frame'] else 6.55)*self.unit
        self.aspect=job['size'][0]/job['size'][1]
        self.neighbors=[]
        for files in job.get('neighbors',[]):
            old=set(scene.objects)
            assembly(files,False,footprint)
            self.neighbors.append(list(set(scene.objects)-old))
        self.book=make_book(self.unit)
        sky=scene.world.node_tree.nodes['Background']
        sky.inputs[0].default_value=(.73,.83,1,1)
        sky.inputs[1].default_value=.125
        scene.view_settings.look='AgX - High Contrast'
        cam.data.type='PERSP'
        cam.data.sensor_fit='HORIZONTAL'
        cam.data.lens=84
        cam.data.dof.aperture_blades=9
        cam.data.clip_end=300
        key.data.shape='RECTANGLE'
        rim.data.shape='RECTANGLE'

    def compose(self, shot):
        kind=shot['id']
        u=self.unit
        azimuth,el,stop={
            'hero':(24,28,.155), 'plan':(17,82,0), 'detail':(22,25,.228),
            'reverse':(154,35,.22), 'profile':(-16,18,.105), 'aerial':(-34,58,.16)
        }[kind]
        az=math.radians(azimuth+self.job.get('rotation',0))
        self.cam.rotation_euler=(math.radians(90-el),0,az)
        basis=self.cam.rotation_euler.to_matrix()
        direction=basis.col[2]
        # Run the line of frames away from camera even if the user rotates the view.
        axis=round(az/(math.pi/2))*(math.pi/2)
        away=Vector((-math.sin(axis),math.cos(axis),0))
        self.floor.rotation_euler.z=axis+.018
        for i,objects in enumerate(self.neighbors):
            for obj in objects:
                obj.hide_render=not (kind=='hero' or (kind=='plan' and i==0))
                # Keep each backing at its own fitted height above the table.
                obj.location.xy=(away*self.spacing*(1 if i==0 else -1)).xy
        for obj in self.book:
            obj.hide_render=kind!='detail'
            obj.rotation_euler.z=az-.31
            obj.location.xy=(basis @ Vector((-5.6*u,0,0))).xy
            obj.location.x-=math.sin(az-.31)*10.4*u
            obj.location.y+=math.cos(az-.31)*10.4*u
        # Determine object framing and lens focus independently.
        mid=Vector((0,0,.7*u))
        focus=Vector((0,0,max(.73*u,float(self.points[:,2].max())*.56)))
        if kind=='plan' and self.neighbors:
            mid+=away*self.spacing*.445
            width=8.95*u*max(1,self.aspect/.93)
        elif kind=='detail':
            low,high=self.focus.min(axis=0),self.focus.max(axis=0)
            focus=Vector((low+high)*.5)
            if self.focus is self.points:
                p=self.points[self.points[:,2]>=high[2]*.9].mean(axis=0)
                focus=Vector((p[0],p[1],high[2]*.61))
            mid=focus
            width=max(6.7*u,min(7.9*u,max(high-low)*2.95))*max(1,self.aspect*.84)
        else:
            proj=np.einsum('ij,jk->ik',self.points,np.array(basis,dtype=np.float32))
            lo,hi=proj.min(axis=0),proj.max(axis=0)
            mid=basis @ Vector((hi+lo)*.5)
            width=max(hi[0]-lo[0],(hi[1]-lo[1])*self.aspect)*1.10
            if kind=='hero':
                width*=1.062
            if kind=='aerial':
                width*=.74
        cam=self.cam
        cam.data.lens=105 if kind=='plan' else 84
        distance=width*cam.data.lens/36
        cam.location=mid+direction*distance
        cam.data.shift_x=0
        cam.data.shift_y=0
        if kind in ('hero','profile','reverse'):
            # Recenter using actual perspective bounds rather than the tile center.
            relative=proj-(hi+lo)*.5
            uv=relative[:,:2]*(cam.data.lens/36)/(distance-relative[:,2:3])
            center=(uv.max(axis=0)+uv.min(axis=0))*.5
            cam.data.shift_x=float(center[0])
            cam.data.shift_y=float(center[1])
        elif kind=='detail':
            cam.data.shift_y=.016
        cam.data.dof.use_dof=bool(stop)
        if stop:
            cam.data.dof.focus_distance=(cam.location-focus).dot(direction)
            cam.data.dof.aperture_fstop=stop/u
        if kind=='plan':
            main=(2.6,9,15,2.4,2.3,4450)
            edge=(1.1,8,9,7,7,180)
        else:
            main=(-2.65,8,10,5,3.2,3120)
            edge=(2.87,7.2,12.6,4.2,5,1820)
            if kind=='detail':
                main=(2.64,8,10,4,3.2,4140)
                edge=(-2.7,6,10,7,4,760)
        for lamp,params,c in [(self.key,main,((1,.89,.73) if kind=='detail' else (.765,.84,1.))),(self.rim,edge,(.72,.81,1.) if kind=='detail' else (1,.84,.69))]:
            off,h,d,w,l,energy=params
            lamp.data.color=c
            lamp.data.size=w*u
            lamp.data.size_y=l*u
            lamp.data.energy=energy*u*u
            lamp.location=Vector((math.sin(az+off)*d,-math.cos(az+off)*d,h))*u
            lamp.rotation_euler=(-lamp.location).to_track_quat('-Z','Y').to_euler()


def make_book(u):
    book=[]
    for z,h,color in [(.053,.10,(.035,.043,.048,1)),(.73,1.26,(.52,.41,.30,1)),(1.413,.10,(.035,.043,.048,1))]:
        bpy.ops.mesh.primitive_cube_add(size=1,location=(0,0,z*u))
        block=bpy.context.object
        block.dimensions=Vector((10.4,6.8,h) if h<1 else (10.16,6.58,h))*u
        bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
        bevel=block.modifiers.new('Bound edges','BEVEL')
        bevel.width=.026*u
        bevel.segments=3
        mat=bpy.data.materials.new('Paper' if h>1 else 'Linen')
        mat.use_nodes=True
        surf=Surface(mat)
        surf.bsdf.inputs['Base Color'].default_value=color
        if h>1:
            n=surf.noise(surf.xyz,(.1,.2,48),2)
            surf.plug(surf.vector('MULTIPLY',color[:3],surf.op('POWER',n,1.5)),surf.bsdf.inputs['Base Color'])
        block.data.materials.append(mat)
        book.append(block)
    return book
