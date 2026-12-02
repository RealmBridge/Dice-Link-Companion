/**
 * mode-application.js - switches this user's dice between manual and digital.
 * Registers "Dice Link Companion" as a Foundry dice fulfillment method. Manual: it becomes
 * Foundry's default method for this user, so Foundry asks for the dice values (DLA fills
 * them in, or the player types them if DLA isn't connected). Digital: whatever was there
 * before comes back and Foundry rolls the dice itself. Dice So Nice: only the rolls whose
 * dice came through Dice Link get no 3D dice, on every screen; everyone else's rolls animate
 * as normal, a manual player's screen included. Also decides which of the two applies at start-up and when the link to DLA
 * comes or goes. Which mode a group override gives a player is decided in settings.js
 * (getEffectiveMode).
 */

import { getEffectiveMode, getGlobalOverride, isUserInManualMode } from "./settings.js";
import { PLAYER_MODES, GLOBAL_OVERRIDE_MODES } from "./constants.js";
import { debugResolverState } from "./debug.js";

// ---- The Dice Link method ----

/**
 * Setup Dice Link as a fulfillment method. Called from main.mjs setup.
 * There is no resolver of our own: Foundry's own RollResolver is used, and
 * dice-entry-window.js hides it and asks DLA for the dice.
 */
export function setupDiceMethod() {
  debugResolverState("setup_fulfillment_starting", {});

  // Register "dice-link" as an interactive method that uses Foundry's default resolver
  // Our dialog hooks will hide the resolver and ask DLA for the dice
  markDiceLinkRollsSkipped();
  CONFIG.Dice.fulfillment.methods["dice-link"] = {
    label: "DICE_LINK.Title",   // Foundry looks the key up in en.json
    icon: "fa-dice-d20",
    interactive: true
    // No custom resolver - we use Foundry's default RollResolver instead
  };

  debugResolverState("setup_fulfillment_complete", { methodRegistered: true });
}

// ---- Dice So Nice ----
//
// Only a roll whose dice came through Dice Link (the player's real dice) gets no 3D dice;
// every other roll animates as normal on every screen, a manual player's own included
// (the owner, 2 Dec 2026: "it must only supress DSN for the manual players own rolls. I must
// not supress the others"). Until then a manual player's screen switched Dice So Nice off
// altogether, so they saw no one's 3D dice. The roll's chat message carries Dice So Nice's
// own "skip" flag, set as it is made on the roller's screen, so every screen sees it; Dice
// So Nice then neither animates it nor makes it an interactive throw.

// Whether the Dice So Nice module is switched on in this world
const dsnActive = () => !!game.modules.get("dice-so-nice")?.active;

// Saved fulfillment defaultMethod - captured before DLC overwrites it, restored on disconnect.
let _savedDefaultMethod = null;

/** Whether any die in this chat message's rolls was given its value through Dice Link. */
function rolledThroughDiceLink(message) {
  return (message.rolls ?? []).some(roll => (roll.dice ?? []).some(die => die.method === "dice-link"));
}

function markDiceLinkRollsSkipped() {
  Hooks.on("preCreateChatMessage", (message) => {
    if (!dsnActive() || !rolledThroughDiceLink(message)) return;
    // skip: no 3D dice for it on any screen; interactive false and interactiveThrow cleared:
    // never an interactive throw, even if Dice So Nice's own hook marked it first.
    message.updateSource({
      "flags.dice-so-nice.skip": true,
      "flags.dice-so-nice.interactive": false,
      "flags.dice-so-nice.interactiveThrow": null
    });
  });
}

// ---- Manual and digital ----

/**
 * Apply manual dice mode: Dice Link becomes Foundry's default fulfillment method, so
 * Foundry shows its RollResolver. When DLA is connected, DLA fills values; when not,
 * readOnly is stripped in dice-entry-window.js so the user can type directly.
 * (Foundry uses this default for every die the player hasn't set a method for in
 * Foundry's own Dice Configuration.)
 */
async function applyManualDice() {
  // Only save the original on first call - guards against double-calls overwriting the
  // real original with "dice-link" (which would then be "restored" to "dice-link" on exit)
  if (_savedDefaultMethod === null) {
    _savedDefaultMethod = CONFIG.Dice.fulfillment.defaultMethod ?? "";
  }

  CONFIG.Dice.fulfillment.defaultMethod = "dice-link";
  debugResolverState("apply_dice_link_fulfillment", { savedMethod: _savedDefaultMethod });
}

/**
 * Apply digital dice mode.
 * Always restores whatever fulfillment method was active before DLC wrote to it.
 */
async function applyDigitalDice() {
  // Restore whatever was configured before DLC wrote to this - don't just clear it
  CONFIG.Dice.fulfillment.defaultMethod = _savedDefaultMethod ?? "";
  _savedDefaultMethod = null;
  debugResolverState("remove_dice_link_fulfillment", {});
}

/**
 * Apply a mode to this user's dice: "manual" or "digital".
 * @param {string} mode
 */
function applyMode(mode) {
  return mode === PLAYER_MODES.MANUAL ? applyManualDice() : applyDigitalDice();
}

/**
 * Apply the mode a group override gives this user: everyone manual, everyone digital,
 * or ("individual") the user's own setting. Used by the GM's own screen when they change
 * the override and by every other screen when the GM's message arrives.
 * @param {string} override - "forceAllManual", "forceAllDigital" or "individual"
 */
function applyModeForOverride(override) {
  return applyMode(getEffectiveMode(game.user.id, override));
}

/**
 * At start-up (each time Foundry loads, e.g. after a refresh): set this user's dice to the
 * mode they're really in, whether or not DLA is there. Manual (own setting or the GM's
 * override): manual dice - DLA fills them in once it connects, or without DLA the player
 * types them in. The GM's "everyone digital" override: digital dice. Otherwise Foundry is
 * left as it is.
 * (Foundry forgets DLC's dice setting on every reload, so it is set again here.)
 */
function applyStartingMode() {
  if (isUserInManualMode()) {
    applyManualDice();
  } else if (getGlobalOverride() === GLOBAL_OVERRIDE_MODES.FORCE_ALL_DIGITAL) {
    applyDigitalDice();
  }
}

/**
 * The link to DLA came or went. Connected: a user in manual mode gets manual dice.
 * Gone: back to digital dice.
 * @param {boolean} connected
 */
function applyModeForConnection(connected) {
  if (!connected) {
    applyDigitalDice();
  } else if (isUserInManualMode()) {
    applyManualDice();
  }
}

export {
  applyDigitalDice,
  applyMode,
  applyModeForOverride,
  applyStartingMode,
  applyModeForConnection
};
