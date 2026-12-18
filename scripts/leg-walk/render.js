// Renders the OpenSim2Real monopod as two sprite sheets that match the card's
// other art: white line art (at rest) and the colour version (on hover: deep
// purple fill with pink-purple-blue gradient lines). Runs in headless Chromium,
// driven by scripts/render-leg-walk.mjs.
//
// The leg is three rigid links (base, thigh, shin) turning about two parallel
// joints; motion.js scripts the joint angles and hip height for every frame.
// The leg is held upright by a planarizer: a boom from the hip housing back to
// a hinge on a central post. The camera rides with the leg, so instead of the
// leg circling the post, the floor turns under it: the foot's track and the
// floor-fixed base plate of the post rotate, while the boom pitches as the hip
// rises and falls.
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeMotion } from './motion.js';

const params = new URLSearchParams(location.search);
const cfg = await (await fetch(params.get('config') ?? './leg.config.json')).json();

const SS = 2; // supersampling: render at 2x, draw into the sheet at 1x
const { frameWidth: FW, frameHeight: FH } = cfg.output;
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
  const leg = { base: [], thigh: [], shin: [], boom: [], post: [], floor: [] };
  for (const part of m.parts) {
    if (!leg[part.link]) throw new Error(`Part ${part.file}: link must be base, thigh, shin, boom, post or floor`);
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
// Link lengths in the walk plane (the foot can sit off the hip's plane, along the joint axis).
const L1 = Math.hypot(leg.knee.x, leg.knee.y);
const L2 = Math.hypot(leg.footTip.x - leg.knee.x, leg.footTip.y - leg.knee.y);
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
const bodyMat = new THREE.MeshStandardMaterial({ color: style.body, roughness: 0.7, metalness: 0.1 });
const depthOnlyMat = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const normalMat = new THREE.MeshNormalMaterial();
const creaseMat = new LineMaterial({ color: style.crease ?? '#000000', linewidth: 1.2 * SS, transparent: true, opacity: 0.45 });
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
  ];
  const floor = [new THREE.BoxGeometry(L * 0.3, L * 0.025, L * 0.3).translate(hub.x, groundTop + L * 0.0125, hub.z)];
  return { boom, post, floor };
}

// Floor height in the walk plane (the hip is at the origin in the model's own pose).
const groundY = leg.groundY ?? -cfg.gait.height * L;

// The hip housing is clamped to the end of the boom, so it rides the boom as
// the boom pitches about its hinge on the post; the post stays put.
let hub = null;
const boomJoint = new THREE.Group();
const floorTurn = new THREE.Group();
if (plan.enabled) {
  hub = leg.hub ?? new THREE.Vector3(0, (plan.hubHeight ?? 0.1) * L, -plan.radius * L);
  const parts = leg.boom?.length || leg.post?.length ? { boom: leg.boom ?? [], post: leg.post ?? [], floor: leg.floor ?? [] } : placeholderPlanarizer(hub, groundY);
  boomJoint.position.copy(hub);
  scene.add(boomJoint);
  const onBoom = new THREE.Group();
  onBoom.position.copy(hub).negate();
  boomJoint.add(onBoom);
  onBoom.add(base);
  addLink(parts.boom, boomJoint, hub);
  addLink(parts.post, scene, new THREE.Vector3());
  // Floor-fixed parts turn with the floor, about the post's vertical axis.
  floorTurn.position.set(hub.x, 0, hub.z);
  scene.add(floorTurn);
  addLink(parts.floor, floorTurn, new THREE.Vector3(hub.x, 0, hub.z));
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

// ---------- Motion ----------

const gait = cfg.gait;
const hipRestY = groundY + gait.height * L;
const motion = makeMotion({ L, L1, L2, groundY, hipRestY, fps: cfg.output.fps, gait });
const frames = cfg.motion === 'learning' ? motion.learningLoop() : motion.walkLoop();
const N = frames.length;

// The loop must close: snap the floor's total turn to a quarter turn (the base
// plate is square) and space the track ticks evenly within it.
// The track is the circle the foot itself runs on, around the post's axis.
const trackR = hub ? Math.hypot(hub.x, hub.z - leg.footTip.z) : 1;
const rawTurn = frames[N - 1].travel / trackR;
const totalTurn = Math.max(1, Math.round(rawTurn / (Math.PI / 2))) * (Math.PI / 2);
const turnScale = rawTurn > 0 ? totalTurn / rawTurn : 0;
const floorTurnAt = (i) => (frames[i].travel / trackR) * turnScale;
const tickStep = totalTurn / Math.max(1, Math.round(totalTurn / ((gait.stride * L) / gait.stanceFraction / style.groundTicks / trackR)));

function pose(i) {
  const f = frames[i];
  if (hub) {
    boomJoint.rotation.x = boomPitchFor(f.hipY);
    floorTurn.rotation.y = -floorTurnAt(i);
  } else {
    base.position.y = f.hipY;
  }
  thighJoint.rotation.z = f.t1 - thigh0;
  kneeJoint.rotation.z = f.t2 - shin0 - (f.t1 - thigh0);
  scene.updateMatrixWorld(true);
}

// ---------- Camera (fitted to the leg over the whole cycle) ----------

const cam = cfg.camera;
const yaw = THREE.MathUtils.degToRad(cam.yaw);
const pitch = THREE.MathUtils.degToRad(cam.pitch);
const viewDir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
// Orthographic by default; `perspective` puts a camera `distance` leg-lengths from
// `target` (leg-lengths, walk plane), so the leg looms and the post recedes.
const perspective = cam.type === 'perspective';
const camTarget = new THREE.Vector3(...(cam.target ?? [0, 0, 0])).multiplyScalar(L);
const camera = perspective
  ? new THREE.PerspectiveCamera(cam.fov ?? 40, FW / FH, 0.05 * L, 30 * L)
  : new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01 * L, 20 * L);
camera.position.copy(viewDir).multiplyScalar((perspective ? cam.distance ?? 2.5 : 8) * L).add(camTarget);
camera.lookAt(camTarget);
camera.updateMatrixWorld(true);
camera.updateProjectionMatrix();
sun.position.copy(camera.position).add(new THREE.Vector3(-3 * L, 6 * L, 0));

const box = new THREE.Box2(new THREE.Vector2(Infinity, Infinity), new THREE.Vector2(-Infinity, -Infinity));
const tmp = new THREE.Vector3();
const fitMeshes = cam.fit === 'leg' ? meshes.slice(0, legMeshCount) : meshes;
const fitStep = Math.max(1, Math.ceil(fitMeshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0) / 40000));
for (let i = 0; i < N; i += Math.max(1, Math.floor(N / 60))) {
  pose(i);
  for (const mesh of fitMeshes) {
    const pos = mesh.geometry.attributes.position;
    const stepN = fitStep;
    for (let j = 0; j < pos.count; j += stepN) {
      tmp.fromBufferAttribute(pos, j).applyMatrix4(mesh.matrixWorld);
      if (perspective) tmp.project(camera);
      else tmp.applyMatrix4(camera.matrixWorldInverse);
      box.expandByPoint(new THREE.Vector2(tmp.x, tmp.y));
    }
  }
}
{
  const size = box.getSize(new THREE.Vector2());
  const c = box.getCenter(new THREE.Vector2());
  let w = size.x * (1 + 2 * cam.margin);
  let h = size.y * (1 + 2 * cam.margin);
  if (perspective) {
    // Box is in NDC of a FW x FH view: crop that view to the box (same aspect).
    const full = { w: 10000, h: 10000 * (FH / FW) };
    w *= full.w / 2;
    h *= full.h / 2;
    if (w / h > FW / FH) h = w * (FH / FW);
    else w = h * (FW / FH);
    const cx = ((c.x + 1) / 2) * full.w;
    const cy = ((1 - c.y) / 2) * full.h;
    camera.setViewOffset(full.w, full.h, cx - w / 2, cy - h / 2, w, h);
  } else {
    if (w / h > FW / FH) h = w * (FH / FW);
    else w = h * (FW / FH);
    Object.assign(camera, { left: c.x - w / 2, right: c.x + w / 2, top: c.y + h / 2, bottom: c.y - h / 2 });
    camera.updateProjectionMatrix();
  }
}

// ---------- Line-art pass (silhouettes from depth + normals) ----------

const depthTexture = new THREE.DepthTexture(W, H, THREE.FloatType);
const normalTarget = new THREE.WebGLRenderTarget(W, H, { depthTexture, type: THREE.HalfFloatType });
const edgeQuad = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({
    uniforms: {
      tNormal: { value: normalTarget.texture },
      tDepth: { value: depthTexture },
      texel: { value: new THREE.Vector2(1.5 / W, 1.5 / H) },
      near: { value: camera.near },
      far: { value: camera.far },
      persp: { value: perspective ? 1 : 0 },
      edgeDepth: { value: 0.06 * L },
    },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D tNormal; uniform sampler2D tDepth; uniform vec2 texel; varying vec2 vUv;
      uniform float near; uniform float far; uniform float persp; uniform float edgeDepth;
      // Depth buffer value -> distance from the camera (world units).
      float lin(float d) {
        return persp > 0.5 ? (near * far) / (far - d * (far - near)) : near + d * (far - near);
      }
      void main() {
        float d = texture2D(tDepth, vUv).r;
        vec3 n = texture2D(tNormal, vUv).rgb;
        float e = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 o = texel * (i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1));
          float d2 = texture2D(tDepth, vUv + o).r;
          vec3 n2 = texture2D(tNormal, vUv + o).rgb;
          e = max(e, smoothstep(edgeDepth * 0.5, edgeDepth, abs(lin(d) - lin(d2))));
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

function renderBody() {
  setLines(creaseMat, false);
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
function drawTrack(ctx, i, color, alpha) {
  const R = trackR;
  const cz = hub.z;
  const at = (phi, r = R) => project(hub.x + r * Math.sin(phi), groundY, cz + r * Math.cos(phi));
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  // A faint pad on the floor around the post, so its base reads as standing on the floor.
  const segs = 180;
  ctx.beginPath();
  for (let i = 0; i <= segs; i++) {
    const phi = (i / segs) * 2 * Math.PI;
    ctx.lineTo(...project(hub.x + 0.45 * L * Math.sin(phi), groundY, cz + 0.45 * L * Math.cos(phi)));
  }
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha * 0.12;
  ctx.fill();
  // The near side of the ring is bright, the far side (behind the post) faint.
  const fade = (phi) => alpha * (0.12 + 0.88 * Math.max(0, Math.cos(phi)) ** 0.5);
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * 2 * Math.PI;
    const b = ((i + 1) / segs) * 2 * Math.PI;
    ctx.globalAlpha = fade((a + b) / 2);
    ctx.beginPath();
    ctx.moveTo(...at(a));
    ctx.lineTo(...at(b));
    ctx.stroke();
  }
  const n = Math.round((2 * Math.PI) / tickStep);
  const step = (2 * Math.PI) / n;
  const shift = ((floorTurnAt(i) % step) + step) % step;
  for (let k = 0; k < n; k++) {
    const phi = k * step - shift;
    ctx.globalAlpha = fade(phi);
    ctx.beginPath();
    ctx.moveTo(...at(phi, R - 0.1 * L));
    ctx.lineTo(...at(phi, R + 0.1 * L));
    ctx.stroke();
  }
  if (style.cacti) drawCacti(ctx, i, fade);
  ctx.restore();
}

// Little pixel-art cacti fixed to the floor, just outside the track, so they
// roll past as the floor turns (an endless-runner nod).
const CACTI = [
  ['...#...', '..###..', '..###.#', '#.###.#', '#.#####', '#####..', '..###..', '..###..', '..###..', '..###..'],
  ['..#..', '..#.#', '#.#.#', '#.###', '###..', '..#..', '..#..'],
  ['..#..#.', '..#..#.', '#.#..##', '###..#.', '.##.###', '.#####.', '..###..', '..###..'],
];
function drawCacti(ctx, i, fade) {
  const r = trackR + 0.22 * L;
  const spacing = (2 * Math.PI) / Math.round((2 * Math.PI) / 0.3);
  const turn = floorTurnAt(i);
  for (let k = 0; k * spacing < 2 * Math.PI; k++) {
    const phi = k * spacing + 0.07 * Math.sin(k * 7.3) - turn;
    const wrapped = Math.atan2(Math.sin(phi), Math.cos(phi));
    if (Math.cos(wrapped) < 0.5) continue;
    const art = CACTI[k % CACTI.length];
    const h = (0.06 + 0.015 * ((k * 5) % 3)) * L;
    const px = hub.x + r * Math.sin(wrapped);
    const pz = hub.z + r * Math.cos(wrapped);
    const [bx, by] = project(px, groundY, pz);
    const [, ty] = project(px, groundY + h, pz);
    const cell = (by - ty) / art.length;
    ctx.globalAlpha = fade(wrapped);
    art.forEach((row, y) => {
      [...row].forEach((ch, x) => {
        if (ch === '#') ctx.fillRect(bx + (x - row.length / 2) * cell, by - (art.length - y) * cell, cell + 0.3, cell + 0.3);
      });
    });
  }
}

/** Draws frame i's ground into a frame-sized canvas. */
function drawGround(ctx, i, color, alpha) {
  if (!style.ground) return;
  if (hub) drawTrack(ctx, i, color, alpha);
  else drawLine(ctx, i, color, alpha);
}

function drawLine(ctx, i, color, alpha) {
  ctx.save();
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
  const spacing = tickStep * trackR;
  const shift = (floorTurnAt(i) * trackR) % spacing;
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

// ---------- Frames -> sprite sheets ----------

// Frames run left to right, then top to bottom, in a grid at most 8192 px wide.
const cols = Math.min(N, Math.floor(8192 / FW));
const rows = Math.ceil(N / cols);
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
}
const outlineSheet = makeCanvas(FW * cols, FH * rows);
const colourSheet = makeCanvas(FW * cols, FH * rows);
const lines = makeCanvas(FW, FH); // one frame's line art, before it is tinted

const gradient = (ctx) => {
  const g = ctx.createLinearGradient(0, 0, FW, 0);
  style.gradient.forEach((c, k) => g.addColorStop(k / (style.gradient.length - 1), c));
  return g;
};

function drawLabel(ctx, text, color, alpha) {
  if (!text || !style.labels) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `${Math.round(FH * 0.032)}px "Space Mono", ui-monospace, monospace`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText(text, FW - FW * 0.03, FH * 0.035);
  ctx.restore();
}

for (let i = 0; i < N; i++) {
  pose(i);
  const ox = (i % cols) * FW;
  const oy = Math.floor(i / cols) * FH;

  // Line art (white): ground, then the model's edges.
  renderOutline();
  const l = lines.ctx;
  l.globalCompositeOperation = 'source-over';
  l.clearRect(0, 0, FW, FH);
  drawGround(l, i, '#ffffff', 0.7);
  l.drawImage(renderer.domElement, 0, 0, FW, FH);
  drawLabel(l, frames[i].label, '#ffffff', 0.6);
  outlineSheet.ctx.drawImage(lines.c, ox, oy);

  // Colour: deep purple body under the same lines, tinted with the site gradient.
  renderBody();
  colourSheet.ctx.drawImage(renderer.domElement, ox, oy, FW, FH);
  l.globalCompositeOperation = 'source-in';
  l.fillStyle = gradient(l);
  l.fillRect(0, 0, FW, FH);
  colourSheet.ctx.drawImage(lines.c, ox, oy);
}

window.__result = {
  outline: outlineSheet.c.toDataURL('image/webp', cfg.output.quality ?? 0.85),
  colored: colourSheet.c.toDataURL('image/webp', cfg.output.quality ?? 0.85),
  meta: { frames: N, cols, rows, fps: cfg.output.fps, frameWidth: FW, frameHeight: FH },
  info: { placeholder: leg.placeholder, frames: N, legLength: L, thigh: L1, shin: L2, floorTurnDeg: (totalTurn * 180) / Math.PI },
};
