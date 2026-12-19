/**
 * debug.js - DLC's diagnostics: console logging, extra checks on Foundry's dice resolver, full
 * error stack traces, and the Dice So Nice check. Switched on and off by DEBUG in constants.js.
 */

import { DEBUG } from "./constants.js";
const DEBUG_ENABLED = DEBUG;

/**
 * Make a console logger with its own "[Dice Link ...]" label. Silent when DEBUG is off.
 * @param {string} label - e.g. "[Dice Link Camera]"
 * @param {string} [method] - the console method: "log" or "error"
 */
function logger(label, method = "log") {
  return (...args) => {
    if (DEBUG_ENABLED) console[method](label, ...args);
  };
}

export const debug = logger("[Dice Link Debug]");
export const debugError = logger("[Dice Link Debug]", "error");
export const debugResolverState = logger("[Dice Link Resolver State]");  // Foundry's dice resolver
export const debugQWebChannel = logger("[Dice Link QWebChannel]");       // the link to DLA
export const debugCamera = logger("[Dice Link Camera]");                 // dice clips
export const debugChatLog = logger("[Dice Link Chat Log]");              // the chat copy in DLA

/**
 * A page element, or a list of them, summarised for the log: its tag, id, class, type, name, value,
 * text, action, limits, whether it shows, and whether it is still on the page (empty fields left
 * out).
 * @param {Element|Element[]|NodeList|null} what
 * @returns {string} JSON
 */
export function describe(what) {
  const one = (el) => {
    if (el?.nodeType !== 1) return el ?? null;
    const fields = {
      tag: el.tagName, id: el.id, class: el.className, type: el.type, name: el.name,
      value: el.value, checked: el.checked, max: el.max, placeholder: el.placeholder,
      die: el.dataset?.die, action: el.dataset?.action, text: el.textContent?.trim().slice(0, 60),
      options: el.tagName === "SELECT" ? el.options.length : undefined,
      display: getComputedStyle(el).display, visibility: el.style.visibility,
      open: el.open, inPage: el.isConnected
    };
    return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  };
  try {
    const isList = what && typeof what === "object" && what.nodeType !== 1 && typeof what.length === "number";
    return JSON.stringify(isList ? Array.from(what, one) : one(what));
  } catch (e) {
    return `(could not describe: ${e.message})`;
  }
}

/**
 * Log Foundry's dice entry window closing, and any call to its _onSubmitForm from here on.
 * @param {ApplicationV2} resolverApp - The RollResolver ApplicationV2 instance
 */
export function patchResolverForDiagnostics(resolverApp) {
  if (!resolverApp || !DEBUG_ENABLED) return;

  let submitFired = false;

  const origSubmit = resolverApp._onSubmitForm.bind(resolverApp);
  resolverApp._onSubmitForm = async function(formConfig, event) {
    submitFired = true;
    let formDataObj = {};
    try { formDataObj = new FormDataExtended(this.element).object; } catch(e) {}
    console.log("[Dice Link Resolver Diag] _onSubmitForm called", JSON.stringify({
      formDataKeys: Object.keys(formDataObj),
      formDataValues: formDataObj
    }));
    try {
      await origSubmit(formConfig, event);
      console.log("[Dice Link Resolver Diag] _onSubmitForm completed successfully");
    } catch(e) {
      console.log("[Dice Link Resolver Diag] _onSubmitForm threw", e.message);
      throw e;
    }
  };

  const origClose = resolverApp.close.bind(resolverApp);
  resolverApp.close = async function(options) {
    console.log("[Dice Link Resolver Diag] close() called", JSON.stringify({
      submitHadFired: submitFired,
      rendered: this.rendered
    }));
    return origClose(options);
  };
}

/**
 * Log the full stack trace of promises that fail with nothing catching them, and of errors passed
 * to console.error.
 */
export function installErrorDiagnostics() {
  if (!DEBUG_ENABLED) return;

  window.addEventListener("unhandledrejection", (event) => {
    const err = event.reason;
    if (!err) return;
    console.error(
      "[Dice Link Error Diag] Unhandled rejection:", err.message ?? String(err),
      "\nStack:", err.stack ?? "(no stack)"
    );
  });

  const _origError = console.error.bind(console);
  console.error = function(...args) {
    _origError(...args);
    for (const arg of args) {
      if (arg instanceof Error && arg.stack) {
        _origError("[Dice Link Error Diag] Stack trace:", arg.stack);
      }
    }
  };

  console.log("[Dice Link Error Diag] Error diagnostics installed");
}

/**
 * Log whether Dice So Nice is held back for Dice Link rolls on this client: whether DSN is active,
 * whether a Dice Link roll handed straight to DSN is refused, DSN's own manual rolls setting, and
 * whether the dice-link method is registered.
 */
function debugDSNStatus() {
  if (!DEBUG_ENABLED) return;
  const prefix = "[Dice Link DSN Diag]";

  const dsnActive = !!game.modules.get("dice-so-nice")?.active;
  console.log(prefix, "DSN active:", dsnActive);
  if (!dsnActive) {
    console.log(prefix, "DSN is not active - suppression not applicable");
    return;
  }

  // Whether a Dice Link roll handed straight to DSN is refused
  console.log(prefix, "game.dice3d exists:", !!game.dice3d);
  console.log(prefix, "Dice Link rolls handed straight to DSN refused:", game.dice3d?.dlcRefusesDiceLinkRolls === true);

  // Dice So Nice's own "disable for manual rolls" setting
  try {
    const disabledForManualRolls = game.settings.get("dice-so-nice", "disabledForManualRolls");
    console.log(prefix, "disabledForManualRolls setting:", disabledForManualRolls);
  } catch (e) {
    console.log(prefix, "Could not read disabledForManualRolls:", e.message);
  }

  // Whether the dice-link fulfillment method is registered, and whether it's interactive
  const diceLink = CONFIG.Dice.fulfillment?.methods?.["dice-link"];
  console.log(prefix, "dice-link method registered:", !!diceLink, "interactive:", diceLink?.interactive);
}

if (DEBUG_ENABLED) {
  globalThis.debugDSNStatus = debugDSNStatus;
  // Run the check a few seconds after the game is ready
  Hooks.once("ready", () => setTimeout(debugDSNStatus, 3000));

  // Log every time DSN fires diceSoNiceMessagePreProcess, with its decision
  Hooks.on("diceSoNiceMessagePreProcess", (msgId, eventObj) => {
    console.log("[Dice Link DSN Diag] diceSoNiceMessagePreProcess fired - msgId:", msgId,
      "willTrigger3DRoll:", eventObj.willTrigger3DRoll);
  });
}
