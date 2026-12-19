# Smooths only the open edges (hole and opening rims) of a binary STL, along the rim.
# Usage: python3 -I smooth-rims.py model/body.stl model/body.stl 15   (run after pack-a40.py)
import sys,struct,numpy as np
src,dst,it=sys.argv[1],sys.argv[2],int(sys.argv[3])
b=open(src,'rb').read(); c=struct.unpack('<I',b[80:84])[0]
v=np.frombuffer(b[84:],dtype=[('n','<f4',3),('v','<f4',(3,3)),('a','<u2')],count=c)['v'].reshape(-1,3)
P,inv=np.unique(np.round(v,2),axis=0,return_inverse=True); T=inv.reshape(-1,3); P=P.astype(np.float64)
E=np.sort(np.concatenate([T[:,[0,1]],T[:,[1,2]],T[:,[2,0]]]),axis=1)
u,cnt=np.unique(E,axis=0,return_counts=True); B=u[cnt==1]
print('boundary edges',len(B))
e=np.concatenate([B,B[:,::-1]]); deg=np.bincount(e[:,0],minlength=len(P)).astype(float); on=deg>0; deg[~on]=1
def lap(P):
  s=np.zeros_like(P); np.add.at(s,e[:,0],P[e[:,1]]); d=s/deg[:,None]-P; d[~on]=0; return d
for _ in range(it): P=P+0.6*lap(P); P=P-0.62*lap(P)
tri=P[T].astype(np.float32)
n=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]); l=np.linalg.norm(n,axis=1,keepdims=True); l[l==0]=1
rec=np.zeros(len(tri),dtype=[('n','<f4',3),('v','<f4',(3,3)),('a','<u2')]); rec['n']=n/l; rec['v']=tri
open(dst,'wb').write(b'\0'*80+struct.pack('<I',len(tri))+rec.tobytes())
