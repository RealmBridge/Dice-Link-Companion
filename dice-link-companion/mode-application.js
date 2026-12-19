/**
 * mode-application.js - switches this user's dice between manual and digital. Registers "Dice Link
 * Companion" as a Foundry dice fulfillment method. Manual: it becomes Foundry's default method for
 * this user. Digital: the default from before comes back. A roll whose dice came through Dice Link
 * gets no Dice So Nice 3D dice, on any screen. Sets this user's dice at start-up, when the link to
 * DLA comes or goes, and when the group override changes.
 */

import { getEffectiveMode, getGlobalOverride, isUserInManualMode } from "./settings.js";
import { PLAYER_MODES, GLOBAL_OVERRIDE_MODES } from "./constants.js";
import { debugResolverState } from "./debug.js";

// ---- The Dice Link method ----

/** Register Dice Link as a fulfillment method, using Foundry's own RollResolver. */
export function setupDiceMethod() {
  debugResolverState("setup_fulfillment_starting", {});

  markDiceLinkRollsSkipped();
  refuseDiceLinkRollsSentStraight();
  CONFIG.Dice.fulfillment.methods["dice-link"] = {
    label: "DICE_LINK.Title",   // its key in the language file
    icon: "fa-dice-d20",
    interactive: true
  };

  debugResolverState("setup_fulfillment_complete", { methodRegistered: true });
}

// ---- Dice So Nice ----
//
// A roll whose dice came through Dice Link gets no 3D dice on any screen: its chat message is given
// Dice So Nice's own "skip" flag, and one handed straight to Dice So Nice is refused.

// Whether the Dice So Nice module is switched on in this world
const dsnActive = () => !!game.modules.get("dice-so-nice")?.active;

/** Whether any die in these rolls was given its value through Dice Link. */
function rolledThroughDiceLink(rolls) {
  return (rolls ?? []).some(roll => (roll?.dice ?? []).some(die => die.method === "dice-link"));
}

function markDiceLinkRollsSkipped() {
  Hooks.on("preCreateChatMessage", (message) => {
    if (!dsnActive() || !rolledThroughDiceLink(message.rolls)) return;
    // No 3D dice for this roll, and never an interactive throw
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
    if (!dice3d || dice3d.dlcRefusesDiceLinkRolls) return;   // no Dice So Nice, or already done
    const showForRoll = dice3d.showForRoll.bind(dice3d);
    // Answer false for a Dice Link roll, without showing it
    dice3d.showForRoll = (roll, ...rest) =>
      (rolledThroughDiceLink([roll]) ? Promise.resolve(false) : showForRoll(roll, ...rest));
    dice3d.dlcRefusesDiceLinkRolls = true;
  };
  refuse();                               // now, if Dice So Nice is ready
  Hooks.on("diceSoNiceReady", refuse);    // or once it is
}

// ---- Manual and digital ----

// Foundry's default method from before DLC changed it, put back when the dice go back to digital
let _savedDefaultMethod = null;

/**
 * Apply manual dice mode: Dice Link becomes Foundry's default fulfillment method, used for every
 * die the player hasn't set a method for in Foundry's own Dice Configuration.
 */
async function applyManualDice() {
  // Keep the default from before, the first time only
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
 * Apply the mode a group override gives this user: every player manual, every player digital, or
 * ("individual") the user's own setting.
 * @param {string} override - "forceAllManual", "forceAllDigital" or "individual"
 */
function applyModeForOverride(override) {
  return applyMode(getEffectiveMode(game.user.id, override));
}

/**
 * At start-up: set this user's dice to the mode they're really in. Manual (own setting or the GM's
 * override): manual dice. The GM's "everyone digital" override: digital dice. Otherwise Foundry is
 * left as it is.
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
