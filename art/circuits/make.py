"""Editable road sections from the Trackforge TypeScript course sampler."""
import json
from math import cos, sin
from pathlib import Path

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parent
source = json.loads((root / '.course-samples.json').read_text())


def srgb(code):
    channels = [((code >> shift) & 255) / 255 for shift in (16, 8, 0)]
    return tuple(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in channels) + (1,)


def material(name, color, rough=.66, metal=.035, emit=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = srgb(color)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    if emit:
        shader.inputs['Emission Color'].default_value = mat.diffuse_color
        shader.inputs['Emission Strength'].default_value = emit
    return mat


def asphalt_grain(mat):
    # Native Blender detail shader. The exported glTF uses core metallic/roughness
    # factors and is suitable for the procedural world-space Three.js shader.
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    p = nodes.get('Principled BSDF')
    tex = nodes.new('ShaderNodeTexCoord')
    tex.location = (-990, -400)
    noise = nodes.new('ShaderNodeTexNoise')
    noise.location = (-765, -400)
    noise.inputs['Scale'].default_value = 55
    noise.inputs['Detail'].default_value = 3.2
    bump = nodes.new('ShaderNodeBump')
    bump.location = (-480, -400)
    bump.inputs['Strength'].default_value = .25
    bump.inputs['Distance'].default_value = .006
    links.new(tex.outputs['Object'], noise.inputs['Vector'])
    links.new(noise.outputs['Fac'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], p.inputs['Normal'])


def location(p, lateral=0, z=0, advance=0):
    # The game is Y-up, forward -Z. Blender is Z-up, forward +Y.
    pitch = p.get('loop', 0)
    advance -= z*sin(pitch)
    return (p['x'] - lateral*p['dz'] + advance*p['dx'],
            -p['z'] - lateral*p['dx'] - advance*p['dz'], p['y'] + z*cos(pitch))


class Layer:
    def __init__(self, name):
        self.name = name
        self.ids, self.faces, self.materials, self.slots = {}, [], [], []

    def face(self, mat, points):
        ids = tuple(self.ids.setdefault(v, len(self.ids)) for v in points)
        if len(set(ids)) < 3:
            return
        self.faces.append(ids)
        if mat not in self.materials:
            self.materials.append(mat)
        self.slots.append(self.materials.index(mat))

    def stripe(self, mat, a, b, x, u, z, v=None, side=0, reverse=False):
        left, right = (side or 1)*x, (side or 1)*u
        w, r = a['width']*.5*side, b['width']*.5*side
        high = z if v is None else v
        points = [location(a, w+left, z), location(a, w+right, high),
                  location(b, r+right, high), location(b, r+left, z)]
        if (side == -1) != reverse:
            points.reverse()
        self.face(mat, points)

    def box(self, mat, p, x, y, z, w, d, h, angle=0):
        corners = []
        for i, j, k in [(-1,-1,-1), (1,-1,-1), (1,1,-1), (-1,1,-1),
                        (-1,-1,1), (1,-1,1), (1,1,1), (-1,1,1)]:
            u, v = i*w*.5, k*h*.5
            corners.append(location(p, x+cos(angle)*u-sin(angle)*v,
                                    z+sin(angle)*u+cos(angle)*v, y+j*d*.5))
        for face in [(3,2,1,0), (4,5,6,7), (0,1,5,4), (1,2,6,5), (2,3,7,6), (3,0,4,7)]:
            self.face(mat, [corners[i] for i in face])

    def build(self, collection, smooth=False):
        if not self.faces:
            return
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(list(self.ids.keys()), [], self.faces)
        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.polygons.foreach_set('material_index', self.slots)
        if smooth:
            mesh.polygons.foreach_set('use_smooth', [True]*len(self.faces))
        mesh.update()
        assert not mesh.validate(), self.name
        obj = bpy.data.objects.new(self.name, mesh)
        collection.objects.link(obj)
        obj.select_set(True)
        return obj


def generate(course):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    scene = bpy.context.scene
    track, samples = course['track'], course['samples']
    scene.name = track['name']
    scene.unit_settings.system = 'METRIC'
    scene['lap_meters'] = course['length']
    collection = bpy.data.collections.new('01 • ' + track['name'])
    scene.collection.children.link(collection)
    asphalt = material('Asphalt • graphite', 0x494950, .78)
    asphalt_grain(asphalt)
    white = material('Enamel • ivory', 0xF5F3E7)
    red = material('Kerb • vermilion', 0xE33B20)
    pale = material('Kerb • warm white', 0xDDDCD4)
    runoff = material('Shoulder • basalt', 0x353C3C)
    concrete = material('Concrete • cast', 0x899097, .81)
    graphite = material('Barrier • graphite', 0x373C43)
    chalk = material('Barrier • porcelain', 0xD9D8D1)
    orange = material('Barrier • safety orange', 0xFF5523)
    steel = material('Steel • galvanized', 0xB6B8B4, .58, .36)
    precast = material('Structural • mineral', 0x656974, .8)
    carbon = material('Gantry • powder coat', 0x15191D, .41, .45)
    neon = material('Gantry • LED', 0xFF450B, .27, .32, 1.6)
    logo = material('Gantry • wordmark', 0xFFFFFF, .36, .12, .3)
    black = material('Grid • ink', 0x171719)

    deck, edge = Layer('Road • paved surface'), Layer('Kerbs • raised rumble strips')
    walls, paint = Layer('Barriers • perimeter'), Layer('Enamel • timing and road lines')
    shell, posts = Layer('Road • fascia and soffits'), Layer('Viaduct • concrete piers')
    tunnel, gantry = Layer('Tunnel • vault and ribs'), Layer('Timing • finish gantry')
    for i, a in enumerate(samples):
        b = samples[(i+1) % len(samples)]
        w, r = a['width']*.5, b['width']*.5
        elevated = a['type'] in ('bridge', 'loop') or a['y'] > .35
        covered = a['type'] == 'tunnel'
        deck.face(asphalt, (location(a,-w-1.6), location(a,w+1.6),
                            location(b,r+1.6), location(b,-r-1.6)))
        for f in (-1, 1):
            paint.stripe(white, a, b, -.26, -.10, .014, side=f)
            c = red if i % 4 < 2 else pale
            edge.stripe(c, a, b, 0, .8, .008, .093, f)
            edge.stripe(c, a, b, .8, .86, .093, .01, f)
            edge.stripe(runoff, a, b, .86, 1.66, .005, side=f)
            shell.stripe(precast, a, b, 1.57, 1.57, 0, -.52, f)
            if track['walls'] or elevated or covered:
                walls.stripe(concrete, a, b, 1.12, 1.31, 0, .44, f)
                walls.stripe(graphite if i % 24 < 12 else chalk, a, b, 1.31, 1.31, .44, .84, f)
                walls.stripe(orange, a, b, 1.31, 1.31, .84, 1.01, f)
                walls.stripe(steel, a, b, 1.31, 1.65, 1.01, side=f)
                walls.stripe(concrete, a, b, 1.65, 1.65, 1.01, 0, f)
            if covered:
                tunnel.stripe(graphite, a, b, 1.46, 1.46, 0, 5.3, f)
                tunnel.stripe(precast, a, b, 1.46, -.4, 5.3, 7, f)
                tunnel.stripe(neon, a, b, 1.43, 1.43, 1.36, 1.52, f)
            if elevated and i % 8 == 0 and 'loop' not in a:
                posts.box(precast, a, f*w*.72, 0, -a['y']*.5-1, 1.64, 1.8, a['y']+1.55)
        if elevated:
            shell.face(precast, (location(a,-w-1.57,-.52), location(b,-r-1.57,-.52),
                                 location(b,r+1.57,-.52), location(a,w+1.57,-.52)))
        if covered:
            tunnel.stripe(precast, a, b, -w+.4, w-.4, 7, reverse=True)
            if i % 6 == 0:
                tunnel.box(steel, a, 0, 0, 6.8, w*2, .4, .35)

    start = samples[0]
    width = start['width']
    for i in range(32):
        for j in range(3):
            paint.stripe(black if (i+j) % 2 else white, *course['finish'][j:j+2],
                         width*(i/32-.5), width*((i+1)/32-.5), .021)
    for slot in course['grid']:
        x = slot['x']
        a, b, c = slot['ticks']
        paint.stripe(white, b, c, x-1.4, x+1.4, .02)
        for f in (-1,1):
            paint.stripe(white, a, c, x+f*1.345-.055, x+f*1.345+.055, .02)
    for f in (-1,1):
        x = f*(width*.5+.44)
        gantry.box(carbon, start, x, 0, 2.7, .54, .77, 5.55)
        gantry.box(neon, start, x, -.4, 3.8, .18, .025, 2.8)
        gantry.box(carbon, start, x, 0, 1, .68, 1.3, 2)
        for i in range(3):
            gantry.box(neon, start, f*(3.74+.46*i), -.404, 5.8, .22, .02, .93, -.29)
    gantry.box(carbon, start, 0, 0, 5.8, width+1.5, .78, 1.56)
    gantry.box(neon, start, 0, -.05, 5, width+1.5, .79, .1)
    pts = source['verts']
    for j in range(0,len(pts),9):
        gantry.face(logo,[location(start,pts[i],5.8+pts[i+1],-.4-pts[i+2]) for i in range(j,j+9,3)])

    road = deck.build(collection, smooth=True)
    for layer in (shell, edge, walls, tunnel, posts, paint, gantry):
        layer.build(collection)
    bpy.context.view_layer.objects.active = road

    guides = bpy.data.collections.new('02 • Survey and source data')
    scene.collection.children.link(guides)
    line = bpy.data.curves.new('Centerline • metric samples','CURVE')
    line.dimensions = '3D'
    spline = line.splines.new('POLY')
    spline.points.add(len(samples)-1)
    spline.points.foreach_set('co', [coord for p in samples for coord in (*location(p),1)])
    spline.use_cyclic_u = True
    guides.objects.link(bpy.data.objects.new('Centerline',line))
    guides.hide_viewport = guides.hide_render = True
    bpy.data.texts.new('track.json').write(json.dumps(track, indent=2))
    low, high = (Vector([op(p[k] for p in samples) for k in ('x','z')]) for op in (min,max))
    centre = (low+high)*.5
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.shading.color_type = 'MATERIAL'
                space.overlay.show_floor = False
                space.clip_end = 5000
                space.region_3d.view_location = (centre.x,-centre.y,0)
                space.region_3d.view_distance = (high-low).length
                space.region_3d.view_rotation = (1,0,0,0)
                space.region_3d.view_perspective = 'ORTHO'
    path = root / course['id']
    bpy.ops.export_scene.gltf(filepath=str(path.with_suffix('.glb')), export_format='GLB',
        use_selection=True, export_animations=False, export_texcoords=False, export_tangents=False,
        export_normals=True, export_yup=True)
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.wm.save_as_mainfile(filepath=str(path.with_suffix('.blend')), compress=True)


for item in source['circuits']:
    generate(item)
