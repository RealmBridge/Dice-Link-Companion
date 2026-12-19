/**
 * settings.js - DLC's saved Foundry settings: registering them, and reading and writing
 * each one - every player's dice mode, the GM's group override, pending manual dice
 * requests, and which panel sections are collapsed. Also holds the rules about modes:
 * which one a player is really in (their own setting or the GM's group override), whether
 * their manual dice request is waiting, and what the group override lets them do. Defaults
 * come from constants.js. When a player's mode, the group override or the pending requests are
 * saved, Foundry tells every screen, and each one brings its DLC panel and its own DLA's
 * player list up to date (onModesSaved).
 */

import { MODULE_ID, SETTING_DEFAULTS, PLAYER_MODES, GLOBAL_OVERRIDE_MODES } from "./constants.js";
import { debug, debugError } from "./debug.js";
import { modesChanged } from "./dice-panel.js";

// Foundry calls this on every screen (the one that saved it too) when a player's mode, the
// group override or the pending requests are saved: the panel and DLA's player list catch up
const onModesSaved = () => modesChanged();

// The saved setting holding one player's dice mode, and whether it's registered yet
const playerModeKey = (userId) => `playerMode_${userId}`;
const isPlayerModeRegistered = (userId) => game.settings.settings.has(`${MODULE_ID}.${playerModeKey(userId)}`);

/** The settings that aren't one player's mode, registered as Foundry starts ("init"). */
export function registerCoreSettings() {
  // The GM's group override
  game.settings.register(MODULE_ID, "globalOverride", {
    scope: "world",
    config: false,
    type: String,
    default: SETTING_DEFAULTS.globalOverride,
    onChange: onModesSaved
  });

  // The manual dice requests waiting for the GM
  game.settings.register(MODULE_ID, "pendingRequests", {
    scope: "world",
    config: false,
    type: Array,
    default: [],
    onChange: onModesSaved
  });

  // Which panel sections this user has folded
  game.settings.register(MODULE_ID, "collapsedSections", {
    scope: "client",
    config: false,
    type: Object,
    default: SETTING_DEFAULTS.collapsedSections
  });
}

/** Every player's mode setting, registered once the players are known ("ready"). */
export function registerPlayerModeSettings() {
  for (const user of game.users) {
    registerPlayerModeSetting(user.id);
  }
}

/**
 * Register one player's mode setting, if it isn't already. Also used for a player added after
 * this browser loaded the game (e.g. joining through a Forge invite).
 * @param {string} userId - The user ID
 */
export function registerPlayerModeSetting(userId) {
  if (isPlayerModeRegistered(userId)) return;
  const key = playerModeKey(userId);
  try {
    game.settings.register(MODULE_ID, key, {
      scope: "world",
      config: false,
      type: String,
      default: SETTING_DEFAULTS.playerMode,
      onChange: onModesSaved
    });
  } catch (e) {
    debugError("Failed to register setting:", `${MODULE_ID}.${key}`, e);
  }
}

function getSetting(key) {
  return game.settings.get(MODULE_ID, key);
}

async function setSetting(key, value) {
  return game.settings.set(MODULE_ID, key, value);
}

/** A player's own mode setting, "manual" or "digital" (this user's if none is given). */
export function getPlayerMode(userId = game.user.id) {
  if (!isPlayerModeRegistered(userId)) return SETTING_DEFAULTS.playerMode;
  try {
    return getSetting(playerModeKey(userId)) || SETTING_DEFAULTS.playerMode;
  } catch (e) {
    return SETTING_DEFAULTS.playerMode;
  }
}

/** Save a player's own mode, "manual" or "digital". */
export async function setPlayerMode(userId, mode) {
  registerPlayerModeSetting(userId);   // a player added since this browser loaded the game
  return setSetting(playerModeKey(userId), mode);
}

/** The GM's group override: "individual", "forceAllManual" or "forceAllDigital". */
export function getGlobalOverride() {
  return getSetting("globalOverride");
}

export async function setGlobalOverride(value) {
  return setSetting("globalOverride", value);
}

/** The manual dice requests waiting for the GM: [{ playerId, playerName }]. */
export function getPendingRequests() {
  return getSetting("pendingRequests") || [];
}

export async function setPendingRequests(requests) {
  return setSetting("pendingRequests", requests);
}

/** Which panel sections this user has folded (all keys present, defaults filled in). */
export function getCollapsedSections() {
  try {
    const saved = getSetting("collapsedSections");
    if (!saved) return { ...SETTING_DEFAULTS.collapsedSections };
    return { ...SETTING_DEFAULTS.collapsedSections, ...saved };
  } catch (e) {
    return { ...SETTING_DEFAULTS.collapsedSections };   // not registered yet
  }
}

export async function setCollapsedSections(sections) {
  return setSetting("collapsedSections", sections);
}

/**
 * The mode a player is really in: the GM's group override if one is set, otherwise the
 * player's own setting. The override is for the players: a GM is always in their own setting.
 * @param {string} [userId] - defaults to this user
 * @param {string} [override] - the group override; defaults to the saved one
 * @returns {string} "manual" or "digital"
 */
export function getEffectiveMode(userId = game.user.id, override = getGlobalOverride()) {
  if (game.users.get(userId)?.isGM) return getPlayerMode(userId);
  if (override === GLOBAL_OVERRIDE_MODES.FORCE_ALL_MANUAL) return PLAYER_MODES.MANUAL;
  if (override === GLOBAL_OVERRIDE_MODES.FORCE_ALL_DIGITAL) return PLAYER_MODES.DIGITAL;
  return getPlayerMode(userId);
}

/**
 * Whether a player shows as waiting for the GM (their amber dot, and DLA's player list): they
 * have asked for manual dice, and there's no group override.
 * @param {string} userId
 * @param {string} [override] - the group override; defaults to the saved one
 * @param {Array} [pending] - the pending requests; defaults to the saved ones
 * @returns {boolean}
 */
function isRequestPending(userId, override = getGlobalOverride(), pending = getPendingRequests()) {
  return override === GLOBAL_OVERRIDE_MODES.INDIVIDUAL && pending.some(req => req.playerId === userId);
}

/**
 * Whether the group override lets a player ask for manual dice (only while there's none).
 * @param {string} [override] - defaults to the saved one
 */
export function overrideAllowsManualRequest(override = getGlobalOverride()) {
  return override === GLOBAL_OVERRIDE_MODES.INDIVIDUAL;
}

/**
 * Whether the group override lets a player switch back to digital (not while the GM
 * forces everyone to manual).
 * @param {string} [override] - defaults to the saved one
 */
export function overrideAllowsSwitchToDigital(override = getGlobalOverride()) {
  return override !== GLOBAL_OVERRIDE_MODES.FORCE_ALL_MANUAL;
}

/**
 * Every player with the mode they're really in and whether their request is waiting -
 * what the DLC panel and DLA's player list both show.
 * @param {string} [override] - the group override; defaults to the saved one
 * @param {Array} [pending] - the pending requests; defaults to the saved ones
 * @returns {Array<{id, name, mode, isPending, isGM, isSelf}>}
 */
export function getPlayerModes(override = getGlobalOverride(), pending = getPendingRequests()) {
  return Array.from(game.users, user => ({
    id: user.id,
    name: user.name,
    mode: getEffectiveMode(user.id, override),
    isPending: isRequestPending(user.id, override, pending),
    isGM: user.isGM,
    isSelf: user.id === game.user?.id
  }));
}

/**
 * Whether this user is in manual dice mode right now (false if the settings aren't
 * registered yet).
 */
export function isUserInManualMode() {
  try {
    return getEffectiveMode() === PLAYER_MODES.MANUAL;
  } catch (e) {
    // the settings aren't registered yet
    debug("isUserInManualMode: settings not ready, defaulting to false");
    return false;
  }
}
