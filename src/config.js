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
