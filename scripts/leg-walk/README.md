# Walking leg (OpenSim2Real card)

`node scripts/render-leg-walk.mjs` renders the monopod and writes two frame-grid
sprite sheets to `public/assets/projects/opensim2real/`, plus their layout in
`src/components/visuals/leg-walk.meta.json`:

- `leg-walk-outline-spritesheet.webp`: white line art, shown at rest
- `leg-walk-colored-v2.webp`: deep purple fill with gradient lines (the site's
  colour art style), cross-faded in on hover

`motion` in the config picks the script from `motion.js`: `learning` (a training
montage: it collapses, trips, does something weird, stumbles, then walks, with an
episode counter) or `walk` (one clean cycle, looped).

`WalkingLeg` in `src/components/visuals/SpinningLeg.tsx` plays them. With no model
in the config the script renders a built-in **placeholder** leg.

## The OpenSim2Real monopod (current config)

The model is Dawson's `planar-monopod-assembly.step` (Onshape export, kept in the project
files, not in git: 32 MB). Split it into per-link STLs first (about 2 minutes):

    node scripts/leg-walk/prepare-monopod.mjs path/to/planar-monopod-assembly.step
    node scripts/render-leg-walk.mjs

`leg.config.json` already holds its joint points (hip bearing, knee pulley, foot tip,
boom hinge, floor). If the CAD changes, re-check the `KNEE`/`HIP` constants in
`prepare-monopod.mjs` and the points in the config.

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

## Hopping version (draft, not used by the site yet)

`render-hop.html` + `render-hop.js` + `hop-motion.js`, set up by `hop.config.json`, redraw the
leg as a hopper with see-through covers. `motion` is `hop` (one looping hop) or `learning` (the
story, seven attempts; repeated poses are drawn once and replayed through `sequence`). The episode
counter comes out as `labels` in the meta, to be shown as text on the page. They use the split `-cover`/`-belt`/`-drive` STLs from `prepare-monopod.mjs`.
`render-leg-walk.mjs` still opens the walking version.
