# SHIFT 00

> *Your shift was never scheduled.*

**▶ Play: https://lewiscoded.github.io/SHIFT-00/**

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
| E | Interact: pick up, work on tasks (some need holding), hide |
| G | Drop what you're carrying |
| Esc | Release the mouse |

---

## How a shift works (The Cabin)

1. **Clock in** at the van. Dispatch radios in: the ranger station's power is out.
2. **Calm (45 s):** the birds are singing and the entity is asleep. Get moving.
3. **The birds stop.** It's awake.
4. **Work order:** fetch the fuel can (shed) → refuel + start the generator → find the spare fuse (weather station) → replace the fuse → log the weather reading → radio dispatch.
5. **Clock out at the van.** Everyone who clocks out survives.
6. **6:00 AM: overtime.** If you're still out there, it gets faster, and hiding stops working.
7. **"What it learned"** shows on the end screen.

### "It Learns"
The entity's memory is saved in the **host's** browser and carries over between shifts:

| It remembers… | So next shift it… |
|---|---|
| Which hiding spots you use | Checks your favourites first (and leaves claw marks on them) |
| Where you walk | Patrols those areas |
| Flashlight stuns | Needs more light to be stunned, and recovers faster |
| Whether you split up | Stalks whoever wanders off alone |

You can reset it with **Wipe entity memory** on the main menu.

---

## Project structure

Every system has its own file. The comment at the top of each file explains what it does.

```
index.html                 Page + all menu/HUD markup
css/style.css              Menu + HUD styling
src/
  main.js                  Entry point
  config.js                ⭐ All tunable numbers (speeds, timers, AI, graphics)

  core/
    Game.js                Screens, main loop, connects everything together
    HostSession.js         The host's "server": clock, tasks, items, hiding, catches
    Input.js               Keyboard, mouse, pointer lock

  net/Network.js           PeerJS host/join/send/broadcast

  render/
    Renderer.js            PSX pipeline (low-res render + post shader)
    materials.js           PSX vertex-wobble materials
    textures.js            Tiny pixel textures generated in code

  world/
    World.js               The 3D scene each player sees (built from the map)
    Collision.js           Top-down collision + line of sight
    NavGraph.js            Waypoint pathfinding (A*) for the entity

  maps/
    index.js               Map registry: add new maps here
    common/props.js        Reusable builders: walls, trees, hiding spots, items, van
    cabin/cabinMap.js      MAP 1: The Cabin

  entity/
    EntityBrain.js         The AI: wander / investigate / chase / search / stunned
    EntityMemory.js        What it learns, saved between shifts
    EntityModel.js         What it looks like + animation

  player/
    LocalPlayer.js         You: first-person movement, stamina, flashlight
    Avatar.js              How other players look

  tasks/TaskManager.js     The work order
  audio/AudioManager.js    All sounds, generated with Web Audio (no files)
  ui/UI.js                 Menus, lobby, HUD, end screen
```

### How the multiplayer works
- The **host's browser runs the real game** (`HostSession`): the clock, tasks, items, hiding spots, and the entity's AI and memory.
- Each player moves on their own machine (so it feels instant) and sends their position to the host 15 times a second.
- The host sends everyone a **snapshot** of the world 15 times a second, plus one-off **events** (task done, player caught…).
- Every machine builds the same map from the same random seed, so the trees line up for everyone.

---

## Adding a new map

1. Copy `src/maps/cabin/cabinMap.js` to `src/maps/<name>/<name>Map.js`.
2. Change the `id`, `name`, `description` and `seed`.
3. Fill in the data: `spawns`, `entitySpawn`, `items`, `tasks`, `hidingSpots`, `finalObjective`.
4. Build the scenery in `build(ctx)` using the helpers in `common/props.js` (`addWall`, `solidBox`, `buildHideBox`, `buildForest`, …). Anything that should block movement must add a collider. The helpers do this for you.
5. Return `waypoints` that cover the walkable area. Put one either side of every doorway.
6. React to tasks in `onTaskComplete(id, api)` (`api.setPower`, `api.radio`, `api.message`, `api.isDone`).
7. Import it in `src/maps/index.js` and add it to `MAP_LIST`. It shows up in the lobby automatically.

## Tuning
Almost every number is in **`src/config.js`**: shift length, calm phase, player speeds and stamina, flashlight battery, entity speeds, sight, hearing, stun timing, and the PSX settings (`pixelScale`, `colorLevels`, `vertexSnap`, fog).

---

## Roadmap (next sets)
- Opening sequence: boot screen, 3D break-room lobby, time-clock punch-in, van arrival
- Proximity voice chat (and the entity hearing your real voice)
- "Wrong" tasks the entity adds to the work order
- More maps
- Death options (ghost / revive)
- Real sound effects and models

---

© lewiscoded. SHIFT 00 is an original project. It's inspired by co-op workplace horror games but has its own identity, mechanics and IP.
