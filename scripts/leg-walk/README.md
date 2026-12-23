# Hopping leg (OpenSim2Real card)

`node scripts/render-leg-walk.mjs` renders the OpenSim2Real monopod "learning to hop" and
writes two frame-grid sprite sheets to `public/assets/projects/opensim2real/`, plus their
layout in `src/components/visuals/leg-hop.meta.json`:

- `leg-hop-outline.webp`: white line art, shown at rest
- `leg-hop-colored.webp`: the site's purple art style, cross-faded in on hover

`HoppingLeg` in `src/components/visuals/SpinningLeg.tsx` plays them. Poses that come round
again are drawn once and replayed through `sequence`; the episode counter comes out as `labels`
and is shown as text on the page. Files in `public/` aren't hashed, so rename the output when
the art changes or browsers keep the old one.

## Rendering

The model is Dawson's `planar-monopod-assembly.step` (Onshape export, kept in the project files,
not in git: 32 MB). Split it into STLs first (about 3 minutes), then render (about 8 minutes on a
CPU-only machine):

    node scripts/leg-walk/prepare-monopod.mjs path/to/planar-monopod-assembly.step
    node scripts/render-leg-walk.mjs

Needs Playwright once: `npm install --no-save playwright && npx playwright install chromium`.
Add `--frames-dir /tmp/leg` for contact sheets, to check the motion by eye.

## What is where

- `leg.config.json`: joint points, hop timing, camera, colours. If the CAD changes, re-check the
  points here, the `KNEE`/`HIP` constants in `prepare-monopod.mjs` and `BELTS` in `render.js`.
- `motion.js`: the seven attempts. One leg can't walk, so it hops: true ballistic flight, slowed
  to about half speed. Failures go over forwards.
- `render.js`: draws each frame in layers, with see-through covers over the motors and belts.

Two liberties: the CAD clamps the body to the boom, but here it can tip about the boom's end; and
the post's square base plate is drawn as a round pad, because the floor turns under it.
