# Walking leg (OpenSim2Real card)

`node scripts/render-leg-walk.mjs` renders the leg walking in place and writes two
24-frame sprite strips to `public/assets/projects/opensim2real/`:

- `leg-walk-outline-spritesheet.webp`: white line art, shown at rest
- `leg-walk-colored-spritesheet.webp`: shaded, cross-faded in on hover

`WalkingLeg` in `src/components/visuals/SpinningLeg.tsx` plays them. With no model
in the config the script renders a built-in **placeholder** leg.

Needs Playwright once: `npm install --no-save playwright && npx playwright install chromium`.
Add `--frames-dir /tmp/leg` to also get contact sheets for checking the motion.
A render takes about 2 minutes on a CPU-only machine.

## Adding the real leg

1. Put the CAD in `scripts/leg-walk/model/` as STEP (`.step`/`.stp`) or STL. Either one
   file per link, or one STEP assembly with its bodies picked out by name.
2. Fill in `model` in `leg.config.json`:

```jsonc
"model": {
  "up": [0, 0, 1],          // model axis that points up when the leg stands
  "forward": [1, 0, 0],     // model axis the leg walks towards (knee side)
  "parts": [
    { "link": "base",  "file": "scripts/leg-walk/model/leg.step", "match": "housing|motor|rail" },
    { "link": "thigh", "file": "scripts/leg-walk/model/leg.step", "match": "thigh|upper" },
    { "link": "shin",  "file": "scripts/leg-walk/model/shin.stl" },
    { "link": "boom",  "file": "scripts/leg-walk/model/leg.step", "match": "boom" },
    { "link": "post",  "file": "scripts/leg-walk/model/leg.step", "match": "post|base_stand" }
  ],
  "hubPivot":  [0, 0, 0],   // a point on the planarizer's pitch hinge (boom to post)
  "hipPivot":  [0, 0, 0],   // a point on the hip joint axis
  "kneePivot": [0, 0, 0],   // a point on the knee joint axis
  "footTip":   [0, 0, 0]    // the point of the foot that touches the ground
}
```

Points are in the model's own coordinates and units, with the parts in their assembled
positions. The two joint axes must be parallel (`up` x `forward`).
`match` is a case-insensitive regex on the STEP body names.

The leg is a monopod on a planarizer: `boom` parts pitch about `hubPivot` as the hip
bobs, `post` parts stay put, and the floor is drawn as the foot's circular track around
the post. Leave out `boom`/`post` (and `hubPivot`) to keep the stand-in boom and post;
set `planarizer.enabled` to false to drop it.

3. Tune `gait` (stride, step height, crouch, knee direction) and `camera` (yaw, pitch)
   and render again.
