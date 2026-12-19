# Rebuilds the body from the raw scans with quadric decimation (keeps the surface manifold,
# Usage: python3 -I rebuild-body.py <out.stl> 0.45, then smooth-rims.py on the result; config dir -> model-qem.
# unlike grid clustering) and drops duplicate faces.
import json,struct,numpy as np,pyfqmr,sys
m={x['id']:x for x in json.load(open('/tmp/a40/meshes.json'))}
ratio=float(sys.argv[2])
tris=[]
for i in (8551,8563,8576,8588,8593,8599):
    p=np.array(m[i]['pos'],np.float64).reshape(-1,3); t=np.array(m[i]['idx'],np.int64).reshape(-1,3)
    P,inv=np.unique(np.round(p,2),axis=0,return_inverse=True); t=inv.reshape(-1)[t]
    t=t[(t[:,0]!=t[:,1])&(t[:,1]!=t[:,2])&(t[:,0]!=t[:,2])]
    s=np.sort(t,axis=1); _,keep=np.unique(s,axis=0,return_index=True); t=t[np.sort(keep)]
    f=pyfqmr.Simplify(); f.setMesh(P,t)
    f.simplify_mesh(target_count=max(200,int(len(t)*ratio)),aggressiveness=5,preserve_border=True,verbose=0)
    v,ff,_=f.getMesh(); print(i,len(t),'->',len(ff)); tris.append(v[ff])
tri=np.concatenate(tris).astype(np.float32)
n=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]); l=np.linalg.norm(n,axis=1,keepdims=True); l[l==0]=1
rec=np.zeros(len(tri),dtype=[('n','<f4',3),('v','<f4',(3,3)),('a','<u2')]); rec['n']=n/l; rec['v']=tri
open(sys.argv[1],'wb').write(b'\0'*80+struct.pack('<I',len(tri))+rec.tobytes())
