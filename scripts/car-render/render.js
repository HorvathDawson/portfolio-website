// Renders the Austin A40 from its CAD (meshes packed by scripts/car-render/pack-current.py)
// in the site's two art styles: white line art, and #361c7d fill with
// pink-purple-blue gradient lines. Driven by scripts/render-car.mjs in headless Chromium.
//
// ?mode=still      one frame from the configured camera
// ?mode=turntable  the car turns once on the spot
// ?mode=xray       the body fades to a ghost, showing frame, suspension and engine
// ?mode=exploded   the car comes apart in the units of the Onshape layouts, then settles back
// ?mode=drive      side view on a scrolling road, with a little body bob
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const params = new URLSearchParams(location.search);
const cfg = await (await fetch(params.get('config'))).json();
const mode = params.get('mode') ?? 'still';
const shot = cfg.shots[params.get('shot') ?? 'side'];
const FW = Number(params.get('w') ?? cfg.frameWidth);
const FH = Number(params.get('h') ?? cfg.frameHeight);
const N = mode === 'still' ? 1 : Number(params.get('frames') ?? 36);
// Draw only the first frames of the loop, e.g. the way out when the page plays them backwards for the way in.
const COUNT = Math.min(N, Number(params.get('only') ?? N));
const SS = 2;
const W = FW * SS;
const H = FH * SS;
const style = cfg.style;

// ---------- Model: CAD mm, z up, nose toward -y  ->  three: x forward, y up ----------

const basis = new THREE.Matrix4().set(0, -1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 0, 0, 0, 0, 1);
const groundZ = cfg.groundZ;
const midY = cfg.midY;
const toWorld = new THREE.Matrix4().multiplyMatrices(basis, new THREE.Matrix4().makeTranslation(0, -midY, -groundZ));

const wheelCentres = cfg.wheels.map((c) => new THREE.Vector3(...c).applyMatrix4(toWorld));
const scene = new THREE.Scene();
const groups = {};
const lines = [];
const bodyMat = new THREE.MeshStandardMaterial({ color: style.body, roughness: 0.75, metalness: 0.1 });
const normalMat = new THREE.MeshNormalMaterial();
// Scanned meshes write a low alpha in the normal pass, so the edge shader can trace them with their own
// thresholds. Each one gets its own value, so the seam between two panels is drawn even where they sit flush.
const scanNormalMats = {};
const scanNormalMat = (name) =>
  (scanNormalMats[name] ??= new THREE.MeshNormalMaterial({
    opacity: 0.03 * (Object.keys(scanNormalMats).length + 1),
    transparent: true,
    blending: THREE.NoBlending,
  }));
const depthOnlyMat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const lineMat = new LineMaterial({ color: '#ffffff', linewidth: 0.8 * SS });
lineMat.resolution.set(W, H);

for (const g of cfg.groups) {
  const geom = new STLLoader().parse(await (await fetch(`/${cfg.dir}/${g.name}.stl`)).arrayBuffer());
  // The CAD's wheels are not all mated at ride height: move a stray wheel (tyre, rim, hub) into line.
  for (const fix of cfg.wheelFixes ?? []) {
    const pos = geom.attributes.position;
    for (let j = 0; j < pos.count; j++) {
      const [x, y, z] = [pos.getX(j), pos.getY(j), pos.getZ(j)];
      if (Math.abs(x - fix.centre[0]) < fix.halfWidth && Math.hypot(y - fix.centre[1], z - fix.centre[2]) < fix.radius) pos.setZ(j, z + fix.dz);
    }
  }
  for (const cut of (cfg.cuts ?? []).filter((c) => c.group === g.name)) cutOut(geom, cut);
  geom.applyMatrix4(toWorld);
  for (const [k, part] of (g.split ? splitByWheel(geom) : [geom]).entries()) {
    addGroup(g.split ? `${g.name}${k}` : g.name, part, g);
  }
}
/**
 * Removes triangles (in CAD mm) inside a slab: a panel such as glass the scan caught.
 * The slab runs from p0 along dir in the y-z plane, with halfThick either side, and |x| < xMax.
 */
function cutOut(geom, cut) {
  const pos = geom.attributes.position.array;
  const len = Math.hypot(cut.dir[0], cut.dir[1]);
  const [dy, dz] = [cut.dir[0] / len, cut.dir[1] / len];
  const mid = (cut.along[0] + cut.along[1]) / 2;
  const half = (cut.along[1] - cut.along[0]) / 2;
  // Rounded corners when cut.round is set: a superellipse of that power over the x-along rectangle.
  const inside = (x, y, z) => {
    const along = (y - cut.p0[0]) * dy + (z - cut.p0[1]) * dz;
    const across = -(y - cut.p0[0]) * dz + (z - cut.p0[1]) * dy;
    if (Math.abs(across) > cut.halfThick) return false;
    return cut.round
      ? (Math.abs(x) / cut.xMax) ** cut.round + (Math.abs(along - mid) / half) ** cut.round < 1
      : Math.abs(x) < cut.xMax && Math.abs(along - mid) < half;
  };
  const keep = [];
  // Triangles on the cut's rim are split (4 ways, a few levels) so the rim follows the curve
  // instead of the scan's triangle edges.
  const visit = (a, b, c, depth) => {
    const ins = [a, b, c].map((p) => inside(...p));
    const centre = inside((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3);
    if (ins.every((v) => v === centre) || depth === 0) {
      if (!centre) keep.push(...a, ...b, ...c);
      return;
    }
    const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    const [ab, bc, ca] = [m(a, b), m(b, c), m(c, a)];
    visit(a, ab, ca, depth - 1);
    visit(ab, b, bc, depth - 1);
    visit(ca, bc, c, depth - 1);
    visit(ab, bc, ca, depth - 1);
  };
  for (let t = 0; t < pos.length; t += 9) {
    visit([pos[t], pos[t + 1], pos[t + 2]], [pos[t + 3], pos[t + 4], pos[t + 5]], [pos[t + 6], pos[t + 7], pos[t + 8]], cut.subdivide ?? 4);
  }
  geom.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  geom.deleteAttribute('normal');
  geom.computeVertexNormals();
}
function splitByWheel(geom) {
  // One piece per wheel: each triangle goes to the nearest wheel centre.
  const pos = geom.attributes.position.array;
  const buckets = wheelCentres.map(() => []);
  const c = new THREE.Vector3();
  for (let t = 0; t < pos.length; t += 9) {
    c.set((pos[t] + pos[t + 3] + pos[t + 6]) / 3, (pos[t + 1] + pos[t + 4] + pos[t + 7]) / 3, (pos[t + 2] + pos[t + 5] + pos[t + 8]) / 3);
    let best = 0;
    wheelCentres.forEach((w, k) => (c.distanceTo(w) < c.distanceTo(wheelCentres[best]) ? (best = k) : 0));
    for (let j = 0; j < 9; j++) buckets[best].push(pos[t + j]);
  }
  return buckets.map((b) => {
    const part = new THREE.BufferGeometry();
    part.setAttribute('position', new THREE.Float32BufferAttribute(b, 3));
    return part;
  });
}
function addGroup(name, geom, g) {
  const pivot = new THREE.Group();
  const holder = new THREE.Group();
  geom.computeBoundingBox();
  const centre = geom.boundingBox.getCenter(new THREE.Vector3());
  pivot.position.copy(centre);
  holder.position.copy(centre).negate();
  pivot.add(holder);
  scene.add(pivot);
  const shaded = toCreasedNormals(geom, THREE.MathUtils.degToRad(30));
  const mesh = new THREE.Mesh(shaded, bodyMat);
  holder.add(mesh);
  if (g.creases) {
    const edges = new THREE.EdgesGeometry(geom, g.creaseAngle ?? 35);
    const l = new LineSegments2(new LineSegmentsGeometry().setPositions(edges.attributes.position.array), lineMat);
    holder.add(l);
    lines.push(l);
  }
  groups[name] = { pivot, mesh, centre, cfg: g };
}
scene.add(new THREE.HemisphereLight(0xffffff, 0x2a1f6e, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
scene.add(sun);

// ---------- Motion per mode ----------

const ease = (u) => u * u * (3 - 2 * u);
const easeInOut = (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
function pose(i) {
  const u = N > 1 ? i / N : 0;
  for (const g of Object.values(groups)) {
    g.pivot.position.copy(g.centre);
    g.pivot.rotation.set(0, 0, 0);
  }
  scene.rotation.y = 0;
  scene.position.y = 0;
  if (mode === 'turntable') scene.rotation.y = -u * 2 * Math.PI;
  if (mode === 'exploded') {
    const v = cfg.explodes?.[params.get('variant')];
    if (v) {
      // Staged: out (0-45%), hold, back in reverse order (60-95%), hold closed.
      const out = Math.min(1, u / 0.45);
      const back = Math.min(1, Math.max(0, (u - 0.6) / 0.35));
      for (const g of Object.values(groups)) {
        const step = v.parts[g.cfg.name];
        if (!step) continue;
        const [a, b] = step.at;
        const kOut = easeInOut(Math.min(1, Math.max(0, (out - a) / (b - a))));
        // Reverse order on the way back: the last part out is the first part in.
        const kIn = easeInOut(Math.min(1, Math.max(0, (back - (1 - b)) / (b - a))));
        const k = kOut * (1 - kIn);
        const side = Math.sign(g.centre.z) || 1;
        const e = step.move;
        g.pivot.position.add(new THREE.Vector3(e[0], e[1], e[2] * side).multiplyScalar(k));
      }
    } else {
      // out, hold, back, hold
      const k = ease(Math.min(1, Math.max(0, u < 0.5 ? u / 0.3 : (0.8 - u) / 0.3)));
      for (const g of Object.values(groups)) {
        const e = g.cfg.explode;
        if (!e) continue;
        const side = Math.sign(g.centre.z) || 1;
        g.pivot.position.add(new THREE.Vector3(e[0], e[1], e[2] * side).multiplyScalar(k));
      }
    }
  }
  if (mode === 'drive') scene.position.y = 6 * Math.sin(u * 2 * Math.PI * 3);
  scene.updateMatrixWorld(true);
  return u;
}
function bodyAlpha(i) {
  if (mode !== 'xray') return 1;
  const u = N > 1 ? i / N : 0;
  // solid -> ghost -> hold -> solid
  return 1 - ease(Math.min(1, Math.max(0, u < 0.5 ? u / 0.3 : (0.85 - u) / 0.3)));
}

// ---------- Camera (perspective, fitted over all frames) ----------

const yaw = THREE.MathUtils.degToRad(shot.yaw);
const pitch = THREE.MathUtils.degToRad(shot.pitch);
const target = new THREE.Vector3(0, shot.targetY ?? 500, 0);
const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
const camera = new THREE.PerspectiveCamera(shot.fov ?? 30, FW / FH, 100, 40000);
camera.position.copy(dir).multiplyScalar(shot.distance ?? 9000).add(target);
camera.lookAt(target);
camera.updateMatrixWorld(true);
camera.updateProjectionMatrix();
sun.position.copy(camera.position).add(new THREE.Vector3(-3000, 6000, 0));
{
  const box = new THREE.Box2(new THREE.Vector2(Infinity, Infinity), new THREE.Vector2(-Infinity, -Infinity));
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i += Math.max(1, Math.floor(N / 24))) {
    pose(i);
    for (const g of Object.values(groups)) {
      const pos = g.mesh.geometry.attributes.position;
      const step = Math.max(1, Math.floor(pos.count / 3000));
      for (let j = 0; j < pos.count; j += step) {
        v.fromBufferAttribute(pos, j).applyMatrix4(g.mesh.matrixWorld).project(camera);
        box.expandByPoint(new THREE.Vector2(v.x, v.y));
      }
    }
  }
  const size = box.getSize(new THREE.Vector2());
  const c = box.getCenter(new THREE.Vector2());
  const full = { w: 10000, h: 10000 * (FH / FW) };
  let w = size.x * (1 + 2 * (shot.margin ?? 0.06)) * (full.w / 2);
  let h = size.y * (1 + 2 * (shot.margin ?? 0.06)) * (full.h / 2);
  if (w / h > FW / FH) h = w * (FH / FW);
  else w = h * (FW / FH);
  camera.setViewOffset(full.w, full.h, ((c.x + 1) / 2) * full.w - w / 2, ((1 - c.y) / 2) * full.h - h / 2, w, h);
}

// ---------- Passes ----------

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.setClearColor(0x000000, 0);
renderer.autoClear = false;
document.body.appendChild(renderer.domElement);

const depthTexture = new THREE.DepthTexture(W, H, THREE.FloatType);
const normalTarget = new THREE.WebGLRenderTarget(W, H, { depthTexture, type: THREE.HalfFloatType });
const edgeQuad = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({
    uniforms: {
      tNormal: { value: normalTarget.texture },
      tDepth: { value: depthTexture },
      texel: { value: new THREE.Vector2(1 / W, 1 / H) },
      near: { value: camera.near },
      far: { value: camera.far },
      edgeDepth: { value: cfg.edgeDepth ?? 60 },
      normalEdge: { value: cfg.normalEdge ?? 0.5 },
      scanDepth: { value: cfg.scanEdgeDepth ?? cfg.edgeDepth ?? 60 },
      scanNormal: { value: cfg.scanNormalEdge ?? cfg.normalEdge ?? 0.5 },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D tNormal; uniform sampler2D tDepth; uniform vec2 texel; varying vec2 vUv;
      uniform float near; uniform float far; uniform float edgeDepth; uniform float normalEdge;
      uniform float scanDepth; uniform float scanNormal;
      float lin(float d) { return (near * far) / (far - d * (far - near)); }
      void main() {
        float d = texture2D(tDepth, vUv).r;
        vec4 nc = texture2D(tNormal, vUv);
        vec3 n = nc.rgb;
        float e = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 o = texel * (i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1));
          float d2 = texture2D(tDepth, vUv + o).r;
          vec4 nc2 = texture2D(tNormal, vUv + o);
          vec3 n2 = nc2.rgb;
          bool scan = min(nc.a, nc2.a) < 0.5;
          float ed = scan ? scanDepth : edgeDepth;
          float ne = scan ? scanNormal : normalEdge;
          e = max(e, smoothstep(ed * 0.5, ed, abs(lin(d) - lin(d2))));
          if (max(nc.a, nc2.a) < 0.5) e = max(e, step(0.015, abs(nc.a - nc2.a)));
          e = max(e, smoothstep(ne, ne + 0.25, length(n - n2)) * step(d, 0.999999));
        }
        gl_FragColor = vec4(vec3(e), e);
      }`,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  }),
);
const quadScene = new THREE.Scene();
quadScene.add(edgeQuad);
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

function show(names) {
  for (const [n, g] of Object.entries(groups)) g.pivot.visible = !names || names.includes(n);
}
const allNames = Object.keys(groups);
const chassisNames = allNames.filter((n) => n !== 'body');

/** White line art of the visible groups, into a frame-sized canvas. */
function lineArt(names) {
  show(names);
  for (const l of lines) l.visible = false;
  for (const g of Object.values(groups)) {
    g.mesh.userData.mat = g.mesh.material;
    g.mesh.material = g.cfg.scan ? scanNormalMat(g.cfg.name) : normalMat;
  }
  renderer.setRenderTarget(normalTarget);
  renderer.clear();
  renderer.render(scene, camera);
  for (const g of Object.values(groups)) g.mesh.material = g.mesh.userData.mat;
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(quadScene, quadCam);
  renderer.clearDepth();
  scene.overrideMaterial = depthOnlyMat;
  for (const l of lines) l.visible = true;
  renderer.render(scene, camera);
  scene.overrideMaterial = null;
  show(null);
  const c = canvas(FW, FH);
  c.ctx.drawImage(renderer.domElement, 0, 0, FW, FH);
  return despeckle(c);
}
/** Drops specks: connected bits of line smaller than cfg.minSpeck pixels (scan noise, not edges). */
function despeckle(c) {
  const min = cfg.minSpeck ?? 0;
  if (!min) return c;
  const img = c.ctx.getImageData(0, 0, FW, FH);
  const d = img.data;
  const seen = new Uint8Array(FW * FH);
  const stack = [];
  const comp = [];
  for (let p = 0; p < FW * FH; p++) {
    if (seen[p] || d[p * 4 + 3] < 12) continue;
    comp.length = 0;
    stack.push(p);
    seen[p] = 1;
    while (stack.length) {
      const q = stack.pop();
      comp.push(q);
      const x = q % FW;
      const y = (q - x) / FW;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= FW || ny >= FH) continue;
          const n = ny * FW + nx;
          if (!seen[n] && d[n * 4 + 3] >= 12) {
            seen[n] = 1;
            stack.push(n);
          }
        }
      }
    }
    if (comp.length < min) for (const q of comp) d[q * 4 + 3] = 0;
  }
  c.ctx.putImageData(img, 0, 0);
  return c;
}
function fills(names) {
  show(names);
  for (const l of lines) l.visible = false;
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(scene, camera);
  for (const l of lines) l.visible = true;
  show(null);
  const c = canvas(FW, FH);
  c.ctx.drawImage(renderer.domElement, 0, 0, FW, FH);
  return c;
}
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
}

// ---------- Ground ----------

function project(x, y, z) {
  const p = new THREE.Vector3(x, y, z).project(camera);
  return [((p.x + 1) / 2) * FW, ((1 - p.y) / 2) * FH];
}
function drawGround(ctx, u) {
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  // Contact line of the near-side tyres, a little longer than the car.
  const len = 2000;
  const zNear = Math.sign(Math.cos(yaw) || 1) * 640;
  const a = project(-len, 0, zNear);
  const b = project(len, 0, zNear);
  const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.7)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.strokeStyle = g;
  ctx.beginPath();
  if (mode === 'turntable') {
    // A faint turntable disc instead of a road line.
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    for (let k = 0; k <= 96; k++) {
      const t = (k / 96) * 2 * Math.PI;
      ctx[k ? 'lineTo' : 'moveTo'](...project(1950 * Math.cos(t), 0, 1950 * Math.sin(t)));
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  if (mode === 'drive') {
    // Dashes scroll backwards; one full spacing per loop so it repeats cleanly.
    const spacing = 900;
    const shift = (u * spacing * 3) % spacing;
    for (let x = -len + spacing - shift; x < len; x += spacing) {
      ctx.moveTo(...project(x, 0, zNear + 300));
      ctx.lineTo(...project(x - 350, 0, zNear + 300));
    }
  }
  ctx.stroke();
  ctx.restore();
}

// ---------- Frames ----------

const cols = Number(params.get('cols') ?? Math.min(COUNT, Math.max(1, Math.floor(8192 / FW))));
const rows = Math.ceil(COUNT / cols);
const outSheet = canvas(FW * cols, FH * rows);
const colSheet = canvas(FW * cols, FH * rows);
const gradient = (ctx) => {
  const g = ctx.createLinearGradient(0, 0, FW, 0);
  style.gradient.forEach((c, k) => g.addColorStop(k / (style.gradient.length - 1), c));
  return g;
};
function tint(c) {
  c.ctx.globalCompositeOperation = 'source-in';
  c.ctx.fillStyle = gradient(c.ctx);
  c.ctx.fillRect(0, 0, FW, FH);
  c.ctx.globalCompositeOperation = 'source-over';
  return c;
}

for (let i = 0; i < COUNT; i++) {
  const u = pose(i);
  const a = bodyAlpha(i);
  const ox = (i % cols) * FW;
  const oy = Math.floor(i / cols) * FH;
  const solidFill = fills(allNames);
  const chassisFill = a < 1 ? fills(chassisNames) : null;
  // The ground line passes behind the car: cut the car's silhouette out of it.
  const ground = canvas(FW, FH);
  drawGround(ground.ctx, u);
  ground.ctx.globalCompositeOperation = 'destination-out';
  ground.ctx.globalAlpha = a;
  ground.ctx.drawImage(solidFill.c, 0, 0);
  if (chassisFill) {
    ground.ctx.globalAlpha = 1 - a;
    ground.ctx.drawImage(chassisFill.c, 0, 0);
  }
  ground.ctx.globalAlpha = 1;
  ground.ctx.globalCompositeOperation = 'source-over';

  // Line art: solid car, cross-faded to (chassis + ghost body) for x-ray.
  const solid = lineArt(allNames);
  const lineLayer = canvas(FW, FH);
  lineLayer.ctx.drawImage(ground.c, 0, 0);
  lineLayer.ctx.globalAlpha = a;
  lineLayer.ctx.drawImage(solid.c, 0, 0);
  if (a < 1) {
    lineLayer.ctx.globalAlpha = 1 - a;
    lineLayer.ctx.drawImage(lineArt(chassisNames).c, 0, 0);
    lineLayer.ctx.globalAlpha = (1 - a) * 0.35;
    lineLayer.ctx.drawImage(lineArt(['body']).c, 0, 0);
  }
  lineLayer.ctx.globalAlpha = 1;
  outSheet.ctx.drawImage(lineLayer.c, ox, oy);

  // Colour: purple fills (body fades out for x-ray) under the same lines, gradient-tinted.
  colSheet.ctx.globalAlpha = a;
  colSheet.ctx.drawImage(solidFill.c, ox, oy);
  if (chassisFill) {
    colSheet.ctx.globalAlpha = 1 - a;
    colSheet.ctx.drawImage(chassisFill.c, ox, oy);
  }
  colSheet.ctx.globalAlpha = 1;
  colSheet.ctx.drawImage(tint(lineLayer).c, ox, oy);
}

window.__result = {
  outline: outSheet.c.toDataURL('image/png'),
  colored: colSheet.c.toDataURL('image/png'),
  meta: { frames: N, cols, rows, frameWidth: FW, frameHeight: FH, mode },
};
