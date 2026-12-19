# Running engine (Buell card)

The Buell card's coloured layers (`public/assets/projects/buell-lightning/engine/`) are a section through both bores of the XB12 running through one full four-stroke cycle (720° of
crank, 48 frames): crank and flywheels turning, fork-and-blade rods on the shared crankpin,
pistons, valves, springs and rockers moving, with the intake charge (blue), spark, flame front,
burning gas and exhaust (orange to grey) in each cylinder. Flow through the ports is drawn like
the PAPR card's airflow: faint guide lines with glowing chevrons, blue in and orange out.

It is two stacked images: `section-static.webp` (the heads, cylinders and case, which never move,
drawn once) and `section-view.webp` (only the moving parts and gas, animated). Keeping the detailed
heads out of the animation keeps it under 1 MB.

It follows the Harley 45° layout: the front cylinder fires, the rear fires 315° later, and the
front fires again 405° after that. Bore 88.9 mm, stroke 96.8 mm, 189 mm rods; timing and colours
are in `engine.config.json`.

## What is CAD and what is modelled

Dawson's `Buell XB12 Engine Assembly.STEP` (SolidWorks export, in the project files, 61 MB zipped)
holds the **top end only**: cylinders, heads, valves, springs, rockers, pushrods, gaskets and
covers. The crankcase, flywheels, crankpin, rods and pistons are built in `render.js` from the
numbers above. Pushrods are on the cam side of the cut, so they are left out; the rockers are
kept whole so they can be seen rocking. The cam-chest and gearbox line art on the left
(`side-lines.webp`) is kept from the old hand-made section view.

## Rebuilding

    # once: tessellate the STEP (about 4 minutes) and pack it (needs numpy and shapely)
    node --max-old-space-size=12000 scripts/engine-run/tessellate-buell.mjs "Buell XB12 Engine Assembly.STEP" /tmp/buell.json
    python3 -I scripts/engine-run/pack-buell.py /tmp/buell.json scripts/engine-run/model

    # render (about 1 minute) and encode the two card layers, the still, and a preview GIF
    node scripts/render-engine-run.mjs --frames-dir /tmp/engine-frames
    python3 -I scripts/engine-run/encode.py /tmp/engine-frames --gif /tmp/buell-running.gif

`model/` is git-ignored. The renderer needs Playwright's Chromium; set `CHROMIUM_PATH` to use
another build. `--only 0,12,24` renders just those frames, `--no-gas` leaves the gas out, `--full` renders
whole frames instead of the two layers.
