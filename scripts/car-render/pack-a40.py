# Packs the A40's main parts into one binary STL per group (CAD mm, z up, nose toward -y).
# Input: the scan meshes parsed out of the STEP (/tmp/a40/meshes.json) and per-group
# tessellations (/tmp/a40/groups/*.json). Usage: python3 -I pack-a40.py scripts/car-render/model
import json, sys, struct, numpy as np
out=sys.argv[1]
scan=json.load(open('/tmp/a40/meshes.json'))
def tri_arrays(pos, idx):
    p=np.array(pos,dtype=np.float32).reshape(-1,3); t=np.array(idx,dtype=np.int64).reshape(-1,3); return p,t
def decimate(p,t,cell):
    # vertex clustering: snap to a grid, merge, drop collapsed triangles
    key=np.floor(p/cell).astype(np.int64)
    uniq,inv=np.unique(key,axis=0,return_inverse=True)
    inv=inv.reshape(-1)
    sums=np.zeros((len(uniq),3)); np.add.at(sums,inv,p); cnt=np.bincount(inv)
    np2=(sums/cnt[:,None]).astype(np.float32)
    t2=inv[t]
    ok=(t2[:,0]!=t2[:,1])&(t2[:,1]!=t2[:,2])&(t2[:,0]!=t2[:,2])
    t2=t2[ok]
    t2=np.unique(np.sort(t2,axis=1),axis=0) if False else t2
    return np2,t2
def write_stl(path, parts):
    tris=[p[t] for p,t in parts]
    allt=np.concatenate(tris) if tris else np.zeros((0,3,3),np.float32)
    n=np.cross(allt[:,1]-allt[:,0],allt[:,2]-allt[:,0]); l=np.linalg.norm(n,axis=1,keepdims=True); l[l==0]=1; n=(n/l).astype(np.float32)
    rec=np.zeros(len(allt),dtype=[('n','<f4',3),('v','<f4',(3,3)),('a','<u2')]); rec['n']=n; rec['v']=allt
    with open(path,'wb') as f:
        f.write(b'\0'*80); f.write(struct.pack('<I',len(allt))); f.write(rec.tobytes())
    print(path.split('/')[-1], len(allt), 'tris', round((84+50*len(allt))/1e6,1),'MB')
groups={}
byid={m['id']:m for m in scan}
# body scan: drop the 100-triangle duplicates that reuse a door's points
groups['body']=[tri_arrays(byid[i]['pos'],byid[i]['idx']) for i in (8551,8563,8576,8588,8593,8599)]
groups['body']=[decimate(p,t,11.0) for p,t in groups['body']]
p,t=tri_arrays(byid[31895]['pos'],byid[31895]['idx']); groups['engine']=[decimate(p,t,9.0)]
p,t=tri_arrays(byid[1132263]['pos'],byid[1132263]['idx'])
# The diff scan sits ~300 mm above the axle and faces backwards (pinion toward the
# rear). Turn it 180 deg about vertical and set it on the axle line, pinion forward
# toward the driveshaft (x ~ -27, rear end y ~ 2081).
blob=(p[:,0]>=50)&(p[:,2]>240)
c=np.array([300.,2420.,410.])
q=p[blob]-c; q[:,0]*=-1; q[:,1]*=-1
p=p.copy(); p[blob]=q+np.array([-12.,2374.,115.])
rear_scan=decimate(p,t,6.0)
common=None
def load(g):
    return json.load(open(f'/tmp/a40/groups/{g}.json'))['meshes']
sig=lambda m:(len(m['idx']), tuple(np.round(np.array(m['pos']).reshape(-1,3).min(0))) if m['pos'] else ())
sets={g:load(g) for g in ['frame','front','rear','wheels','driveline','steering']}
from collections import Counter
seen=Counter(sig(m) for ms in sets.values() for m in ms if m['pos'])
common={k for k,v in seen.items() if v>1}
for g,ms in sets.items():
    groups[g]=[tri_arrays(m['pos'],m['idx']) for m in ms if m['pos'] and sig(m) not in common]
miscd={}
for ms in sets.values():
    for m in ms:
        if m['pos'] and sig(m) in common: miscd[sig(m)]=tri_arrays(m['pos'],m['idx'])
groups['rear'].append(rear_scan)
groups['misc']=list(miscd.values())
wheel_n=Counter(len(m['idx']) for m in sets['wheels'] if m['pos']).most_common(1)[0][0]
groups['misc']+= [x for x in groups['wheels'] if len(x[1])*3!=wheel_n]
groups['wheels']=[x for x in groups['wheels'] if len(x[1])*3==wheel_n]
import os; os.makedirs(out,exist_ok=True)
for g,parts in groups.items(): write_stl(f'{out}/{g}.stl', parts)
# wheel centres: one per tire (bbox centre)
cent=[((p[t].reshape(-1,3).min(0)+p[t].reshape(-1,3).max(0))/2).round(1).tolist() for p,t in groups['wheels']]
print(json.dumps(cent)); json.dump(cent,open(f'{out}/wheels.json','w'))
