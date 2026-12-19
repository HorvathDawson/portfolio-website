# Packs the Buell XB12 top end (tessellated by tessellate-buell.mjs) into model/parts.bin +
# model/parts.json for render.js, with what each moving part needs: valve axes, rocker pivots,
# pushrod axes, spring bases and spark-plug tips. The STEP holds the top end only (cylinders,
# heads, valvetrain); render.js models the crankcase, flywheels, rods and pistons itself.
# Usage: python3 -I pack-buell.py /tmp/buell.json scripts/engine-run/model
import json, sys, numpy as np
d = json.load(open(sys.argv[1])); out = sys.argv[2]
M = d['meshes']
names = {}
def walk(n, path):
    for i in n['meshes']: names[i] = (path, M[i]['name'] or '')
    for c in n['children']: walk(c, path + [c['name'] or ''])
walk(d['tree'], [])
P = {i: np.array(M[i]['pos'], np.float32).reshape(-1, 3) for i in range(len(M))}
C = {i: P[i].mean(0) for i in P}
def full(i): return ' / '.join(names[i][0][2:]) + ' :: ' + names[i][1]
DROP = ['Head Temperature Sensor', 'Front Isolator', 'Engine Mount Center Tie Bar', 'Fuel line', 'Throttle Body',
        'Ignition Coil', 'Ignition Strap', 'Spark Plug Wire', 'Head Mount and Pinch', 'SCREW SEM HEX', 'Screw SHCS', 'Screw Socker', 'Flat Washer']
CRANK = np.array([0, -4.0, 0])
parts = []
def add(i, role, **kw): parts.append(dict(mesh=i, role=role, **kw))
moving = set()
for cyl, sgn in (('F', 1), ('R', -1)):
    side = lambda i: np.sign(C[i][2]) == sgn
    valves = {k: [i for i in P if side(i) and names[i][1].startswith(k + ' Valve 1')][0] for k in ('Intake', 'Exhaust')}
    for kind, vi in valves.items():
        p = P[vi]; c = p.mean(0)
        w, v = np.linalg.eigh(np.cov((p - c).T)); ax = v[:, -1]
        t = (p - c) @ ax
        e1, e2 = c + ax * t.min(), c + ax * t.max()
        # open direction: from tip (far from crank) toward the head (near crank)
        if np.linalg.norm(e1 - CRANK) > np.linalg.norm(e2 - CRANK): tip, head = e1, e2
        else: tip, head = e2, e1
        d_open = (head - tip) / np.linalg.norm(head - tip)
        group = [vi]
        for i in P:
            nm = names[i][1]
            if side(i) and (nm.startswith('Valve Spring') or nm.startswith('Collar Valve') or nm.startswith('Keeper')):
                q = C[i] - c; r = np.linalg.norm(q - (q @ ax) * ax)
                if r < 6: group.append(i)
        key = f'{kind[0].lower()}{cyl}'
        spring = [i for i in group if names[i][1].startswith('Valve Spring')]
        sp = P[spring[0]]; ts = (sp - tip) @ d_open
        spring_base = tip + d_open * ts.max()
        for i in group:
            if i in spring: add(i, 'spring', key=key, base=spring_base.tolist(), length=float(ts.max() - ts.min()))
            else: add(i, 'valve', key=key)
            moving.add(i)
        parts.append(dict(valve=key, tip=tip.tolist(), dir=d_open.tolist(), head=head.tolist()))
    # rockers
    rockers = [i for i in P if side(i) and names[i][1].startswith('Rocker Arm Front Intake-Rear Exhaust & Rear')]
    shafts = [i for i in P if side(i) and names[i][1].startswith('Rocker Arm Shaft')]
    bush = [i for i in P if side(i) and 'Rocker Arm Bearing' in ' '.join(names[i][0]) or (side(i) and names[i][1] == '' and 'Rocker Cover Inner' in ' '.join(names[i][0]))]
    tips = [(p['valve'], np.array(p['tip'])) for p in parts if 'valve' in p and p['valve'].endswith(cyl)]
    pushrods = {}
    for i in P:
        pth = ' '.join(names[i][0])
        if side(i) and 'Pushrod Intake & Exhaust' in pth:
            pushrods.setdefault(pth.split('Pushrod Intake & Exhaust')[1].split()[0] + pth[-12:], []).append(i)
    for ri in rockers:
        # which valve tip is closest to this rocker
        dist = [(np.min(np.linalg.norm(P[ri] - t, axis=1)), k) for k, t in tips]
        key = min(dist)[1]
        sh = min(shafts, key=lambda s: np.linalg.norm(C[s][1:] - C[ri][1:]))
        piv = C[sh].copy()
        add(ri, 'rocker', key=key, pivot=piv.tolist()); moving.add(ri)
        for b in bush:
            if b not in moving and np.linalg.norm(C[b][1:] - piv[1:]) < 6: add(b, 'rocker', key=key, pivot=piv.tolist()); moving.add(b)
        # pushrod whose top end is nearest this rocker
        best = None
        for k, ids in pushrods.items():
            pts = np.concatenate([P[i] for i in ids]); top = pts[pts[:, 1].argmax()]
            dd = np.min(np.linalg.norm(P[ri] - top, axis=1))
            if best is None or dd < best[0]: best = (dd, ids, pts)
        _, ids, pts = best
        c = pts.mean(0); w, v = np.linalg.eigh(np.cov((pts - c).T)); ax = v[:, -1]
        if ax[1] < 0: ax = -ax
        top = c + ax * ((pts - c) @ ax).max()
        for i in ids: add(i, 'pushrod', key=key, axis=ax.tolist(), top=top.tolist()); moving.add(i)
for i in P:
    if i in moving: continue
    pth = ' '.join(names[i][0]) + ' ' + names[i][1]
    if any(k in pth for k in DROP) or i == 0: continue
    role = 'plug' if names[i][1].startswith('Spark Plug NGK') else 'static'
    add(i, role)
# write
buf = bytearray(); man = []
for p in parts:
    if 'mesh' not in p: man.append(p); continue
    i = p['mesh']; pos = P[i]; idx = np.array(M[i]['idx'], np.uint32)
    p.update(name=names[i][1], path=' / '.join(n for n in names[i][0] if n), posOffset=len(buf), posCount=len(pos)); buf += pos.tobytes()
    p.update(idxOffset=len(buf), idxCount=len(idx)); buf += idx.tobytes()
    man.append(p)
# spark-plug tips: the plug vertex nearest the top of each bore
for cyl, sgn in (('F', 1), ('R', -1)):
    a = np.radians(22.5); u = np.array([0, np.cos(a), sgn * np.sin(a)])
    roof = CRANK + 262 * u
    plug = [i for i in P if names[i][1].startswith('Spark Plug NGK') and np.sign(C[i][2]) == sgn][0]
    tip = P[plug][np.linalg.norm(P[plug] - roof, axis=1).argmin()]
    man.append(dict(plug=cyl, tip=tip.tolist()))
# 2D outlines (z, y about the crank centre) for the parts render.js extrudes: the crankcase
# wall section and the flywheel. Needs shapely.
from shapely.geometry import Polygon, Point, box
from shapely import affinity
from shapely.ops import unary_union
def axis_rect(sgn, t0, t1, half):
    a = np.radians(22.5); u = np.array([sgn * np.sin(a), np.cos(a)]); n = np.array([u[1], -u[0]])
    return Polygon([t0 * u - half * n, t1 * u - half * n, t1 * u + half * n, t0 * u + half * n])
DECK = 125
outer = Polygon([(105, 92), (124, 30), (124, -60), (108, -118), (70, -150), (-70, -150), (-108, -118), (-124, -60), (-124, 30), (-105, 92), (0, 135.4)])
cavity = unary_union([Point(0, 0).buffer(110, 64), axis_rect(1, 0, 400, 48), axis_rect(-1, 0, 400, 48)])
case = outer.difference(cavity)
geoms = list(case.geoms) if hasattr(case, 'geoms') else [case]
def rings(g): return dict(outer=[list(map(float, c)) for c in g.exterior.coords[:-1]], holes=[[list(map(float, c)) for c in h.coords[:-1]] for h in g.interiors])
STROKE = 96.8
# Harley flywheels are full discs: crankpin near the rim, balance holes either side of it
fly = Point(0, 0).buffer(100, 96).difference(Point(0, STROKE / 2).buffer(14, 32))
for a in (-52, 52):
    fly = fly.difference(Point(70 * np.sin(np.radians(a)), 70 * np.cos(np.radians(a))).buffer(11, 24))
man.append(dict(shapes=dict(case=[rings(g) for g in geoms], caseBack=[rings(outer)], flywheel=[rings(fly)])))
open(out + '/parts.bin', 'wb').write(buf)
json.dump(dict(crank=CRANK.tolist(), parts=man), open(out + '/parts.json', 'w'), indent=1)
from collections import Counter
print(Counter(p['role'] for p in man if 'role' in p), len(buf) / 1e6, 'MB')
for p in man:
    if p.get('role') in ('rocker', 'pushrod') or 'valve' in p: print({k: (np.round(v, 1).tolist() if isinstance(v, list) else v) for k, v in p.items() if k not in ('posOffset', 'idxOffset', 'posCount', 'idxCount')})
