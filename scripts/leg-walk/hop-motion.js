// Motion for the hopping monopod. A one-legged machine can't walk: every step
// has a flight phase, so the hip follows a real ballistic arc between contacts
// and the leg compresses like a spring while the foot is planted.
//
// Each frame is { hipY, t1, t2 (absolute joint angles), travel (floor distance
// so far), pitch (body about the boom, negative = tipped forward), knocked: {n, lean},
// force (0..1, push into the floor), land: {age, travel, fx, hit}, label }.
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
  let pitch = 0;
  let knocked = null; // the cactus lying flat: its number round the track, and how far over it is
  const dt = slow / fps; // real seconds per frame
  const push = (s) => {
    const a = s.t1 === undefined ? ik(s.hipY, s.fx, s.fy) : { t1: s.t1, t2: s.t2 };
    cur = {
      hipY: s.hipY, ...a,
      fx: L1 * Math.cos(a.t1) + L2 * Math.cos(a.t2),
      fy: s.hipY + L1 * Math.sin(a.t1) + L2 * Math.sin(a.t2),
    };
    if (s.pitch !== undefined) pitch = s.pitch;
    if (knocked && knocked.lean < 1) knocked = { ...knocked, lean: Math.min(1, knocked.lean + 6 / fps) };
    if (land) land = { ...land, age: land.age + 1 / fps };
    frames.push({ ...cur, travel, label, force: s.force ?? 0, land: land && land.age < 0.6 ? { ...land, moved: travel - land.travel } : null, trail: s.trail ?? false, pitch, knocked });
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

  const cactusX = (n) => (cactusAt + n) * strideLength - travel;
  const knock = (n) => { if (!knocked) knocked = { n, lean: 0 }; };
  /** Flattens a cactus once the falling leg or body comes down on it. */
  const crush = (hipY, fx) => {
    const n = Math.floor((travel + 0.3 * L) / strideLength - cactusAt); // last one short of the body's front
    const x = cactusX(n);
    const height = (hipY - groundY) * Math.min(1, (x - fx) / -fx);
    if (x > fx && height < 0.32 * L) knock(n);
  };

  /**
   * Goes over forwards: the foot stays where it is on the floor, the hip swings
   * over it like a falling pole while the body tips about the boom, and it ends
   * face down with the leg stretched out behind. `pace` 2 = topples from rest,
   * nearer 1 = already moving.
   */
  function tumble(dur, pace, slide) {
    const a = { ...cur, pitch };
    const lift = a.fy - groundY;
    const r0 = Math.hypot(a.fx, a.hipY - a.fy);
    const p0 = Math.atan2(-a.fx, a.hipY - a.fy);
    const flat = 0.11; // hip height when face down, in leg lengths
    const r1 = 0.985 * L;
    const p1 = Math.acos((flat * L) / r1);
    const n = Math.round(dur * fps);
    let fx = a.fx;
    for (let k = 1; k <= n; k++) {
      const w = (k / n) ** pace;
      const r = mix(r0, r1, smooth(k / n));
      const p = mix(p0, p1, w);
      const fy = groundY + lift * (1 - w);
      const next = -r * Math.sin(p);
      travel += fx - next;
      fx = next;
      const hipY = fy + r * Math.cos(p);
      crush(hipY, fx);
      push({ hipY, fx, fy, pitch: mix(a.pitch, -1.62, w) });
    }
    // Lands, bounces once and slides to a stop.
    const m = Math.round(0.4 * fps);
    for (let k = 1; k <= m; k++) {
      const u = k / m;
      travel += slide * L * (easeOut(u) - easeOut((k - 1) / m));
      crush(groundY + flat * L, fx);
      const bounce = Math.exp(-3 * u) * Math.abs(Math.sin(2 * Math.PI * u));
      push({ hipY: groundY + flat * L + 0.09 * L * bounce, fx, fy: groundY, pitch: -1.62 + 0.3 * bounce });
    }
    for (let k = Math.round(0.35 * fps); k > 0; k--) push({ hipY: groundY + flat * L, fx, fy: groundY });
  }

  /**
   * The training montage. Every attempt gets further than the one before:
   * twitches, half stands, hops on the spot, trips on a cactus, clears one,
   * clears two, and finally keeps going. Failures go over forwards; then the
   * simulation resets (a short dissolve back to the start pose).
   */
  function learningLoop(names) {
    const lying = { hipY: groundY + 0.2 * L, fx: 0.55 * L }; // sat down, foot just short of the next cactus
    const crouch = { hipY: yTD - dip, fx: footOffset * L, force: 1 };
    const takeOff = { hipY: yTD, fx: footOffset * L - sweep / 2, force: 0.6 };
    const start = () => {
      cur = { ...lying, fy: groundY, ...ik(lying.hipY, lying.fx, groundY) };
      travel = -sweep / 2; // so the cactus is mid-way through the jump
      pitch = 0;
      knocked = null;
    };
    const reset = () => {
      const from = frames.at(-1);
      start();
      push({ ...cur });
      const to_ = frames.pop();
      for (const w of [0.25, 0.5, 0.75]) frames.push({ ...from, dissolve: { to: to_, w } });
    };
    const rest = (dur) => settle(dur, 0);
    const getUp = () => to(0.4, crouch);
    const jump = () => to(0.15, takeOff, easeIn, sweep / 2);
    const midStance = Math.round((hopFrames * (flight + stance / 2)) / T);
    /** A hop that tips forward as it goes, up to frame `upTo`. */
    const tippingHop = (upTo, wobble, tip) => {
      const at = frames.length;
      const p0 = pitch;
      oneHop(0, upTo, wobble);
      for (let k = at; k < frames.length; k++) frames[k].pitch = p0 + (tip - p0) * smooth((k - at + 1) / upTo);
      pitch = tip;
    };
    start();

    label = names[0]; // a twitch
    rest(0.3);
    to(0.3, { hipY: groundY + 0.37 * L, fx: 0.46 * L });
    to(0.15, lying, easeIn);
    settle(0.25);
    rest(0.1);

    label = names[1]; // half way up, shaking, and over it goes
    to(0.5, { hipY: groundY + 0.68 * L, fx: 0.06 * L });
    seg(0.35, (u, f, t) => ({ hipY: f.hipY + 0.022 * L * Math.sin(2 * Math.PI * 6 * t), fx: f.fx - 0.08 * L * u + 0.015 * L * Math.sin(2 * Math.PI * 4 * t), fy: groundY, pitch: -0.12 * u }));
    tumble(0.6, 2, 0.05);
    reset();

    label = names[2]; // off the ground for the first time, lands off balance
    getUp();
    to(0.12, { hipY: yTD, fx: footOffset * L }, easeIn);
    {
      const air = 0.6 * flight;
      seg(air / slow, (u) => {
        const hipY = yTD + (g / 2) * air * air * u * (1 - u);
        return { hipY, fx: (footOffset - 0.16 * u) * L, fy: hipY - touchdown * L + 0.1 * L * Math.sin(Math.PI * u), pitch: -0.25 * u };
      });
    }
    tumble(0.55, 1.7, 0.08);
    reset();

    label = names[3]; // jumps forward, too low, and trips on the cactus
    getUp();
    jump();
    const low = Math.round(hopFrames * 0.3);
    for (let k = 1; k <= low; k++) {
      const u = k / low;
      travel += strideLength / hopFrames;
      push({ hipY: yTD + 0.1 * L * easeOut(u), fx: footOffset * L - sweep / 2 + 0.12 * L * u, fy: groundY + 0.07 * L * Math.sin(u * Math.PI * 0.6), pitch: -0.1 * u });
    }
    knock(0);
    tumble(0.42, 1.25, 0.2);
    reset();

    label = names[4]; // clears its first cactus, but lands with its foot too far back
    getUp();
    jump();
    {
      const air = Math.round((hopFrames * flight) / T);
      const at = frames.length;
      tippingHop(air, 0.9, -0.45);
      for (let k = at; k < frames.length; k++) { // foot falls short of where a good landing needs it
        const q = frames[k];
        const w = smooth((k - at + 1) / air);
        const fx = q.fx - 0.42 * L * w;
        Object.assign(q, { fx }, ik(q.hipY, fx, q.fy));
        cur = { hipY: q.hipY, fx, fy: q.fy, t1: q.t1, t2: q.t2 };
      }
    }
    tumble(0.45, 1.2, 0.2);
    reset();

    label = names[5]; // two in a row, leaning further each time, then over
    getUp();
    jump();
    tippingHop(hopFrames, 0.4, -0.2);
    tippingHop(midStance, 0.6, -0.5);
    tumble(0.45, 1.3, 0.2);
    reset();

    label = names[6]; // gets it, and keeps going
    getUp();
    jump();
    for (let k = 0; k < 5; k++) oneHop();
    oneHop(0, midStance);
    const over = (((travel + sweep / 2) % strideLength) + strideLength) % strideLength;
    to(0.6, lying, smooth, over > strideLength / 2 ? strideLength - over : -over);
    return { frames, sequence: null, loopTravel: travel + sweep / 2 };
  }
  return { ik, hopLoop, learningLoop, hopFrames, info: { dip: dip / L, apex: (g * flight * flight) / 8 / L, sweep: sweep / L } };
}
