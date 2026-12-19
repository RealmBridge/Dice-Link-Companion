/**
 * state-management.js - what DLC's scripts share while Foundry is open: the dice entry window
 * of the roll in progress, and the open DLC panel. Nothing here is saved; saved settings are in
 * settings.js.
 */

// The DLC panel window, while it's open
let currentPanelDialog = null;
// Foundry's dice entry window for the roll in progress
let diceEntryWindow = null;

export function getCurrentPanelDialog() {
  return currentPanelDialog;
}

export function getDiceEntryWindow() {
  return diceEntryWindow;
}

export function setCurrentPanelDialog(value) {
  currentPanelDialog = value;
}

export function setDiceEntryWindow(value) {
  diceEntryWindow = value;
}

/**
 * Clear the roll in progress: forget Foundry's dice entry window. Used when a roll
 * finishes, is cancelled, or its window closes.
 */
export function clearRollState() {
  setDiceEntryWindow(null);
}
