"""APEX / TRACKFORGE original vehicle assets. Blender 5, --background --python art/cars.py -- 0 1 2
All measurements in metres. Drawing coordinates (right, aft, up).
"""
import bpy, math, sys, os
from mathutils import Vector
from math import sin, cos, pi, sqrt, exp, atan2
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
V=Vector
def mix(a,b,t): return a+(b-a)*t
def sat(a): return min(1,max(0,a))
def smooth(a,b,t):
    t=sat((t-a)/(b-a))
    return (3-2*t)*t*t
def gauss(t): return exp(-t*t)
def rng(a,b,n): return [mix(a,b,i/n) for i in range(n+1)]
def curve(points,t):
    # Shape preserving cubic Hermite interpolation
    if t<points[0][0]:return points[0][1]
    if t>=points[-1][0]:return points[-1][1]
    for i in range(1,len(points)):
        if t<=points[i][0]:break
    j=i-1
    a,b=points[j],points[i]
    d=b[0]-a[0];k=(b[1]-a[1])/d
    u=(t-a[0])/d
    def slope(a,b):
        if a*b<=0:return 0
        return 2*a*b/(a+b)
    p=slope(k,(a[1]-points[j-1][1])/(a[0]-points[j-1][0])) if j>0 else k
    q=slope(k,(points[i+1][1]-b[1])/(points[i+1][0]-b[0])) if i+1<len(points) else k
    return mix(a[1],b[1],u*u*(3-2*u)) + d*u*(1-u)*((1-u)*p-u*q)
def interp(ps,t):
    return V(tuple(curve(list(zip([p[0] for p in ps],[p[k] for p in ps])),t) for k in range(1,len(ps[0]))))
def bezier(path,n=8):
    a,b,c,d=map(V,path)
    return [a*(1-t)**3+3*b*t*(1-t)**2+3*c*t*t*(1-t)+d*t**3 for t in rng(0,1,n)]
def material(name,color,met=.0,rough=.35,em=None,power=1,coat=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF').inputs
    m.diffuse_color=p['Base Color'].default_value=(*color,1)
    p['Roughness'].default_value=rough
    p['Metallic'].default_value=met
    if em:
        p['Emission Color'].default_value=(*em,1)
        p['Emission Strength'].default_value=power
    if coat:
        p['Coat Weight'].default_value=coat
        p['Coat Roughness'].default_value=.13
    m.use_backface_culling=True
    mats[name]=m
    return name

class Shell:
    def __init__(self,name,center=(0,0,0)):
        self.name=name
        self.center=V(center)
        self.v=[];self.f=[];self.m=[];self.smooth=[]
        # Keep movable body hardware in the same draw calls. _PANEL survives
        # GLB export as a point attribute, including the duplicated seam verts.
        self.panel=0;self.panels=[]
        groups.append(self)
    def vert(self,p):
        p=V(p)-self.center
        self.v.append((p.x,-p.y,p.z))
        self.panels.append(self.panel)
        return len(self.v)-1
    def face(self,ids,m,reverse=False,sm=False):
        if not m:return
        self.f.append(tuple(ids if reverse else ids[::-1]))
        self.m.append(m);self.smooth.append(sm)
    def surface(self,rows,m,rev=False,sm=True,loop=False,ring=False):
        ids=[[self.vert(p) for p in row] for row in rows]
        for j in range(len(rows)-1+int(ring)):
            a=ids[j];b=ids[(j+1)%len(ids)]
            for i in range(len(a)-1+int(loop)):
                k=(i+1)%len(a)
                self.face([a[i],a[k],b[k],b[i]],m(i,j) if callable(m) else m,rev,sm)
    def sheet(self,outline,m,rev=False):
        self.face([self.vert(p) for p in outline],m,rev)
    def prism(self,outline,shift,m,m2=None):
        # outline normal = shift
        a=[V(p) for p in outline];b=[v+V(shift) for v in a]
        if (a[1]-a[0]).cross(a[2]-a[1]).dot(V(shift))<0:a.reverse();b.reverse()
        self.sheet(a,m,True);self.sheet(b,m)
        self.surface([a,b],m2 or m,loop=True,sm=False)
    def tube(self,path,r,m,n=6,axis=(0,0,1),closed=False,caps=True):
        if len(path)<2:return
        rows=[];up=V(axis);path=list(map(V,path))
        for i,p in enumerate(path):
            u=(path[(i+1)%len(path)] if closed or i<len(path)-1 else p)-(path[i-1] if i>0 or closed else p)
            u.normalize()
            if abs(u.dot(up))>.98:up=u.orthogonal().normalized()
            a=up.cross(u).normalized()
            up=u.cross(a).normalized()
            R=r[i] if isinstance(r,list) else r
            rows.append([p+R*(cos(t)*a+sin(t)*up) for t in (2*pi*k/n for k in range(n))])
        self.surface(rows,m,loop=True,ring=closed)
        if caps and not closed:
            self.sheet(rows[0],m,True);self.sheet(rows[-1],m)
    def ellipsoid(self,c,r,m,rot=0,n=16,k=8):
        def p(a,b):
            x,y,z=r[0]*cos(a)*cos(b),r[1]*sin(a)*cos(b),r[2]*sin(b)
            return V(c)+V((cos(rot)*x-sin(rot)*y,sin(rot)*x+cos(rot)*y,z))
        self.surface([[p(2*pi*i/n,b) for i in range(n)] for b in rng(-pi*.4999,pi*.4999,k)],m,loop=True)
    def emit(self):
        mesh=bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v,[],self.f)
        if any(self.panels):
            ids=mesh.attributes.new('_panel','FLOAT','POINT')
            ids.data.foreach_set('value',self.panels)
        mesh.update()
        if self.name.startswith('Wheel'):
            self.m=[{carbon:rubber,dark:rubber,black:rubber,paint:metal,grill:rim}.get(m,m) for m in self.m]
        keys=list(dict.fromkeys(self.m))
        for key in keys:mesh.materials.append(mats[key])
        mesh.polygons.foreach_set('material_index',[keys.index(k) for k in self.m])
        mesh.polygons.foreach_set('use_smooth',self.smooth)
        ob=bpy.data.objects.new(self.name,mesh)
        x,s,z=self.center;ob.location=x,-s,z
        bpy.context.collection.objects.link(ob)
        return ob

def box(p,d,m,rot=0):
    x,y,z=p;X,Y,Z=[v*.5 for v in d]
    body.prism([(x+u*cos(rot)-v*sin(rot),y+u*sin(rot)+v*cos(rot),z-Z) for u,v in ((-X,-Y),(X,-Y),(X,Y),(-X,Y))],(0,0,2*Z),m)

def finish_materials():
    global paint,glass,black,rubber,carbon,rim,metal,dark,brake,light,red,grill,lens
    paint=material('Paint',[(1,.084,.002),(.012,.311,.904),(.66,.735,.79)][kind],.45,.205,coat=1)
    glass=material('Glass',(.009,.017,.024),.55,.105,coat=1)
    carbon=material('Carbon',(.022,.026,.031),.65,.29)
    dark=material('Shadow',(.0026,.003,.004),.0,.62)
    black=material('Black',(.008,.010,.012),.32,.235,coat=.4)
    rubber=material('Tire',(.016,.017,.019),.04,.68)
    rim=material('Rim',(.105,.121,.136),.86,.235)
    metal=material('Alloy',(.51,.542,.56),.91,.215)
    brake=material('Caliper',(.98,.06,.021),.33,.275)
    light=material('Headlight',(.865,.94,1),.31,.11,(.73,.91,1),3)
    red=material('Tail',(.5,.001,.001),.63,.285,(1,.001,.0002),1.85)
    lens=material('Ruby',(.12,.001,.001),.7,.252,em=(.18,.001,.001),power=.42,coat=.3)
    grill=material('Titanium',(.027,.031,.036),.54,.55)

front=-1.42
rear=1.385
axles=(front,rear)
Z=.356
arch=.392
def width(s):
    if kind==1:
        return curve([(-2.31,.959),(-1.44,.997),(-.25,.967),(.65,.976),(1.44,1.031),(2.16,.986),(2.31,.973)],s)
    return curve([(-2.31,.928),(-2.19,.959),(-1.46,.998),(-.98,.974),(-.5,.926),(.08,.912),(.68,.956),(1.32,1.043),(1.66,1.04),(2.09,1.007),(2.31,.979)],s)
def sill(s):
    if kind==1:
        return curve([(-2.31,.663),(-2.13,.728),(-1.65,.83),(-1.15,.85),(.36,.86),(1.39,.928),(1.89,.898),(2.31,.935)],s)
    if kind==2:
        return curve([(-2.31,.554),(-2.01,.713),(-1.56,.86),(-1.33,.855),(-.55,.717),(.125,.715),(.851,.92),(1.31,.936),(1.829,.929),(2.31,.915)],s)
    return curve([(-2.31,.537),(-2.085,.652),(-1.545,.853),(-1.32,.851),(-.96,.797),(-.225,.758),(.37,.791),(.83,.886),(1.295,.958),(1.59,.967),(2.06,.929),(2.31,.913)],s)
def deck(s):
    if kind==1:
        return curve([(-2.31,.644),(-1.95,.742),(-1.2,.798),(-.55,.805),(.5,.819),(1.51,.906),(2.025,.905),(2.31,.926)],s)
    if kind==2:
        return curve([(-2.31,.43),(-2.169,.487),(-1.25,.642),(-.3,.665),(.727,.728),(1.47,.813),(1.97,.835),(2.31,.919)],s)
    return curve([(-2.31,.485),(-2.19,.536),(-1.58,.63),(-1.08,.7),(-.74,.721),(.35,.754),(.94,.799),(1.38,.833),(1.88,.838),(2.163,.856),(2.31,.905)],s)
def shape(x,s):
    return s+.198*smooth(-1.88,-2.31,s)*abs(x)**2.4-.192*smooth(1.82,2.31,s)*abs(x)**3.6
def crown(x,s):
    w=width(s);u=abs(x)/w;a=deck(s);b=sill(s)
    k=gauss((s+1.55)/.545)
    return curve([(0,a),(.304,a-.009),(.515,a-.027-.01*k),(.583,a-.029-.012*k),(.648,mix(a,b,.28)),(.751,mix(a,b,.811)),(.862,b),(.924,b-.012),(.958,b-.028),(.98,b-.052),(.989,b-.07)],u)
def top(x,s,h=0):
    return V((x,shape(x,s),crown(x,s)+h))
def bottom(s):
    return .151+.047*smooth(-1.69,-2.31,s)+.08*smooth(1.77,2.31,s)
def edge(s):
    d=min(abs(s-v) for v in axles)
    return Z+sqrt(max(0,arch**2-d*d)) if d<=arch+1e-6 else bottom(s)
def side(a,s,v,h=0,emin=None):
    e=edge(s) if emin==None else emin
    z=mix(sill(s)-.07,e,v)
    bleed=gauss((s-.07)/.829)
    w=width(s)
    archway=1-smooth(.34,.55,min(abs(s-v) for v in axles))
    inset=(1-archway)*(.062+[.103,.035,.16][kind]*bleed)
    fl=smooth(.82,1,v)*smooth(.75,.38,min(abs(s-v) for v in axles))
    cut=curve([(0,-.011),(.14,-.002),(.245,0),(.302,-.003),(.597,-inset*.46),(.788,-inset*.85),(.91,-inset*.6),(1,-inset*.43)],v)
    x=a*(w+cut+.008*fl+h)
    return V((x,shape(x,s),z))
def fas(a,s,z,h=.0):
    v=sat((sill(s)-.07-z)/(sill(s)-.07-bottom(s)))
    p=side(a,s,v,h,bottom(s));p.z=z;return p

def panels():
    # Continuous sculpted upper skin and front/rear wheel openings
    ss=rng(-2.31,front-arch-.006,12)+rng(front+arch+.006,rear-arch-.006,48)+rng(rear+arch+.006,2.31,15)
    for axle in axles:ss.extend([axle+arch*sin(t) for t in rng(-pi/2,pi/2,32)])
    ss.sort()
    us=[0,.092,.225,.31,.397,.478,.525,.567,.59,.614,.649,.691,.734,.764,.805,.84,.868,.901,.923,.941,.958,.97,.98,.989]
    vs=[.099,.185,.245,.309,.434,.579,.716,.815,.9,.962,1]
    def half(a,s):
        return [top(a*width(s)*u,s) for u in us]+[side(a,s,v) for v in vs]
    skin=[half(-1,s)[:0:-1]+half(1,s) for s in ss]
    # Radiused front and rear returns
    for s,a in [(-2.31,-1),(2.31,1)]:
        row=skin[0 if a<0 else -1]
        def corner(p,t):
            alpha=smooth(.74,.984,abs(p.x))
            return V((p.x*(1-.044*t*alpha),p.y+a*(.009*sin(t*pi/2)+.012*t*alpha),p.z-.028*t*(1-.83*alpha)))
        for t in [.14,.44,1]:
            band=[corner(p,t) for p in row]
            if a<0:skin.insert(0,band)
            else:skin.append(band)
        rows=[band]
        for t in (.16,.86,1):
            rows.append([V((p.x*(1-.025*t),shape(p.x,s)-a*.03*t,mix(p.z,.129,t))) for p in band])
        body.surface(rows,paint,rev=a<0,sm=True)
    def skinmat(i,j):
        x,y,z=skin[j][i]
        aperture=[.666,.741,.613-.198*smooth(.063,.744,y)][kind]
        if abs(.5*(x+skin[j][i+1].x))<aperture and -.898<y<.744:return None
        if kind==2 and (abs(x)<.324 and y<-.92 or abs(x)<.524 and y>1.12):return carbon
        if kind==2 and z<.298 and abs(y)<1:return carbon
        return paint
    body.surface(skin,skinmat)
    for a in [-1,1]:
        for axle in axles:
            path=[side(a,s,1) for s in ss if abs(s-axle)<=arch+.000001]
            path=[side(a,axle-arch-.006,1)]+path+[side(a,axle+arch+.006,1)]
            body.tube(path,.007,paint,6,(1,0,0))
            lip=[p+V((-a*.024,0,0)) for p in path]
            interior=[V((a*.681,p.y,p.z-.003)) for p in path]
            body.surface([path,lip,interior],lambda i,j: paint if j==0 else dark,rev=a>0)
            body.sheet(interior,dark,rev=a>0)
        # Wraparound bumper outers beneath the painted bodywork
        for end in [-1,1]:
            ss2=rng(-2.31,front-arch-.006,12) if end<0 else rng(rear+arch+.006,2.31,15)
            skin=[]
            for s in ss2:
                lip=side(a,s,1)
                wid=abs(lip.x)
                skin.append([lip,(a*(wid+.004),lip.y,lip.z-.016),(a*(wid+.011),lip.y,.121),(a*.67,s,.113)])
            body.surface(skin,lambda i,j:paint if i==0 and kind!=2 else carbon,rev=a<0,sm=False)
            if end==1:
                rail=[V(row[2])+V((a*.012,0,.026)) for row in skin]
                rail+=[(a*.935,2.214,.157),(a*.894,2.22,.16)]
                body.tube(rail,.014,carbon,6)
                body.tube(rail,.005,paint,5)
                rows=[]
                for s in rng(1.803,2.293,21):
                    p=side(a,s,1,.005)
                    rows.append([p,(p.x*.998,p.y,.153),(p.x*.989,p.y,.123)])
                body.surface(rows,carbon,a<0)
            body.sheet(skin[0],carbon,a>0);body.sheet(skin[-1],carbon,a<0)
        # window-to-sill break, door shutline
        edgepath=[fas(a,s,z,.0027) for s,z in [(-.933,.71),(-.912,.667),(-.877,.6),(-.822,.452),(-.773,.307),(-.7,.252),(-.581,.238),(-.23,.245),(.113,.25),(.315,.262),(.403,.29),(.454,.358),(.487,.484),(.529,.57),(.639,.675),(.696,.748),(.7,.781)]]
        edgepath=[point+V((a*.0026,0,0)) for point in edgepath]
        body.tube(edgepath[:6] if kind==2 else edgepath,.0032,dark,5,(1,0,0))
        body.tube([fas(a,s,sill(s)-.115,.005) for s in rng(-.895,(.138 if kind==2 else .58),32)],.0031,black,6)
        handle=.734 if kind==1 else .641
        if kind!=2:
            body.ellipsoid(fas(a,.318,handle,.003),(.012,.076,.013),black,rot=-a*.094,n=12,k=5)
            body.ellipsoid(fas(a,.315,handle+.003,.014),(.006,.065,.007),rim,rot=-a*.094,n=10,k=4)
        # Deep sculpted induction intake, carbon louvre
        def duct(v,t):
            if kind==1:
                ss=mix(mix(-.961,-.797,v),mix(-.975,-.497,v),t)
                zz=mix(mix(.496,.59,v),mix(.678,.658,v),t)
            elif kind==2:
                ss=mix(mix(-.621,.917,v),mix(.283,.877,v),t)
                zz=mix(mix(.273,.326,v),mix(.64,.783,v),t)
            else:
                ss=mix(mix(.119,.814,v),mix(.594,.938,v),t)
                zz=mix(mix(.302,.318,v),mix(.639,.757,v),t)
            return fas(a,ss,zz,.009+.019*v**2)
        body.surface([[duct(v,t) for v in rng(0,1,7)] for t in rng(0,1,12)],dark,rev=a<0)
        body.tube([duct(1,t) for t in rng(0,1,9)],.012,carbon)
        lip1=[duct(0,t)+V((a*.004,0,.001)) for t in rng(0,1,10)]
        lip2=[p+V((a*(.011+.028*sin(t*pi)),.093,.014)) for p,t in zip(lip1,rng(0,1,10))]
        lip3=[p+V((-a*.017,.031,-.018)) for p in lip2]
        body.surface([lip1,lip2,lip3],lambda i,j:paint if j==0 else carbon,rev=a>0,sm=False)
        body.tube(lip1,.0065,black)
        body.tube(lip2,.008,paint if kind!=1 else metal)
        for k in rng(.15,.83,6):
            body.tube([duct(v,k)+V((a*.004,0,.002)) for v in rng(.252,.944,6)],.0045,carbon,5)
        # side board
        svals=rng(front+arch+.016,rear-arch-.013,16)
        pts=[]
        for s in svals:
            w=.981-.04*gauss(s/.66)
            u=smooth(.27,.97,s)
            pts.append([V((a*x,s,z)) for x,z in [(.69,.171),(w-.053,.201+.094*u),(w-.008,.151+.108*u),(w,.132),(w-.015,.105),(.649,.11)]])
        body.surface(pts,lambda i,j: [paint,paint,black,carbon,carbon][i] if kind!=2 else carbon,rev=a<0,sm=False)
        body.tube([p[3] for p in pts],.0042,paint)
        body.sheet(pts[0],carbon,a>0);body.sheet(pts[-1],carbon,a<0)
    box((0,0,.16),(1.431,4.27,.086),carbon)

def cabin():
    # Greenhouse. s stations and rocker-to-roof rails merge at the crown.
    roof=[(-1.27,.655,.409,.679),(-1.165,.732,.488,.713),(-1,.789,.544,.791),(-.744,.794,.565,.962),(-.43,.784,.57,1.127),(-.29,.781,.566,1.171),(.014,.76,.557,1.208),(.358,.714,.535,1.206),(.619,.687,.503,1.172),(.92,.639,.47,1.095),(1.386,.586,.444,.956),(1.79,.511,.412,.811)]
    if kind==1:roof=[(-1.27,.727,.434,.732),(-1.164,.786,.554,.746),(-1,.821,.583,.801),(-.752,.82,.598,.959),(-.45,.818,.606,1.183),(-.312,.817,.611,1.253),(.302,.791,.602,1.332),(.655,.778,.562,1.321),(.894,.753,.534,1.282),(1.353,.707,.492,1.111),(1.744,.646,.416,.918),(1.79,.627,.406,.872)]
    if kind==2:roof=[(-1.27,.611,.364,.649),(-1.165,.687,.463,.715),(-1,.747,.499,.813),(-.69,.75,.516,.986),(-.44,.701,.514,1.08),(-.353,.688,.5,1.101),(.001,.664,.489,1.154),(.41,.613,.424,1.126),(.648,.534,.369,1.055),(.949,.403,.315,.958),(1.285,.366,.284,.852),(1.79,.217,.151,.75)]
    def station(s,u,a=1):
        sb=s-.12*(1-u)*gauss((s+.734)/.43)
        ow,iw,z=interp(roof,sb)
        g=crown(ow,sb)-.035
        H=max(.008,z-g)
        p=interp([(0,0,0),(.38,.56*iw,.03),(.635,.906*iw,.082),(.687,.995*iw,.106),(.716,mix(iw,ow,.178),.15),(.747,mix(iw,ow,.29),.215),(.819,mix(iw,ow,.528),.4),(.988,mix(iw,ow,.992),.935),(1,ow,1)],u)
        return V((a*p.x,sb,z-H*p.y))
    def frame(s,u,a=1):
        i=mix(.687,.864,smooth(-.416,-1.05,s))
        return station(s,(u*i/.687 if u<.687 else mix(i,1,(u-.687)/.313)),a)
    header=[-.27,-.32,-.24][kind]
    rs=rng(-1.27,-1.13,4)+rng(-1.063,header,14)+rng(header+.043,.424,11)+rng(.484,1.62,17)+[1.79]
    us=[0,.107,.194,.314,.427,.528,.59,.618,.643,.668,.687,.702,.716,.729,.747,.79,.835,.88,.918,.941,.957,.973,.988,1]
    def sideglass(s,t,a):
        d=smooth(-1.06,-.34,s)
        e=smooth(.449,1.071,s)
        Y=mix(.927,.785,d)+.083*e
        L=mix(.93,.964,d)-.096*e
        v=station(s,mix(Y,L,t),a)
        return v+V((a*.0045,0,.001))
    def skin(i,j):
        u=(us[i]+us[i+1])*.5
        s=(rs[j]+rs[j+1])*.5
        if u<.687 and s<header:return glass
        if u<.687 and .45<s<1.53:return glass
        if u<.618 and kind==0:return black
        if u<.59 and kind==2:return carbon
        if kind==2 and s<.707:return black
        return paint
    canopy=[[frame(s,u,-1) for u in us[:0:-1]]+[frame(s,u,1) for u in us] for s in rs]
    body.surface(canopy,
        lambda i,j:skin(i-len(us)+1 if i>=len(us)-1 else len(us)-2-i,j))
    ids=[s for s in rs if header-1e-5<=s<=.484]
    body.surface([[frame(s,u,-1) for u in us[10:0:-1]]+[frame(s,u,1) for u in us[:11]] for s in ids],dark,True)
    for a in [-1,1]:
        for s in [header,.484]:
            body.tube([frame(s,u,a) for u in us[:11]],.0042,black)
        body.tube([frame(s,.687,a) for s in rs],.0053,black)
        # flush side glass
        spans=rng(-1.06,.782 if kind==2 else 1.071,42)
        body.surface([[sideglass(s,t,a) for t in rng(0,1,7)] for s in spans],glass,a<0)
        for t in [0,1]:body.tube([sideglass(s,t,a) for s in spans],.0065,black)
        for u in [0,.064]:
            body.tube([sideglass(.474+t*.092+u,t,a) for t in rng(0,1,6)],.009,black)
        # Headliner, A pillars and inner door linings
        rows=[]
        for s in [s for s in rs if s<.466]:
            p=frame(s,.687,a)
            q=sideglass(s,0,a)
            rows.append([p,(p+q)*.5+V((-.012*a,0,-.013)),q])
        body.surface(rows,carbon,a>0)
        body.tube([row[0] for row in rows],.009,black,6)
        rows=[]
        for s in spans:
            p=sideglass(s,1,a)
            z=min(.811,p.z-.008)
            rows.append([p,(p.x*.94,s,z),(p.x*.88,s,z-.007),(p.x*.866,s,z-.031),(a*.516,s,.487),(0,s,.444)])
        body.surface(rows,dark,a>0)
        body.surface(rows,dark,a<0)
        body.tube([row[2] for row in rows],.009,carbon,7)
        body.tube([row[3] for row in rows],.003,paint,5)
        # A-pillar lower return and triangular door-mirror mount
        sill_cap=[]
        for s in rng(-.99,-.48,18):
            outer=frame(s,.687,a)
            high=sideglass(s,0,a)
            corner=sideglass(s,1,a)
            k=smooth(-.79,-.56,s)
            top_edge=outer.lerp(high,k)
            sill_cap.append([top_edge,top_edge.lerp(corner,.42)+V((-.016*a,0,-.004)),
                V((a*.654,s,.774+(.055 if kind==1 else 0))),
                V((a*.594,s,.686)),V((a*.576,s,.525))])
        body.surface(sill_cap,carbon,a>0)
        body.surface(sill_cap,carbon,a<0)
        body.sheet(sill_cap[-1],carbon,a>0)
        # Rear engine cooling vanes
        for s in ([] if kind==1 else rng(1.165,1.57,6)):
            row=[station(s,u,a)+V((0,0,.021)) for u in us[:10]]
            body.surface([row,[p+V((0,.027,-.004)) for p in row]],carbon,a<0)
            body.tube(row,.006,black)
        # Side mirrors
        body.panel=4
        body.tube([(a*.727,-.625,.791),(a*.833,-.576,.818),(a*.927,-.571,.865),(a*.976,-.584,.88)],[.031,.023,.019,.012],carbon,9)
        body.ellipsoid((a*.991,-.568,.902),(.13,.077,.048),black,a*.118)
        body.ellipsoid((a*.99,-.579,.915),(.122,.074,.04),paint,a*.118)
        body.ellipsoid((a*.987,-.519,.905),(.101,.034,.035),rim,a*.118,n=14,k=6)
        body.tube([(a*1.013,-.639,.91),(a*1.065,-.617,.914),(a*1.094,-.59,.915)],.0035,light,4)
        body.panel=0
        # Seat head restraints
        body.ellipsoid((a*.355,.42,.906),(.141,.094,.15),carbon)
        body.ellipsoid((a*.355,.395,.722),(.232,.111,.175),black)
    if kind==2:
        # Roof intake, engine airbox and stabilizer fin
        rings=[]
        for s,w,h,z in [(-.112,.153,.089,1.155),(-.038,.171,.098,1.16),(.217,.158,.099,1.14),(.59,.121,.092,1.07),(1.125,.094,.069,.903),(1.47,.09,.04,.819)]:
            rings.append([(w*cos(t),s,z+h*max(-.008,sin(t))) for t in rng(0,2*pi,16)[:-1]])
        body.surface(rings,carbon,rev=True,loop=True)
        body.sheet(rings[0],dark)
        body.tube(rings[0],.011,paint,6,(0,1,0),True)
        body.prism([(-.023,.266,1.131),(-.023,.359,1.201),(-.023,1.867,1.153),(-.023,2.038,.862),(-.023,1.061,.751)],(.046,0,0),carbon,paint)
    cockpit()

def cockpit():
    # Upper dashboard, trimmed air vents, lower steering column
    dash=[]
    dash_width=[.693,.742,.627][kind]
    for x in rng(-dash_width,dash_width,55):
        rise=.051*gauss((x+.355)/.19)+.011*gauss((x-.3)/.27)
        lift=.055 if kind==1 else 0
        dash.append([(x,-.936,.638),(x,-.892,.757+lift),(x,-.726,.769+.45*rise+lift),(x,-.493,.775+rise+.45*lift),(x,-.441,.777+rise+.35*lift),
            (x,-.425,.757+.96*rise),(x,-.431,.751+.96*rise),(x,-.46,.658),(x,-.374,.572),(x,-.351,.439)])
    body.surface(dash,lambda i,j:rubber if i<5 else dark,rev=True)
    body.tube([row[4] for row in dash],.0021,grill,6)
    body.tube([row[6] for row in dash],.0033,paint,6)
    for a in [-1,1]:
        for k in range(5):
            t=.269+.034*k
            body.tube([V(row[2]).lerp(V(row[3]),t)+V((0,0,.0013)) for row in dash if .25<a*row[0][0]<.495],.0021,dark,5)
        edge=a*(dash_width-.029)
        body.tube([(edge,-.81,.737+lift),(edge,-.681,.751+lift),(edge,-.49,.761+.45*lift),(edge,-.424,.755),(edge,-.39,.611)],.025,carbon,8)
        apron=[]
        for s in rng(-.948,-.389,12):
            e=.767+.059*(kind==1)
            apron.append([(edge*1.065,s,.65),(edge*1.025,s,e),(edge*.962,s,e+.006),(a*.555,s,.716),(a*.47,s,.494)])
        body.surface(apron,dark,a>0,sm=True)
        body.surface(apron,dark,a<0,sm=True)
        body.sheet(apron[-1],dark,a<0)
    body.tube([(-.355,-.45,.706),(-.355,-.395,.706)],.09,dark,32)
    def gauge(t,r):
        return (-.355+r*cos(t),-.39,.706+r*sin(t))
    for i,t in enumerate(rng(.054*pi,.946*pi,22)):
        body.tube([gauge(t,.068 if i%4==0 else .075),gauge(t,.082)],.0022,red if i<4 else metal,4)
    body.tube([gauge(t,.086) for t in rng(0,pi*2,36)[:-1]],.0033,carbon,6,(0,1,0),True)
    # 0–9000 rpm. The tachometer rotates independently about the local Z pivot in glTF.
    hub=V((-.355,-.383,.706))
    pointer=Shell('Tach',hub)
    heading=V((cos(pi*.946),0,sin(pi*.946)))
    pointer.tube([hub-heading*.015,hub,hub+heading*.079],[.003,.004,.001],red,6,(0,1,0))
    body.tube([hub+V((0,-.013,0)),hub+V((0,.006,0))],.009,metal,12)
    for x in [-.589,-.14,.005,.54]:
        r=.047
        body.tube([(x,-.474,.717),(x,-.407,.717)],r,dark,20)
        for rad,depth,m in [(r,.006,carbon),(r-.006,.0025,metal)]:
            body.tube([(x+rad*cos(t),-.401,.717+rad*sin(t)) for t in rng(0,pi*2,24)[:-1]],depth,m,5,(0,1,0),True)
        for z in rng(-.03,.03,4):
            w=sqrt((r-.005)**2-z*z)
            body.tube([(x-w,-.401,.717+z),(x+w,-.401,.717+z)],.0035,grill,5)
    body.tube([(-.355,-.184,.697),(-.355,-.471,.621)],.036,dark,16)
    # Wheel is a separate node. Local Z rotation follows steering input.
    hub=V((-.355,-.153,.732))
    steering=Shell('Steering',hub)
    def p(x,y,z):
        return hub+V((x,y-z*.15,z))
    def handle(t):return p(.161*cos(t),0,max(-.112,.143*sin(t)))
    steering.tube([handle(t) for t in rng(0,2*pi,48)[:-1]],.0188,lambda i,j: paint if 11<=j<13 else rubber,10,(0,1,0),True)
    for a in [-1,1]:
        steering.tube([p(.161*a,.001,.005),p(.142*a,.001,.04),p(.147*a,0,.057)],[.019,.017,.012],rubber,8)
        steering.prism([p(a*x,.001,z) for x,z in [(.037,.021),(.158,.033),(.148,-.018),(.042,-.03)]],(0,.026,0),carbon,rubber)
        steering.tube([p(a*x,.027,z) for x,z in [(.063,.022),(.096,.024),(.146,.031)]],.0025,grill,5)
        for x,m in [(.089,rubber),(.122,paint)]:
            steering.tube([p(a*x,.0265,0),p(a*x,.032,0)],.009,m,12)
        steering.prism([p(a*x,-.041,z) for x,z in [(.085,-.052),(.116,-.036),(.109,.084),(.094,.073)]],(0,.008,0),grill)
    steering.prism([p(x,0,z) for x,z in [(-.041,-.028),(.041,-.028),(.025,-.112),(-.025,-.112)]],(0,.018,0),carbon)
    for w,h,m,d in [(.082,.064,carbon,.029),(.071,.058,rubber,.038)]:
        steering.ellipsoid(p(0,d,-.004),(w,.022,h),m,n=16,k=8)
    steering.tube([p(x,.061,z) for x,z in [(-.019,.011),(0,-.019),(.019,.011),(-.019,.011)]],.002,grill,6)

def wheels():
    for s,k in zip(axles,'FR'):
        for a,b in [(-1,'L'),(1,'R')]:
            offset=.851 if k=='F' else .871
            w=.14 if k=='F' else .155
            c=(a*offset,s,Z)
            wheel=Shell('Wheel'+k+b,c)
            def p(d,r,t):
                if r<.285:r*=.928
                elif r<.3:r*=.964
                return V((a*(offset+d),s+r*cos(t),Z+r*sin(t)))
            def revolve(profile,m,n=48,rev=False,sm=True):
                # profile winding (depth increases along tire surface at maximum radius)
                wheel.surface([[p(d,r,2*pi*i/n) for i in range(n)] for d,r in profile],m,(a<0)^rev,sm,True)
            revolve([(-w,.271),(-w,.317),(-w+.012,.342),(-w+.025,.352),(-w+.05,.356),(w-.05,.356),(w-.025,.352),(w-.012,.342),(w,.317),(w+.002,.296),(w,.279),(w-.014,.273)],rubber)
            for d in (-.063,.0,.061):
                revolve([(d-.004,.357),(d+.004,.357)],dark,40)
            revolve([(w,.28),(w+.002,.284),(w+.004,.282),(w+.003,.278)],rubber)
            revolve([(-w+.04,.272),(w-.018,.272),(w+.002,.276),(w+.002,.263),(w-.011,.26),(-w+.04,.258)],rim,sm=False)
            revolve([(-w+.027,.273),(-w+.027,.002)],rubber,n=40,sm=False)
            revolve([(w+.0025,.269),(w+.0025,.265)],metal,sm=False)
            # Vented brake rotor and bell
            revolve([(w-.079,.207),(w-.061,.207),(w-.061,.111),(w-.062,.01)],lambda i,j:grill if j!=1 else rim,n=36)
            revolve([(w-.067,.107),(w-.046,.107),(w-.046,.008)],carbon,n=24)
            for j in range(28):
                t=j*pi/14
                for r in [.17,.194]:
                    q=t+r*5
                    wheel.sheet([p(w-.059,r+.0049*cos(t),q+.026*sin(t)) for t in rng(0,2*pi,5)[:-1]],dark,a<0)
            # stationary calipers
            path=[p(w-.05,.188,t) for t in rng(-.449,.456,8)]
            body.tube(path,[.02,.03,.034,.036,.036,.036,.034,.03,.02],brake,7,(1,0,0))
            # Machined forked spokes
            count=[7,5,9][kind]
            for t in rng(0,2*pi,count)[:-1]:
                for d in [-1,1]:
                    span=.12 if kind==0 else .19 if kind==1 else .084
                    coords=[(w-.032,.045,t-.154),(w-.016,.137,t-.051),(w+.003,.267,t+.045+d*span-.036),(w+.003,.267,t+.045+d*span+.036),(w-.011,.13,t+.079),(w-.03,.045,t+.151)]
                    row=[p(*point) for point in coords]
                    under=[v-V((.029*a,0,0)) for v in row]
                    wheel.sheet(row,rim,a<0);wheel.surface([row,under],carbon,a>0,sm=False,loop=True)
                    if d==1:wheel.sheet([row[4],row[3],p(w+.004,.266,coords[3][2]-.012),p(w-.009,.13,t+.055)],metal,a>0)
                if kind==1:
                    wheel.sheet([p(w-.019,.123,t-.07),p(w+.002,.268,t-.12),p(w+.002,.269,t+.229),p(w-.019,.123,t+.09)],rim,a<0)
            revolve([(w-.067,.073),(w-.025,.073),(w-.022,.061),(w-.017,.045),(w-.017,.0001)],rim,n=20)
            for t in rng(0,2*pi,5)[:-1]:
                wheel.tube([p(w-.022,.053,t),p(w-.012,.053,t)],.008,metal,6,(0,0,1))
            revolve([(w-.017,.032),(w-.008,.029),(w-.008,.025),(w-.006,.024),(w-.006,.0001)],lambda i,j:metal if j<2 else black,n=16)
            wheel.tube([p(w-.004,.015,t) for t in [2.4,-1.571,.745]],.0033,paint,4)

def rear_point(x,z,d=.0):
    return V((x,shape(x,2.31)+d,z))
def rear_panel(fn,m,rev=False,n=44,k=3):
    body.surface([[fn(x,v) for x in rng(-1,1,n)] for v in rng(0,1,k)],m,rev)
def vents(q,X,Y,r,m,func):
    # recessed physical honeycomb with beveled walls
    for i in range(-X,X+1):
        for j in range(-Y,Y+1):
            x=i*r*1.506;z=(j+.5*(i%2))*r*1.74
            if not func(x,z):continue
            def hexring(scale,d):
                return [q(x+r*scale*cos(t),z+r*scale*sin(t),d) for t in rng(0,2*pi,6)[:-1]]
            body.surface([hexring(1,0),hexring(.813,.0017)],m,False,sm=False,loop=True)
def lettering(name,pos,size,space,m):
    cv=bpy.data.curves.new('Badge','FONT');cv.body=name
    cv.align_x='CENTER';cv.align_y='CENTER';cv.size=size;cv.extrude=.0028
    cv.space_character=space;cv.resolution_u=4;cv.shear=.145
    ob=bpy.data.objects.new('Badge',cv);bpy.context.collection.objects.link(ob)
    ob.location=(pos[0],-pos[1],pos[2])
    ob.rotation_euler=(pi*.5,0,0)
    dep=bpy.context.evaluated_depsgraph_get();bpy.context.view_layer.update()
    ev=ob.evaluated_get(dep);mesh=ev.to_mesh()
    verts=[]
    for p in mesh.vertices:
        x,y,z=ev.matrix_world@p.co
        verts.append(body.vert((x,shape(x,2.31)-y-2.31,z)))
    for f in mesh.polygons:body.face([verts[i] for i in f.vertices],m,True)
    ev.to_mesh_clear();bpy.data.objects.remove(ob,do_unlink=True)

def aft():
    # Full span floating lamp panel and deep vent
    def lp(u):return .67+.084*smooth(.26,.64,abs(u))
    def upper(u):return .854-.007*abs(u)**3
    def panel(u,t):
        x=u*mix(.951,.923,t)
        return rear_point(x,mix(upper(x),.454+.043*abs(u)**3,t),.008+.004*sin(t*pi))
    rear_panel(panel,black)
    def lower(u):return .46+.034*abs(u)**2
    def opening(u,t):
        x=u*mix(.902,.742,t)
        return rear_point(x,mix(lp(x),lower(x),t),.015)
    rear_panel(opening,dark)
    if kind!=1:vents(lambda x,z,d:rear_point(x,.578-z,.016+d),25,3,.022,grill,lambda x,z:abs(x)<.762-z*.69 and z<.094-.045*x*x and z>-.059-.068*smooth(.25,.58,abs(x)))
    else:
        for z in rng(.473,.607,5):
            body.tube([rear_point(x,z+.024*x*x,.031) for x in rng(-.73,.73,32)],.006,carbon,5)
    # blade lamps
    def rcurve(x):return .797+.026*smooth(.22,.91,abs(x))
    for a in [-1,1]:
        def tip(t):
            return rear_point(a*t,rcurve(t),.037)
        span=rng(0,.881,30)+[.91,.924]
        path=[tip(t) for t in span]+[rear_point(a*x,z,.037) for x,z in [(.931,.819),(.932,.807),(.925,.798),(.903,.786),(.875,.78),(.711,.761),(.54,.744),(.477,.742)]]
        if kind==0:
            body.tube(path,.023,lens,8,(0,1,0))
            body.tube([v+V((0,.021,0)) for v in path],[.0135]*len(span)+[.013,.013,.013,.013,.012,.011,.009,.004],red,7,(0,1,0))
            body.tube([rear_point(a*t,rcurve(t)+.027,.023) for t in span],.0042,carbon)
        if kind==1:
            for x in [.599,.804]:
                for rad,tube,m,d in [(.081,.022,black,.029),(.071,.018,lens,.039),(.072,.0097,red,.053),(.046,.005,grill,.039)]:
                    body.tube([rear_point(a*x+rad*cos(t),.724+rad*sin(t),d) for t in rng(0,2*pi,32)[:-1]],tube,m,6,(0,1,0),True)
            body.tube([rear_point(a*t,.816,.027) for t in rng(0,.446,15)],.009,metal,5)
        if kind==2:
            for x in [.396,.509,.622,.735]:
                path=[rear_point(a*(x+t*.154),.623+.194*t,.028) for t in rng(0,1,9)]
                body.tube(path,.028,lens,6,(0,1,0))
                body.tube([p+V((0,.022,0)) for p in path],.013,red,7,(0,1,0))
        # perimeter frame
        body.tube([opening(a,t) for t in rng(0,1,10)],.019,carbon,6)
        body.tube([opening(a*t,1) for t in rng(0,1,25)],.019,paint,7)
        # Exhausts
        body.panel=3
        for x in ([.432,.584] if kind==1 else [.284] if kind==2 else [.566]):
            rad=.085 if kind!=1 else .067
            def exhaust(t,f,d):return rear_point(a*x+rad*f*cos(t),(.577 if kind!=1 else .529)+rad*f*sin(t),d)
            body.surface([[exhaust(t,f,d) for t in rng(0,2*pi,30 if kind!=2 else 8)[:-1]] for f,d in [(1.26,.019),(1.02,.044),(.995,.086),(.882,.091),(.821,.078),(.802,.041),(.001,.041)]],lambda i,j:[carbon,grill,metal,rim,dark,dark][j],rev=True,loop=True,sm=False)
        body.panel=0
        for i in range(3):
            body.tube([rear_point(a*(.806-i*.061+.052*t),.528+.138*t,.031) for t in rng(0,1,6)],.009,black,5)
        body.tube([rear_point(a*x,.39+.015*x,.028) for x in rng(.749,.895,6)],.011,lens)
    lettering(['V E L O C E','S T R A D A','V O R T E X'][kind],(0,2.342,.728),.065,1.42,metal)
    # Satin plate recess and titanium applique
    box((0,2.345,.531),(.403,.024,.122),carbon)
    box((0,2.359,.531),(.375,.01,.095),black)
    lettering('APEX',(0,2.368,.53),.102,1.34,metal)
    for a in [-1,1]:
        body.tube([(a*.164,2.358,.54),(a*.164,2.371,.54)],.005,metal)
    # Lower fascia - carbon undertray and aero channels
    def diffuser(u,t):
        x=u*mix(.701,.944,t)
        return rear_point(x,mix(.387-.017*abs(u)**2,.108,t),.013+.059*t-.01*u*u)
    for lo,hi in [(-1,0),(0,1)]:
        body.panel=lo+hi
        body.surface([[diffuser(x,t) for x in rng(lo,hi,22)] for t in rng(0,1,3)],carbon)
        body.tube([diffuser(u,0) for u in rng(lo,hi,22)],.011,black)
    for a in [-1,1]:
        body.panel=a
        for x in [.141,.39,.66,.877]:
            s=shape(x,2.31)
            body.prism([(a*x,s-.3,.108),(a*x,s+.094,.09),(a*x,s+.121,.147),(a*x,s+.029,.355 if x<.69 else .245),(a*x,s-.117,.257)],(a*.018,0,0),black,carbon)
        body.tube([diffuser(a*u,1) for u in rng(0,1,20)],.009,paint)
    # Gurney lip and active rear blade
    body.panel=0
    body.tube([top(x,2.28,.006) for x in rng(-.875,.875,48)],.013,black)
    if kind!=1:
        body.panel=2
        h=1.122 if kind==0 else 1.302
        for a in [-1,1]:
            x=a*.443
            body.prism([(x,1.827,.792),(x,2.058,.815),(x,2.197,h-.05),(x,2.23,h+.004),(x,2.146,h+.003),(x,2.052,h-.077)],(a*.038,0,0),carbon,black)
        rows=[]
        for u in rng(-1,1,36):
            x=u*(.983 if kind==0 else 1.058)
            s=2.16+.048*u*u
            z=h+.035*u*u
            rows.append([(x,s+v,z+q) for v,q in [(-.174,-.008),(-.149,.003),(-.057,.011),(.097,.025),(.145,.044),(.156,.019),(.082,-.006),(-.045,-.032),(-.155,-.028)]])
        body.surface(rows,carbon,rev=True,loop=True)
        body.sheet(rows[0],carbon,True);body.sheet(rows[-1],carbon,False)
        body.tube([p[4] for p in rows],.005,black)
        for a in [-1,1]:
            x=a*(.983 if kind==0 else 1.058)
            body.prism([(x,2.01,h+.012),(x,2.056,h+.067),(x,2.367,h+.106),(x,2.357,h-.025),(x,2.214,h-.046)],(a*.013,0,0),carbon,black)
        body.panel=0

def nose():
    def bumper(x,z,d=.031):
        return V((x,shape(x,-2.31)-d,z))
    for a in [-1,1]:
        def lamp(t,f):
            if kind==1:
                x=mix(.483,.878,t)+.028*f
                s=mix(-2.307,-2.241,t)+(.025+.139*sin(t*pi)+.031*t)*f
                return top(a*x,s,.009+.019*sin(f*pi))
            if kind==2:
                x=mix(.695,.919,t)-.062*f
                s=mix(-2.293,-2.09,t)+(.147+.184*sin(t*pi)+.09*t)*f-.066*sin(t*pi)
                return top(a*x,s,.009+.019*sin(f*pi))
            x=mix(.605,.919,t)-.047*f+.044*sin(t*pi)
            s=mix(-2.304,-2.038,t)+(.035+.157*sin(t*pi)+.052*t)*f-.053*sin(t*pi)
            return top(a*x,s,.009+.019*sin(f*pi))
        body.surface([[lamp(t,f) for t in rng(0,1,16)] for f in rng(0,1,6)],black,a<0)
        for f in ([.145,.32] if kind==0 else [.152]):
            body.tube([lamp(t,f)+V((0,0,.005)) for t in rng(.043,.963,21)],.0078,light,6)
        if kind==2:
            for t in [.14,.27,.39]:
                body.tube([lamp(t,f)+V((0,0,.007)) for f in rng(.198,.973,12)],.007,light,5)
        for t in [.27,.482,.68]:
            body.ellipsoid(lamp(t,.625),(.031,.029,.017),rim,n=10,k=6)
        body.tube([top(a*x,s,.002) for x,s in [(.031,-2.203),(.209,-2.2),(.436,-2.175),(.501,-2.156),(.533,-2.121),(.572,-2.046),(.616,-1.843),(.636,-1.62),(.641,-1.467),(.655,-1.276),(.724,-1.095)]],.0024,dark,5)
        def vent(t,f):
            x=mix(.265,.459,t)+f*.051
            s=mix(-1.902,-1.448,f)+.098*t
            return top(a*x,s,.006)
        if kind!=1:body.surface([[vent(t,f) for t in rng(0,1,6)] for f in rng(0,1,8)],dark,a<0)
        for f in ([] if kind==1 else rng(.17,.95,6)):
            row=[vent(t,f)+V((0,0,.012)) for t in rng(0,1,6)]
            body.surface([row,[p+V((0,.026,-.009)) for p in row]],carbon,a<0)
        def intake(u,t):
            x=mix(.492+.175*t,.902+.011*t,u)
            return bumper(a*x,.212+(.376 if kind==1 else .24)*t+u*.026,.024)
        body.surface([[intake(u,t) for u in rng(0,1,10)] for t in rng(0,1,8)],dark,a<0)
        for t in rng(.14,.81,4):
            body.tube([intake(u,t)+V((0,-.013,.002)) for u in rng(0,1,10)],.009,carbon,5)
        body.tube([intake(0,t)+V((0,-.021,0)) for t in rng(0,1,7)],.024,paint,7)
        body.tube([intake(1,t)+V((0,-.015,0)) for t in rng(0,1,7)],.015,black)
    if kind==2:
        for a in [-1,1]:
            for i in [0,1]:
                s=-2.251+i*.094
                body.prism([(a*.843,s,.204+i*.08),(a*1.04,s+.117,.18+i*.081),(a*1.045,s+.246,.241+i*.09),(a*.902,s+.323,.28+i*.085)],(0,0,.016),carbon)
    body.tube([bumper(x,z+.127*(kind==1),.012) for x,z in [(-.043,.455),(0,.41),(.043,.455),(-.043,.455)]],.006,metal,4)
    def scoop(u,t):
        x=u*mix(.433,.567,t)
        return bumper(x,mix(.166,(.486 if kind==1 else .35)+.052*u*u,t),.024)
    rear_panel(scoop,dark)
    vents(lambda x,z,d:bumper(x,.261+z,.03+d),18,2,.021,grill,lambda x,z:abs(x)<.452+z*.5)
    body.tube([scoop(t,1) for t in rng(-1,1,32)],.012,black if kind!=1 else metal)
    if kind==1:
        for t in rng(.318,.868,4):
            body.tube([scoop(u,t)+V((0,-.013,.002)) for u in rng(-1,1,20)],.009,carbon)
    z=.126
    span=rng(-1,1,46)
    rows=[]
    for u in span:
        x=u*.985
        s=shape(x,-2.31)+.009+.064*smooth(.717,.985,abs(x))
        rows.append([(x,s-.097,z),(x,s-.088,z+.021),(x,s+.286,z+.016),(x,s+.33,z-.023),(x,s-.083,z-.019)])
    for sign,part in [(-1,rows[:24]),(1,rows[23:])]:
        body.panel=sign
        body.surface(part,carbon,rev=True,loop=True)
        body.tube([p[1] for p in part],.007,paint)
        body.sheet(part[0],carbon);body.sheet(part[-1],carbon,True)
    body.panel=0

def build(k):
    global mats,body,groups,kind
    kind=k
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version=0
    mats={};groups=[]
    finish_materials()
    body=Shell(['Veloce R','Strada GT','Vortex RS'][k])
    panels();cabin();aft();nose();wheels()
    for part in groups:part.emit()
    meshname='car%d'%k
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT,'art',meshname+'.blend'),compress=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT,'public','models',meshname+'.glb'),export_format='GLB',export_yup=True,export_tangents=False,export_texcoords=False,export_materials='EXPORT',export_animations=False,export_attributes=True)
if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    for model in (list(map(int,args)) if args else [0,1,2]):
        build(model)
