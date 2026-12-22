"""Packs the A40's current model into one binary STL per group for scripts/render-car.mjs (CAD mm, z up, nose toward -y, z 0 = rail underside).
Usage: python3 pack-current.py <dir with body.json core.json susp.json drive.json> <scan-clean dir> <seat.npz> <out dir>
The JSON meshes are the car/ files of the A40 master model page; the body panels are the cleaned scan STLs."""
import sys,json,struct,os,base64,gzip
import numpy as np,trimesh
src,scan,seat,out=sys.argv[1:5]
UP=np.array([0,0,95.])   # the page's meshes sit 95 mm lower than the body panels
def unpack(b):
    b=gzip.decompress(base64.b64decode(b)); lo=np.frombuffer(b,'<f4',3); sc=np.frombuffer(b,'<f4',1,12)[0]; nv,nt=np.frombuffer(b,'<u4',2,16)
    v=np.frombuffer(b,'<u2',nv*3,24).reshape(-1,3); f=np.frombuffer(b,'<u4',nt*3,24+nv*6).reshape(-1,3); return v*float(sc)+lo,f
def stl(name,parts):
    t=np.concatenate([v[f] for v,f in parts]).astype('<f4'); n=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]); l=np.linalg.norm(n,axis=1,keepdims=True); l[l==0]=1
    r=np.zeros(len(t),dtype=[('n','<f4',3),('v','<f4',(3,3)),('a','<u2')]); r['n']=n/l; r['v']=t
    open(f'{out}/{name}.stl','wb').write(b'\0'*80+struct.pack('<I',len(t))+r.tobytes()); print(name,len(t),t.reshape(-1,3).min(0).round(),t.reshape(-1,3).max(0).round())
os.makedirs(out,exist_ok=True); G={}
add=lambda g,v,f: G.setdefault(g,[]).append((v,f))
SCANNED=('SR20 engine','CD009 gearbox','Turbo and manifold','Miata diff')
def pieces(v,f):
    """Connected pieces of a mesh, for page meshes that hold several parts."""
    for m in trimesh.Trimesh(v,f,process=True).split(only_watertight=False): yield np.array(m.vertices),np.array(m.faces)
# One group per unit that moves together, following the Onshape layouts: frame, front and rear corners, driveline, routes.
for k in ('core','susp','drive'):
    for p in json.load(open(f'{src}/{k}.json'))['parts']:
        n,l=p['name'],p['layer']; v,f=unpack(p['gz']); v=v+UP
        if n=='Rear arms and knuckles':
            for a,t in pieces(v,f): add('hubs' if np.abs(a[:,0]).max()>625 else 'upper' if a[:,2].mean()>UP[2]+20 else 'lower',a,t)
        elif l=='susp': add('upper' if 'pper' in n else 'lower' if 'ower' in n else 'coil',v,f)
        elif l=='wheels': add('wheels',v,f)
        elif l=='steer': add('steering',v,f)
        elif l=='tank': add('tank',v,f)
        elif l=='cooling': add('cooling',v,f)
        elif n in SCANNED: add('scanned',v,f)
        elif l=='exhaust': add('exhaust',v,f)
        elif l=='engine' and 'rail side' not in n: add('drivetrain',v,f)
        else: add('frame',v,f)   # rails, crossmember, and the brackets welded to them
# the front hubs are not in the page model: reuse the rear ones, moved forward one wheelbase
for v,f in list(G['hubs']):
    k=((np.abs(v[f][:,:,0])>625)&(np.hypot(v[f][:,:,1]-2374,v[f][:,:,2]-101)<75)).all(1)
    if k.any(): add('hubs',v-[0,2374,-10],f[k])
load=lambda n:(lambda m:(np.array(m.vertices),np.array(m.faces)))(trimesh.load(f'{scan}/{n}.stl'))
s=np.load(seat); v=s['V']+UP-[0,0,50.]; G['seats']=[(v,s['F']),(v*[-1,1,1],s['F'][:,::-1])]   # seats 50 mm lower, as planned
G['body']=[load(n) for n in ('A40-BODY-SHELL','A40-REAR-WING-L','A40-REAR-WING-R-MIRRORED')]; G['wings']=[load('A40-FRONT-CLIP')]; G['hood']=[load('A40-HOOD')]
for k,p in G.items(): stl(k,p)
