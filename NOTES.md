# Cloud Aces (status 2026-12-27)

WW1 third-person dogfighter, Crimson Skies x War Thunder. Clouds are the top priority.

## Decided by the user
- Browser + WebGPU, solo with AI squads, mouse aim, realistic/cinematic look. Blender for all solid models.
- Armor: drops where a plane died (sink, then vanish) or a few hovering stations that come back later.
- Power-ups: missiles, smoke trails, sky mines, stealth, x-ray.

- Clouds low and dense (asked 2026-12-24): bases from about 240 m, 45%+ sky cover, few wide gaps. Counts are `cfg` and height is `SLAB_Y` in `src/world/cloudscape.ts`.

## Run
- `npm run dev` (port 5191), `npm test` (flight model), `npm run build`.
- Models: `bash blender/build.sh planes camel spad ...` and `bash blender/build.sh props pickups scenery trees`.
  `blender/props.blend` is an editable copy; running the scripts overwrites the GLBs in `public/models`.

## Map
- `src/gfx`: engine, shaders, atmosphere, particles. `src/world`: clouds, terrain, skies (`times.ts` has exposure).
- `src/planes/roster.ts`: all plane stats. `src/sim`: flight, AI, combat, pickups. `DIFF` in `game.ts` sets difficulty.
- In the browser console: `G` game, `E` engine, `G.autopilot = true` lets the AI fly your plane.

- Lens water and oil: `src/gfx/lens.ts` (behaviour), `lens.wgsl` and `post.wgsl` (look). Look behind: C, middle mouse or LB.
- Plane bump maps: painted in `blender/planes.py` (`wing_relief`, `side_relief`, `cowl_relief`), saved losslessly as `public/models/<plane>_n.webp`; strength is `normalScale` in `models.ts`.

- Stalls: `Body.depart` and `Body.spin` in `src/sim/flight.ts`. About 4 to 5 s without control, 300 to 400 m lost.
- Dives: `Body.dive` drives shake, edge blur, vapor, wind noise and about 20% heavier controls.
- In cloud the HUD and map hide enemies and show only rough arrows (`Hud.hint`), unless X-ray is on. A side down to its last two planes shows on the other side's map (`Game.tracked`); stealth still hides them.

## Measured
- RTX 5080 at 2560x1440: about 1.2 / 2.2 / 2.9 ms per frame on medium / high / ultra.

## Not tested
- Gamepad, mouse capture in normal Chrome, how it sounds, weaker GPUs, a full match flown by a person.

## Rockets
- Limits live in `ROCKET` in `src/sim/game.ts`: turn .16 rad/s (about 9°/s), 20° seeker cone, 4.5 s of guidance, bursts within 6 m. Once a target leaves the cone or guidance runs out, the rocket flies straight.
- Measured against a D.VII: straight flight is hit; a hard break at 180 m or more gets away, at 120 m it is too late; crossing shots miss. In simulated battles rockets hit 39% of the time (was 92%).

## Plane models
- Built entirely by `blender/planes.py`: about 93,000 to 137,000 triangles each up close (was 14,000 to 21,000), under 10,000 for the distance model. Paint and relief are baked at 3072 px.
- `QUICK=1 bash blender/build.sh planes camel` renders a shape preview without baking (about 25 s). `blender/inspect_glb.py` renders a shipped model in clay with its wireframe.

## Guns, damage and G
- Every plane has its own guns in `src/planes/guns.ts`: Camel four guns that overheat fast, S.E.5a two machine guns, SPAD one 37 mm cannon, Dr.I twin light guns, Albatros one heavy gun, D.VII two 20 mm cannons, Bristol slow-loading rockets plus a rear gunner who fires by himself (`turret()` in `game.ts`).
- Damage is per part (`src/sim/damage.ts`): engine costs power and misfires, wings cost lift and roll and pull to the damaged side, tail costs pitch and rudder, guns fire slower and wider. Armor soaks most part damage. Armor pickups mend parts.
- High G builds `strain`: colour drains, vision narrows, and a nearly blacked-out pilot pulls less. It starts above 3.9 g.
- In cloud, every enemy within 2,000 m gets a rough arrow, bigger when closer. A single nearest-enemy arrow was tried and the user had it reverted.
- Control surfaces turn about the node's own X axis from the pose stored in `userData.rest`. A surface on another wing needs its own node (`aileron_L2`, `aileron_R2`).
- Pilots: `torso` and `head` nodes are animated in `crew()`; the scarf is a small cloth in `src/planes/scarf.ts`.
- Gun sounds are CC0 recordings: `tools/guns.py` cuts, layers and pitches them into `public/sounds`, sources are in `public/sounds/CREDITS.md`. Everything else is rendered from pure functions in `src/audio/synth.ts` (engines) and `src/audio/foley.ts` (near misses, hits on your plane); `audio.ts` only mixes and pans.
- Camera feel is in `src/sim/feel.ts`: springs that take recoil (`kick` per gun in `guns.ts`), hits, and close passes. Rounds are felt within 14 m, aircraft and enemy rockets within 45 m and only when passing fast, so formation flying is calm. Blur is `engine.smear`, drawn in `post.wgsl`, weakest at the center.
- Muzzle smoke size is `puff` per gun.
- When simulating battles without drawing, stub `G.fx.once`, or its list grows without limit.

## Shoot-downs
- `src/sim/fate.ts` picks how a plane dies from the damage on each part, the last part hit, the weapon and the height: `burst` (rockets, mines, 20/37 mm shells), `torch` (engine), `wing`, `tail`, `ammo` (guns), `pilot` (sound airframe), `crash` (flew into the ground). They mix: a wrecked engine burns whatever else broke. The same death twice in a row is half as likely. The fuel only explodes in mid-air with height to spare.
- `src/planes/breakup.ts` cuts each plane's own mesh into fuselage, tail, wings, wing tips and propeller at load, with ragged edges. No Blender work is needed for a new plane.
- `src/sim/wreck.ts` flies the pieces. Fall speeds are in `FALL`. Steep hits explode, shallow ones bounce and tear apart, river hits splash and sink. At most 9 wrecks exist at once, and their pieces are reused (`Kit.free`).
- The dead player's camera follows their own wreck from the side. The armor parachute opens 1.1 s after the kill so it does not hide the blast.
- `Game.start` draws a speck with every wreck material so the first kill does not stutter.
- Measured (RTX 5080, 1600x900, ultra): about 4 ms per frame, under 8 ms in the frames after a kill. Occasional longer frames in a hidden browser pane also appear without kills.

## Publishing
- The live copy is https://asapefferman.com/cloud-aces/. From this folder: `npx vite build --base ./ --outDir ../asa-portfolio/dist/cloud-aces --emptyOutDir`, then `wrangler deploy` in `asa-portfolio`.
- New files can return 404 for a few seconds after a deploy. Model downloads retry for this reason.
