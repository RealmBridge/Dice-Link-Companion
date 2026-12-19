/**
 * dice-fulfillment.js - DLA's side of each roll, carried out in Foundry: hands the dice values DLA
 * sends to Foundry's dice entry window, and closes that window for a roll cancelled in DLA.
 */

import { debug, debugError, describe, patchResolverForDiagnostics } from "./debug.js";
import { getDiceEntryWindow, clearRollState } from "./state-management.js";
import { emptyDieBoxes } from "./dice-entry-window.js";
import { onDLAMessage } from "./qwebchannel-client.js";
import { diceCameFromDLA, forgetDice } from "./dice-used.js";

// ---- Setup ----

/** Listen for the dice values and the cancelled rolls DLA sends. */
export function setupDiceFulfillment() {
  onDLAMessage("diceResult", onDiceResult);
  onDLAMessage("rollCancelled", onRollCancelled);
}

// ---- The dice values from DLA ----

/**
 * The player rolled and DLA sent the values: hand each one to Foundry's dice entry window.
 * @param {string} rollId
 * @param {Array<{type: string, value: number}>} results - e.g. [{type: "d20", value: 14}]
 */
function onDiceResult(rollId, results) {
  debug("Dice results from DLA", JSON.stringify({ rollId, resultCount: results.length, results }));

  const app = getDiceEntryWindow();
  patchResolverForDiagnostics(app);

  if (!app?.rendered) {
    debug("No dice entry window waiting for these values");
    clearRollState();
    return;
  }

  diceCameFromDLA(app);
  let filled = 0;
  for (const { type, value } of results) {
    const box = emptyDieBoxes(app).find(b => b.denomination === type);
    if (box && app.registerResult(box.method, type, value)) filled++;
    else debugError("No empty box for this die in the dice entry window", { type, value });
  }
  debug("Dice values handed to Foundry", JSON.stringify({ filled, sent: results.length }));

  // Submit the window with its submit button, if that's there and enabled
  const submit = app.element.querySelector('button[type="submit"]');
  if (submit && !submit.disabled) app.element.requestSubmit(submit);
  else if (!submit) debugError("No submit button in the dice entry window - the roll will not complete", describe(app.element.querySelectorAll("button")));
}

// ---- A roll cancelled in DLA ----

/**
 * The player cancelled the roll in DLA: close Foundry's dice entry window and clear the roll.
 */
function onRollCancelled(rollId) {
  debug("Roll cancelled by DLA user", { rollId });

  const app = getDiceEntryWindow();

  // Close the window without rolling its empty boxes
  if (app) {
    forgetDice(app);
    try {
      Roll.defaultImplementation.RESOLVERS.delete(app.roll);
      foundry.applications.api.ApplicationV2.prototype.close.call(app, { force: true });
    } catch(e) {
      debug("Error closing the dice entry window:", e);
    }
  }

  clearRollState();
}
