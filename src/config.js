// =============================================================
// config.js — every tunable number in the game lives here.
// Change values here to rebalance without digging through code.
// =============================================================

export const CONFIG = {
  maxPlayers: 4,
  netTickRate: 15,            // network updates per second

  // Shift timing (seconds)
  shiftLengthSec: 12 * 60,    // 12:00 AM -> 6:00 AM in game time
  calmPhaseSec: 45,           // the entity sleeps for this long at the start

  player: {
    eyeHeight: 1.6,
    radius: 0.35,
    walkSpeed: 3.2,
    sprintSpeed: 5.6,
    staminaMax: 100,
    staminaDrain: 22,         // per second while sprinting
    staminaRegen: 14,         // per second while not sprinting
    staminaMinToSprint: 25,   // after running out, must regain this much
    mouseSensitivity: 0.0022,
    interactRange: 2.2,
    flashlightDrain: 0.9,     // battery % per second while on
    flashlightRecharge: 0.35, // battery % per second while off
  },

  // How far the entity can hear players
  noise: {
    walkRadius: 3.5,
    sprintRadius: 11,
    interval: 0.5,
  },

  entity: {
    radius: 0.45,
    wanderSpeed: 2.2,
    investigateSpeed: 3.4,
    chaseSpeed: 5.0,          // a bit slower than sprinting — stamina is what kills you
    overtimeMultiplier: 1.25, // speed boost once the shift is over
    sightRange: 18,
    flashlightSightBonus: 8,  // a lit flashlight makes you visible from further away
    sightConeDot: 0.35,       // ~140 degree view cone
    senseRadius: 3.5,         // it "feels" you this close, even behind it
    catchRange: 1.15,
    loseTargetSec: 4,
    checkSpotSec: 1.6,        // how long it stares at a hiding spot
    retreatSec: 6,
    stunBaseSec: 2.5,
    flashBurnSec: 1.0,        // seconds of direct light needed to stun it
    flashRange: 11,
    flashAimDot: 0.93,
    dragSpeed: 2.4,           // while hauling a caught player away
    threatSpeedBonus: 0.07,   // +7% speed per escalation level (0-3)
    threatSightBonus: 2,      // +2m sight per escalation level
  },

  // Getting caught: dragged off, then pinned somewhere in the woods
  downed: {
    bleedSec: 45,             // pinned players are lost after this long
    struggleBase: 16,         // E presses to break free the first time...
    struggleStep: 8,          // ...and this many more each time you're caught again
    struggleDecay: 0.1,      // the meter drains this much per second if you stop
    rescueHold: 3.5,          // seconds a teammate holds E to free you
    freedStunSec: 2.5,        // it reels this long when someone breaks free
  },

  // Fake jobs the entity writes on the work order
  forgery: {
    firstDelay: [50, 110],    // seconds after it wakes
    interval: [90, 150],      // between forgeries (shorter at higher threat)
    expireSec: 100,           // ignored forgeries vanish after this long
    springRadius: 4,          // walking this close springs the trap
  },

  // Supply locker gear used during a shift
  gear: {
    flareRadius: 6,           // it won't step inside this
    flareSec: 15,
    noiseSec: 8,
    noiseRadius: 35,          // how far away it hears a noisemaker
    throwDist: 12,
  },

  // Pay stub (per player)
  pay: {
    perTask: 35,              // every crew member earns this for each finished task
    clockOut: 100,
    rescue: 50,               // for freeing a teammate
    missingCut: 0.5,          // missing workers keep half their task pay
  },

  render: {
    pixelScale: 3,            // 3 = render at 1/3 resolution (PSX look)
    colorLevels: 24,          // colour quantisation steps
    vertexSnap: 140,          // lower = more PSX vertex wobble
    fogColor: 0x06080c,
    fogNear: 3,
    fogFar: 32,
    ambient: 0.22,
    moon: 0.22,
    flashlightIntensity: 110,
    exposure: 1.25,            // overall scene exposure (before brightness setting)
  },
};

// Worker uniform colours, assigned in join order.
export const PLAYER_COLORS = ['#d9a441', '#4f8fbf', '#7fae5a', '#b5523b'];
