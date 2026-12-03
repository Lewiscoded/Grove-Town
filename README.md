# SHIFT 00

> *Your shift was never scheduled.*

**▶ Play: https://lewiscoded.github.io/SHIFT-00/**

| | |
|---|---|
| ![Main menu](docs/screenshots/menu.png) | ![Crew roster](docs/screenshots/lobby.png) |
| ![The cabin](docs/screenshots/cabin.png) | ![Flashlight in the woods](docs/screenshots/woods.png) |
| ![It's coming](docs/screenshots/entity.png) | |

**SHIFT 00** is a first-person co-op psychological survival horror game that runs in the browser. Up to 4 players are called in for a night shift that doesn't exist. They work through a job while something in the dark hunts them, and **it learns their habits from shift to shift.**

- **Developer:** lewiscoded
- **Engine:** three.js (WebGL)
- **Multiplayer:** peer-to-peer over WebRTC (PeerJS), no server to run
- **Style:** low-poly, PSX-inspired (low resolution, vertex wobble, colour banding, dithering)
- **Session:** 10–15 minutes

---

## Running it

The game uses ES modules, so it has to be served over `http://`. Double-clicking `index.html` won't work.

**VS Code (easiest):** install the **Live Server** extension, right-click `index.html`, then choose **Open with Live Server**.

**Or from a terminal:**
```bash
npx serve .
```
Then open the address it prints.

An internet connection is needed: three.js and PeerJS load from a CDN, and PeerJS uses a free public server to connect players.

### Playing with friends
1. One person clicks **Host Shift** and shares the 5-letter **shift code**.
2. Everyone else types the code and clicks **Join**.
3. The host picks a location and clicks **Clock In**.

To play the game online, host it on **GitHub Pages** (Settings → Pages → deploy from `main`). It's all static files.

### Controls
| Key | Action |
|---|---|
| WASD / Mouse | Move / look |
| Shift | Run (loud: the entity hears it) |
| F | Flashlight (drains battery; hold it on the entity to stun it) |
| E | Interact: pick up, work on tasks (some need holding), hide, free a crewmate · mash to struggle |
| G | Drop what you're carrying |
| Q / R | Light a flare / throw a noisemaker |
| Esc | Release the mouse |

---

## How a shift works (The Cabin)

1. **Clock in** at the van. Dispatch radios in: the ranger station's power is out, and *nothing gets added to the work order mid-shift*. Remember that.
2. **Calm (45 s):** the birds are singing and the fireflies are out. It's asleep. Get moving.
3. **The birds stop.** It's awake.
4. **Work the order.** Every shift deals a **random work order**: the generator and fuse jobs are always on it, plus 2–3 extras (weather station, trail cameras, firewood, logbook, shed breaker, path-lamp bulb). Items like the fuel can and fuse turn up in different places each time.
5. **Escalation:** every finished job makes it more dangerous (faster, sharper-eyed, more forgeries). The cabin lights stutter when it levels up.
6. **Clock out at the van** once the radio call is done. Everyone who clocks out survives and gets paid.
7. **6:00 AM — overtime.** Stay too long and it gets faster, and hiding stops working.
8. The **incident report** shows who made it, your **pay stub**, and what it learned.

### Forged tasks
Partway through the shift it slips **fake jobs** onto your clipboard, somewhere out in the woods. Walk up to one and it springs: it appears behind you. At first its handwriting gives it away (red ink, spelling mistakes). As it learns, its forgeries look more and more like the real thing.

### Getting caught
It doesn't kill you outright. It **drags you into the woods**.
- **Struggle:** mash **E** to break free. It's harder every time you get caught.
- **Your crew** can make it drop you by holding their flashlights on it.
- If it gets you to its spot, you're **pinned**. Your crew has 45 seconds to find you and hold **E** to free you. Use your flashlight (**F**) to signal them.
- If nobody comes, you're gone (you spectate). In solo, being pinned ends the shift.

### Pay + the supply locker
Everyone gets paid per finished task, plus bonuses for clocking out and rescuing crewmates. Missing workers lose half their pay. Spend it in the **Supply locker** (main menu or the break room):

| Gear | Price | What it does |
|---|---|---|
| Heavy-duty battery | $150 | Flashlight drains 35% slower (permanent) |
| Work boots | $200 | Sprint 25% longer (permanent) |
| Road flare | $60 | **Q** — it won't come within 6m of the light for 15s |
| Noisemaker | $40 | **R** — throw it; it goes to investigate |

Your cash and gear are saved in your own browser.

### "It Learns"
The entity's memory is saved in the **host's** browser and carries over between shifts:

| It remembers… | So next shift it… |
|---|---|
| Which hiding spots you use | Checks your favourites first (and leaves claw marks on them) |
| Where you walk | Patrols those areas |
| Flashlight stuns | Needs more light to be stunned, and recovers faster |
| Whether you split up | Stalks whoever wanders off alone |
| Whether you rescue each other | Waits near the people it pins |
| How its forgeries went | Writes more of them, and better ones |

You can reset it with **Wipe entity memory** on the main menu.

---

## Project structure

Every system has its own file. The comment at the top of each file explains what it does.

```
index.html                 Page + all menu/HUD markup
css/style.css              Interface styling (VHS menus, paper HUD, report)
src/
  main.js                  Entry point
  config.js                ⭐ All tunable numbers (speeds, timers, AI, lighting)

  core/
    Game.js                Screens, main loop, fear system, connects everything
    HostSession.js         The host's "server": clock, tasks, items, hiding, catches
    MenuBackdrop.js        Live 3D scene behind the main menu
    Settings.js            Player options (saved in the browser)
    Profile.js             Your cash + gear (supply locker catalogue)
    Input.js               Keyboard, mouse, pointer lock

  net/Network.js           PeerJS host/join/send/broadcast

  render/
    Renderer.js            PSX + VHS pipeline (low-res render, tone mapping, post FX)
    materials.js           PSX wobble materials, shared material library, light beams
    textures.js            Pixel textures painted in code (wood, bark, signs, paper...)

  world/
    World.js               The 3D scene each player sees (built from the map)
    Atmosphere.js          Sky, moon, stars, fireflies, flashlight dust
    Collision.js           Top-down collision + line of sight
    NavGraph.js            Waypoint pathfinding (A*) for the entity

  maps/
    index.js               Map registry: add new maps here
    common/props.js        Reusable builders: walls, windows, doors, furniture, lamps, van...
    common/nature.js       Reusable outdoors: hilly terrain, pines, grass, rocks, logs
    cabin/cabinMap.js      MAP 1 data: tasks, items, hiding spots, spawns
    cabin/cabinBuild.js    MAP 1 visuals: the cabin, yard, shed, weather station, forest

  entity/
    EntityBrain.js         The AI: wander / investigate / chase / search / stunned
    EntityMemory.js        What it learns, saved between shifts
    EntityModel.js         What it looks like + stop-motion animation

  player/
    LocalPlayer.js         You: first-person movement, stamina, flashlight
    Viewmodel.js           Your hands + flashlight in first person
    Avatar.js              How other players look (vest, hard hat, beam, name tag)

  tasks/TaskManager.js     Tracks which jobs are done
  tasks/WorkOrder.js       Deals a random work order each shift
  audio/AudioManager.js    All sounds, generated with Web Audio (no files)
  ui/UI.js                 Menus, lobby roster, HUD, settings, incident report
  utils/                   Small maths / random / geometry helpers
```

### Graphics notes
- The scene renders at low resolution (see **Pixel size** in Settings), then a post shader adds filmic tone mapping, colour banding + dithering, a teal/amber grade, a CRT lens curve, chromatic aberration, scanlines and grain.
- **Fear:** as the entity gets closer, the picture drains of colour, the vignette pulses and the VHS tracking starts to glitch.
- Your flashlight and the moon cast real shadows. Lights are dimmed rather than hidden, because hiding a light makes three.js recompile every shader and causes a stutter.
- Textures are painted in code (`render/textures.js`). Use mid-tone colours there: the night darkness comes from the lighting, not from black textures.

### Settings
Mouse sensitivity, field of view, brightness, volume, pixel size, VHS effects and shadows can be changed in game (main menu or pause). They're saved per browser. Turn off **Shadows** or raise **Pixel size** if it runs slowly.

### How the multiplayer works
- The **host's browser runs the real game** (`HostSession`): the clock, tasks, items, hiding spots, and the entity's AI and memory.
- Each player moves on their own machine (so it feels instant) and sends their position to the host 15 times a second.
- The host sends everyone a **snapshot** of the world 15 times a second, plus one-off **events** (task done, player caught…).
- Every machine builds the same map from the same random seed, so the trees line up for everyone.

---

## Adding a new map

1. Copy `src/maps/cabin/cabinMap.js` to `src/maps/<name>/<name>Map.js`.
2. Change the `id`, `name`, `description` and `seed`.
3. Fill in the data: `spawns`, `entitySpawn`, `workOrder` (which tasks are always/optional), `tasks`, `items` (with spawn points), `forgeries`, `hidingSpots`, `finalObjective`.
4. Build the scenery in `build(ctx)` using the helpers in `common/props.js` and `common/nature.js` (`createTerrain`, `addWall`, `buildWindow`, `buildHideBox`, `buildPines`, …). Set `ctx.heightAt` from your terrain and return `{ heightAt, setPower, update }`. Anything that should block movement must add a collider. The helpers do this for you.
5. Return `waypoints` that cover the walkable area. Put one either side of every doorway.
6. React to tasks in `onTaskComplete(id, api)` (`api.setPower`, `api.radio`, `api.message`, `api.isDone`).
7. Import it in `src/maps/index.js` and add it to `MAP_LIST`. It shows up in the lobby automatically.

## Tuning
Almost every number is in **`src/config.js`**: shift length, calm phase, player speeds and stamina, flashlight battery and brightness, entity speeds, sight, hearing, stun timing, and the render settings (`exposure`, `ambient`, `moon`, `colorLevels`, `vertexSnap`, fog).

---

## Roadmap (next sets)
- Opening sequence: 3D break-room lobby, van ride in
- Proximity voice chat (and the entity hearing your real voice)
- Two-person tasks
- More maps + more gear
- Real sound effects and models

---

© lewiscoded. SHIFT 00 is an original project. It's inspired by co-op workplace horror games but has its own identity, mechanics and IP.
