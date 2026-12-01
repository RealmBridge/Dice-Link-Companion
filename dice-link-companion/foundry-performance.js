/**
 * foundry-performance.js - Foundry's graphics turned down so Dice Link's dice reading keeps up (owner, 1 Dec 2026).
 *
 * The tests: Foundry drawing its map is the heaviest load Dice Link runs beside; its frame rate is the lever, and its
 * Low Performance Mode saves more. On a laptop with graphics built into its processor, rolls stayed healthy only at
 * Low and 10 frames a second; a desktop with a separate graphics card never slowed. What DLC does, in his words:
 *   - no Maximum ("Bring it down to high at least. And let the person know. If they want to put it back to maximum,
 *     that's up to them") - turned down once per computer, so a player who puts it back keeps it;
 *   - a low-powered computer (a laptop with graphics built into its processor - Dice Link says) starts at Low and 10;
 *   - Dice Link tells DLC how fast its dice reading is going after every throw; every 5 throws or 10 minutes, whichever
 *     comes first, if it averaged over 0.25 s a picture ("the limit where we would say drop the frame rate"), Foundry
 *     goes to Low and its frame rate down 10, never below 10, and never back up ("if someone wants to increase, let them
 *     do it. We would only need to decrease");
 *   - a note for every change ("Anytime DLC makes a change, there should be a note"), the turning-down one only the
 *     first time in a session; once everything is down and it's still too slow, a warning every time ("Anytime a change
 *     is needed that DLC can't do, there should be a pop-up warning every time").
 * Changing these settings from code only redraws Foundry's map; Foundry asks to reload only from its own settings
 * window ("If the page is going to need to be reloaded, the person needs to do it themselves"). Each change is also
 * told to Dice Link, for its log and problem reports.
 */

import { onDLAMessage, onConnectionChange, sendMessage } from "./qwebchannel-client.js";
import { debug, debugError } from "./debug.js";

const SLOW_MS = 250;                    // Dice Link's reading slower than this a picture: turn Foundry down
const LOOK_EVERY_THROWS = 5;            // look after this many throws...
const LOOK_EVERY_MS = 10 * 60 * 1000;   // ...or this long, whichever comes first
const STEP_FPS = 10;                    // each turn-down: this many frames a second fewer
const LOWEST_FPS = 10;                  // Foundry's own lowest

// Maximum is turned down only once on a computer: a player who then puts it back has chosen it, and it stays (owner,
// 1 Dec 2026: "you change it back to maximum, it reloads, and then we automatically switch it back again. So you can
// never, in reality, turn maximum on"). Kept in this browser's own storage, as Foundry keeps its client settings.
const MAXIMUM_TURNED_DOWN_KEY = "dice-link-companion.maximumTurnedDown";

function maximumTurnedDownBefore() {
  try { return localStorage.getItem(MAXIMUM_TURNED_DOWN_KEY) === "yes"; } catch (e) { return false; }
}

function rememberMaximumTurnedDown() {
  try { localStorage.setItem(MAXIMUM_TURNED_DOWN_KEY, "yes"); } catch (e) { /* not remembered: asked again next time */ }
}

let pace = [];                 // Dice Link's reports since the last look: {msPerPicture, answered, ...}
let lastLook = Date.now();
let toldTurnedDown = false;    // the turning-down note has been shown this session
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

/** Low, and the frame rate down to fps (never raised). True if anything changed. */
async function turnDown(fps) {
  const now = current();
  let changed = false;
  if (now.mode !== modes().LOW) {
    await game.settings.set("core", "performanceMode", modes().LOW);
    changed = true;
  }
  if (now.fps > fps) {
    await game.settings.set("core", "maxFPS", fps);
    changed = true;
  }
  return changed;
}

// ---- When Dice Link connects ----

async function connected(isConnected) {
  if (!isConnected) {
    clearInterval(lookTimer);
    lookTimer = null;
    return;
  }
  try {
    pace = [];
    lastLook = Date.now();
    clearInterval(lookTimer);
    lookTimer = setInterval(() => { if (Date.now() - lastLook >= LOOK_EVERY_MS) look(); }, 60 * 1000);
    if (current().mode === modes().MAX && maximumTurnedDownBefore()) {
      tellDiceLink(false, "Maximum, chosen by the player after Dice Link turned it down once");
    } else if (current().mode === modes().MAX) {
      rememberMaximumTurnedDown();
      await game.settings.set("core", "performanceMode", modes().HIGH);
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

function visionPace(m) {
  pace.push(m);
  if (pace.length >= LOOK_EVERY_THROWS) look();
}

async function look() {
  lastLook = Date.now();
  const batch = pace;
  pace = [];
  const times = batch.map(p => p?.msPerPicture).filter(ms => typeof ms === "number");
  if (!times.length) return;
  const average = times.reduce((a, b) => a + b, 0) / times.length;
  debug("Foundry's graphics: Dice Link's reading", { throws: batch.length, averageMs: Math.round(average) });
  if (average <= SLOW_MS) return;
  try {
    const { fps } = current();
    if (await turnDown(Math.max(LOWEST_FPS, fps - STEP_FPS))) {
      if (!toldTurnedDown) {
        turnedDownNote("DICE_LINK.Notify.GraphicsTurnedDown");
        toldTurnedDown = true;
      }
      tellDiceLink(true, `reading ${Math.round(average)} ms a picture`);
    } else {
      tellDiceLink(false, `at the lowest, reading still ${Math.round(average)} ms a picture`);
      foundry.applications.api.DialogV2.prompt({
        window: { title: game.i18n.localize("DICE_LINK.Notify.StruggleTitle") },
        content: `<p>${game.i18n.localize("DICE_LINK.Notify.StruggleBody")}</p>`,
        ok: { label: game.i18n.localize("DICE_LINK.Notify.StruggleOK") },
        rejectClose: false
      });
    }
  } catch (error) {
    debugError("Foundry's graphics: couldn't turn them down", error);
  }
}

/** Start: listen for Dice Link's reports and its connecting. Called once from main.mjs. */
export function setupFoundryPerformance() {
  onDLAMessage("computerClass", computerClass);
  onDLAMessage("visionPace", visionPace);
  onConnectionChange(connected);
}
