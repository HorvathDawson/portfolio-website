// Motion scripts for the monopod: every frame is a hip height plus the two
// joint angles (thigh and shin, absolute, radians, in the walk plane), and how
// far the floor has turned under the foot so far.
//
//   walkLoop:     one clean walk cycle, looped.
//   learningLoop: a "training montage". It collapses, trips, does something
//                 odd, stumbles after a few steps, and finally walks, then sits
//                 back down so the loop restarts where it began.

const mix = (a, b, u) => a + (b - a) * u;
const smooth = (u) => u * u * (3 - 2 * u);
const easeIn = (u) => u * u;
const easeOut = (u) => 1 - (1 - u) * (1 - u);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function makeMotion(env) {
  const { L, L1, L2, groundY, hipRestY, fps, gait } = env;
  const stride = gait.stride * L;
  const S = gait.stanceFraction;
  const kneeSign = gait.knee === 'backward' ? -1 : 1;

  /** Two-link IK: foot at (fx, fy) relative to the hip's x, world height fy. */
  function ik(hipY, fx, fy) {
    const x = fx;
    const y = fy - hipY;
    const d = clamp(Math.hypot(x, y), Math.abs(L1 - L2) + 1e-6, L1 + L2 - 1e-6);
    const toFoot = Math.atan2(y, x);
    const atHip = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const t1 = toFoot + kneeSign * atHip;
    const kx = L1 * Math.cos(t1);
    const ky = L1 * Math.sin(t1);
    return { t1, t2: Math.atan2(y - ky, x - kx) };
  }

  const frames = [];
  let travel = 0;
  let label = '';
  // `cur` is the last pose in foot space (for IK moves) and joint space (for the rest).
  let cur;
  const set = (hipY, fx, fy, dTravel = 0) => {
    const a = ik(hipY, fx, fy);
    cur = { hipY, fx, fy, ...a };
    travel += dTravel;
    frames.push({ hipY, t1: a.t1, t2: a.t2, travel, label });
  };
  const setAngles = (hipY, t1, t2) => {
    // Keep a foot position too, so a following IK move starts from here.
    const fx = L1 * Math.cos(t1) + L2 * Math.cos(t2);
    const fy = hipY + L1 * Math.sin(t1) + L2 * Math.sin(t2);
    cur = { hipY, fx, fy, t1, t2 };
    frames.push({ hipY, t1, t2, travel, label });
  };
  /** Runs fn(u, t) for each frame of a segment; u goes (0, 1]. */
  const seg = (dur, fn) => {
    const n = Math.max(1, Math.round(dur * fps));
    const from = { ...cur };
    for (let i = 1; i <= n; i++) fn(i / n, i / fps, from);
  };

  // Key poses
  const lying = { hipY: groundY + 0.17 * L, fx: 0.74 * L, fy: groundY }; // collapsed, foot slid out in front
  const standing = { hipY: hipRestY, fx: gait.footOffset * L, fy: groundY };

  const moveTo = (dur, target, ease = smooth, dTravel = 0) =>
    seg(dur, (u, _t, f) => {
      const e = ease(u);
      set(mix(f.hipY, target.hipY, e), mix(f.fx, target.fx, e), mix(f.fy, target.fy, e), dTravel / Math.round(dur * fps));
    });
  const hold = (dur, wobble = 0, freq = 9) =>
    seg(dur, (_u, t, f) => {
      const w = wobble * L;
      set(f.hipY + w * Math.sin(2 * Math.PI * freq * t) * Math.sin(Math.PI * Math.min(1, t * 3)), f.fx + 0.6 * w * Math.sin(2 * Math.PI * freq * 0.7 * t + 1), f.fy);
    });
  /** Lands from a fall: a small damped bounce of the hip. */
  const settle = (dur) =>
    seg(dur, (u, _t, f) => {
      set(f.hipY + 0.03 * L * Math.exp(-6 * u) * Math.abs(Math.sin(Math.PI * 4 * u)), f.fx, f.fy);
    });

  /** Walking: `cycles` gait cycles of `T` seconds; `quality` 1 = clean, lower = messier. */
  function walk(cycles, T, quality = 1, onCycle) {
    const speed = stride / (S * T); // floor speed; the stance foot stays put on it
    const n = Math.round(cycles * T * fps);
    for (let i = 1; i <= n; i++) {
      const t = i / fps;
      const p = (t / T) % 1;
      const c = Math.floor(t / T);
      let x;
      let y = groundY;
      if (p < S) {
        x = stride / 2 - stride * (p / S);
      } else {
        const q = (p - S) / (1 - S);
        x = -stride / 2 + stride * (0.5 - 0.5 * Math.cos(Math.PI * q));
        const lift = gait.stepHeight * L * (1 + (1 - quality) * 0.8 * Math.sin(3.7 * c + 1));
        y += lift * Math.sin(Math.PI * q) ** 1.5;
      }
      const mess = (1 - quality) * L;
      const hipY = hipRestY + gait.bob * L * Math.cos(2 * Math.PI * (p - S / 2)) + 0.03 * mess * Math.sin(2 * Math.PI * 2.3 * t);
      const fx = x + gait.footOffset * L + 0.05 * mess * Math.sin(2 * Math.PI * 1.7 * t + c);
      set(hipY, fx, y, speed / fps);
      onCycle?.(c, p);
    }
  }
  /** Ease the floor to a stop while moving into a pose (a stumble or trip). */
  // Falls are timed close to free fall: the hip drops ~0.27 m, which takes about 0.24 s.
  const fallTo = (dur, target, carry = 0) => moveTo(dur, target, easeIn, carry);

  function walkLoop() {
    cur = { ...standing };
    walk(1, gait.cycleSeconds ?? 1.6, 1);
    return frames;
  }

  function learningLoop() {
    const T = gait.cycleSeconds ?? 0.9;
    const speed = stride / (S * T);
    const episodes = gait.episodeLabels ?? ['episode 1', 'episode 38', 'episode 211', 'episode 904', 'episode 4,096'];
    cur = { ...lying, ...ik(lying.hipY, lying.fx, lying.fy) };

    // 1: pushes halfway up, shakes, crumples straight down.
    label = episodes[0];
    hold(0.3);
    moveTo(0.8, { hipY: mix(lying.hipY, hipRestY, 0.6), fx: 0.25 * L, fy: groundY });
    hold(0.6, 0.025, 7);
    moveTo(0.18, { hipY: groundY + 0.16 * L, fx: 0.06 * L, fy: groundY }, easeIn);
    settle(0.35);
    hold(0.25);

    // 2: gets all the way up, tries a step, kicks its foot out and sits down hard.
    label = episodes[1];
    moveTo(0.9, standing);
    hold(0.35, 0.012, 6);
    moveTo(0.25, { hipY: hipRestY - 0.03 * L, fx: standing.fx + 0.25 * L, fy: groundY + 0.25 * L }, easeOut);
    fallTo(0.24, lying);
    settle(0.4);
    hold(0.2);

    // 3: something weird: stutter-hops, then holds its leg out and propellers the shin.
    label = episodes[2];
    moveTo(0.8, standing);
    seg(0.8, (_u, t) => {
      const hop = 0.045 * L * Math.abs(Math.sin(2 * Math.PI * 2.5 * t));
      set(hipRestY + hop, standing.fx + 0.03 * L * Math.sin(2 * Math.PI * 5 * t), groundY + hop * 0.9);
    });
    {
      const startT1 = cur.t1;
      const startT2 = cur.t2;
      seg(0.3, (u) => setAngles(hipRestY, mix(startT1, 0.05, smooth(u)), mix(startT2, -0.4, smooth(u))));
      seg(0.9, (u) => setAngles(hipRestY - 0.06 * L * easeIn(u), 0.05 + 0.08 * Math.sin(9 * u), -0.4 - 4 * Math.PI * smooth(u)));
    }
    fallTo(0.24, lying);
    settle(0.35);
    hold(0.15);

    // 4: walks two steps, wobbly; trips on the third and goes down.
    label = episodes[3];
    moveTo(0.8, standing);
    walk(2, T, 0.35);
    moveTo(0.2, { hipY: hipRestY - 0.06 * L, fx: cur.fx - 0.05 * L, fy: groundY + 0.02 * L }, smooth, speed * 0.2);
    fallTo(0.26, lying, speed * 0.1);
    settle(0.35);
    hold(0.15);

    // 5: gets it: three clean steps, then sits down on purpose (back to the start).
    label = episodes[4];
    moveTo(0.7, standing);
    walk(4, T, 1);
    moveTo(0.8, lying);
    hold(0.2);
    return frames;
  }

  return { walkLoop, learningLoop };
}
