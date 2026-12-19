/**
 * foundry-performance.js - turns Foundry's graphics down when they slow Dice Link's dice reading:
 *   - Maximum is turned down to High, once per computer.
 *   - A low-powered computer, as Dice Link reports, starts at Low and 10 frames a second.
 *   - DLC asks Dice Link how fast its dice reading is going: 2 minutes after connecting, 2 minutes after each turn-down,
 *     then every 10 minutes. Slower than 0.25 s a picture: Foundry goes to Low and its frame rate down by 10, never below 10
 *     and never back up.
 *   - The player gets a note for each change, the turning-down one only the first time in a session.
 *   - Each change, DLC's or the player's, is told to Dice Link, and so is having nothing left to turn down.
 */

import { canSend, onDLAMessage, onConnectionChange, sendMessage } from "./qwebchannel-client.js";
import { debug, debugError } from "./debug.js";

const SLOW_MS = 250;                    // Dice Link's reading slower than this a picture: turn Foundry down
const CHANCE_MS = 2 * 60 * 1000;        // how long after connecting, and after each turn-down, before the next look
const STEADY_MS = 10 * 60 * 1000;       // between looks once it's fast enough, or nothing is left to turn down
const CLOCK_MS = 10 * 1000;             // how often DLC sees whether a look is due
const STEP_FPS = 10;                    // each turn-down: this many frames a second fewer
const LOWEST_FPS = 10;                  // Foundry's own lowest

// This browser's record that Maximum has been turned down on this computer
const MAXIMUM_TURNED_DOWN_KEY = "dice-link-companion.maximumTurnedDown";

let maximumDoneHere = false;   // the same, for this session

/** Whether Maximum has been turned down on this computer before. */
function maximumDoneBefore() {
  try { return maximumDoneHere || localStorage.getItem(MAXIMUM_TURNED_DOWN_KEY) === "yes"; } catch (e) { return maximumDoneHere; }
}

function rememberMaximumDone() {
  maximumDoneHere = true;
  try { localStorage.setItem(MAXIMUM_TURNED_DOWN_KEY, "yes"); } catch (e) { /* remembered for this session only */ }
}

let settledAt = Infinity;      // from when a reading counts
let nextLook = Infinity;       // when DLC next asks Dice Link for a reading
let toldTurnedDown = false;    // the turning-down note has been shown this session
let changing = false;          // DLC is changing Foundry's settings now
let lookTimer = null;

const modes = () => CONST.CANVAS_PERFORMANCE_MODES;
const current = () => ({ mode: game.settings.get("core", "performanceMode"), fps: game.settings.get("core", "maxFPS") });

/** Foundry's own name for a Performance Mode, in the language it shows. */
function modeName(mode) {
  const key = { [modes().LOW]: "Low", [modes().MED]: "Med", [modes().HIGH]: "High", [modes().MAX]: "Max" }[mode];
  return key ? game.i18n.localize(`SETTINGS.PerformanceMode${key}`) : String(mode);
}

/** Tell Dice Link Foundry's settings now (changed: DLC has just changed them; why: its reason). */
function tellDiceLink(changed, why) {
  const { mode, fps } = current();
  sendMessage({ type: "foundryPerformance", performanceMode: mode ?? null, maxFPS: fps, changed, why });
}

/** The note after a turn-down: Foundry's settings named as Foundry names them. */
function turnedDownNote(key) {
  const { mode, fps } = current();
  ui.notifications.info(game.i18n.format(key, {
    setting: game.i18n.localize("SETTINGS.PerformanceModeN"), mode: modeName(mode),
    fpsSetting: game.i18n.localize("SETTINGS.MaxFPSN"), fps
  }), { permanent: true });
}

/** Set one of Foundry's own graphics settings. */
async function set(key, value) {
  changing = true;
  try {
    await game.settings.set("core", key, value);
  } finally {
    changing = false;
  }
}

/** Low, and the frame rate down to fps (never raised). True if anything changed. */
async function turnDown(fps) {
  const now = current();
  let changed = false;
  if (now.mode !== modes().LOW) {
    await set("performanceMode", modes().LOW);
    changed = true;
  }
  if (now.fps > fps) {
    await set("maxFPS", fps);
    changed = true;
  }
  return changed;
}

/** One of Foundry's graphics settings changed: if it was the player's doing, tell Dice Link. */
function settingChanged(key) {
  if (!changing && (key === "core.performanceMode" || key === "core.maxFPS")) tellDiceLink(false, "in Foundry's settings");
}

// ---- When Dice Link connects ----

async function connected(isConnected) {
  if (!isConnected) {
    clearInterval(lookTimer);
    lookTimer = null;
    return;
  }
  try {
    settledAt = nextLook = Date.now() + CHANCE_MS;
    clearInterval(lookTimer);
    lookTimer = setInterval(askWhenDue, CLOCK_MS);
    if (current().mode === modes().MAX && maximumDoneBefore()) {
      tellDiceLink(false, "Maximum, chosen by the player after Dice Link turned it down once");
    } else if (current().mode === modes().MAX) {
      rememberMaximumDone();
      await set("performanceMode", modes().HIGH);
      ui.notifications.info(game.i18n.format("DICE_LINK.Notify.GraphicsMaxToHigh", {
        setting: game.i18n.localize("SETTINGS.PerformanceModeN"),
        from: modeName(modes().MAX), to: modeName(modes().HIGH)
      }), { permanent: true });
      tellDiceLink(true, "Maximum isn't needed: High");
    } else {
      tellDiceLink(false, null);
    }
  } catch (error) {
    debugError("Foundry's graphics: couldn't check them on connecting", error);
  }
}

/** Dice Link says what kind of computer this is: a low-powered one starts at Low and the lowest frame rate. */
async function computerClass(m) {
  try {
    debug("Foundry's graphics: this computer", m);
    if (!m?.lowPowered) return;
    if (await turnDown(LOWEST_FPS)) {
      turnedDownNote("DICE_LINK.Notify.GraphicsLowStart");
      toldTurnedDown = true;
      tellDiceLink(true, "low-powered computer: Low and the lowest frame rate");
    }
  } catch (error) {
    debugError("Foundry's graphics: couldn't set them for this computer", error);
  }
}

// ---- How fast Dice Link's reading is going ----

/** Ask Dice Link for a reading once one is due, and again 2 minutes later if none comes. */
function askWhenDue() {
  if (Date.now() < nextLook || !canSend("timeVision")) return;
  nextLook = Date.now() + CHANCE_MS;
  sendMessage({ type: "timeVision" });
}

/** Dice Link's reading, asked for or after a roll. Too slow: Foundry goes down a step, or Dice Link is told none is left. */
async function visionPace(m) {
  const ms = m?.msPerPicture, now = Date.now();
  if (typeof ms !== "number" || now < settledAt) return;
  debug("Foundry's graphics: Dice Link's reading", { ms, dice: m.dice });
  nextLook = now + STEADY_MS;
  if (ms <= SLOW_MS) return;
  try {
    settledAt = now + CHANCE_MS;   // no reading counts until this turn-down has settled
    if (await turnDown(Math.max(LOWEST_FPS, current().fps - STEP_FPS))) {
      nextLook = settledAt;
      if (!toldTurnedDown) {
        turnedDownNote("DICE_LINK.Notify.GraphicsTurnedDown");
        toldTurnedDown = true;
      }
      tellDiceLink(true, `reading ${Math.round(ms)} ms a picture`);
    } else if (canSend("nothingLeftToTurnDown")) {
      sendMessage({ type: "nothingLeftToTurnDown", msPerPicture: Math.round(ms) });
    }
  } catch (error) {
    debugError("Foundry's graphics: couldn't turn them down", error);
  }
}

/** Start: listen for Dice Link's reports and its connecting. */
export function setupFoundryPerformance() {
  onDLAMessage("computerClass", computerClass);
  onDLAMessage("visionPace", visionPace);
  onConnectionChange(connected);
  Hooks.on("clientSettingChanged", settingChanged);
}
