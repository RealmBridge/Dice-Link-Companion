/**
 * mode-application.js - switches this user's dice between manual and digital.
 * Registers "Dice Link Companion" as a Foundry dice fulfillment method. Manual: it becomes
 * Foundry's default method for this user, so Foundry asks for the dice values (DLA fills
 * them in, or the player types them if DLA isn't connected). Digital: whatever was there
 * before comes back and Foundry rolls the dice itself. Dice So Nice: only the rolls whose
 * dice came through Dice Link get no 3D dice, on every screen; everyone else's rolls animate
 * as normal, a manual player's screen included. Also decides which of the two applies at
 * start-up and when the link to DLA comes or goes. Which mode a group override gives a player
 * is decided in settings.js (getEffectiveMode).
 */

import { getEffectiveMode, getGlobalOverride, isUserInManualMode } from "./settings.js";
import { PLAYER_MODES, GLOBAL_OVERRIDE_MODES } from "./constants.js";
import { debugResolverState } from "./debug.js";

// ---- The Dice Link method ----

/**
 * Register Dice Link as a fulfillment method. Called from main.mjs setup. It uses Foundry's own
 * RollResolver, which dice-entry-window.js hides while it asks DLA for the dice.
 */
export function setupDiceMethod() {
  debugResolverState("setup_fulfillment_starting", {});

  markDiceLinkRollsSkipped();
  refuseDiceLinkRollsSentStraight();
  CONFIG.Dice.fulfillment.methods["dice-link"] = {
    label: "DICE_LINK.Title",   // Foundry looks this key up in the language file
    icon: "fa-dice-d20",
    interactive: true
  };

  debugResolverState("setup_fulfillment_complete", { methodRegistered: true });
}

// ---- Dice So Nice ----
//
// Only a roll whose dice came through Dice Link (the player's real dice) gets no 3D dice;
// every other roll animates as normal on every screen, a manual player's own included. The
// roll's chat message carries Dice So Nice's own "skip" flag, set as it is made on the
// roller's screen, so every screen sees it; Dice So Nice then neither animates it nor makes
// it an interactive throw.
// Some modules (Midi-QOL, for one: its checks, saves, attacks and damage) hand a roll straight
// to Dice So Nice (game.dice3d.showForRoll) instead, which never looks at the chat message.
// Dice So Nice sends such a roll to the other screens from the screen that hands it over, so
// refusing a Dice Link roll there keeps it off every screen; every other roll goes through.

// Whether the Dice So Nice module is switched on in this world
const dsnActive = () => !!game.modules.get("dice-so-nice")?.active;

/** Whether any die in these rolls was given its value through Dice Link. */
function rolledThroughDiceLink(rolls) {
  return (rolls ?? []).some(roll => (roll?.dice ?? []).some(die => die.method === "dice-link"));
}

function markDiceLinkRollsSkipped() {
  Hooks.on("preCreateChatMessage", (message) => {
    if (!dsnActive() || !rolledThroughDiceLink(message.rolls)) return;
    // skip: no 3D dice for it on any screen; interactive false and interactiveThrow cleared:
    // never an interactive throw, even if Dice So Nice's own hook marked it first.
    message.updateSource({
      "flags.dice-so-nice.skip": true,
      "flags.dice-so-nice.interactive": false,
      "flags.dice-so-nice.interactiveThrow": null
    });
  });
}

function refuseDiceLinkRollsSentStraight() {
  const refuse = () => {
    const dice3d = game.dice3d;
    if (!dice3d || dice3d.dlcRefusesDiceLinkRolls) return;   // no Dice So Nice, or done
    const showForRoll = dice3d.showForRoll.bind(dice3d);
    // false: what Dice So Nice itself answers for a roll it doesn't show
    dice3d.showForRoll = (roll, ...rest) =>
      (rolledThroughDiceLink([roll]) ? Promise.resolve(false) : showForRoll(roll, ...rest));
    dice3d.dlcRefusesDiceLinkRolls = true;
  };
  refuse();                               // Dice So Nice may be ready already
  Hooks.on("diceSoNiceReady", refuse);    // usually it gets ready a little after the game
}

// ---- Manual and digital ----

// Foundry's default method from before DLC changed it, put back when the dice go back to digital
let _savedDefaultMethod = null;

/**
 * Apply manual dice mode: Dice Link becomes Foundry's default fulfillment method, so
 * Foundry shows its RollResolver. When DLA is connected, DLA fills values; when not,
 * readOnly is stripped in dice-entry-window.js so the user can type directly.
 * (Foundry uses this default for every die the player hasn't set a method for in
 * Foundry's own Dice Configuration.)
 */
async function applyManualDice() {
  // Kept the first time only: by a second call Foundry's default is already "dice-link"
  if (_savedDefaultMethod === null) {
    _savedDefaultMethod = CONFIG.Dice.fulfillment.defaultMethod ?? "";
  }

  CONFIG.Dice.fulfillment.defaultMethod = "dice-link";
  debugResolverState("apply_dice_link_fulfillment", { savedMethod: _savedDefaultMethod });
}

/**
 * Apply digital dice mode: Foundry's default method goes back to what it was before DLC changed
 * it, or to Foundry's own if DLC hasn't.
 */
async function applyDigitalDice() {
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
 * Apply the mode a group override gives this user: every player manual, every player digital,
 * or ("individual") the user's own setting. Used by every other screen when the GM
 * changes the override (a GM's own dice don't follow it: getEffectiveMode).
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
