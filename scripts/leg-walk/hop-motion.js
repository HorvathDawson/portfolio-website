// Motion for the hopping monopod. A one-legged machine can't walk: every step
// has a flight phase, so the hip follows a real ballistic arc between contacts
// and the leg compresses like a spring while the foot is planted.
//
// Each frame is { hipY, t1, t2 (absolute joint angles), travel (floor distance
// so far), force (0..1, push into the floor), land: {age, travel, fx, hit}, label }.
// Lengths are metres-free: everything scales with the leg length L; time is in
// real seconds and played back at `slow` speed.

const G = 9.81;
const mix = (a, b, u) => a + (b - a) * u;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (u) => u * u * (3 - 2 * u);
const easeIn = (u) => u * u;
const easeOut = (u) => 1 - (1 - u) * (1 - u);

export function makeHop({ L, L1, L2, groundY, metre, fps, hop, strideLength }) {
  const { flight, stance, touchdown, tuck, slow, footOffset, cactusAt } = hop;
  const T = flight + stance;
  const v = strideLength / T; // floor speed: exactly one cactus per hop
  const sweep = v * stance; // how far the planted foot travels under the hip
  const g = G * metre;
  const dip = (g * (flight / 2) * stance) / Math.PI; // stance dip that matches the landing speed
  const yTD = groundY + touchdown * L;

  function ik(hipY, fx, fy) {
    const y = fy - hipY;
    const d = clamp(Math.hypot(fx, y), Math.abs(L1 - L2) + 1e-6, 0.998 * (L1 + L2));
    const t1 = Math.atan2(y, fx) + Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    return { t1, t2: Math.atan2(y - L1 * Math.sin(t1), fx - L1 * Math.cos(t1)) };
  }

  /** The hop at time t (0 = lift-off): flight, then stance. `wobble` 0 = clean, 1 = flailing. */
  function hopAt(t, wobble = 0) {
    const fo = footOffset * L;
    if (t < flight) {
      const u = t / flight;
      const hipY = yTD + (g / 2) * t * (flight - t);
      const r0 = Math.hypot(sweep / 2, touchdown * L);
      const a0 = Math.atan2(sweep / 2, touchdown * L);
      const r = mix(r0, tuck * L, Math.sin(Math.PI * u) ** 1.3);
      const a = mix(-a0, a0, smooth(clamp(u * 1.12 - 0.04, 0, 1)));
      const flail = 0.13 * wobble * L * Math.sin(4 * Math.PI * u) * Math.sin(Math.PI * u);
      return { hipY, fx: fo + r * Math.sin(a) + flail, fy: Math.max(groundY, hipY - r * Math.cos(a)), force: 0 };
    }
    const p = (t - flight) / stance;
    return {
      hipY: yTD - dip * (1 + 0.3 * wobble) * Math.sin(Math.PI * p),
      fx: fo + sweep * (0.5 - p),
      fy: groundY,
      force: Math.sin(Math.PI * p),
    };
  }

  const frames = [];
  let travel = 0;
  let label = '';
  let cur;
  let land = null;
  const dt = slow / fps; // real seconds per frame
  const push = (s) => {
    const a = s.t1 === undefined ? ik(s.hipY, s.fx, s.fy) : { t1: s.t1, t2: s.t2 };
    cur = {
      hipY: s.hipY, ...a,
      fx: L1 * Math.cos(a.t1) + L2 * Math.cos(a.t2),
      fy: s.hipY + L1 * Math.sin(a.t1) + L2 * Math.sin(a.t2),
    };
    if (land) land = { ...land, age: land.age + 1 / fps };
    frames.push({ ...cur, travel, label, force: s.force ?? 0, land: land && land.age < 0.6 ? { ...land, moved: travel - land.travel } : null, trail: s.trail ?? false });
  };
  const touch = (hit, at = cur.fx) => { land = { age: -1 / fps, travel, fx: at, hit }; };
  /** Plays a segment lasting `dur` seconds on screen. */
  const seg = (dur, fn) => {
    const n = Math.max(1, Math.round(dur * fps));
    const from = { ...cur };
    for (let i = 1; i <= n; i++) push(fn(i / n, from, i / fps));
  };
  const to = (dur, target, ease = smooth, dTravel = 0) => {
    const n = Math.max(1, Math.round(dur * fps));
    seg(dur, (u, f) => {
      travel += dTravel / n;
      const e = ease(u);
      return { hipY: mix(f.hipY, target.hipY, e), fx: mix(f.fx, target.fx, e), fy: mix(f.fy, target.fy ?? groundY, e), force: (target.force ?? 0) * u ** 3 };
    });
  };
  const settle = (dur, size = 0.035) =>
    seg(dur, (u, f) => ({ hipY: f.hipY + size * L * Math.exp(-4 * u) * Math.abs(Math.sin(3 * Math.PI * u)), fx: f.fx, fy: f.fy }));

  /** One hop as whole frames, starting at lift-off. */
  const hopFrames = Math.round(T / dt);
  function oneHop(from = 0, upTo = hopFrames, wobble = 0) {
    for (let k = from + 1; k <= upTo; k++) {
      const t = (k / hopFrames) * T;
      travel += strideLength / hopFrames;
      const before = ((k - 1) / hopFrames) * T;
      const s = hopAt(k === hopFrames ? T - 1e-9 : t, wobble);
      if (before < flight && t >= flight) touch(1, s.fx);
      push({ ...s, trail: true });
    }
  }

  /** One clean hop, looped. */
  function hopLoop() {
    cur = { hipY: yTD, fx: footOffset * L - sweep / 2, fy: groundY };
    oneHop();
    const n = frames.length;
    oneHop(); // run in, so dust and trail are already steady in the frames kept
    const kept = frames.splice(n);
    const base = kept[0].travel - strideLength / hopFrames;
    kept.forEach((f) => { f.travel -= base; });
    return { frames: kept, sequence: null, loopTravel: strideLength };
  }

  /**
   * The training montage. Every attempt gets further than the one before:
   * twitches, half stands, hops on the spot, clips a cactus, clears one but
   * crumples, clears two, and finally keeps going.
   */
  function learningLoop(names) {
    const lying = { hipY: groundY + 0.2 * L, fx: 0.55 * L }; // foot just short of the next cactus
    const crouch = { hipY: yTD - dip, fx: footOffset * L, force: 1 };
    const takeOff = { hipY: yTD, fx: footOffset * L - sweep / 2, force: 0.6 };
    cur = { hipY: lying.hipY, fx: lying.fx, fy: groundY };
    // Every push-off starts here, so the cactus is always mid-way through the jump.
    travel = -sweep / 2;
    /** Floor distance to the nearest push-off spot ahead. */
    const toNextStart = () => {
      const d = (((-sweep / 2 - travel) % strideLength) + strideLength) % strideLength;
      return d > 0.9 * strideLength ? d - strideLength : d; // a hair past it: ease back, not a whole hop on
    };
    const rest = (dur) => settle(dur, 0);
    const getUp = () => to(0.4, crouch);
    const jump = () => to(0.15, takeOff, easeIn, sweep / 2);
    const midStance = Math.round((hopFrames * (flight + stance / 2)) / T);
    /** The leg gives way under a landing: from mid-stance to flat on the floor. */
    const crumple = () => {
      to(0.2, lying, easeOut, toNextStart());
      settle(0.3, 0.05);
      rest(0.15);
    };

    label = names[0]; // a twitch
    rest(0.3);
    to(0.3, { hipY: groundY + 0.37 * L, fx: 0.46 * L });
    to(0.15, lying, easeIn);
    settle(0.25);
    rest(0.1);

    label = names[1]; // half way up, shaking, and down
    to(0.45, { hipY: groundY + 0.62 * L, fx: 0.26 * L });
    seg(0.35, (u, f, t) => ({ hipY: f.hipY + 0.022 * L * Math.sin(2 * Math.PI * 6 * t), fx: f.fx + 0.015 * L * Math.sin(2 * Math.PI * 4 * t), fy: groundY }));
    to(0.2, lying, easeIn);
    settle(0.3);
    rest(0.1);

    label = names[2]; // off the ground for the first time, on the spot
    getUp();
    to(0.12, { hipY: yTD, fx: footOffset * L }, easeIn);
    {
      const air = 0.6 * flight;
      seg(air / slow, (u) => {
        const hipY = yTD + (g / 2) * air * air * u * (1 - u);
        return { hipY, fx: footOffset * L, fy: hipY - touchdown * L + 0.1 * L * Math.sin(Math.PI * u) };
      });
    }
    to(0.12, { hipY: yTD - 0.7 * dip, fx: 0.12 * L }, easeOut);
    crumple();

    label = names[3]; // jumps forward, too low, and catches the cactus
    getUp();
    jump();
    const low = Math.round(hopFrames * 0.3);
    for (let k = 1; k <= low; k++) {
      const u = k / low;
      travel += strideLength / hopFrames;
      push({ hipY: yTD + 0.1 * L * easeOut(u), fx: footOffset * L - sweep / 2 + 0.12 * L * u, fy: groundY + 0.07 * L * Math.sin(u * Math.PI * 0.6) });
    }
    const cactusX = () => cactusAt * strideLength - (travel % strideLength); // ahead of the hip
    const toe = 0.07 * L;
    to(0.1, { hipY: yTD + 0.06 * L, fx: cactusX() - 0.05 * L - toe, fy: groundY + 0.09 * L }, easeOut, 0.05 * L);
    to(0.24, { hipY: groundY + 0.2 * L, fx: cactusX() - 0.12 * L - toe, fy: groundY + 0.02 * L }, easeIn, 0.12 * L);
    settle(0.35, 0.05);
    rest(0.15);

    label = names[4]; // hauls its foot over that one, clears the next, crumples on landing
    {
      const a = { ...cur };
      const d = toNextStart();
      const n = Math.round(0.55 * fps);
      for (let k = 1; k <= n; k++) {
        const e = smooth(k / n);
        travel += d / n;
        push({ hipY: mix(a.hipY, crouch.hipY, e), fx: mix(a.fx, crouch.fx, e), fy: groundY + 0.24 * L * Math.sin(Math.PI * Math.min(1, (k / n) * 1.25)) ** 1.2 * (k / n < 0.8 ? 1 : 0) });
      }
    }
    jump();
    oneHop(0, midStance, 0.9);
    crumple();

    label = names[5]; // two in a row, then its knee goes
    getUp();
    jump();
    oneHop(0, hopFrames, 0.45);
    oneHop(0, midStance, 0.7);
    crumple();

    label = names[6]; // gets it, and keeps going
    getUp();
    jump();
    for (let k = 0; k < 5; k++) oneHop();
    oneHop(0, midStance);
    to(0.6, lying, smooth, toNextStart());
    return { frames, sequence: null, loopTravel: travel + sweep / 2 };
  }
  return { hopLoop, learningLoop, hopFrames, info: { dip: dip / L, apex: (g * flight * flight) / 8 / L, sweep: sweep / L } };
}
