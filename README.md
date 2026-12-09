# Grove Town

A first-person horror game by **lewiscoded**, set in the Horrithion universe.
Built with three.js — runs in the browser, nothing to install.

**▶ Play: https://lewiscoded.github.io/Grove-Town/**

![Grove Town](images/grove-town-thumbnail.png)

> Grove Town is where the Facility's guards, staff and their families live.
> You're sixteen. You live in Unit 333. Your Youth Work Order came this morning.
> Be home before the siren.

## What's in this build (vertical slice)

- **Day 1** — read your Youth Work Order, collect parcels from the Youth Work Office hatch, deliver to Units 444 and 777, pin the curfew notice at the Commissary.
- **Evening** — talk to Mum. The curfew siren.
- **Night 1** — 444 on the walkie. Climb out your window, get past the night patrol to the grove fence, and get back in.
- Night patrols with torches: a detection meter rises faster if you're standing, lit by a streetlight or using your own torch. Get caught and you're walked home (and it's recorded).
- Progress saves at the start of each chapter.

## Controls

| Key | Action |
| --- | --- |
| WASD | Move |
| Mouse | Look |
| Shift | Run |
| C | Crouch |
| F | Torch |
| E / click | Use |
| Esc | Pause |

## Code map

```
src/
  main.js            entry point
  Game.js            main loop, interaction, patrol checks, saves
  config.js          tuning numbers (player speed, patrol sight...)
  story/Story.js     the chapters: what happens, objectives, dialogue
  story/papers.js    text of the work order, notices, notes
  town/layout.js     WHERE everything is (edit this to move things)
  town/buildTown.js  builds the town from the layout
  town/house.js      the staff house (+ Unit 333's interior)
  town/props.js      reusable props   town/nature.js  terrain + trees
  actors/Person.js   townspeople      actors/Patrol.js  night patrol AI
  world/World.js     lighting + time of day presets, NPCs, patrols
  world/Atmosphere.js sky, snow, stars
  render/            PSX renderer, materials, procedural textures
  ui/UI.js           HUD, subtitles, paper overlays, menus
```

This repo previously held *SHIFT 00*, which has been retired. Its code is still in the git history.
