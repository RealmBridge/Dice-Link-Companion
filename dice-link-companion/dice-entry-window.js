/**
 * dice-entry-window.js - Foundry's own dice entry window (its RollResolver: the window asking for
 * each die's value), for a user in manual mode. With DLA connected: hides it and asks DLA for the
 * dice it needs. Without DLA: unlocks its boxes for the player to type their dice values in.
 * Watches the window until the roll finishes, for a die Foundry adds partway through (a reroll or
 * an exploding die).
 */

import { isUserInManualMode } from "./settings.js";
import { debug } from "./debug.js";
import { getConnectionStatus, sendMessage } from "./qwebchannel-client.js";
import { getDiceEntryWindow, setDiceEntryWindow, clearRollState } from "./state-management.js";
import { sendDiceUsed } from "./dice-used.js";

// Die boxes already dealt with (asked DLA for, or unlocked)
const handledBoxes = new WeakSet();

// The window being watched for boxes Foundry adds partway through its roll
let watched = null;   // { app, observer }

// ---- Setup ----

/** Watch for Foundry's dice entry window opening and closing. */
export function setupDiceEntryWindow() {
  Hooks.on("renderRollResolver", onDiceEntryWindow);

  // The window closed: stop watching it and forget it
  Hooks.on("closeRollResolver", (app) => {
    sendDiceUsed(app);
    if (watched?.app === app) stopWatching();
    if (getDiceEntryWindow() === app) clearRollState();
  });
}

// ---- The window's die boxes ----

/**
 * The boxes in a dice entry window still waiting for a value, each with its die (e.g. "d20") and
 * how Foundry expects it to be filled ("dice-link", or another method set in Foundry's own Dice
 * Configuration).
 * @returns {Array<{input: HTMLInputElement, denomination: string, method: string}>}
 */
export function emptyDieBoxes(app) {
  const inputs = app?.element?.querySelectorAll("label[data-denomination][data-method] > input:not(:disabled)") ?? [];
  return Array.from(inputs)
    .filter(input => input.value === "")
    .map(input => ({
      input,
      denomination: input.parentElement.dataset.denomination,
      method: input.parentElement.dataset.method
    }));
}

// ---- The window opens ----

/**
 * Foundry's dice entry window opened (or redrew). In
 * manual mode: with DLA, hide it; then deal with its boxes, and keep watching it for
 * boxes added later.
 */
function onDiceEntryWindow(app) {
  if (!isUserInManualMode()) return;
  if (getConnectionStatus()) hideWindow(app.element);
  if (watched?.app !== app) watchWindow(app);
  dealWithNewBoxes(app);
}

/** Hide the window from the player, still open and working. */
function hideWindow(element) {
  if (element?.style) {
    element.style.visibility = "hidden";
    element.style.pointerEvents = "none";
  }
}

/** Keep the window as the roll in progress, and watch it for boxes Foundry adds later. */
function watchWindow(app) {
  stopWatching();
  setDiceEntryWindow(app);
  const observer = new MutationObserver(() => dealWithNewBoxes(app));
  observer.observe(app.element, { childList: true, subtree: true });
  watched = { app, observer };
}

function stopWatching() {
  watched?.observer.disconnect();
  watched = null;
}

/**
 * Deal with the window's empty boxes that haven't been dealt with yet: with DLA, ask DLA
 * for those dice; without DLA, unlock them so the player can type their values in.
 */
function dealWithNewBoxes(app) {
  const boxes = emptyDieBoxes(app).filter(({ input }) => !handledBoxes.has(input));
  if (!boxes.length) return;
  boxes.forEach(({ input }) => handledBoxes.add(input));

  if (getConnectionStatus()) {
    askDLAForDice(boxes);
    return;
  }

  // Unlock the empty boxes
  for (const { input } of boxes) {
    input.readOnly = false;
    input.removeAttribute("readonly");
  }
}

/**
 * Send DLA the dice the window is waiting for: each die type once with its count, in the
 * order they first appear, e.g. [{type: "d20", count: 2}, {type: "d6", count: 1}] and the
 * formula "2d20 + 1d6".
 */
function askDLAForDice(boxes) {
  const dice = [];
  for (const { denomination } of boxes) {
    const entry = dice.find(d => d.type === denomination);
    if (entry) entry.count++;
    else dice.push({ type: denomination, count: 1 });
  }

  const id = `dlc-${Date.now()}`;
  const formula = dice.map(d => `${d.count}${d.type}`).join(" + ");
  debug("Asking DLA for the dice", { id, formula });
  sendMessage({ type: "diceRequest", id, dice, formula });
}
