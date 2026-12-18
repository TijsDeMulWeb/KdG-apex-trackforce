# Apex Trackforge

- [x] Inspect the workspace, graphics and Blender tooling.
- [x] 1. Connect the WebGL renderer and metric spline course to the vehicle model.
- [x] 2. Integrate opponents, checkpoints, lap timing, cameras and HUD.
- [x] 3. Bake original Blender assets into GLBs, light and dress five worlds.
- [x] 4. Author roads and place objects in a real-time 3D editor.
- [x] 5. Validate, save, exchange and drive user-created circuits.
- [x] 6. Connect the garage, local records, event selection and career rewards.
- [x] 7. Refine the menu, engine audio, ambience and race feedback.
- [x] 8. Test gameplay, editing, import, persistence and standalone distribution.

## 1.1

- [x] Separate road extension from insertion, preview the next corner, make checkpoints follow edits and highlight problems on the circuit.
- [x] Tune each chassis and test controlled slides, countersteering and grip recovery in different conditions.
- [x] Connect a finite nitro supply to acceleration, exhaust geometry, lighting, sound and the HUD.
- [x] Store damage per car and impact area, enable component repairs and provide emergency service.
- [x] Convert previous saves and implement three stages for each of seven parts.
- [x] Exercise keyboard, gamepad and touch input, the editor, saved profiles, a career finish and collision recovery in the offline build.

## Architecture

TypeScript modules share a small JSON Track format. Course resamples a closed Hermite spline in meters for road construction, collision, AI and editor picking. The simulation owns vehicle dynamics and race timing at a fixed timestep. Three.js renders the world, with Blender-authored GLB assets and runtime procedural geometry. DOM overlays handle menus and the race display. Browser storage holds settings, career progress, records and track designs. The production build targets a locally playable HTML file with bundled fonts, code and models.

The garage and simulation use the same car data in `tuning.ts`. The component model, upgrade prices and repair rules live in `parts.ts`. Each driver owns a copy of the selected car’s condition. `race.ts` records changes to the garage car outside editor test sessions. `bodywork.ts` deforms local copies of affected meshes using panel identifiers exported from Blender, and `exhaust.ts` attaches blue jets to the moving exhaust outlets.

