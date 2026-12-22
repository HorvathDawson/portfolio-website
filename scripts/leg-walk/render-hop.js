// Renders the OpenSim2Real monopod hopping round its post as two sprite sheets
// in the site's card style: white line art (at rest) and colour (on hover).
// Runs in headless Chromium, driven by scripts/render-leg-walk.mjs.
//
// The leg is three rigid links; the boom pitches about its hinge on the post as
// the hip rises and falls. The camera rides with the leg, so the floor turns
// under it. The picture is built in layers, back to front, because that is what
// lets the printed covers be drawn see-through over the motors and belts:
//   floor, post, boom, hip insides, hip covers, thigh insides, thigh covers, shin.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeHop } from './hop-motion.js';

const params = new URLSearchParams(location.search);
const cfg = await (await fetch(params.get('config'))).json();
const { frameWidth: FW, frameHeight: FH, fps } = cfg.output;
const style = cfg.style;
const SS = cfg.output.supersample ?? 3;
const W = FW * SS;
const H = FH * SS;
const PX = FW / 480; // line widths are given for a 480 px wide frame

// ---------- Model: CAD (mm) -> walk plane (x forward, y up, z along the boom, hip at 0) ----------

const v3 = (a) => new THREE.Vector3(...a);
const m = cfg.model;
const f = v3(m.forward).normalize();
const u = v3(m.up).normalize();
const s = new THREE.Vector3().crossVectors(f, u);
const basis = new THREE.Matrix4().set(f.x, f.y, f.z, 0, u.x, u.y, u.z, 0, s.x, s.y, s.z, 0, 0, 0, 0, 1);
const hip0 = v3(m.hipPivot).applyMatrix4(basis);
const toPlane = new THREE.Matrix4().makeTranslation(-hip0.x, -hip0.y, -hip0.z).multiply(basis);
const P = (a) => v3(a).applyMatrix4(toPlane);
const knee = P(m.kneePivot);
const foot = P(m.footTip);
const hub = P(m.hubPivot);
const groundY = P(m.groundPoint).y;
const L1 = Math.hypot(knee.x, knee.y);
const L2 = Math.hypot(foot.x - knee.x, foot.y - knee.y);
const L = L1 + L2;
const thigh0 = Math.atan2(knee.y, knee.x);
const shin0 = Math.atan2(foot.y - knee.y, foot.x - knee.x);
const trackR = foot.z - hub.z;

// ---------- Scene ----------

const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.setClearColor(0, 0);
renderer.autoClear = false;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const boomJoint = new THREE.Group();
boomJoint.position.copy(hub);
scene.add(boomJoint);
// The body can turn about the end of the boom (the project's "free hip" set-up;
// this CAD clamps it), which is what lets the leg pitch over forwards.
const boomEnd = P(m.boomEnd);
const bodyPitch = new THREE.Group();
bodyPitch.position.copy(boomEnd).sub(hub);
boomJoint.add(bodyPitch);
const base = new THREE.Group();
base.position.copy(boomEnd).negate();
bodyPitch.add(base);
const thighJoint = new THREE.Group();
base.add(thighJoint);
const kneeJoint = new THREE.Group();
kneeJoint.position.copy(knee);
thighJoint.add(kneeJoint);

/** Purple body, shaded in soft steps, with a rim light so edges lift off the dark card. */
const bodyMaterial = (dark, lit, rim) => new THREE.ShaderMaterial({
  uniforms: { dark: { value: new THREE.Color(dark) }, lit: { value: new THREE.Color(lit) }, rim: { value: new THREE.Color(rim) } },
  vertexShader: 'varying vec3 n; varying vec3 p; void main(){ n = normalMatrix * normal; vec4 q = modelViewMatrix * vec4(position,1.0); p = q.xyz; gl_Position = projectionMatrix * q; }',
  fragmentShader: `varying vec3 n; varying vec3 p; uniform vec3 dark; uniform vec3 lit; uniform vec3 rim;
    void main(){
      vec3 N = normalize(n); vec3 V = normalize(-p);
      if (dot(N, V) < 0.0) N = -N;
      float d = clamp(dot(N, normalize(vec3(-0.45, 0.8, 0.5))) * 0.5 + 0.5, 0.0, 1.0);
      vec3 c = mix(dark, lit, smoothstep(0.25, 0.95, d));
      c = mix(c, rim, 0.55 * pow(1.0 - max(dot(N, V), 0.0), 3.0));
      gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
    }`,
});
const col = style.colours;
const mats = {
  body: bodyMaterial(col.bodyDark, col.bodyLit, col.rim),
  drive: bodyMaterial(col.driveDark, col.driveLit, col.driveRim),
  belt: new THREE.MeshBasicMaterial({ color: col.belt }),
};
for (const k of ['body', 'drive', 'belt']) mats[k].side = THREE.DoubleSide;
const normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const creaseMat = new LineMaterial({ color: '#ffffff', linewidth: 1 });
creaseMat.resolution.set(W, H);

const layers = {}; // name -> { meshes, creases }
async function add(layer, file, mat, parent, offset = new THREE.Vector3(), creases = true) {
  const g = new STLLoader().parse(await (await fetch(`/scripts/leg-walk/model/${file}.stl`)).arrayBuffer());
  g.deleteAttribute('normal');
  g.applyMatrix4(toPlane).translate(-offset.x, -offset.y, -offset.z);
  const mesh = new THREE.Mesh(toCreasedNormals(g, THREE.MathUtils.degToRad(style.creaseAngle)), mats[mat]);
  parent.add(mesh);
  const l = (layers[layer] ??= { meshes: [], creases: [] });
  l.meshes.push(mesh);
  if (creases) {
    const e = new THREE.EdgesGeometry(mergeVertices(g, 0.01), style.creaseAngle);
    const lines = new LineSegments2(new LineSegmentsGeometry().setPositions(e.attributes.position.array), creaseMat);
    parent.add(lines);
    l.creases.push(lines);
  }
}
await Promise.all([
  add('post', 'post', 'body', scene, undefined, false),
  add('boom', 'boom', 'body', boomJoint, hub),
  add('hipIn', 'base-drive', 'drive', base, undefined, false),
  add('hipIn', 'base-belt', 'belt', base, undefined, false),
  add('hipCover', 'base-cover', 'body', base),
  add('thighIn', 'thigh-drive', 'drive', thighJoint, undefined, false),
  add('thighIn', 'thigh-belt', 'belt', thighJoint, undefined, false),
  add('thighCover', 'thigh-cover', 'body', thighJoint),
  add('shin', 'shin', 'body', kneeJoint, knee),
]);

// ---------- Motion ----------

const HOPS_PER_LAP = 24;
const strideLength = (2 * Math.PI * trackR) / HOPS_PER_LAP;
const hop = makeHop({ L, L1, L2, groundY, metre: 1000, fps, hop: cfg.hop, strideLength });
const played = cfg.motion === 'learning' ? hop.learningLoop(cfg.episodes) : hop.hopLoop();
const { loopTravel } = played;
// Poses that come round again (getting up, the clean hop) are drawn once and
// replayed. The episode counter is text on the page, so it isn't in the frames.
const frames = [];
const sequence = [];
const labels = []; // [step, text] wherever the counter changes
{
  const seen = new Map();
  const lap = (d) => ((d % strideLength) + strideLength * 1.001) % strideLength;
  played.frames.forEach((q, step) => {
    if (q.label && q.label !== labels.at(-1)?.[1]) labels.push([step, q.label]);
    const extras = style.trail || style.dust || style.force ? step : '';
    const key = [q.hipY / L, q.t1, q.t2, lap(q.travel) / L].map((n) => n.toFixed(3)).join() + extras + JSON.stringify([q.pitch?.toFixed(2), q.knocked && [q.knocked.n - Math.floor(q.travel / strideLength), q.knocked.lean], q.dissolve && [q.dissolve.w, step]]);
    if (!seen.has(key)) seen.set(key, frames.push(q) - 1);
    sequence.push(seen.get(key));
  });
}
const N = frames.length;

function boomPitchFor(y) {
  const rho = Math.hypot(hub.y, hub.z);
  const phi = Math.atan2(-hub.z, -hub.y);
  const a = Math.acos(THREE.MathUtils.clamp((y - hub.y) / rho, -1, 1));
  return [a - phi, -a - phi].map((t) => Math.atan2(Math.sin(t), Math.cos(t))).sort((p, q) => Math.abs(p) - Math.abs(q))[0];
}
let q0; // the pose being drawn
function pose(i, q = frames[i]) {
  q0 = q;
  boomJoint.rotation.x = boomPitchFor(q.hipY);
  bodyPitch.rotation.z = q.pitch;
  // The boom's tilt leans the leg a little out of its plane, so re-aim it until
  // the foot really is where the motion wants it (on the floor, not in it).
  let { t1, t2 } = q;
  let [x, y] = [q.fx, q.fy];
  for (let k = 0; ; k++) {
    thighJoint.rotation.z = t1 - thigh0 - q.pitch;
    kneeJoint.rotation.z = t2 - shin0 - (t1 - thigh0);
    scene.updateMatrixWorld(true);
    if (k === 3) break;
    const at = kneeJoint.localToWorld(foot.clone().sub(knee));
    x += q.fx - at.x;
    y += q.fy - at.y;
    ({ t1, t2 } = hop.ik(q.hipY, x, y));
  }
}

// ---------- Camera ----------

const c = cfg.camera;
const yaw = THREE.MathUtils.degToRad(c.yaw);
const pitch = THREE.MathUtils.degToRad(c.pitch);
const target = v3(c.target).multiplyScalar(L);
const camera = new THREE.PerspectiveCamera(c.fov, FW / FH, 0.1 * L, 40 * L);
camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(c.distance * L).add(target);
camera.lookAt(target);
camera.updateMatrixWorld(true);

// Zoom so the post, the ground under the foot and every pose of the leg just fit.
{
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  const grow = (p, mesh) => {
    const q = mesh ? p.clone().applyMatrix4(mesh.matrixWorld) : p.clone();
    q.project(camera);
    [q.x, q.y].forEach((n, k) => { lo[k] = Math.min(lo[k], n); hi[k] = Math.max(hi[k], n); });
  };
  const corners = (mesh) => {
    mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox;
    return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => new THREE.Vector3(k & 1 ? max.x : min.x, k & 2 ? max.y : min.y, k & 4 ? max.z : min.z));
  };
  const moving = ['hipCover', 'thighCover', 'shin'].flatMap((n) => layers[n].meshes.map((mesh) => [mesh, corners(mesh)]));
  if (c.showPost ?? true) for (const q of corners(layers.post.meshes[0])) grow(q);
  for (let i = 0; i < N; i++) {
    pose(i);
    for (const [mesh, box] of moving) for (const q of box) grow(q, mesh);
    if (frames[i].fy <= groundY + 1) grow(new THREE.Vector3(frames[i].fx, groundY - 0.05 * L, foot.z + 0.1 * L));
  }
  const [left, right, bottom, top] = c.margin; // fractions of the frame
  const full = { w: 10000, h: (10000 * FH) / FW };
  let w = ((hi[0] - lo[0]) * full.w) / 2 / (1 - left - right);
  let h = ((hi[1] - lo[1]) * full.h) / 2 / (1 - top - bottom);
  const cx = (((lo[0] + hi[0]) / 2 + 1) / 2) * full.w;
  const cy = ((1 - (lo[1] + hi[1]) / 2) / 2) * full.h;
  if (w / h > FW / FH) h = (w * FH) / FW;
  else w = (h * FW) / FH;
  camera.setViewOffset(full.w, full.h, cx - w * (0.5 + (left - right) / 2), cy - h * (0.5 + (top - bottom) / 2), w, h);
}

const project = (x, y, z) => {
  const p = new THREE.Vector3(x, y, z).project(camera);
  return [((p.x + 1) / 2) * FW, ((1 - p.y) / 2) * FH];
};
/** Point on the floor (or `y` above it) at angle phi round the post, radius r. */
const ring = (phi, r = trackR, y = groundY) => project(hub.x + r * Math.sin(phi), y, hub.z + r * Math.cos(phi));

// ---------- One layer -> a fill picture and a line mask ----------

const depthTexture = new THREE.DepthTexture(W, H, THREE.FloatType);
const target3 = new THREE.WebGLRenderTarget(W, H, { depthTexture, type: THREE.HalfFloatType });
const edgeMat = new THREE.ShaderMaterial({
  uniforms: {
    tN: { value: target3.texture }, tD: { value: depthTexture }, px: { value: new THREE.Vector2(1 / W, 1 / H) },
    near: { value: camera.near }, far: { value: camera.far }, edge: { value: 0.045 * L },
    wOut: { value: 1 }, wIn: { value: 1 }, inner: { value: 1 },
  },
  vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  // Silhouettes (against nothing) are drawn wOut wide, depth and normal steps wIn wide.
  fragmentShader: `uniform sampler2D tN, tD; uniform vec2 px; uniform float near, far, edge, wOut, wIn, inner; varying vec2 v;
    float lin(float d){ return (near * far) / (far - d * (far - near)); }
    void main(){
      float d = texture2D(tD, v).r; vec3 n = texture2D(tN, v).rgb; float z = lin(d);
      bool here = d < 0.99999; float e = 0.0;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 0.5235988; vec2 dir = vec2(cos(a), sin(a));
        if ((texture2D(tD, v + dir * px * wOut).r < 0.99999) != here) e = 1.0;
        if (here) {
          vec2 q = v + dir * px * wIn; float d2 = texture2D(tD, q).r;
          if (d2 < 0.99999) {
            e = max(e, inner * smoothstep(edge * 0.4, edge, abs(lin(d2) - z)));
            e = max(e, inner * smoothstep(0.35, 0.7, length(texture2D(tN, q).rgb - n)));
          }
        }
      }
      gl_FragColor = vec4(e);
    }`,
  depthTest: false, depthWrite: false, blending: THREE.NoBlending,
});
const quad = new THREE.Scene();
quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), edgeMat));
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

function makeCanvas(w = FW, h = FH) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const ctx = el.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}
function show(name, meshes, creases) {
  for (const [k, l] of Object.entries(layers)) {
    for (const o of l.meshes) o.visible = meshes && k === name;
    for (const o of l.creases) o.visible = creases && k === name;
  }
}
/** Draws a layer's lines (white) into ctx. */
function linesOf(ctx, name, { out = 1.5, inner = 0.8, alpha = 1, innerAlpha = 0.8 }) {
  show(name, true, false);
  scene.overrideMaterial = normalMat;
  renderer.setRenderTarget(target3);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.clear();
  edgeMat.uniforms.wOut.value = (out * PX * SS) / 2;
  edgeMat.uniforms.wIn.value = (inner * PX * SS) / 2;
  edgeMat.uniforms.inner.value = innerAlpha;
  renderer.render(quad, quadCam);
  if (layers[name].creases.length) {
    renderer.clearDepth();
    scene.overrideMaterial = depthMat;
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    show(name, false, true);
    creaseMat.linewidth = inner * PX * SS;
    const g = innerAlpha;
    creaseMat.color.setRGB(g, g, g);
    renderer.render(scene, camera);
  }
  scene.overrideMaterial = null;
  ctx.globalAlpha = alpha;
  ctx.drawImage(renderer.domElement, 0, 0, FW, FH);
  ctx.globalAlpha = 1;
}
function fillOf(ctx, name, alpha = 1) {
  show(name, true, false);
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(scene, camera);
  ctx.globalAlpha = alpha;
  ctx.drawImage(renderer.domElement, 0, 0, FW, FH);
  ctx.globalAlpha = 1;
}
/** Erases a layer's shape from ctx (what it hides behind it). */
function knockOut(ctx, name, amount) {
  ctx.globalCompositeOperation = 'destination-out';
  fillOf(ctx, name, amount);
  ctx.globalCompositeOperation = 'source-over';
}

// ---------- Floor, dust, trail, force arrow, belts (2D, in projected 3D) ----------

const CACTUS = ['...#...', '..###..', '..###.#', '#.###.#', '#.#####', '#####..', '..###..', '..###..', '..###..', '..###..'];

function polyline(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p) => ctx.lineTo(...p));
  ctx.stroke();
}

function drawFloor(ctx, i, ink) {
  const turn = q0.travel / trackR;
  const step = (2 * Math.PI) / HOPS_PER_LAP;
  const near = (phi) => Math.max(0, Math.cos(phi));
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  // Track: two rails, bright near the leg and fading round the back.
  const segs = 240;
  const rails = style.sleepers ? [[trackR + 0.09 * L, 0.55, 1], [trackR - 0.09 * L, 0.55, 1]] : [[trackR, 0.75, 1.3]];
  for (const [r, a, w] of rails) {
    ctx.lineWidth = w * PX;
    for (let k = 0; k < segs; k++) {
      const p = (k / segs) * 2 * Math.PI;
      const q = ((k + 1) / segs) * 2 * Math.PI;
      ctx.globalAlpha = a * (0.22 + 0.78 * near((p + q) / 2) ** 6);
      polyline(ctx, [ring(p, r), ring(q, r)]);
    }
  }
  // Sleepers, four per hop.
  ctx.lineWidth = 0.9 * PX;
  const shift = turn % (step / 4);
  for (let k = 0; style.sleepers && k < HOPS_PER_LAP * 4; k++) {
    const p = (k * step) / 4 - shift;
    ctx.globalAlpha = 0.32 * (0.15 + 0.85 * near(p) ** 6);
    polyline(ctx, [ring(p, trackR - 0.09 * L), ring(p, trackR + 0.09 * L)]);
  }
  // The post stands on a round pad.
  ctx.lineWidth = 0.9 * PX;
  ctx.globalAlpha = 0.5;
  polyline(ctx, Array.from({ length: 61 }, (_, k) => ring((k / 60) * 2 * Math.PI, 0.42 * L)));
}

/** Pixel cacti standing on the track, one per hop, right where the leg is in the air. */
function drawCacti(ctx, i, ink) {
  if (!style.cacti) return;
  const step = (2 * Math.PI) / HOPS_PER_LAP;
  const turn = (q0.travel - cfg.hop.cactusAt * strideLength) / trackR;
  ctx.fillStyle = ink;
  const h = style.cactusHeight * L;
  const first = Math.round(turn / step);
  for (let n = first - 3; n <= first + 3; n++) {
    const phi = n * step - turn;
    const [bx, by] = ring(phi);
    const [, ty] = ring(phi, trackR, groundY + h);
    const cell = (by - ty) / CACTUS.length;
    const lean = q0.knocked?.n === n ? 1.3 * q0.knocked.lean ** 2 : 0;
    const [sin, cos] = [Math.sin(lean), Math.cos(lean)];
    ctx.globalAlpha = 0.9 * Math.max(0, Math.cos(phi)) ** 10;
    ctx.beginPath();
    CACTUS.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch !== '#') return;
      const [px, py, w] = [(x - row.length / 2) * cell, -(CACTUS.length - y) * cell, cell + 0.25];
      [[px, py], [px + w, py], [px + w, py + w], [px, py + w]].forEach(([a, b], k) =>
        ctx[k ? 'lineTo' : 'moveTo'](bx + a * cos - b * sin, by + a * sin + b * cos));
      ctx.closePath();
    }));
    ctx.fill();
  }
}

function drawShadow(ctx, i, ink, strength) {
  const q = q0;
  const lift = Math.max(0, (q.fy - groundY) / L);
  const r = (0.07 + 0.05 * lift) * L;
  ctx.fillStyle = ink;
  ctx.globalAlpha = strength * (1 - 0.7 * Math.min(1, lift * 2));
  const blob = (x, z, rx, rz) => {
    ctx.beginPath();
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * 2 * Math.PI;
      ctx.lineTo(...project(x + rx * Math.cos(a), groundY, z + rz * Math.sin(a)));
    }
    ctx.fill();
  };
  blob(q.fx, foot.z, 1.3 * r, r);
  // The body only shades the floor once it is close to it.
  const low = 1 - (q.hipY - groundY) / (0.6 * L);
  if (low > 0) {
    ctx.globalAlpha = strength * low;
    blob(0.02 * L, 0, 0.24 * L, 0.16 * L);
  }
}

/** Landing: a ripple on the floor and a few flecks thrown up from the contact point. */
function drawDust(ctx, i, ink) {
  const d = frames[i].land;
  if (!d || !style.dust) return;
  const t = d.age / 0.45;
  if (t > 1) return;
  const x0 = d.fx - d.moved;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 1.2 * PX * (1 - t * 0.6);
  ctx.globalAlpha = 0.8 * d.hit * (1 - t) ** 1.5;
  const r = (0.07 + 0.2 * (1 - (1 - t) ** 2)) * L;
  polyline(ctx, Array.from({ length: 41 }, (_, k) => {
    const a = (k / 40) * 2 * Math.PI;
    return project(x0 + r * Math.cos(a), groundY, foot.z + r * Math.sin(a));
  }));
  for (let k = 0; k < 7; k++) {
    const a = -0.3 + (k / 6) * (Math.PI + 0.6);
    const sp = (0.25 + 0.12 * Math.sin(k * 5.1)) * L;
    const px = x0 + Math.cos(a) * sp * t * 1.1;
    const py = groundY + Math.max(0, (0.55 + 0.35 * Math.sin(k * 3.3 + 1)) * L * 0.9 * t * (1 - t));
    const [x, y] = project(px, py, foot.z + 0.05 * L);
    const w = 3.6 * PX * (1 - 0.6 * t);
    ctx.fillRect(x - w / 2, y - w / 2, w, w);
  }
}

/** Dashed path the hip has flown, fixed to the turning floor. */
function drawTrail(ctx, i, ink) {
  if (!style.trail || !frames[i].trail) return;
  const back = cfg.hop.trailFrames ?? hop.hopFrames;
  ctx.fillStyle = ink;
  for (let k = 2; k <= back; k++) {
    let j = i - k;
    let lap = 0;
    if (j < 0) {
      if (cfg.motion === 'learning') break;
      j += N;
      lap = loopTravel;
    }
    if (!frames[j].trail) break;
    const phi = -(frames[i].travel - (frames[j].travel - lap)) / trackR;
    const [x, y] = ring(phi, trackR - 0.12 * L, frames[j].hipY + 0.02 * L);
    ctx.globalAlpha = 0.75 * (1 - k / back);
    ctx.beginPath();
    ctx.arc(x, y, 1.25 * PX, 0, 7);
    ctx.fill();
  }
}

/** Ground reaction: an arrow up from the planted foot towards the hip. */
function drawForce(ctx, i, ink) {
  const q = frames[i];
  if (!style.force || q.force < 0.12) return;
  const len = q.force * 0.5 * L;
  const a = Math.atan2(q.hipY - groundY, -q.fx * 0.9);
  const z = foot.z;
  const [x0, y0] = project(q.fx, groundY, z);
  const [x1, y1] = project(q.fx + len * Math.cos(a), groundY + len * Math.sin(a), z);
  const t = Math.atan2(y1 - y0, x1 - x0);
  const h = 6 * PX;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 1.6 * PX;
  polyline(ctx, [[x0, y0], [x1 - h * Math.cos(t), y1 - h * Math.sin(t)]]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - h * 1.4 * Math.cos(t - 0.42), y1 - h * 1.4 * Math.sin(t - 0.42));
  ctx.lineTo(x1 - h * 1.4 * Math.cos(t + 0.42), y1 - h * 1.4 * Math.sin(t + 0.42));
  ctx.fill();
}

// Belt runs from the CAD: [pulley centre, radius] twice, belt plane (CAD y), joint, belt speed / output angle.
const BELTS = [
  { a: [9, 490.5, 5.3], b: [53, 493, 15], y: 1857, joint: 'hip', ratio: 3 },
  { a: [53, 493, 5.3], b: [-4, 454, 15.5], y: 1869, joint: 'hip', ratio: 1 },
  { a: [35, 382, 5.3], b: [57, 345, 15], y: 1912, joint: 'knee', ratio: 3 },
  { a: [57, 345, 5.3], b: [91.5, 287.5, 15.5], y: 1927, joint: 'knee', ratio: 1 },
];
for (const b of BELTS) {
  const [ax, az, ar] = b.a;
  const [bx, bz, br] = b.b;
  const dir = Math.atan2(bz - az, bx - ax);
  const k = Math.acos((ar - br) / Math.hypot(bx - ax, bz - az));
  const pts = [];
  for (let t = 0; t <= 24; t++) { const q = dir + k + (t / 24) * (2 * Math.PI - 2 * k); pts.push([ax + ar * Math.cos(q), az + ar * Math.sin(q)]); }
  for (let t = 0; t <= 24; t++) { const q = dir - k + (t / 24) * 2 * k; pts.push([bx + br * Math.cos(q), bz + br * Math.sin(q)]); }
  pts.push(pts[0]);
  b.pts = pts.map(([x, z]) => P([x, b.y, z]));
}
function drawBelts(ctx, i, joint, ink, alpha) {
  const q = q0;
  const obj = joint === 'hip' ? base : thighJoint;
  const angle = joint === 'hip' ? q.t1 - thigh0 - q.pitch : q.t2 - shin0 - (q.t1 - thigh0);
  ctx.strokeStyle = ink;
  ctx.lineJoin = 'round';
  for (const b of BELTS) {
    if (b.joint !== joint) continue;
    const pts = b.pts.map((p) => {
      const w = p.clone().applyMatrix4(obj.matrixWorld);
      return project(w.x, w.y, w.z);
    });
    ctx.globalAlpha = alpha;
    ctx.lineWidth = (style.beltTeeth ? 1.7 : 1.5) * PX;
    polyline(ctx, pts);
    if (!style.beltTeeth) continue;
    let len = 0;
    for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    // Teeth that run with the joint.
    const dash = len / Math.round(len / (5 * PX));
    const mm = len / (b.pts.reduce((sum, p, k) => sum + (k ? p.distanceTo(b.pts[k - 1]) : 0), 0));
    ctx.setLineDash([dash * 0.42, dash * 0.58]);
    ctx.lineDashOffset = -angle * b.ratio * 15.5 * mm;
    ctx.lineWidth = 3.4 * PX;
    polyline(ctx, pts);
    ctx.setLineDash([]);
  }
}

// ---------- Frames ----------

const gradient = (ctx) => {
  const [x0, y0, x1, y1] = style.gradientLine;
  const g = ctx.createLinearGradient(x0 * FW, y0 * FH, x1 * FW, y1 * FH);
  style.gradient.forEach((k, n) => g.addColorStop(n / (style.gradient.length - 1), k));
  return g;
};
/** Fades a layer out towards the card's edges so nothing is cut off hard. */
const vignette = (ctx) => {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  for (const [x1, y1] of [[FW, 0], [0, FH]]) {
    const g = ctx.createLinearGradient(0, 0, x1, y1);
    const e = 0.14;
    g.addColorStop(0, x1 ? 'rgba(0,0,0,0)' : '#000');
    g.addColorStop(e, '#000');
    g.addColorStop(1 - (x1 ? e : 0.04), '#000');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, FW, FH);
  }
  ctx.globalCompositeOperation = 'source-over';
};

const LINE = {
  post: { out: 0.9, inner: 0.55, alpha: 0.95, innerAlpha: 0.5 },
  boom: { out: 1.4, inner: 0.8, innerAlpha: 0.7 },
  hipIn: { out: 0.8, inner: 0.6, alpha: 0.8, innerAlpha: 0.6 },
  hipCover: { out: 1.7, inner: 0.7, innerAlpha: 0.55 },
  thighIn: { out: 0.8, inner: 0.6, alpha: 0.8, innerAlpha: 0.6 },
  thighCover: { out: 1.7, inner: 0.7, innerAlpha: 0.55 },
  shin: { out: 1.7, inner: 0.8, innerAlpha: 0.7 },
};
const ORDER = ['post', 'boom', 'hipIn', 'hipCover', 'thighIn', 'thighCover', 'shin'];
const xray = style.xray;

function drawModel(ctx, i, colour) {
  const tint = (mask) => {
    if (!colour) return mask;
    mask.globalCompositeOperation = 'source-in';
    mask.fillStyle = gradient(mask);
    mask.fillRect(0, 0, FW, FH);
    mask.globalCompositeOperation = 'source-over';
    return mask;
  };
  for (const name of ORDER) {
    const inside = name.endsWith('In');
    const cover = name.endsWith('Cover');
    if (name === 'post' && drawModel[`post${colour}`]) {
      ctx.drawImage(drawModel[`post${colour}`], 0, 0);
      continue;
    }
    const layer = name === 'post' ? makeCanvas() : ctx;
    const hides = cover && xray ? 1 - xray : 1;
    knockOut(layer, name, hides);
    if (colour) fillOf(layer, name, inside ? 1 : cover && xray ? 1 - xray * 0.75 : 1);
    const mask = makeCanvas();
    linesOf(mask, name, inside && !colour ? { ...LINE[name], alpha: 0.6 } : LINE[name]); // plain white insides crowd the outline
    layer.drawImage(tint(mask).canvas, 0, 0);
    if (inside && xray) drawBelts(layer, i, name === 'hipIn' ? 'hip' : 'knee', colour ? col.accent : '#ffffff', 1);
    if (name === 'post') {
      drawModel[`post${colour}`] = layer.canvas;
      ctx.drawImage(layer.canvas, 0, 0);
    }
    ctx.globalAlpha = 1;
  }
}

const only = params.get('frames')?.split(',').map(Number) ?? frames.map((_, i) => i);
const cols = Math.min(only.length, Math.floor(8192 / FW), cfg.output.cols ?? 99);
const rows = Math.ceil(only.length / cols);
const sheets = { outline: makeCanvas(FW * cols, FH * rows), colored: makeCanvas(FW * cols, FH * rows) };
function drawFrame(i, colour) {
  const ctx = makeCanvas();
  const floor = makeCanvas();
  const ink = colour ? gradient(floor) : '#ffffff';
  const accent = colour ? col.accent : '#ffffff';
  drawFloor(floor, i, ink);
  drawShadow(floor, i, colour ? '#7a4dff' : '#ffffff', colour ? 0.45 : 0.16);
  drawCacti(floor, i, ink);
  drawTrail(floor, i, accent);
  vignette(floor);
  ctx.drawImage(floor.canvas, 0, 0);
  drawForce(ctx, i, accent); // behind the leg, so it grows out of the foot
  drawModel(ctx, i, colour);
  drawDust(ctx, i, ink);
  return ctx.canvas;
}
only.forEach((i, n) => {
  const { dissolve } = frames[i];
  for (const [kind, sheet] of Object.entries(sheets)) {
    const at = [(n % cols) * FW, Math.floor(n / cols) * FH];
    pose(i);
    sheet.globalAlpha = 1 - (dissolve?.w ?? 0);
    sheet.drawImage(drawFrame(i, kind === 'colored'), ...at);
    if (dissolve) {
      pose(i, dissolve.to);
      sheet.globalAlpha = dissolve.w;
      sheet.globalCompositeOperation = 'lighter';
      sheet.drawImage(drawFrame(i, kind === 'colored'), ...at);
      sheet.globalCompositeOperation = 'source-over';
    }
    sheet.globalAlpha = 1;
  }
});

window.__result = {
  outline: sheets.outline.canvas.toDataURL('image/webp', cfg.output.quality),
  colored: sheets.colored.canvas.toDataURL('image/webp', cfg.output.quality),
  meta: { frames: only.length, cols, rows, fps, frameWidth: FW, frameHeight: FH, sequence, ...(labels.length ? { labels } : {}) },
  info: { frames: N, played: sequence.length, seconds: sequence.length / fps, hopFrames: hop.hopFrames, ...hop.info },
};
