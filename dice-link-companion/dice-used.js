/**
 * dice-used.js - which of the player's own dice a finished roll used, for DLA's Stats.
 */

import { sendMessage } from "./qwebchannel-client.js";

// The dice entry windows filled with the player's dice from DLA
const _filledFromDLA = new WeakSet();

/** DLA's values went into this dice entry window. */
export function diceCameFromDLA(app) {
  _filledFromDLA.add(app);
}

/** Forget the dice of a cancelled roll. */
export function forgetDice(app) {
  _filledFromDLA.delete(app);
}

/** The dice of any group of rolls the roll left out (the lower of {1d20, 1d20}kh, say). */
function diceLeftOut(roll) {
  return roll.terms.filter(term => term instanceof foundry.dice.terms.PoolTerm)
    .flatMap(pool => pool.rolls.filter((inner, i) => !pool.results[i]?.active))
    .flatMap(inner => inner.dice);
}

/** A dice entry window has closed: if its roll was finished with DLA's dice, tell DLA the ones that counted. */
export function sendDiceUsed(app) {
  if (!_filledFromDLA.delete(app)) return;
  const leftOut = new Set(diceLeftOut(app.roll));
  const dice = Array.from(app.fulfillable.values(), ({ term }) => term)
    .filter(term => !leftOut.has(term))
    .flatMap(term => term.results.filter(r => r.active).map(r => ({ type: term.denomination, value: r.result })));
  if (dice.length) sendMessage({ type: "diceUsed", dice });
}
