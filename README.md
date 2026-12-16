# threejs-abenics

My attempt at recreating [ABENICS active ball joint](https://www.youtube.com/watch?v=AHUv9Zda_48) maths using three.js based on [original paper](https://www.researchgate.net/figure/Prototype-of-a-new-active-ball-joint-mechanism-ABENICS_fig1_351357682).

[Modelling of gears here](https://www.floatingintheclouds.com/series/ball-joint/).

Simulation does not currently work correctly! Need **someone** to fix cos I am done with it.

* Demo running here: [https://aegis1980.github.io/threejs-abenics/](https://aegis1980.github.io/threejs-abenics/). Takes a moment to show up.
* To run locally: with vs code use Live Server entension. Should serve up as `localhost:5500` in browser.


-----

**Update December 2026 (5+ years later!)**

I don't need to find a friend now to fix my code now! There is AI (GPT_6.3 Astra here).
Apparently my modelling in Fusion360 also not quite correct. Oh well, I tried - fixed that too. 

Sim works now.

### Demo models

Each page loads one compressed GLB from `gear_models/`. The [corrected demo](./corrected/) uses a simplified mesh made from the IGES solids. The original demo keeps the triangles from the STL files. Both pages reuse one pinion mesh for the two drives.

The GLBs are ready to serve. After editing the source models, rebuild them from the repository root with Node.js 24 and npm.

```sh
npm --prefix tools ci
npm --prefix tools run build
```

Use the full IGES solids for measurements and fit checks. The GLBs are for display.

