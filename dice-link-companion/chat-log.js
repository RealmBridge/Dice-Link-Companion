/**
 * chat-log.js - the copy of Foundry's chat shown in DLA. Sends each new chat message to
 * DLA (and again whenever it changes); carries out clicks made on a chat card in DLA; posts
 * chat typed in DLA; and keeps Foundry's and DLA's chat visibility (public / whisper / self /
 * GM) in step.
 */

import { sendMessage, getConnectionStatus, onDLAMessage } from "./qwebchannel-client.js";
import { debug, debugChatLog } from "./debug.js";
import { normaliseVisibility } from "./clip-visibility.js";
import { copyCard, cardRound, cardsIn, hiddenRoots } from "./card-copy.js";
import { sendChatPage, watchChatPage } from "./chat-page.js";

// ---- The cards DLA has, and their clickable parts ----

// messageId -> what the card held when DLA last got it
const _sent = new Map();

// messageId -> the timer of a card that is still changing (sent once it settles)
const _settling = new Map();

// messageIds just clicked in DLA, whose next change is sent at once
const _clicked = new Set();

// messageId -> Map<dlaId (number), real DOM element>
const _interactionMap = new Map();

const TIME_LABEL = ".message-timestamp";
const DEBOUNCE_MS = 500;
const NEW_MESSAGE_MS = 120000;   // how long a card DLA doesn't have counts as a new message

// ---- Sending a card ----

/**
 * Extract structured roll data from a Foundry ChatMessage for stats recording.
 * Returns null if the message contains no dice rolls.
 */
function extractRollData(message) {
  if (!message?.rolls?.length) return null;
  try {
    return {
      speaker: message.speaker?.alias || null,
      flavor: message.flavor || null,
      rolls: message.rolls.map(roll => ({
        formula: roll.formula,
        total: roll.total,
        dice: (roll.dice || []).map(die => ({
          faces: die.faces,
          results: (die.results || []).map(r => ({
            result: r.result,
            active: r.active === true,
            discarded: r.discarded === true
          }))
        }))
      }))
    };
  } catch (e) {
    return null;
  }
}

/**
 * Send a card to DLA as Foundry's chat log shows it now, but only if it has changed since DLA last
 * got it, not counting its time label.
 */
function sendCard(messageId) {
  if (!getConnectionStatus()) return;
  const li = ui.chat.element.querySelector(`.chat-message[data-message-id="${messageId}"]`);
  if (!li) return;

  const { html, clickable } = copyCard(li);
  _interactionMap.set(messageId, clickable);
  for (const root of hiddenRoots(li)) _watch.observe(root, EVERY_CHANGE);
  const rollData = extractRollData(game.messages.get(messageId));
  const label = li.querySelector(TIME_LABEL);
  const content = (label ? html.replace(label.outerHTML, "") : html) + JSON.stringify(rollData);
  if (content === _sent.get(messageId)) return;

  _sent.set(messageId, content);
  sendMessage({ type: "chatMessage", messageId, html, rollData });
}

// ---- Watching Foundry's chat log ----

const EVERY_CHANGE = { childList: true, subtree: true, attributes: true, characterData: true };
const _watch = new MutationObserver(onChatLogChange);

function isNewMessage(messageId) {
  const message = game.messages.get(messageId);
  return !!message && (Date.now() - message.timestamp) <= NEW_MESSAGE_MS;
}

/** Send a card once it has stopped changing. */
function sendWhenSettled(messageId) {
  clearTimeout(_settling.get(messageId));
  _settling.set(messageId, setTimeout(() => {
    _settling.delete(messageId);
    sendCard(messageId);
  }, DEBOUNCE_MS));
}

/**
 * Something changed in the chat log: a card Foundry drew (a new message, or an update to
 * one) is sent straight away, a card that changed in place once it settles (and straight
 * away too, if a click in DLA changed it).
 */
function onChatLogChange(mutations) {
  const drawn = new Set();
  const changed = new Set();

  for (const mutation of mutations) {
    const { target } = mutation;
    const el = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
    // Skip changes to the numbering and to the time label
    if (mutation.attributeName === "data-dla-id" || el?.closest(TIME_LABEL)) continue;

    const card = cardRound(target);
    if (card) {
      changed.add(card.dataset.messageId);
      continue;
    }
    for (const node of mutation.addedNodes) {
      for (const li of cardsIn(node)) drawn.add(li.dataset.messageId);
    }
  }

  for (const messageId of drawn) {
    if (_sent.has(messageId) || isNewMessage(messageId)) sendCard(messageId);
  }
  for (const messageId of changed) {
    if (!_sent.has(messageId)) continue;
    if (_clicked.delete(messageId)) sendCard(messageId);
    sendWhenSettled(messageId);
  }
}

/** Watch Foundry's chat log for the rest of the game, from the moment it is on screen. */
function watchChatLog() {
  if (!ui.chat.element) {
    Hooks.once("renderChatLog", watchChatLog);
    return;
  }
  _watch.observe(ui.chat.element, EVERY_CHANGE);
}

// ---- Clicks on a chat card in DLA ----

/**
 * Handle a chatInteraction signal from DLA: finds the real Foundry DOM element and fires the event
 * on it.
 */
function handleChatInteraction({ messageId, dlaId, event, value }) {
  const elementMap = _interactionMap.get(messageId);
  if (!elementMap) {
    debugChatLog(`chatInteraction: no element map for message ${messageId}`);
    return;
  }

  const el = elementMap.get(dlaId);
  if (!el) {
    debugChatLog(`chatInteraction: no element dlaId=${dlaId} in message ${messageId}`);
    return;
  }

  _clicked.add(messageId);
  if (el.classList.contains('dice-result')) {
    const diceRoll = el.closest('.dice-roll');
    if (diceRoll) {
      if (diceRoll.dataset.action === 'expandRoll') {
        diceRoll.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      } else {
        diceRoll.classList.toggle('expanded');
      }
    }
    debugChatLog(`chatInteraction: fired dice expand on dlaId=${dlaId} in message ${messageId}`);
    return;
  }

  if (event === 'change') {
    if (el.tagName === 'SELECT') {
      el.value = value;
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      el.checked = value;
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }

  debugChatLog(`chatInteraction: fired ${event} on dlaId=${dlaId} in message ${messageId}`);
}

// ---- Chat visibility, kept the same in Foundry and DLA ----

// DLA's name for each chat visibility, and Foundry 14's
const _DLA_TO_FOUNDRY = {
  public:  'public',
  whisper: 'gm',
  self:    'self',
  gm:      'blind',
};
const _FOUNDRY_TO_DLA = Object.fromEntries(Object.entries(_DLA_TO_FOUNDRY).map(([dla, foundry]) => [foundry, dla]));

// Foundry 13's name for each one
const _ROLL_MODE_NAMES = { public: 'publicroll', gm: 'gmroll', blind: 'blindroll', self: 'selfroll' };

let _lastReportedChatMode = null;

/** The core setting that holds the chat visibility: "messageMode" from Foundry 14, "rollMode" in 13. */
function _visibilitySettingKey() {
  return game.settings.settings.has("core.messageMode") ? "messageMode" : "rollMode";
}

/** Foundry's current chat visibility as public / gm / blind / self, or null if unknown. */
export function currentChatVisibility() {
  try {
    return normaliseVisibility(game.settings.get("core", _visibilitySettingKey()));
  } catch (e) {
    return null;
  }
}

/** Foundry's current chat visibility as DLA names it. */
function _readFoundryChatMode() {
  return _FOUNDRY_TO_DLA[currentChatVisibility()] || null;
}

/** Send the active mode to DLA, suppressing duplicate reports. */
function _reportChatModeToUI(mode) {
  if (!mode || mode === _lastReportedChatMode) return;
  _lastReportedChatMode = mode;
  sendMessage({ type: 'chatVisibilityState', mode });
}

/** Watch for the chat visibility being changed in Foundry, and tell DLA. */
function _watchFoundryChatMode() {
  Hooks.on("clientSettingChanged", (key) => {
    if (key !== `core.${_visibilitySettingKey()}`) return;
    const mode = _readFoundryChatMode();
    if (mode) _reportChatModeToUI(mode);
  });
}

// ---- Setup ----

/** Start sending Foundry's chat to DLA, and take DLA's clicks, chat and visibility buttons. */
export function setupChatLog() {
  watchChatLog();
  watchChatPage();

  onDLAMessage("chatInteraction", handleChatInteraction);

  // Chat typed in DLA
  onDLAMessage("chatCommand", async (message) => {
    if (message.content && ui.chat) {
      await ui.chat.processMessage(message.content);
    }
  });

  // DLA's visibility buttons: set Foundry's chat visibility, then tell DLA
  onDLAMessage("chatVisibility", ({ mode }) => {
    const visibility = _DLA_TO_FOUNDRY[mode] || mode;
    const key = _visibilitySettingKey();
    const value = key === "rollMode" ? (_ROLL_MODE_NAMES[visibility] || visibility) : visibility;
    try { game.settings.set("core", key, value); } catch(e) {}
    _reportChatModeToUI(mode);
  });

  // A second after start-up: tell DLA Foundry's chat visibility, then watch for changes to it
  setTimeout(() => {
    _reportChatModeToUI(_readFoundryChatMode() || 'public');
    _watchFoundryChatMode();
  }, 1000);

  debug("Chat log: watching Foundry's chat");
}

/** Send the page the chat sits in, then tell DLA to start its chat panel, empty. */
export async function startDLAChat() {
  await sendChatPage();
  sendMessage({ type: "chatInit" });
  _sent.clear();
}
