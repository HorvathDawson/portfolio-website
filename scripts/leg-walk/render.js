// Renders the OpenSim2Real leg walking, as two sprite strips that match the
// card's existing art: white line art (at rest) and a shaded colour version
// (on hover). Runs in headless Chromium, driven by scripts/render-leg-walk.mjs.
//
// The leg is three rigid links (base, thigh, shin) that turn about two
// parallel joints. A foot path (flat stance, arched swing) is solved with
// two-link inverse kinematics for every frame, and the ground scrolls under
// the stance foot so the leg reads as walking in place.
//
// The leg is a monopod held upright by a planarizer: a boom from the hip
// housing back to a pivot on a central post. The boom pitches with the hip
// and the floor (a circular track around the post) turns under the foot.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const params = new URLSearchParams(location.search);
const cfg = await (await fetch(params.get('config') ?? './leg.config.json')).json();

const SS = 2; // supersampling: render at 2x, draw into the sheet at 1x
const { frames: N, frameWidth: FW, frameHeight: FH } = cfg.output;
const W = FW * SS;
const H = FH * SS;

// ---------- Model ----------

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

/** CAD coordinates -> walk plane: x forward, y up, z the joint axis. */
function basisMatrix(forward, up) {
  const f = v3(forward).normalize();
  const u = v3(up).normalize();
  const z = new THREE.Vector3().crossVectors(f, u).normalize();
  return new THREE.Matrix4().set(
    f.x, f.y, f.z, 0,
    u.x, u.y, u.z, 0,
    z.x, z.y, z.z, 0,
    0, 0, 0, 1,
  );
}

let occt;
const stepCache = new Map();
async function loadStep(url) {
  if (!stepCache.has(url)) {
    occt ??= await window.occtimportjs();
    const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const res = occt.ReadStepFile(buf, null);
    if (!res.success) throw new Error(`Could not read STEP file ${url}`);
    stepCache.set(url, res.meshes);
  }
  return stepCache.get(url);
}

/** One part entry -> BufferGeometries in CAD coordinates. */
async function loadPart(part) {
  const url = `/${part.file}`;
  const ext = part.file.split('.').pop().toLowerCase();
  if (ext === 'stl') {
    return [new STLLoader().parse(await (await fetch(url)).arrayBuffer())];
  }
  if (ext === 'step' || ext === 'stp') {
    const match = part.match ? new RegExp(part.match, 'i') : null;
    const meshes = (await loadStep(url)).filter((m) => !match || match.test(m.name ?? ''));
    if (!meshes.length) throw new Error(`No bodies in ${part.file} match /${part.match}/`);
    return meshes.map((m) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(m.attributes.position.array, 3));
      if (m.index) g.setIndex(Array.from(m.index.array));
      return g.toNonIndexed();
    });
  }
  throw new Error(`Unsupported file type: ${part.file}`);
}

/** Stand-in leg (metres, already in the walk plane) used until the real CAD is added. */
function placeholderLeg() {
  const hip = new THREE.Vector3(0, 0, 0);
  const knee = new THREE.Vector3(0.12, -0.3, 0);
  const footCentre = new THREE.Vector3(0.035, -0.6, 0);
  const footTip = new THREE.Vector3(0.035, -0.622, 0);

  const placed = (geom, x, y, z = 0, rz = 0) => geom.rotateZ(rz).translate(x, y, z);
  const link = (a, b, r1, r2) => {
    const d = new THREE.Vector3().subVectors(b, a);
    const g = new THREE.CylinderGeometry(r2, r1, d.length(), 32, 1);
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    return placed(g, mid.x, mid.y, 0, Math.atan2(d.y, d.x) - Math.PI / 2);
  };
  const joint = (p, r, len) => placed(new THREE.CylinderGeometry(r, r, len, 40).rotateX(Math.PI / 2), p.x, p.y);

  const base = [
    placed(new THREE.BoxGeometry(0.2, 0.12, 0.08), -0.035, 0.07),
    placed(new THREE.BoxGeometry(0.28, 0.016, 0.06), -0.035, 0.138),
    placed(new THREE.BoxGeometry(0.06, 0.06, 0.03), -0.1, 0.06, 0.05),
    joint(hip, 0.048, 0.13),
  ];
  const thigh = [
    link(hip, knee, 0.034, 0.03),
    placed(new THREE.BoxGeometry(0.03, 0.18, 0.05), 0.06, -0.15, 0, Math.atan2(knee.y, knee.x) - Math.PI / 2),
    joint(knee, 0.034, 0.085),
  ];
  const shin = [
    link(knee, footCentre, 0.022, 0.015),
    new THREE.SphereGeometry(0.022, 32, 16).translate(footCentre.x, footCentre.y, 0),
  ];
  return { base, thigh, shin, hip, knee, footTip };
}

async function loadLeg() {
  const m = cfg.model;
  if (!m.parts?.length) return { ...placeholderLeg(), placeholder: true };

  const basis = basisMatrix(m.forward, m.up);
  const hip = v3(m.hipPivot).applyMatrix4(basis);
  const toPlane = new THREE.Matrix4().makeTranslation(-hip.x, -hip.y, -hip.z).multiply(basis);
  const leg = { base: [], thigh: [], shin: [], boom: [], post: [] };
  for (const part of m.parts) {
    if (!leg[part.link]) throw new Error(`Part ${part.file}: link must be base, thigh, shin, boom or post`);
    for (const g of await loadPart(part)) leg[part.link].push(g.applyMatrix4(toPlane));
  }
  return {
    ...leg,
    hip: new THREE.Vector3(),
    knee: v3(m.kneePivot).applyMatrix4(toPlane),
    footTip: v3(m.footTip).applyMatrix4(toPlane),
    hub: m.hubPivot ? v3(m.hubPivot).applyMatrix4(toPlane) : null,
    groundY: m.groundPoint ? v3(m.groundPoint).applyMatrix4(toPlane).y : null,
    placeholder: false,
  };
}

const leg = await loadLeg();
const plan = cfg.planarizer ?? { enabled: false };
const L1 = leg.knee.length();
const L2 = leg.footTip.distanceTo(leg.knee);
const L = L1 + L2;
const thigh0 = Math.atan2(leg.knee.y, leg.knee.x);
const shin0 = Math.atan2(leg.footTip.y - leg.knee.y, leg.footTip.x - leg.knee.x);

// ---------- Scene ----------

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.setClearColor(0x000000, 0);
renderer.autoClear = false;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const style = cfg.style;
const bodyMat = new THREE.MeshStandardMaterial({ color: style.body, roughness: 0.5, metalness: 0.15 });
const depthOnlyMat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const normalMat = new THREE.MeshNormalMaterial();
const creaseMat = new LineMaterial({ color: style.crease, linewidth: 1.2 * SS, transparent: true, opacity: 0.45 });
const outlineMat = new LineMaterial({ color: style.outline, linewidth: 1.6 * SS });
for (const m of [creaseMat, outlineMat]) m.resolution.set(W, H);

const meshes = [];
const creases = [];
function addLink(geoms, parent, offset) {
  for (const g of geoms) {
    g.translate(-offset.x, -offset.y, -offset.z);
    const smooth = toCreasedNormals(g, THREE.MathUtils.degToRad(style.creaseAngle));
    const mesh = new THREE.Mesh(smooth, bodyMat);
    parent.add(mesh);
    meshes.push(mesh);
    const edges = new THREE.EdgesGeometry(g, style.creaseAngle);
    const lines = new LineSegments2(new LineSegmentsGeometry().setPositions(edges.attributes.position.array), creaseMat);
    parent.add(lines);
    creases.push(lines);
  }
}

const base = new THREE.Group();
const thighJoint = new THREE.Group();
const kneeJoint = new THREE.Group();
kneeJoint.position.copy(leg.knee);
base.add(thighJoint);
thighJoint.add(kneeJoint);
addLink(leg.base, base, new THREE.Vector3());
addLink(leg.thigh, thighJoint, new THREE.Vector3());
addLink(leg.shin, kneeJoint, leg.knee);
const legMeshCount = meshes.length;

// ---------- Planarizer (boom to a central post, behind the leg) ----------

/** Stand-in boom and post, in walk-plane units, for a hub at `hub` (behind the leg, -z). */
function placeholderPlanarizer(hub, groundTop) {
  const r = L * 0.02;
  const boomEnd = new THREE.Vector3(hub.x, hub.y, -0.04 * L);
  const boomLen = boomEnd.z - hub.z;
  const boom = [
    new THREE.CylinderGeometry(r, r, boomLen, 20).rotateX(Math.PI / 2).translate(hub.x, hub.y, hub.z + boomLen / 2),
    new THREE.CylinderGeometry(r * 2.2, r * 2.2, L * 0.09, 28).rotateZ(Math.PI / 2).translate(hub.x, hub.y, hub.z),
    new THREE.BoxGeometry(L * 0.05, L * 0.05, L * 0.07).translate(hub.x, hub.y, boomEnd.z - L * 0.02),
  ];
  const postTop = hub.y + L * 0.06;
  const post = [
    new THREE.CylinderGeometry(r * 1.6, r * 1.6, postTop - groundTop, 28).translate(hub.x, (postTop + groundTop) / 2, hub.z),
    new THREE.BoxGeometry(L * 0.06, L * 0.05, L * 0.06).translate(hub.x, hub.y + L * 0.035, hub.z),
    new THREE.CylinderGeometry(L * 0.13, L * 0.15, L * 0.025, 48).translate(hub.x, groundTop + L * 0.0125, hub.z),
  ];
  return { boom, post };
}

// Floor height in the walk plane (the hip is at the origin in the model's own pose).
const groundY = leg.groundY ?? -cfg.gait.height * L;

// The hip housing is clamped to the end of the boom, so it rides the boom as
// the boom pitches about its hinge on the post; the post stays put.
let hub = null;
const boomJoint = new THREE.Group();
if (plan.enabled) {
  hub = leg.hub ?? new THREE.Vector3(0, (plan.hubHeight ?? 0.1) * L, -plan.radius * L);
  const parts = leg.boom?.length || leg.post?.length ? { boom: leg.boom ?? [], post: leg.post ?? [] } : placeholderPlanarizer(hub, groundY);
  boomJoint.position.copy(hub);
  scene.add(boomJoint);
  const onBoom = new THREE.Group();
  onBoom.position.copy(hub).negate();
  boomJoint.add(onBoom);
  onBoom.add(base);
  addLink(parts.boom, boomJoint, hub);
  addLink(parts.post, scene, new THREE.Vector3());
} else {
  scene.add(base);
}

/** Boom pitch (about the hub's x axis) that puts the hip at height y. */
function boomPitchFor(y) {
  const dy = -hub.y;
  const dz = -hub.z;
  const rho = Math.hypot(dy, dz);
  const phi = Math.atan2(dz, dy);
  const a = Math.acos(THREE.MathUtils.clamp((y - hub.y) / rho, -1, 1));
  const options = [a - phi, -a - phi].map((t) => Math.atan2(Math.sin(t), Math.cos(t)));
  return options.sort((p, q) => Math.abs(p) - Math.abs(q))[0];
}

scene.add(new THREE.HemisphereLight(0xffffff, 0x2a1f6e, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
scene.add(sun);
scene.add(sun.target);

// ---------- Gait ----------

const gait = cfg.gait;
const hipRestY = groundY + gait.height * L;
const stride = gait.stride * L;
const S = gait.stanceFraction;
const cycleTravel = stride / S; // ground moved per cycle (the stance foot stays put on it)

/** Foot target (world, x relative to the hip) and hip height at phase p in [0, 1). */
function gaitAt(p) {
  let x;
  let y = groundY;
  if (p < S) {
    x = stride / 2 - stride * (p / S);
  } else {
    const q = (p - S) / (1 - S);
    x = -stride / 2 + stride * (0.5 - 0.5 * Math.cos(Math.PI * q));
    y += gait.stepHeight * L * Math.sin(Math.PI * q) ** 1.5;
  }
  const bob = gait.bob * L * Math.cos(2 * Math.PI * (p - S / 2));
  return { foot: new THREE.Vector2(x + gait.footOffset * L, y), hipY: hipRestY + bob };
}

function pose(p) {
  const { foot, hipY } = gaitAt(p);
  if (hub) boomJoint.rotation.x = boomPitchFor(hipY);
  else base.position.y = hipY;
  thighJoint.rotation.z = 0;
  kneeJoint.rotation.z = 0;
  scene.updateMatrixWorld(true);
  // Solve the leg in the hip housing's own frame (it tilts slightly with the boom).
  const hipWorld = base.getWorldPosition(new THREE.Vector3());
  const local = base.worldToLocal(new THREE.Vector3(hipWorld.x + foot.x, foot.y, hipWorld.z));
  const f = new THREE.Vector2(local.x, local.y);
  const d = THREE.MathUtils.clamp(f.length(), Math.abs(L1 - L2) + 1e-6, L - 1e-6);
  const toFoot = Math.atan2(f.y, f.x);
  const atHip = Math.acos(THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
  const t1 = toFoot + (gait.knee === 'backward' ? -atHip : atHip);
  const k = new THREE.Vector2(L1 * Math.cos(t1), L1 * Math.sin(t1));
  const t2 = Math.atan2(f.y - k.y, f.x - k.x);
  thighJoint.rotation.z = t1 - thigh0;
  kneeJoint.rotation.z = t2 - shin0 - (t1 - thigh0);
  scene.updateMatrixWorld(true);
}

// ---------- Camera (fitted to the leg over the whole cycle) ----------

const cam = cfg.camera;
const yaw = THREE.MathUtils.degToRad(cam.yaw);
const pitch = THREE.MathUtils.degToRad(cam.pitch);
const viewDir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01 * L, 20 * L);
camera.position.copy(viewDir).multiplyScalar(8 * L);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld(true);
sun.position.copy(camera.position).add(new THREE.Vector3(-3 * L, 6 * L, 0));

const box = new THREE.Box2(new THREE.Vector2(Infinity, Infinity), new THREE.Vector2(-Infinity, -Infinity));
const tmp = new THREE.Vector3();
for (let i = 0; i < N; i++) {
  pose(i / N);
  for (const mesh of cam.fit === 'leg' ? meshes.slice(0, legMeshCount) : meshes) {
    const pos = mesh.geometry.attributes.position;
    const stepN = Math.max(1, Math.floor(pos.count / 20000));
    for (let j = 0; j < pos.count; j += stepN) {
      tmp.fromBufferAttribute(pos, j).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      box.expandByPoint(new THREE.Vector2(tmp.x, tmp.y));
    }
  }
}
{
  const size = box.getSize(new THREE.Vector2());
  const c = box.getCenter(new THREE.Vector2());
  let w = size.x * (1 + 2 * cam.margin);
  let h = size.y * (1 + 2 * cam.margin);
  if (w / h > FW / FH) h = w * (FH / FW);
  else w = h * (FW / FH);
  Object.assign(camera, { left: c.x - w / 2, right: c.x + w / 2, top: c.y + h / 2, bottom: c.y - h / 2 });
  camera.updateProjectionMatrix();
}

// ---------- Line-art pass (silhouettes from depth + normals) ----------

const depthTexture = new THREE.DepthTexture(W, H, THREE.FloatType);
const normalTarget = new THREE.WebGLRenderTarget(W, H, { depthTexture, type: THREE.HalfFloatType });
const edgeQuad = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({
    uniforms: { tNormal: { value: normalTarget.texture }, tDepth: { value: depthTexture }, texel: { value: new THREE.Vector2(1.5 / W, 1.5 / H) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D tNormal; uniform sampler2D tDepth; uniform vec2 texel; varying vec2 vUv;
      void main() {
        float d = texture2D(tDepth, vUv).r;
        vec3 n = texture2D(tNormal, vUv).rgb;
        float e = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 o = texel * (i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1));
          float d2 = texture2D(tDepth, vUv + o).r;
          vec3 n2 = texture2D(tNormal, vUv + o).rgb;
          e = max(e, smoothstep(0.003, 0.006, abs(d - d2)));
          e = max(e, smoothstep(0.35, 0.6, length(n - n2)) * step(d, 0.999999));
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

function setLines(mat, visible) {
  for (const l of creases) {
    l.material = mat;
    l.visible = visible;
  }
}

function renderOutline() {
  setLines(outlineMat, false);
  scene.overrideMaterial = normalMat;
  renderer.setRenderTarget(normalTarget);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(quadScene, quadCam);
  renderer.clearDepth();
  scene.overrideMaterial = depthOnlyMat;
  setLines(outlineMat, true);
  renderer.render(scene, camera);
  scene.overrideMaterial = null;
}

function renderColour() {
  setLines(creaseMat, true);
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(scene, camera);
}

// ---------- Ground (drawn in 2D so its ends can fade out) ----------

function project(x, y, z) {
  const p = new THREE.Vector3(x, y, z).project(camera);
  return [((p.x + 1) / 2) * FW, ((1 - p.y) / 2) * FH];
}

/** The foot's circular track around the post, with ticks that turn under the stance foot. */
function drawTrack(ctx, ox, p, color, alpha) {
  const R = Math.hypot(hub.x, hub.z);
  const cz = hub.z;
  const at = (phi, r = R) => project(r * Math.sin(phi), groundY, cz + r * Math.cos(phi));
  ctx.save();
  ctx.translate(ox, 0);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  // Only the near half of the ring is drawn, fading out towards the sides.
  const fade = (phi) => alpha * Math.max(0, Math.cos(phi)) ** 0.5;
  const segs = 180;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * 2 * Math.PI;
    const b = ((i + 1) / segs) * 2 * Math.PI;
    ctx.globalAlpha = fade((a + b) / 2);
    ctx.beginPath();
    ctx.moveTo(...at(a));
    ctx.lineTo(...at(b));
    ctx.stroke();
  }
  const turn = cycleTravel / R; // track angle per cycle
  const n = Math.max(1, Math.round((2 * Math.PI) / (turn / style.groundTicks)));
  const step = (2 * Math.PI) / n;
  const shift = ((p * turn) % step + step) % step;
  for (let k = 0; k < n; k++) {
    const phi = k * step - shift;
    ctx.globalAlpha = fade(phi);
    ctx.beginPath();
    ctx.moveTo(...at(phi, R - 0.1 * L));
    ctx.lineTo(...at(phi, R + 0.1 * L));
    ctx.stroke();
  }
  ctx.restore();
}

function drawGround(ctx, ox, p, color, alpha) {
  if (!style.ground) return;
  // Keep each frame's ground inside its own cell of the strip.
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, 0, FW, FH);
  ctx.clip();
  if (hub) drawTrack(ctx, ox, p, color, alpha);
  else drawLine(ctx, ox, p, color, alpha);
  ctx.restore();
}

function drawLine(ctx, ox, p, color, alpha) {
  ctx.save();
  ctx.translate(ox, 0);
  const span = 1.6 * L;
  const [x0, y0] = project(-span, groundY, 0);
  const [x1, y1] = project(span, groundY, 0);
  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.3, color);
  grad.addColorStop(0.7, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = grad;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  // Ticks scroll backwards at the stance-foot speed and wrap seamlessly each cycle.
  const spacing = cycleTravel / style.groundTicks;
  const shift = (p * cycleTravel) % spacing;
  const depth = 0.12 * L;
  for (let x = -span + spacing - shift; x < span; x += spacing) {
    const [ax, ay] = project(x, groundY, -depth);
    const [bx, by] = project(x - 0.05 * L, groundY, depth);
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
  }
  ctx.stroke();
  ctx.restore();
}

// ---------- Frames -> sprite strips ----------

function makeSheet() {
  const c = document.createElement('canvas');
  c.width = FW * N;
  c.height = FH;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
}
const outlineSheet = makeSheet();
const colourSheet = makeSheet();

for (let i = 0; i < N; i++) {
  const p = i / N;
  pose(p);
  renderOutline();
  drawGround(outlineSheet.ctx, i * FW, p, style.outline, 0.7);
  outlineSheet.ctx.drawImage(renderer.domElement, i * FW, 0, FW, FH);
  renderColour();
  drawGround(colourSheet.ctx, i * FW, p, style.body, 0.7);
  colourSheet.ctx.drawImage(renderer.domElement, i * FW, 0, FW, FH);
}

window.__result = {
  outline: outlineSheet.c.toDataURL('image/webp', 0.9),
  colored: colourSheet.c.toDataURL('image/webp', 0.9),
  info: { placeholder: leg.placeholder, frames: N, legLength: L, thigh: L1, shin: L2 },
};
