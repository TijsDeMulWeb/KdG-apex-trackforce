# APEX — Trackforge 1.1

Open **[dist/index.html](dist/index.html)** in a WebGL 2 browser. The standalone game includes the vehicle models, scenery, fonts, code and sound synthesis. It runs offline. Click or press a key to enable audio. For a first lap, choose **Play → Quick race**.

## Web edition

The same game runs as a Laravel 13 application. It needs [Herd](https://herd.laravel.com) with PHP 8.5, plus Node.js and MySQL. Create a MySQL database named `kdg_apex_trackforce` and configure the credentials in `.env` before running setup.

```bash
herd link kdg-apex-trackforce
cp -n .env.example .env
# Check the MySQL credentials in .env
composer setup
```

Then open http://kdg-apex-trackforce.test. `composer setup` installs dependencies, migrates the MySQL database, and builds both editions. For development, run `npm run dev` and keep using the same address.

The web edition and the standalone file have different origins, so each keeps its own progress and circuits. Moving between them, or between the dev server and another host name, does not carry saves over. Use **Library → Export JSON** to move circuits.

## Accounts

In the web edition, the driver button in the top left opens sign in and registration. Launcher sign-in uses the player ID and keeps email accounts separate. Register the exact `APP_URL` followed by `/auth/callback` in the Launcher. Accounts are optional and the standalone file has none. Guest progress stays in the browser, and playing while signed in never changes it.

Launcher players sync all 15 badges after loading or saving progress, saving a new circuit, publishing a verified circuit or posting a ranked lap. The server sends absolute progress after the response. It retries unconfirmed progress from stored results on the next sync and refreshes expired access tokens. If the refresh token has expired, sign out and sign in again. No queue worker is required.

A signed in driver's credits, XP, career results, lap records, selected car and garage (paint, wheels, upgrades and damage) are saved to the account and restored on any browser. When the account has no save yet, you can copy that browser's guest progress or start fresh.

Graphics, audio, camera and units are not synced. Each account keeps its own set in the browser.

### Circuits

While signed in, **Save** in Trackforge stores the circuit in your account. You can then open, edit and race it on any device from **Library** or Custom Race. Saving under a new name makes a copy. Other accounts cannot see your circuits unless you [publish](#publish-a-circuit) one.

Nothing is uploaded on its own. Circuits drawn as a guest stay listed under **On this device only** until you upload them or open one and press **Save**. The guest's own list is never changed.

A circuit leaves that list only after the account has confirmed it. If saving fails, or the circuit changed on another device in the meantime, your version stays there. For a changed circuit, rename yours and save to keep both. Deleting a circuit from your account removes it on every device.

The server applies the same circuit checks and limits as the editor.

Changes are saved in the browser first and sent to the account a moment later. A notice at the top shows pending and failed writes, and failed writes are retried. If the account changed on another device in the meantime, you choose between this device's progress and the cloud save.

After pulling an update, run `php artisan migrate` to create new tables.

### Publish a circuit

In **Library**, press the globe next to a circuit in your account and drive one lap in a stock Veloce R. The lap always uses the version saved in your account. Your garage, credits and records stay as they are. A lap with a recovery, or one longer than ten minutes, does not count.

The browser sends only the recorded controls. The server drives them again on the stored circuit and works out the lap time itself. When that lap finishes, you get a link that anyone can open without an account.

The link shows a copy of the version you tested. Later changes stay private until you publish again, which updates the same link. **Unpublish** in the library disables it. Deleting the original circuit does not, so the library keeps listing the link until you unpublish it.

### Ranked laps

The page behind a public link lists the ten fastest drivers. Anyone can read it. Signed in drivers can set a ranked lap: one lap in a stock Veloce R that leaves the garage, credits, XP and personal bests alone. The server drives the recorded controls on the published copy and counts the physics ticks (120 per second). The board keeps each driver's fastest lap, and equal times are ordered by who set theirs first.

Publishing a changed circuit starts an empty board. Publishing an unchanged one keeps it. **Unpublish** deletes it.

#### Lap verifier

The server runs the game's simulation in Node.js. `npm run build` creates it as `build/verifyLap.mjs`, and `npm run build:verifier` builds only that file. Build it again after every change to the driving model, the terrain or the scenery, together with the game. Otherwise valid laps can be refused.

Herd's web server may not find Node.js. Set its absolute path in `.env`, with quotes if the path contains spaces, and run `php artisan config:clear` if the configuration is cached:

```bash
NODE_BINARY="/absolute/path/from/which/node"
```

If the verifier is missing, crashes or takes longer than 20 seconds, nothing is published or ranked and the reason is in `storage/logs/laravel.log`.

## Driving

| Action                       | Keyboard       | Standard gamepad    |
| ---------------------------- | -------------- | ------------------- |
| Accelerate                   | W or ↑         | RT                  |
| Brake, then hold for reverse | S or ↓         | LT                  |
| Steer                        | A / D or ← / → | Left stick or D-pad |
| Handbrake                    | Space          | A                   |
| Nitro while accelerating     | Either Shift   | B                   |
| Change camera                | C              | X                   |
| Recover on track             | R              | Y                   |
| Pause                        | Esc or P       | Start               |

Use the arrows and Enter to navigate the main menu. On touchscreens, the driving controls appear along the bottom. For the editor, a mouse and keyboard are recommended.

For a drift, turn into a corner at speed and briefly pull the handbrake. Release it and use the accelerator to hold the slide. Steer against the rotation and ease off the throttle to straighten up. The chase camera follows part of the slide and the HUD shows the slip angle. Wet asphalt and gravel have less grip.

Hold **Shift + W** or **B + RT** on a straight to use nitro. The blue **N₂O** touch control also applies the throttle. Each start gives you one tank, initially four seconds. Braking, drifting with the handbrake, leaving the ground or releasing the throttle interrupts the boost. Recovery and new laps do not refill it.

- **Play** includes Quick Race, three-lap Time Trial and unlimited Free Drive.
- **Play → Track Wars** is a match for two to four players on one device. See below.
- **Career** has five events. Win Summit Sprint to unlock the Vortex RS. Each first-place finish opens the next race.
- **Garage** lets you drag to rotate the car, paint the body and rims, install upgrades and repair damage. Browsing only previews a car and compares it with your selected one. Press **Select car** to race it. Paint, upgrades and repairs apply to the car on screen, and locked cars cannot be changed.
- **Custom Race** lets you choose any built-in or saved circuit, up to seven rivals, difficulty, weather, lighting and laps.
- **Settings** includes graphics quality, driver name, units, camera, audio and an optional 12-minute day and night cycle.

## Track Wars

Choose **Play → Track Wars**, set the number of players and enter their names. No account is needed. A match has five rounds on one circuit that keeps growing:

1. **Build.** Each player picks one of three pieces. Orange shows the new piece and green the way back to the start. The loop closes again after every piece, so the circuit can always be driven. The first builder rotates every round.
2. **Drive.** The screen says who gets the controller. Press **Ready** to start one timed lap. Everyone drives the same circuit alone in the same stock Veloce R. Pause and choose **Retire turn** to give up a lap.
3. **Score.** The fastest lap earns 5 points, then 3, 2 and 1. Equal times share a place and each get its points, and the next place is skipped. A retired turn earns nothing.

The most points after five rounds wins. Players with equal totals share the win. **Rematch** starts again on a new starter loop with the same names. A match never changes your garage, damage, credits, XP or records, so there is nothing to sync either. It is not saved when you leave.

## Lap times and results

Timed events split each lap into three sectors at the checkpoints nearest one third and two thirds of the lap. The first lap sets a baseline. After that, each sector shows how much faster or slower it was than your fastest lap of this run. A lap on which you recover the car is still compared, but never becomes that reference. Restarting the event starts over. Free Drive and test drives have no splits.

The finish screen lists every lap time, your previous best, the credits and XP earned and the repair estimate if the car is damaged.

## Upgrades and repairs

Open **Garage → Upgrades** to see how each purchase changes the car. Select a row to install the next of three stages. Prices are in race credits. Each car has its own parts and damage. When you open your existing save, the previous performance kit becomes an engine upgrade of the same stage.

| Part       | Effect                                                 |
| ---------- | ------------------------------------------------------ |
| Engine     | More acceleration and a higher top speed               |
| Turbo      | More thrust as speed builds and a higher top speed     |
| Tires      | Higher traction limit, more cornering and braking grip |
| Gearbox    | Shorter shifts and improved launch                     |
| Brakes     | Stronger braking within the available tire grip        |
| Suspension | Quicker steering response and reduced body roll        |
| Nitro      | An extra 1.5 seconds per stage, up to 8.5 seconds      |

Garage figures assume dry pavement and a healthy car. High power can exceed the grip of standard tires, especially on wet roads.

Hard hits deform the body and can damage the engine, tires and suspension. The direction and closing speed at contact determine the damage. Engine wear reduces power, damaged tires lose grip and a bent suspension makes the car less stable. The worst affected part appears on the HUD. Pause to check damage and the full repair estimate.

Damage persists through recovery, restarts, quitting and reloading, including in Free Drive. **Trackforge → Test drive** starts with a healthy copy and leaves the garage car untouched. Test sessions can be restarted freely.

At **85% bodywork damage** or **70% damage to any mechanical component**, the car enters limp mode. Nitro cuts out and power is limited to about 65 km/h on level ground. Loop approaches temporarily allow extra power so you can finish. You can finish the current event or choose **Retire & repair**. To start another event with the same car, fix the marked parts under **Garage → Repairs**. You can also switch cars. **Repair all** covers every damaged part. If all unlocked cars are immobilized and you cannot afford the required repairs, emergency service spends the remaining credits, even zero, to reduce critical damage to 40%.

## Build and share a track

1. Open **Trackforge**. Start from the editable example, choose **New** for a blank layout or choose a template from **Library**.
2. Select **Draw → Extend**. Click at least three points. The road closes automatically. Orange shows the new section and green shows the return to node 1. Keep clicking to extend the road. Press Enter, choose **Finish drawing** or click node 1 to switch to Move. Use **Draw → Insert** to split an existing section.
3. Or select **Pieces → New starter** and build the road from parts. Choose a straight, left bend or right bend to preview it in orange, then press Enter or **Place piece**. Esc cancels the preview. The return to node 1 is pale while unfinished and green once it fits. Red marks a piece that cannot be placed, and the reason appears where it joins the road. A piece that ends at node 1 closes the circuit. Test drive and Save stay disabled in Pieces until the full loop is valid. Each piece is one undo step and becomes ordinary nodes that you can edit in Move. Four stunt pieces work the same way. Each starts with a level approach and ends with a straight exit.
   - **Climb** and **Descent** change the height by 8 m. The height at the exit is shown next to the preview. Roads stay between ground level and 80 m.
   - **Jump** adds a ramp and a 120 m landing, marked in blue. No road or object may be within 10 m above the landing.
   - **Loop** adds a level vertical loop. Enter it at 120 km/h and keep the throttle down.
   - **Split left** and **Split right** add a bend that widens into two lanes with barriers between them. The preview shows the tight inside lane in yellow and the wider outside lane in blue. Take either lane. Both rejoin after the bend and count toward the same lap. Placement is blocked if an object or checkpoint is in the way, or if the barriers would push the circuit over 350 objects. Undo removes the road and barriers together. Once placed, the barriers are ordinary objects and stay where they are if you move the road nodes.

   Placement is also blocked when a piece has too little room, leaves the map or would reach node 1 too steeply. The 10 m rule applies when you place pieces, not when you draw or move nodes.

4. Select **Move** and drag the white markers. Select a node to adjust the outgoing section, its corner shape, elevation and width. **Set start & finish** moves the timed line and grid. The start marker is green.
5. **World** controls the environment, terrain, auto scenery, time, weather, surface, barriers and default width. **Objects** adds props and timing gates. Checkpoints follow the road when you drag a node or change elevation. Use Rotate or Scale and drag horizontally. You can also use the property sliders.
6. Scroll to zoom around the cursor, right-drag to pan and Shift-drag to orbit. The toolbar also has zoom buttons. Press F to fit the course or G to toggle the five-metre grid. Use Ctrl+Z and Ctrl+Y for undo and redo, Ctrl+D to duplicate and Delete to remove.
7. Follow the validation message at the bottom. For a bridge crossing, raise one route by at least five metres and allow room for the approaches. For a vertical loop, choose two level nodes at least 240 m apart. Try **Library → Orbit Raceway**, press **Test drive**, and hold the accelerator through the loop.
8. Press **Esc → Return to Trackforge** during testing. The layout and edit history are preserved. Save with Ctrl+S or **Save**. Saved circuits appear in Custom Race. Signed in players save to their [account](#circuits).
9. Use **Library → Export JSON** to share a track. The recipient can **Import JSON** and then **Save**. Guest progress and circuits are kept in the current browser profile. Moving the HTML file or clearing browser data can change access to those saves. Keep JSON backups of your circuits.

## Build and verify

Use Node.js with npm. From this folder, run `npm ci`, then `npm run build`. It writes the web assets to `public/build`, the standalone game to `dist/index.html` and the [lap verifier](#lap-verifier) to `build/verifyLap.mjs`. The standalone file embeds the four GLBs from `public/models` and third-party license notices. You can distribute the HTML by itself.

- `./vendor/bin/pest` covers the Laravel routes, accounts, cloud saves, circuits and publishing. It needs Node.js and the built lap verifier. `tests/fixtures/circuits.json` keeps the server's circuit checks and the game's in agreement: change `src/save.ts` or `src/course.ts` together with `app/Circuits`.
- `npm test` covers driving, drifting, upgrades, nitro, damage and repair, lane choice through split bends, profile migration, cloud sync, the Blender meshes, circuit editing, timing, validation and JSON round trips. It also plays seeded Track Wars drafts of 20 pieces and has a computer driver finish every resulting circuit.
- `npm run test:browser` runs the built game in Chrome with Playwright. It includes a complete career race using the HUD and simulated controller input, a three-lap Time Trial with sector splits, an editor round trip, a barrier crash followed by repairs, simultaneous touch controls and a five-round Track Wars match. Set `WARS_FULL=1` to drive every lap of that match instead of only the first round.
- `APEX_URL=http://kdg-apex-trackforce.test node tests/publish.mjs` registers a test account on that site, publishes a circuit after a driven lap, opens the link as a guest and lets two more drivers set ranked laps. `tests/fixtures/lap.json` holds such a lap for the other tests. After a deliberate change to the driving model, record a new one with `RECORD=1`.
- `APEX_URL=http://kdg-apex-trackforce.test node tests/community.mjs` publishes two circuits on that site and browses, drives and withdraws them. Both scripts leave their test accounts behind.
- `node tests/render.mjs` exercises the loop and the full race grid in rain, samples animation-frame timing and captures local diagnostics. Browser tests use the installed Chrome channel by default. Without Chrome, run `npx playwright install chromium` and set `CHROME_CHANNEL=chromium`. Set `APEX_URL=http://kdg-apex-trackforce.test` to run `node tests/browser.mjs` against Herd.

## Art sources

Blender 5.3 created the original assets. The three editable vehicles and environment kit are in `art`. The six editable circuit projects and matching GLBs are in `art/circuits`. Cars and trackside objects are loaded as GLBs in the game. The road surface, structures that follow it and terrain are generated from the same course data used by the editor and simulation. The circuit exports serve as editable DCC assets and do not have to load during a race.

Run Blender in background mode with `--python art/cars.py` or `--python art/world.py` to rebuild the vehicle or scenery libraries. Run `npm run art` to rebuild and validate all six circuit exports. Set the BLENDER environment variable if Blender is installed elsewhere.

## Scope

This is a browser game for one driver at a time. Track Wars passes the controls around on one device. Its handling model combines tire forces, grip limits, weight transfer, suspension, collisions and steering assistance at 120 Hz. Vertical loops use a constrained road model with gravity and recovery on loss of contact. Damaged parts deform in the vehicle mesh. The wheels stay attached and the collision hull keeps its original size. The engine, nitro, ambience and music use Web Audio synthesis. Track validation checks the data and common layout problems. It cannot guarantee that AI cars can finish a course blocked by player-placed props. AI cars stay in the lane they are in when a split begins and do not choose one strategically.
