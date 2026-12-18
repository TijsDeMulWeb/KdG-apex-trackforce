"""Rebuild the Trackforge 3D circuit kit with Blender 5.

Run blender -b --factory-startup --python art/world.py
Coordinates in this file are in game metres, Y up. A model faces +Z.
Each Blender object has its own local origin at ground level. The exhibit
layout is only for browsing the source scene, not placement on the track.
"""
import bpy
from mathutils import Vector
from math import cos, sin, tau, sqrt
from pathlib import Path
from random import Random

root = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
rng = Random(1344)
rand, vary, choose = rng.random, rng.uniform, rng.choice


def linear(rgb):
    if isinstance(rgb, str):
        return tuple((int(rgb[i:i+2],16)/255)**2.2 for i in [0,2,4])
    return rgb


def tint(rgb, luma):
    return tuple(c*luma for c in linear(rgb))


def material(name, metallic, roughness, emission=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metallic
    colors = mat.node_tree.nodes.new('ShaderNodeVertexColor')
    colors.layer_name = 'Color'
    colors.location = (-300, 240)
    mat.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])
    if emission:
        shader.inputs['Emission Color'].default_value = (1, .77, .44, 1)
        shader.inputs['Emission Strength'].default_value = emission
    return mat


surface = material("Alpine | mineral and powder coat", .08, .73)
steel = material("Alpine | brushed alloy", .62, .32)
glass = material("Alpine | smoked mirror", .52, .12)
led = material("Alpine | LED", .10, .22, 3.5)
ivory = 'eeeadd'
chalk = 'e3e3da'
charcoal = '2a3036'
alloy = '7e868a'
silver = 'b7babc'
black = '141617'
orange = 'ff4813'
slate = '3b4e56'


class Model:
    def __init__(self):
        self.verts = []
        self.faces = []
        self.colors = []
        self.mats = []
        self.ids = []

    def draw(self, vertices, faces, color, mat=surface):
        start = len(self.verts)
        self.verts.extend((x, -z, y) for x,y,z in vertices)
        self.faces.extend(tuple(start+i for i in f) for f in faces)
        self.colors.extend([(*linear(color), 1.)] * len(vertices))
        if mat not in self.mats:
            self.mats.append(mat)
        self.ids.extend([self.mats.index(mat)]*len(faces))

    def box(self, x, y, z, w, h, d, color, mat=surface, slope=0, lean=0):
        vertices = [(x+u*w*.5, y+v*h*.5+a*d*.5*slope, z+a*d*.5+v*h*.5*lean)
                    for v in [-1,1] for a in [-1,1] for u in [-1,1]]
        self.draw(vertices, [(0,1,3,2),(4,6,7,5),(2,3,7,6),(0,4,5,1),(0,2,6,4),(1,5,7,3)], color, mat)

    def strut(self, a, b, r, color, mat=surface, end=None, n=5):
        direction = (Vector(b)-Vector(a)).normalized()
        v = direction.orthogonal().normalized()
        w = direction.cross(v)
        pts = [Vector(pos) + radius*(cos(i*tau/n)*v+sin(i*tau/n)*w)
               for pos,radius in [(a,r),(b, r if end is None else end)] for i in range(n)]
        faces = [(j,(j+1)%n,n+(j+1)%n,n+j) for j in range(n)]
        faces.extend([tuple(reversed(range(n))),tuple(range(n,2*n))])
        self.draw(pts,faces,color,mat)

    def logo(self, x, y, z, size, color, icon=True):
        # Original italic APEX letterforms, individually extruded.
        contours = [
            [(0,0),(.38,1),(.85,1),(1.06,0),(.74,0),(.60,.78),(.54,.78),(.26,0)],
            [(1.13,0),(1.13,1),(2,1),(2.14,.86),(2.14,.5),(2,.36),(1.4,.36),
             (1.45,.58),(1.84,.58),(1.84,.78),(1.42,.78),(1.42,0)],
            [(2.25,0),(2.25,1),(3.18,1),(3.18,.78),(2.54,.78),(2.54,.61),
             (3.10,.61),(3.10,.39),(2.54,.39),(2.54,.22),(3.18,.22),(3.18,0)],
            [(3.23,0),(3.63,.5),(3.27,1),(3.62,1),(3.83,.72),(4.07,1),
             (4.42,1),(4,.50),(4.4,0),(4.04,0),(3.80,.31),(3.59,0)]]
        if icon:
            contours.extend([[(u,0),(u+.38,1),(u+.64,1),(u+.26,0)] for u in [-1.45,-1.06,-.67]])
        for i, points in enumerate(contours):
            verts = [(x+size*(u+.19*v),y+size*v,z+a*size*.034) for a in [0,1] for u,v in points]
            n = len(points)
            faces = [(j, j+n, n+(j+1)%n, (j+1)%n) for j in range(n)]
            faces.extend([tuple(range(n)),tuple(reversed(range(n,2*n)))])
            self.draw(verts,faces,orange if i>=4 else color)

    def save(self, name, x, z):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts,[],self.faces)
        for m in self.mats:
            mesh.materials.append(m)
        mesh.polygons.foreach_set('material_index',self.ids)
        colors = mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='POINT')
        colors.data.foreach_set('color', [v for color in self.colors for v in color])
        mesh.update()
        obj = bpy.data.objects.new(name,mesh)
        scene.collection.objects.link(obj)
        obj.location = (x, -z, 0)
        print(f'{name} - {len(mesh.loop_triangles)} triangles')
        self.__init__()


m = Model()
box, pipe = m.box, m.strut

# Pit lane. Glazed upper hospitality suite with an overhanging segmented
# roof, deep shadow reveals, exposed trusses and panelled garage doors.
box(0,1.58,-.8,29.9,3.8,9.5,charcoal)
box(0,3.72,0,29.98,.49,10.4,ivory)
box(0,3.4,.32,29.88,.18,9.45,black)
box(0,4.14,.22,29.97,.24,10.03,slate,glass)
for i in range(5):
    x = i*6-12
    box(x,.02,4.95,5.88,.13,2.4,'777675')
    box(x,1.63,3.99,5.23,3.03,.10,'47494a',steel)
    for k in range(1,10):
        box(x,k*.29,4.05,5.18,.022,.03,black)
    for k in range(5):
        box(x-1.97+k*.98,2.02,4.063,.91,.36,.055,'18252c',glass)
    box(x,3.20,4.08,5.4,.048,.12,ivory,led)
    box(x+2.7,1.65,4.14,.14,3.4,.14,orange)
    box(x-2.77,1.65,4.19,.31,3.4,.35,alloy,steel)
    box(x,3.7,5.22,5.94,.39,.03,charcoal)
    m.logo(x-.32,3.56,5.26,.26,ivory)
    for j in range(3):
        box(x-1.75+j*1.72,5.79,4.35,1.66,3.08,.14,choose(['566779','536778','4a5c6e']),glass,lean=.26)
    for j in range(4):
        box(x-2.62+j*1.72,5.79,4.38,.083,3.17,.23,charcoal,steel,lean=.26)
    box(x,5.88,4.43,5.48,.065,.16,black,lean=.26)
    box(x,5.74,-.45,5.7,3.15,8.5,black)
    for side in [-1,1]:
        pipe((x+side*2.88,3.9,3.64),(x+side*1.43,7.26,5.9),.145,ivory,steel,n=8)
    box(x,7.42,.1,5.92,.17,12.9,'484648',steel,slope=.026)
    for k in [-1,1]:
        box(x+k*1.8,7.48,.48,.077,.32,13.43,silver,steel,slope=.026)
    box(x,7.71,7.2,5.98,.17,3.2,ivory,slope=.026)
    box(x,7.46,6.65,5.95,.072,.077,ivory,led)
    for k in range(3):
        box(x-1.95+k*1.95,7.49,6.51,.092,.40,4.40,charcoal,steel,slope=.06)
for side in [-1,1]:
    box(side*14.77,5.7,-.72,.29,3.19,9.44,'5f6872',glass)
    box(side*14.86,5.7,4.04,.135,3.19,1.35,orange,lean=.26)
    box(side*14.97,1.63,4.11,.05,3.43,.34,ivory)
box(0,7.77,8.64,29.96,.28,.21,ivory)
box(0,7.57,8.63,29.97,.125,.23,orange)
box(0,8.17,.9,28.96,1.04,4.1,'555e66',steel)
for i in range(12):
    box(-13.5+2.4*i,8.14,3.13,.044,1,.17,silver,steel)
box(0,7.11,4.95,29.9,.26,.27,black)
box(0,4.26,5.00,29.9,.075,.09,orange)

# Hospitality terrace at the end of the garage row; its facade faces
# down the straight. The long roof fins extend out over a recessed lounge.
for z in [-4.7, -2.35, 0, 2.35, 4.7]:
    box(-15.27,5.57,z,.16,2.88,2.29,'48576a',glass)
    box(-15.37,5.57,z-1.10,.17,2.96,.072,silver,steel)
    pipe((-15.12,3.8,z),(-17.49,7.26,z),.12,chalk,steel,n=8)
    box(-16.52,6.83,z,2.72,.061,.10,ivory,led)
    box(-15.13,1.67,z,.18,3.34,2.25,'4b5459',steel)
    for k in range(3):
        box(-15.31,1.61,z-.76+k*.78,.21,3.21,.12,'282b30',steel)
for y in [4.23,4.87,6.34]:
    box(-15.41,y,0,.24,.055,11.59,ivory,steel)
for i in [-1,1]:
    box(-16.53,5.35,5.93*i,3.88,3.02,.18,charcoal)
    box(-18.27,5.35,5.97*i,.42,3.02,.24,orange)
    box(-15.53,1.58,4.93*i,.89,3.42,.51,orange)
box(-16.69,3.72,0,3.58,.26,12.42,ivory)
box(-17.5,3.51,0,2.01,.14,12.24,orange)
box(-18.29,4.21,0,.08,.77,11.98,slate,glass)
box(-18.27,4.67,0,.1,.047,12.2,ivory,steel)
for j in range(11):
    box(-18.33,4.23,-5.93+1.18*j,.087,.91,.047,silver,steel)
box(-16.87,7.26,.61,4.42,.81,14.62,charcoal)
box(-16.35,7.79,.61,5.94,.21,14.88,ivory)
box(-18.56,6.82,.61,1.21,.095,14.74,orange)
for j in range(19):
    box(-17.44,6.67,-6.37+j*.78,3.24,.18,.07,silver,steel)
box(-18.99,6.56,.64,.06,.052,14.35,ivory,led)
for j in range(4):
    box(-19.1,7.23,-5.38+j*.37,.07,.63,.235,orange)
start=len(m.verts)
m.logo(-1.25,6.97,19.12,.54,ivory)
for i in range(start,len(m.verts)):
    x,z,y=m.verts[i]
    m.verts[i]=(z,-x,y)
m.save('pit',0,0)

# Open steel grandstand. Alternating seat blocks, stair aisles and a
# cantilevered wing roof let the sun through the frame.
for x in [-12,-6,0,6,12]:
    box(x,5.37,-4.7,.32,11.02,.37,alloy,steel)
    box(x,1.74,2.13,.29,3.92,.29,alloy,steel)
    pipe((x,.4,5),(x,6.44,-5),.22,silver,steel,n=6)
    pipe((x,2.38,-4.7),(x,7.63,1.3),.12,silver,steel)
    pipe((x,12.6,-5.7),(x,10.67,4.75),.057,silver,steel)
    pipe((x,7.3,-4.7),(x,12.68,-5.7),.12,charcoal,steel)
    box(x,10.2,-.55,.14,.18,13.5,ivory,steel,slope=.075)
    box(x,9.40,-.55,.114,.137,13.45,ivory,steel,slope=.15)
    for j in range(7):
        z=-6.94+1.86*j
        pipe((x,10.2+.075*z,z),(x,9.40+.15*(z+1.81),z+1.81),.044,silver,steel)
for j in range(12):
    z = 4.65-j*.83
    y = 1.77+j*.437
    box(0,y-.12,z,24,.34,.86,'8c8881')
    for i in range(4):
        x = i*6-9
        c = choose([orange,'ba3821','923a2c','b63b1c']) if (j//3+i)%3!=0 else '303c45'
        box(x,y+.13,z,5.37,.20,.46,c)
        box(x,y+.33,z-.25,5.37,.42,.092,c,lean=-.14)
        box(x-2.87,y-.16,z+.26,.56,.52,.40,'c7c6bb')
        for k in range(8):
            if rand()<.35: continue
            u = x-2.28+.65*k+vary(-.12,.12)
            h = vary(.48,.71)
            shirt = choose(['242c3d','bfbeb1','263440','54323a','71231d','1f2629','433836','282f3e',orange])
            pipe((u,y+.22,z),(u+.05,y+h+.13,z+.09),.17,shirt,end=.20,n=4)
            box(u+.05,y+h+.23,z+.09,.21,.23,.23,choose(['946242','593d32','232125','d3a789']))
box(0,1.07,4.98,24,.69,.19,charcoal)
box(0,1.44,4.98,24,.11,.21,orange)
for z in [4.94,-4.92]:
    y = 2.45 if z>0 else 7.61
    for x in range(-12,13,2):
        box(x,y-.47,z,.057,.96,.06,alloy,steel)
    box(0,y,z,24,.07,.07,alloy,steel)
box(0,10.43,-.29,24,.19,13.94,ivory,slope=.075)
for k in range(12):
    box(-11+2*k,10.27,-.29,.061,.17,13.86,alloy,steel,slope=.075)
box(0,10.76,6.68,24,.56,.15,ivory)
box(0,10.53,6.79,24,.15,.07,orange)
box(0,10.33,5.67,23.96,.044,.091,ivory,led)
box(0,7.12,-4.91,24,.76,.14,charcoal)
m.save('stand',-34,0)

# A compact office tower with a low podium. Varying the proportions
# and tint of these modules creates a dense, art-directed city centre.
box(0,1.46,0,12.45,3.27,11.5,charcoal)
box(0,2.94,0,12.78,.44,11.81,ivory)
box(0,10.4,0,11.7,14.22,10.37,'617a87',glass)
for j in range(6):
    box(0,j*2.84+3.46,0,11.94,.19,10.62,alloy,steel)
    for side in [-1,1]:
        for k in range(6):
            if rand()>.68:
                box(-4.83+1.91*k,j*2.84+4.8,side*5.2,1.41,.84,.019,'947b61' if rand()<.24 else '344149',glass)
for side in [-1,1]:
    for k in range(7):
        box(side*5.91,10.44,-5.15+k*1.72,.14,14.12,.11,silver,steel)
        box(-5.71+k*1.91,10.44,side*5.26,.105,14.12,.135,ivory,steel)
    box(side*5.55,10.54,side*4.44,1.34,15.46,2.5,chalk)
    box(side*5.55,1.58,side*4.44,.61,3,1.2,alloy,steel)
box(0,17.73,0,12.46,.36,11.04,chalk)
box(0,18.55,0,8.24,1.39,7.81,alloy)
box(2,19.5,1,.17,3.43,.17,slate,steel)
m.save('building',25,0)

box(0,.35,0,3.99,.91,.44,'adafac')
box(0,.8,0,3.97,.048,.45,ivory)
box(0,.56,.218,3.99,.26,.014,orange)
for x in [-1.78,-1.24,1.24,1.78]:
    box(x,.12,.22,.21,.18,.01,charcoal)
for x in [-1.96,1.96]:
    box(x,.47,0,.06,.69,.45,'72726f')
m.save('barrier',-10,15)

def hoarding():
    box(0,1.23,0,5.8,1.51,.13,charcoal)
    box(0,1.94,.054,5.82,.095,.15,'bb3723')
    box(0,.51,.054,5.82,.055,.15,alloy)
    for x in [-2.38,0,2.38]:
        box(x,.95,-.13,.095,2.04,.15,alloy,steel)
        pipe((x,0,-.8),(x,1.32,-.13),.05,alloy,steel)
    m.logo(-1.3,.77,.081,.85,ivory)
hoarding()
m.save('advert',-3,15)
box(0,1.6,0,1.24,1.19,.10,ivory)
box(0,1.6,.062,1.15,1.10,.039,charcoal)
for sign in [1,-1]:
    verts=[(x,1.60+sign*y,.091) for x,y in [(-.39,0),(-.39,.37),(.021,.37),(.421,0)]]
    m.draw(verts,[(3,2,1,0) if sign>0 else (0,1,2,3)],orange)
    verts=[(x,1.60+sign*y,.092) for x,y in [(-.4,0),(-.4,.365),(-.39,.365),(.011,0)]]
    m.draw(verts,[(3,2,1,0) if sign>0 else (0,1,2,3)],charcoal)
box(0,.9,-.08,.135,2.16,.135,silver,steel)
m.save('sign',2,15)

pipe((0,-.65,0),(0,8.8,0),.121,alloy,steel,end=.076,n=8)
pipe((0,8.75,0),(0,9.15,2.01),.072,silver,steel,n=8)
box(0,9.19,2.18,.47,.16,1.23,charcoal,steel,slope=.12)
box(0,9.09,2.18,.38,.053,1.10,ivory,led,slope=.12)
box(0,.5,0,.32,1.2,.32,'606166',steel)
m.save('light',5,15)

pipe((0,-.25,0),(0,14.37,0),.223,alloy,steel,end=.144,n=8)
box(0,14.26,0,3.59,1.5,.20,alloy,steel,lean=.42)
for x in range(-2,3):
    for y in [-.35,.35]:
        box(x*.71,14.28+y,.23+y*.42,.60,.55,.42,charcoal,steel,lean=.42)
        box(x*.71,14.2+y,.44+y*.42,.52,.43,.042,ivory,led,lean=.42)
box(0,12.92,-.44,3.87,.13,1.35,alloy,steel)
box(0,13.82,-1.08,3.87,.08,.07,silver,steel)
for x in [-1.89,0,1.89]:
    box(x,13.37,-1.08,.064,.91,.064,silver,steel)
m.save('flood',9,15)

# Curved textile panels in real geometry. The coloured slash panels hug
# the same curved surface and have a return face for the reverse view.
for label,color,mark in [('Flame',orange,ivory),('Ink',charcoal,ivory),('Bone',ivory,orange)]:
    pipe((0,-.18,0),(0,7.76,0),.053,silver,steel,n=7)
    box(.48,7.7,0,1.10,.057,.057,silver,steel)
    def flag(u,v,offset=0):
        return (.026+u+.11*u*sin(v*1.83),2+v-.08*u*cos(v*1.3),
                .18*u*sin(v*.87+u*3)+.09*u*sin(2.6*v)+offset)
    def fabric(func,w,h,c):
        vertices = [func(u/w,v/h) for v in range(h+1) for u in range(w+1)]
        faces = [(j,j+1,j+2+w,j+1+w) for j in range((w+1)*h) if j%(w+1)<w]
        m.draw(vertices,faces,c)
    fabric(lambda u,v: flag(u,5.68*v),4,16,color)
    for i in range(3):
        for side in [1,-1]:
            fabric(lambda u,v: flag(.12+u*.79,4.25+.36*i+.24*v+.31*u,.028*side),4,1,mark)
    m.save('flag'+label,14+4*['Flame','Ink','Bone'].index(label),15)

# Vegetation and rocks deliberately modelled in the round. Drooping branch
# fans give close conifers an irregular silhouette from a low driver camera.
for distant in [False, True]:
    for kind in range(2 if not distant else 1):
        width = 1.8 if kind else 2.42
        height = 12.84 if kind else 10.1
        base = '34503b' if kind else '405436'
        pipe((0,-.83,0),(0,height-.31,0),.215,'584938',end=.034,n=6)
        tiers = 9 if distant else 12
        for row in range(tiers):
            t = row/tiers
            y = .94+t*(height-1.42)
            radius = width*(1-.88*t)*vary(.78,1.14)
            count = 7 if distant else 9
            phase = vary(0,tau)
            vertices = [(0,y+height/tiers*1.87,0),(0,y+.41,0)]
            for i in range(count):
                a = phase+tau*i/count
                k = radius*vary(.68,1.19)
                vertices.append((sin(a)*k,y+vary(-.45,.41),cos(a)*k))
            for i in range(count):
                a,b = vertices[i+2], vertices[2+(i+1)%count]
                color = tint(base,vary(.68,1.25)*(.64+.93*t))
                if distant:
                    tip=Vector(a)*.59+Vector(b)*.68
                    tip.y-=vary(.34,.85)
                    m.draw([vertices[0],a,tip,b],[(0,1,2),(0,2,3)],color)
                    continue
                mid = Vector(a)*.67 + Vector(b)*.50
                mid.y -= vary(.31,.77)
                elbow = mid*.58
                elbow.y = y+.66+vary(-.17,.37)
                m.draw([vertices[0],a,elbow,b,mid,vertices[1]],
                       [(0,1,2),(0,2,3),(1,4,2),(2,4,3),(5,4,1),(5,3,4)],color)
        m.save('grove' if distant else ('fir' if kind else 'tree'),-24 if distant else -40+8*kind,15)

def lump(center, size, color, n=8):
    verts=[(0,-.94,0),(0,.93,0)]
    faces=[]
    for k in range(2):
        for j in range(n):
            a=tau*(j+.16*k)/n
            r=vary(.73,1.22) * (1-k*.19)
            verts.append((cos(a)*r,-.56+1.04*k+vary(-.22,.19),sin(a)*r))
    for i in range(n):
        a = i+2
        b = (i+1)%n+2
        faces.extend([(0,a,b),(a,a+n,b),(a+n,b+n,b),(1,b+n,a+n)])
    verts=[tuple(u*v+w for u,v,w in zip(vertex,size,center)) for vertex in verts]
    m.draw(verts,faces,color)

lump((0,.41,0),(1.47,1.41,1.06),'908777')
lump((1.22,.19,.59),(.87,.86,.54),'7c7668')
lump((-.78,.13,.86),(.76,.44,.69),'aa9984')
m.save('rock',-19,15)
for x in [-1,-.56,0,.62,1.17]:
    lump((x,vary(.26,.41),vary(-.23,.22)),(.91,vary(.56,.99),.88),choose(['425735','69763f','586434']),6)
m.save('bush',-15,15)

pipe((0,-.6,0),(.63,5.9,0),.27,'806248',end=.14,n=7)
pipe((.63,5.9,0),(.48,8.13,0),.15,'967658',end=.21,n=7)
for i in range(20):
    a = tau*i/20+rand()*.16
    phase = (i%3)*.52
    color = tint('62743a',vary(.59,1.16))
    def leaf(u,v):
        radius = u*(3.25-phase)
        y = 8.13+u*(4.4+phase)-(4.92-phase*2.5)*u*u
        return (.48+cos(a)*radius-sin(a)*v,y-abs(v)*.77,sin(a)*radius+cos(a)*v)
    for k in range(7):
        u=k/7
        d=.45*sin((u+.05)*2.89)
        for side in [1,-1]:
            m.draw([leaf(u,0),leaf(u+1/7,0),leaf(u+.19,d*side),leaf(u+.082,d*side)],
                   [(0,1,2,3)],color)
m.save('palm',-44,2)

pipe((0,-.5,0),(0,4.31,0),.243,'536841',end=.19,n=8)
for side in [-1,1]:
    y = 2.25+side*.54
    pipe((0,y,0),(.81*side,y+.2,0),.15,'566a43',n=6)
    pipe((.81*side,y+.1,0),(.78*side,y+1.4,0),.15,'526445',n=7)
m.save('cactus',-46,15)

bpy.ops.wm.save_as_mainfile(filepath=str(root/'world.blend'),compress=True)
out = root.parent/'public'/'models'
out.mkdir(exist_ok=True,parents=True)
bpy.ops.export_scene.gltf(filepath=str(out/'world.glb'), export_format='GLB', export_yup=True,
                          export_animations=False, export_texcoords=False, export_vertex_color='ACTIVE')
