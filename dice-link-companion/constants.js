/**
 * constants.js - the fixed values DLC's scripts share: the module's ID, the debug switch,
 * branding, the pause at start-up, the player and override mode names, setting defaults and
 * the language keys of Foundry's role names. Imports nothing from DLC, so any script can
 * use it.
 */

// Debug switch - set to false to silence all DLC console logging
export const DEBUG = true;

// Module metadata
export const MODULE_ID = "dice-link-companion";

// Branding
export const REALM_BRIDGE_URL = "https://realmbridge.co.uk";
export const LOGO_URL = "modules/dice-link-companion/assets/logo-header.png";

// The pause before DLC's scripts start, in milliseconds
export const ASYNC_OPERATION_DELAY_MS = 40;

// The GM's group override
export const GLOBAL_OVERRIDE_MODES = {
  INDIVIDUAL: "individual",          // Each player's own mode counts
  FORCE_ALL_MANUAL: "forceAllManual", // All players forced to manual mode
  FORCE_ALL_DIGITAL: "forceAllDigital" // All players forced to digital mode
};

// Player modes
export const PLAYER_MODES = {
  MANUAL: "manual",
  DIGITAL: "digital"
};

// What each setting starts as
export const SETTING_DEFAULTS = {
  globalOverride: GLOBAL_OVERRIDE_MODES.INDIVIDUAL,
  playerMode: PLAYER_MODES.DIGITAL,
  collapsedSections: {
    playerModes: true,
    pending: false,
    topRow: false
  }
};

// The GM panel's Permissions switches: Foundry's player roles 1-3, and the GM (4), whose switch
// is locked on. Each is named by Foundry's own language key, so the name is Foundry's wording
export const ROLE_NAME_KEYS = {
  1: "USER.RolePlayer",
  2: "USER.RoleTrusted",
  3: "USER.RoleAssistant",
  4: "USER.RoleGamemaster"
};
