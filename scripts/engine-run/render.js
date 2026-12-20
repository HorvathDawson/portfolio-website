// Renders the Buell XB12 running, as a section through both bores (see README.md).
// The top end (cylinders, heads, valves, springs, rockers, pushrods) is Dawson's CAD, packed by
// pack-buell.py; the bottom end (crankcase wall, flywheels, crankpin, fork-and-blade rods,
// pistons) is modelled here from the XB12's numbers in engine.config.json.
// render-engine-run.mjs drives it: window.renderFrame(i) draws frame i of the 720-degree cycle.
import * as THREE from 'three';

const cfg = await (await fetch('./engine.config.json')).json();
const man = await (await fetch('./model/parts.json')).json();
const bin = await (await fetch('./model/parts.bin')).arrayBuffer();
const { output: O, view: V, engine: E, colors: COL } = cfg;
const DEG = Math.PI / 180;
const CR = new THREE.Vector3(...man.crank);
const HALF = (E.vAngle / 2) * DEG;
const R = E.stroke / 2;
const CYL = {
  F: { sign: 1, offset: 0 },
  R: { sign: -1, offset: E.rearFiresAfter },
};
for (const c of Object.values(CYL)) c.axis = new THREE.Vector3(0, Math.cos(HALF), c.sign * Math.sin(HALF));

// ---------------------------------------------------------------- renderer, camera, lights
const W = O.width * O.supersample;
const H = O.height * O.supersample;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.setClearColor(0x000000, 0);
renderer.localClippingEnabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const CAM_X = -1000;
const NEAR = 10;
const FAR = 2000;
// Looking along +x from the cam (right) side: +z (front) is to the right, +y up.
const left = CR.z - V.crankPx[0] / V.scale;
const top = CR.y + V.crankPx[1] / V.scale;
const camera = new THREE.OrthographicCamera(left, left + O.width / V.scale, top, top - O.height / V.scale, NEAR, FAR);
camera.position.set(CAM_X, 0, 0);
camera.up.set(0, 1, 0);
camera.lookAt(0, 0, 0);
scene.add(new THREE.AmbientLight(0xffffff, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(-600, 900, 500);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xb8c4ff, 0.7);
fill.position.set(-400, -300, -700);
scene.add(fill);

// Everything on the cam side of the bore plane (x < 0) is cut away, pushrods included.
const CLIP = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)];
// Cut faces are the back faces seen through the cut, drawn flat. Gas sits just behind the cut, so
// a first pass renders a mask of where cut metal shows and the gas shaders leave those pixels alone.
const mats = {
  cut: new THREE.MeshBasicMaterial({ color: COL.cut, side: THREE.BackSide, clippingPlanes: CLIP }),
  surface: new THREE.MeshLambertMaterial({ color: COL.surface, clippingPlanes: CLIP }),
  movingCut: new THREE.MeshBasicMaterial({ color: COL.movingCut, side: THREE.BackSide, clippingPlanes: CLIP }),
  moving: new THREE.MeshLambertMaterial({ color: COL.moving, clippingPlanes: CLIP }),
  movingWhole: new THREE.MeshLambertMaterial({ color: COL.moving, side: THREE.DoubleSide }),
};
const maskMats = {
  cap: new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, clippingPlanes: CLIP }),
  face: new THREE.MeshBasicMaterial({ color: 0x000000, clippingPlanes: CLIP }),
  whole: new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }),
};
// The card stacks two layers: the static engine drawn once, and the moving parts and gas on top.
// For the moving layer the static metal is drawn depth-only, so it still hides what is behind it.
const depthMats = {
  cap: new THREE.MeshBasicMaterial({ side: THREE.BackSide, clippingPlanes: CLIP, colorWrite: false }),
  face: new THREE.MeshBasicMaterial({ clippingPlanes: CLIP, colorWrite: false }),
};
const maskTarget = new THREE.WebGLRenderTarget(W, H, { samples: 0 });
const swaps = []; // [mesh, normal material, mask material, depth-only material or null if it moves]

/** A solid cut by the bore plane: lit surfaces plus flat cut faces. */
function cutSolid(geometry, moving) {
  const g = new THREE.Group();
  const face = new THREE.Mesh(geometry, moving ? mats.moving : mats.surface);
  const cap = new THREE.Mesh(geometry, moving ? mats.movingCut : mats.cut);
  swaps.push([face, face.material, maskMats.face, moving ? null : depthMats.face], [cap, cap.material, maskMats.cap, moving ? null : depthMats.cap]);
  g.add(face, cap);
  return g;
}

// ---------------------------------------------------------------- CAD parts
function cadGeometry(p) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, p.posOffset, p.posCount * 3), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, p.idxOffset, p.idxCount), 1));
  g.computeVertexNormals();
  return g;
}
const valves = Object.fromEntries(man.parts.filter((p) => p.valve).map((p) => [p.valve, {
  tip: new THREE.Vector3(...p.tip), dir: new THREE.Vector3(...p.dir), head: new THREE.Vector3(...p.head),
}]));
const plugTips = Object.fromEntries(man.parts.filter((p) => p.plug).map((p) => [p.plug, new THREE.Vector3(...p.tip)]));
const shapes = man.parts.find((p) => p.shapes).shapes;
const movers = []; // { obj, key, role, part }
// Coming apart: how many steps each part lifts off along its own bore (0 stays with the case).
const LEVELS = [
  [4, /Rocker Box Cover Front|Rocker Box Cover Screw|Gasket Rocker Cover Screw|Rocker Cover Gasket|PCV Valve/],
  [3, /Rocker Cover Inner|Rocker Box Bolt|Rocker Box Rocker Arm Fastener|Rocker Box Screw|Rocker Box Cover To Cylinder Head Gasket|Rocker Arm/],
  [2, /Cylinder Head|Exhaust|Header Nut|Intake|Bolt Hex Head|Upper Push Rod Cover|Spark Plug|Valve|Collar|Keeper/],
  [1, /Cylinder with Dowels|Cylinder Base Gasket|Pushrod Cover/],
];
const exploders = []; // static parts: { obj, level, axis }
function explodeInfo(p, geometry) {
  const text = `${p.path ?? ''} ${p.name ?? ''}`;
  const level = (LEVELS.find(([, re]) => re.test(text)) ?? [0])[0];
  geometry.computeBoundingBox();
  const z = (geometry.boundingBox.min.z + geometry.boundingBox.max.z) / 2;
  return { level, axis: z >= 0 ? CYL.F.axis : CYL.R.axis };
}
for (const p of man.parts) {
  if (!p.role) continue;
  const geometry = cadGeometry(p);
  let obj;
  if (p.role === 'static' || p.role === 'plug') obj = cutSolid(geometry, false);
  else if (p.role === 'spring' || p.role === 'valve') obj = cutSolid(geometry, true);
  else if (p.role === 'pushrod') continue; // on the cam side of the cut
  else {
    obj = new THREE.Mesh(geometry, mats.movingWhole); // rockers: mostly on the cam side, kept whole to show them rock
    swaps.push([obj, obj.material, maskMats.whole, null]);
  }
  scene.add(obj);
  const ex = explodeInfo(p, geometry);
  if (p.role !== 'static' && p.role !== 'plug') {
    obj.matrixAutoUpdate = false;
    obj.traverse((o) => (o.matrixAutoUpdate = false));
    obj.userData.explode = ex;
    movers.push({ obj, part: p });
  } else exploders.push({ obj, ...ex });
}

// ---------------------------------------------------------------- modelled bottom end
const SHAPE_SEG = 48;
/** Shape from [z, y] rings (about the crank), extruded along world x from x0 to x1. */
function extrude(polys, x0, x1) {
  const shapesOut = polys.map(({ outer, holes }) => {
    const s = new THREE.Shape(outer.map(([z, y]) => new THREE.Vector2(-z, y)));
    s.holes = holes.map((h) => new THREE.Path(h.map(([z, y]) => new THREE.Vector2(-z, y))));
    return s;
  });
  const g = new THREE.ExtrudeGeometry(shapesOut, { depth: x1 - x0, bevelEnabled: false, curveSegments: SHAPE_SEG });
  g.rotateY(Math.PI / 2); // shape (-z, y), extrusion -> +x
  g.translate(x0, 0, 0);
  return g;
}
function circle(r, cy = 0, n = 64) {
  return Array.from({ length: n }, (_, i) => [r * Math.sin((i / n) * 2 * Math.PI), cy + r * Math.cos((i / n) * 2 * Math.PI)]);
}

// Crankcase: the far (left) half, split on the bore plane like the real cases.
const caseGroup = new THREE.Group();
caseGroup.position.copy(CR);
caseGroup.add(cutSolid(extrude(shapes.case, -60, 78), false));
caseGroup.add(cutSolid(extrude(shapes.caseBack, 80, 92), false)); // a gap, so the wall's far end shows as cut
scene.add(caseGroup);

// Crank: flywheels either side of the rods, crankpin through both, mainshaft.
const crank = new THREE.Group();
crank.position.copy(CR);
crank.add(cutSolid(extrude(shapes.flywheel, 22, 52), true));
crank.add(cutSolid(extrude(shapes.flywheel, -52, -22), true));
const pinGeo = new THREE.CylinderGeometry(18.5, 18.5, 104, 40).rotateZ(Math.PI / 2);
pinGeo.translate(0, R, 0);
crank.add(cutSolid(pinGeo, true));
crank.add(cutSolid(new THREE.CylinderGeometry(22, 22, 40, 40).rotateZ(Math.PI / 2).translate(70, 0, 0), true));
scene.add(crank);

// Rods (big end at the origin, small end up +y): the rear's blade runs inside the front's fork.
function rodOutline(L, R1, R2, w1, w2) {
  const pts = [];
  const h1 = Math.sqrt(R1 * R1 - w1 * w1);
  const h2 = Math.sqrt(R2 * R2 - w2 * w2);
  const a0 = Math.atan2(h1, w1);
  for (let i = 0; i <= 40; i++) {
    const a = a0 - (i / 40) * (2 * Math.PI - 2 * (Math.PI / 2 - a0)) ;
    pts.push([R1 * Math.cos(a), R1 * Math.sin(a)]);
  }
  const b0 = Math.atan2(-h2, -w2);
  const b1 = Math.atan2(-h2, w2) - 2 * Math.PI;
  for (let i = 0; i <= 32; i++) {
    const b = b0 + (i / 32) * (b1 - b0);
    pts.push([R2 * Math.cos(b), L + R2 * Math.sin(b)]);
  }
  return pts;
}
// rodOutline gives [x, y] with x across the rod; the extruder wants [z, y]: same thing here.
const ROD = { outer: rodOutline(E.rod, 31, 14, 11, 7), holes: [circle(19.5, 0, 48).reverse(), circle(11.5, E.rod, 32).reverse()] };
const blade = cutSolid(extrude([ROD], -9, 9), true);
const fork = new THREE.Group();
{
  // single beam above the big end, then two prongs either side of the blade
  const FORK_Y = 45;
  const beam = { outer: rodOutline(E.rod - FORK_Y, 11, 14, 9.6, 7).map(([x, y]) => [x, y + FORK_Y]), holes: [circle(11.5, E.rod, 32).reverse()] };
  fork.add(cutSolid(extrude([beam], -9, 9), true));
  fork.add(cutSolid(extrude([{ outer: [[-10, 33], [10, 33], [10, 47], [-10, 47]], holes: [] }], -22, 22), true));
  const ring = { outer: circle(31, 0, 48).reverse(), holes: [circle(19.5, 0, 48)] };
  const web = { outer: [[-12, 24], [12, 24], [10, 40], [-10, 40]], holes: [] };
  for (const [x0, x1] of [[10, 22], [-22, -10]]) {
    fork.add(cutSolid(extrude([ring], x0, x1), true));
    fork.add(cutSolid(extrude([web], x0, x1), true));
  }
}
const rods = { F: fork, R: blade };

// Pistons: hollow, ring grooves, domed crown; local +y = bore axis, origin at the wrist pin.
const CROWN = E.crownAtTdc - (E.rod + R); // crown height above the wrist pin
function pistonGeometry() {
  const r = E.bore / 2 - 0.4;
  const p = [[0, CROWN + 3], [r * 0.5, CROWN + 2.2], [r - 3, CROWN], [r, CROWN - 1]];
  const grooves = [CROWN - 7, CROWN - 12, CROWN - 17];
  for (const g of grooves) p.push([r, g + 1.2], [r - 3, g + 1.2], [r - 3, g - 1.2], [r, g - 1.2]);
  p.push([r, -46], [r - 5, -46], [r - 5, CROWN - 22], [r - 12, CROWN - 9], [0, CROWN - 9]);
  return new THREE.LatheGeometry(p.reverse().map(([x, y]) => new THREE.Vector2(x, y)), 72);
}
const pistonGeo = pistonGeometry();
const pistons = {};
const gas = {};
for (const [k, c] of Object.entries(CYL)) {
  const g = new THREE.Group();
  g.add(cutSolid(pistonGeo, true));
  g.add(cutSolid(new THREE.CylinderGeometry(11, 11, 70, 32).rotateZ(Math.PI / 2), true));
  g.add(cutSolid(new THREE.CylinderGeometry(17, 17, 28, 32).rotateZ(Math.PI / 2).translate(25, 0, 0), true));
  g.rotation.x = c.sign * HALF;
  scene.add(g);
  pistons[k] = g;
  scene.add(rods[k]);
  rods[k].matrixAutoUpdate = false;
  rods[k].traverse((o) => (o.matrixAutoUpdate = false));
}

// ---------------------------------------------------------------- gas
const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 3.7) + 0.15 * vnoise(p * 4.3 + 7.1); }
`;
const color = (hex) => new THREE.Color(hex);
function gasMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uBase: { value: color(COL.charge) }, uBaseA: { value: 0 },
      uFlameC: { value: new THREE.Vector3() }, uFlameR: { value: 0 }, uFlameA: { value: 0 }, uCool: { value: 0 },
      uCore: { value: color(COL.flameCore) }, uFlame: { value: color(COL.flame) }, uBurn: { value: color(COL.burn) },
      uSwirl: { value: new THREE.Vector2() },
      uMask: { value: maskTarget.texture }, uRes: { value: new THREE.Vector2(W, H) },
      uCrank: { value: new THREE.Vector2(CR.z, CR.y) }, uAxis: { value: new THREE.Vector2() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBase, uCore, uFlame, uBurn, uFlameC;
      uniform float uBaseA, uFlameR, uFlameA, uCool;
      uniform vec2 uSwirl, uRes, uCrank, uAxis;
      uniform sampler2D uMask;
      varying vec3 vW;
      ${NOISE}
      void main() {
        if (texture2D(uMask, gl_FragCoord.xy / uRes).r > 0.5) discard;
        vec2 p = vW.zy;
        // keep to the bore and the combustion chamber (a shallow dome above the deck)
        vec2 q = p - uCrank;
        float t = dot(q, uAxis), w = dot(q, vec2(uAxis.y, -uAxis.x)) / ${(E.bore / 2).toFixed(2)};
        if (abs(w) > 1.0 || t > ${DECK.toFixed(1)} + 22.0 * sqrt(max(0.0, 1.0 - w * w))) discard;
        float n = fbm(p * 0.045 + uSwirl);
        float d = distance(p, uFlameC.zy) + (n - 0.5) * 26.0;
        float burnt = 1.0 - smoothstep(uFlameR - 10.0, uFlameR + 6.0, d);
        float x = clamp(d / max(uFlameR, 1.0), 0.0, 1.0);
        vec3 hot = mix(uCore, uFlame, smoothstep(0.0, 0.55, x));
        hot = mix(hot, uBurn, smoothstep(0.45, 1.0, x));
        hot = mix(hot, uBurn, uCool);
        vec3 c = mix(uBase, hot, burnt);
        float a = mix(uBaseA, uFlameA, burnt) * (0.78 + 0.44 * n);
        gl_FragColor = vec4(c, a);
      }`,
  });
}
const DECK = 256; // head gasket, along the bore axis from the crank
const quadGeo = new THREE.PlaneGeometry(1, 1).rotateY(-Math.PI / 2);
for (const [k, c] of Object.entries(CYL)) {
  const m = new THREE.Mesh(quadGeo, gasMaterial());
  m.position.x = 0.6;
  m.material.uniforms.uAxis.value.set(c.axis.z, c.axis.y);
  const holder = new THREE.Group();
  holder.position.copy(CR);
  holder.rotation.x = c.sign * HALF;
  holder.add(m);
  scene.add(holder);
  gas[k] = m;
}

// Port flow, drawn like the PAPR card's airflow: faint guide lines with glowing chevrons running
// along them. Sprites sit just behind the cut, so the metal mask hides them inside the head.
const MAX_P = 1600;
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_P * 3), 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_P * 4), 4));
pGeo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(MAX_P), 1));
pGeo.setAttribute('angle', new THREE.BufferAttribute(new Float32Array(MAX_P), 1));
pGeo.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(MAX_P), 1));
const pMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { uScale: { value: O.supersample * V.scale }, uMask: { value: maskTarget.texture }, uRes: { value: new THREE.Vector2(W, H) } },
  vertexShader: /* glsl */ `
    attribute vec4 color; attribute float size, angle, kind; uniform float uScale;
    varying vec4 vC; varying float vA, vK, vS;
    void main() {
      vC = color; vA = angle; vK = kind; vS = size;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = size * uScale;
    }`,
  fragmentShader: /* glsl */ `
    varying vec4 vC; varying float vA, vK, vS; uniform sampler2D uMask; uniform vec2 uRes;
    float edge(vec2 p, vec2 a, vec2 b) { return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / length(b - a); }
    float tri(vec2 p, vec2 a, vec2 b, vec2 c, float aa) {
      float e = min(min(edge(p, a, b), edge(p, b, c)), edge(p, c, a));
      return clamp(e / aa + 0.5, 0.0, 1.0);
    }
    void main() {
      if (texture2D(uMask, gl_FragCoord.xy / uRes).r > 0.5) discard;
      vec2 q = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
      float r = length(q) * 2.0;
      if (r > 1.0) discard;
      float a;
      if (vK < 0.5) a = smoothstep(1.0, 0.25, r); // soft dot (spark glow, guide lines)
      else {
        // the PAPR arrowhead (M-5.5,-4 L5,0 L-5.5,4 L-3,0 Z) in a 16-unit sprite, plus its glow
        vec2 p = mat2(cos(vA), -sin(vA), sin(vA), cos(vA)) * q * 16.0;
        float aa = 16.0 / (vS * 2.0);
        float arrow = max(tri(p, vec2(-5.5, -4.0), vec2(5.0, 0.0), vec2(-3.0, 0.0), aa), tri(p, vec2(-3.0, 0.0), vec2(5.0, 0.0), vec2(-5.5, 4.0), aa));
        float glow = 0.35 * smoothstep(0.75, 0.0, r);
        a = max(arrow, glow);
      }
      gl_FragColor = vec4(vC.rgb, vC.a * a);
    }`,
});
const points = new THREE.Points(pGeo, pMat);
points.frustumCulled = false;
scene.add(points);

// ---------------------------------------------------------------- motion
const mod = (a, n) => ((a % n) + n) % n;
function lift(c, [open, close]) {
  const x = (mod(c - open, 720)) / (close - open);
  return x >= 0 && x <= 1 ? E.valveLift * Math.pow(Math.sin(Math.PI * x), 1.4) : 0;
}
const rot = (angle, pivot) => new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)
  .multiply(new THREE.Matrix4().makeRotationX(angle))
  .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
function rockerAngle(v, pivot, l) {
  const r = v.tip.clone().sub(pivot);
  const lever = new THREE.Vector3(0, -r.z, r.y).dot(v.dir);
  return l / lever;
}
let explodeDistance = 0; // mm per level, for the pose being drawn
function setMatrix(obj, m) {
  const ex = obj.userData.explode;
  if (ex && ex.level && explodeDistance) {
    const d = ex.axis.clone().multiplyScalar(ex.level * explodeDistance);
    m = new THREE.Matrix4().makeTranslation(d.x, d.y, d.z).multiply(m);
  }
  obj.matrix.copy(m);
  obj.matrixWorldNeedsUpdate = true;
  obj.traverse((o) => { if (o !== obj) o.matrixWorldNeedsUpdate = true; });
}

function pathLength(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return total;
}
function pathPoint(path, s) {
  const seg = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) { const l = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); seg.push(l); total += l; }
  let d = s * total;
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i] || i === seg.length - 1) {
      const t = Math.min(1, d / seg[i]);
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t];
    }
    d -= seg[i];
  }
  return path[path.length - 1];
}

const state = window.__state = {};
function pose(theta, opts = {}) {
  // coming apart: 0 = assembled, 1 = fully apart
  explodeDistance = E.explodeStep * (opts.explode ?? 0);
  for (const { obj, level, axis } of exploders) obj.position.copy(axis).multiplyScalar(level * explodeDistance);
  // crank
  const beta = HALF + theta * DEG;
  crank.rotation.x = beta;
  const pin = CR.clone().add(new THREE.Vector3(0, R * Math.cos(beta), R * Math.sin(beta)));
  let pi = 0;
  const pPos = pGeo.attributes.position.array;
  const pCol = pGeo.attributes.color.array;
  const pSize = pGeo.attributes.size.array;
  const pAng = pGeo.attributes.angle.array;
  const pKind = pGeo.attributes.kind.array;
  const puff = (z, y, col, a, size, angle = null) => {
    if (pi >= MAX_P || a <= 0.003) return;
    pPos.set([1.2, y, z], pi * 3);
    pCol.set([col.r, col.g, col.b, a], pi * 4);
    pAng[pi] = angle ?? 0;
    pKind[pi] = angle === null ? 0 : 1;
    pSize[pi++] = size;
  };
  for (const [k, c] of Object.entries(CYL)) {
    const phi = beta - c.sign * HALF; // crank angle off this bore's axis
    const s = R * Math.cos(phi) + Math.sqrt(E.rod ** 2 - (R * Math.sin(phi)) ** 2);
    const wrist = CR.clone().addScaledVector(c.axis, s);
    pistons[k].position.copy(wrist);
    const d = wrist.clone().sub(pin);
    const m = new THREE.Matrix4().makeTranslation(pin.x, pin.y, pin.z).multiply(new THREE.Matrix4().makeRotationX(Math.atan2(d.z, d.y)));
    setMatrix(rods[k], m);
    // four-stroke cycle angle: 0 = this cylinder's firing TDC
    const cyc = mod(theta - c.offset, 720);
    state[k] = { cyc, s };
    // valvetrain
    for (const kind of ['i', 'e']) {
      const key = kind + k;
      const v = valves[key];
      const l = opts.noLift ? 0 : lift(cyc, kind === 'i' ? E.intake : E.exhaust);
      for (const mv of movers) {
        const p = mv.part;
        if (p.key !== key) continue;
        if (p.role === 'valve') setMatrix(mv.obj, new THREE.Matrix4().makeTranslation(v.dir.x * l, v.dir.y * l, v.dir.z * l));
        else if (p.role === 'spring') {
          const b = new THREE.Vector3(...p.base);
          const f = (p.length - l) / p.length;
          const S = new THREE.Matrix4().set(
            1 + (f - 1) * v.dir.x * v.dir.x, (f - 1) * v.dir.x * v.dir.y, (f - 1) * v.dir.x * v.dir.z, 0,
            (f - 1) * v.dir.y * v.dir.x, 1 + (f - 1) * v.dir.y * v.dir.y, (f - 1) * v.dir.y * v.dir.z, 0,
            (f - 1) * v.dir.z * v.dir.x, (f - 1) * v.dir.z * v.dir.y, 1 + (f - 1) * v.dir.z * v.dir.z, 0,
            0, 0, 0, 1);
          setMatrix(mv.obj, new THREE.Matrix4().makeTranslation(b.x, b.y, b.z).multiply(S).multiply(new THREE.Matrix4().makeTranslation(-b.x, -b.y, -b.z)));
        } else if (p.role === 'rocker') {
          const piv = new THREE.Vector3(...p.pivot);
          setMatrix(mv.obj, rot(rockerAngle(v, piv, l), piv));
        } else if (p.role === 'pushrod') {
          const rocker = movers.find((o) => o.part.role === 'rocker' && o.part.key === key).part;
          const piv = new THREE.Vector3(...rocker.pivot);
          const top = new THREE.Vector3(...p.top);
          const moved = top.clone().applyMatrix4(rot(rockerAngle(v, piv, l), piv));
          const ax = new THREE.Vector3(...p.axis);
          const t = moved.sub(top).dot(ax);
          setMatrix(mv.obj, new THREE.Matrix4().makeTranslation(ax.x * t, ax.y * t, ax.z * t));
        }
      }
    }
    if (!opts.noGas) gasPose(k, c, cyc, s, puff);
  }
  for (let i = pi; i < MAX_P; i++) pCol[i * 4 + 3] = 0;
  for (const a of Object.values(pGeo.attributes)) a.needsUpdate = true;
  pGeo.setDrawRange(0, MAX_P);
}

const C = {
  charge: color(COL.charge), intake: color(COL.intakeFlow), exhaust: color(COL.exhaustFlow), gasExhaust: color(COL.exhaust), core: color(COL.flameCore), flame: color(COL.flame), burn: color(COL.burn),
};
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function gasPose(k, c, cyc, s, puff) {
  const g = gas[k];
  const u = g.material.uniforms;
  const crown = s + (E.crownAtTdc - E.rod - R) + 2;
  const roof = 330;
  g.position.y = (crown + roof) / 2;
  g.scale.set(1, roof - crown, E.bore + 24);
  u.uSwirl.value.set(cyc * 0.004 * c.sign, -cyc * 0.006);
  // what is in the cylinder through the cycle (cyc 0 = firing TDC)
  const [io, ic] = E.intake;
  const [eo, ec] = E.exhaust;
  const sparkAt = E.spark;
  // fresh charge: drawn in on intake, squeezed (denser, lighter) on compression, burnt from the plug outward
  let chargeA = 0;
  if (cyc >= io - 10) chargeA = 0.5 * smooth(io - 10, io + 110, cyc) + 0.35 * smooth(ic - 20, sparkAt, cyc);
  else if (cyc < 90) chargeA = 0.85;
  u.uBase.value.copy(C.charge).lerp(new THREE.Color('#93e2ff'), smooth(ic, sparkAt, cyc));
  // burnt gas: flame front from the plug, cooling on the power stroke, greying and emptying on exhaust
  const since = mod(cyc - sparkAt, 720);
  const evo = mod(eo - sparkAt, 720);
  const evc = mod(ec - sparkAt, 720);
  let flameA = 0;
  if (since <= evc + 20) flameA = 0.92 * (1 - smooth(evo, evc + 10, since));
  u.uFlameR.value = since <= evc + 20 ? 4 + 240 * smooth(0, 70, since) : -60;
  u.uCool.value = smooth(25, 150, since);
  u.uBurn.value.copy(C.burn).lerp(C.gasExhaust, smooth(evo - 10, evo + 90, since));
  u.uBaseA.value = chargeA;
  u.uFlameC.value.copy(plugTips[k]);
  u.uFlameA.value = flameA;

  // spark
  const sp = mod(cyc - sparkAt, 720);
  if (sp < 22) {
    const t = plugTips[k];
    const a = 1 - sp / 22;
    puff(t.z, t.y, C.core, a, 26);
    puff(t.z, t.y, C.flame, 0.8 * a, 70);
  }
  // intake: from the throttle body (between the heads) down the port and past the valve;
  // exhaust: out past the valve, through the port and away from the head
  const sgn = c.sign;
  const v = valves['i' + k];
  const ve = valves['e' + k];
  const flows = [
    { path: [[0, 312], [sgn * 30, 300], [sgn * 58, 284], [v.head.z, v.head.y + 6], [v.head.z + sgn * 2, v.head.y - 30]],
      valve: E.intake, color: C.intake, n: 5 },
    { path: [[ve.head.z - sgn * 10, ve.head.y - 14], [ve.head.z + sgn * 10, ve.head.y + 6], [sgn * 185, 232], [sgn * 225, 228], [sgn * 290, 226]],
      valve: E.exhaust, color: C.exhaust, n: 6 },
  ];
  const step = 720 / O.frames; // crank degrees per frame
  for (const f of flows) {
    const len = pathLength(f.path);
    for (let d = 0; d < len; d += 1.6) { // guide line
      const [z, y] = pathPoint(f.path, d / len);
      puff(z, y, f.color, 0.34, 2.8);
    }
    // Each arrow moves about a third of the gap to the next one per frame: much more and the frames
    // alias (like a wagon wheel) and the arrows seem to run backwards. An arrow shows only if the
    // valve was open when it set off, so each opening sends a visible pulse along the port.
    const perFrame = 0.36 / f.n;
    for (let j = 0; j < f.n; j++) {
      const ph = mod(j / f.n + (cyc / step) * perFrame, 1);
      const setOff = cyc - (ph / perFrame) * step;
      const on = Math.min(1, 2.5 * lift(setOff, f.valve) / E.valveLift);
      const [z, y] = pathPoint(f.path, ph);
      const [z2, y2] = pathPoint(f.path, Math.min(1, ph + 0.01));
      const [z1, y1] = pathPoint(f.path, Math.max(0, ph - 0.01));
      puff(z, y, f.color, on * smooth(0, 0.05, ph) * (1 - smooth(0.88, 1, ph)), 22, Math.atan2(y2 - y1, z2 - z1));
    }
  }
}

/** layer: 'full' (everything), 'static' (the engine that never moves) or 'moving' (the rest). */
window.renderFrame = (i, opts = {}) => {
  const layer = opts.layer ?? 'full';
  const theta = (i / O.frames) * 720;
  // zoom about the crank: one zoom for every layer, so the engine never changes size
  const z = opts.zoom ?? V.zoom ?? 1;
  camera.left = CR.z - V.crankPx[0] / (V.scale * z);
  camera.right = camera.left + O.width / (V.scale * z);
  camera.top = CR.y + V.crankPx[1] / (V.scale * z);
  camera.bottom = camera.top - O.height / (V.scale * z);
  camera.updateProjectionMatrix();
  pMat.uniforms.uScale.value = O.supersample * V.scale * z;
  pose(theta, opts);
  scene.updateMatrixWorld(true);
  const fx = [points, ...Object.values(gas)];
  for (const [m, , mask] of swaps) m.material = mask;
  for (const o of fx) o.visible = false;
  renderer.setRenderTarget(maskTarget);
  renderer.setClearColor(0x000000, 1);
  renderer.clear();
  renderer.render(scene, camera);
  for (const [m, normal, , depthOnly] of swaps) {
    m.visible = layer !== 'static' || !!depthOnly;
    m.material = layer === 'moving' && depthOnly ? depthOnly : normal;
  }
  for (const o of fx) o.visible = layer !== 'static';
  renderer.setRenderTarget(null);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png');
};
window.__ready = true;
