// =============================================================
// config.js — every tunable number in Grove Town lives here.
// =============================================================

export const CONFIG = {
  player: {
    eyeHeight: 1.6,
    crouchEyeHeight: 1.05,
    radius: 0.32,
    walkSpeed: 3.0,
    sprintSpeed: 5.2,
    crouchSpeed: 1.5,
    staminaMax: 100,
    staminaDrain: 22,
    staminaRegen: 14,
    staminaMinToSprint: 25,
    mouseSensitivity: 0.0022,
    interactRange: 2.2,
    flashlightDrain: 0.6,
    flashlightRecharge: 0.3,
  },

  // Night patrols
  patrol: {
    walkSpeed: 1.6,
    chaseSpeed: 3.6,
    viewRange: 15,          // how far their flashlight cone reaches
    viewDot: 0.82,          // ~70 degree cone
    senseRadius: 2.2,       // they notice you this close, even behind them
    detectRate: 0.9,        // detection gained per second in full view
    forgetRate: 0.35,       // detection lost per second out of view
    crouchFactor: 0.45,     // crouching makes you this much harder to spot
    flashlightFactor: 1.8,  // your own light on makes you easier to spot
    lampFactor: 1.6,        // standing under a street lamp
    catchRange: 1.4,
  },

  render: {
    pixelScale: 3,
    colorLevels: 24,
    vertexSnap: 140,
    exposure: 1.2,
    flashlightIntensity: 110,
    // Day / night looks are in world/TimeOfDay.js
  },
};
