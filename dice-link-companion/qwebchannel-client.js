/**
 * qwebchannel-client.js - DLC's link to the Dice Link App (DLA): finds DLA's "dlaInterface" in the
 * page, announces DLC and its version, tells DLA the game is still here, passes every message from
 * DLA to the DLC script that registered for it, and sends DLC's messages to DLA.
 */

import { MODULE_ID } from "./constants.js";
import { debugQWebChannel, debugError } from "./debug.js";

let isConnected = false;
let dlaInterface = null;
let connectionChangeCallbacks = [];

// How often DLC tells DLA the game is still here
const STILL_HERE_MS = 15000;

// Every message DLA sends DLC: the DLA signal it arrives on, and how its JSON is unpacked into what
// the DLC script handling it receives. The raw ones (the camera) are passed on as they come, and
// not logged.
const FROM_DLA = {
  rollCancelled:    { signal: "rollCancelledReady",    unpack: m => [m.id || m.originalRollId] },
  diceResult:       { signal: "diceResultReady",       unpack: m => [m.originalRollId || m.id, m.results || []] },
  playerModeAction: { signal: "playerModeActionReady", unpack: m => [m] },   // GM's Approve / Deny in DLA's player list
  chatInteraction:  { signal: "chatInteractionReady",  unpack: m => [m] },   // a click on a chat card in DLA
  chatCommand:      { signal: "chatCommandReady",      unpack: m => [m] },   // chat typed in DLA's tray
  chatVisibility:   { signal: "chatVisibilityReady",   unpack: m => [m] },   // DLA's public / whisper / self buttons
  startBreak:       { signal: "startBreakReady",       unpack: m => [m] },   // GM break from DLA's timer
  visionPace:       { signal: "visionPaceReady",       unpack: m => [m] },   // how fast DLA's dice reading is going
  computerClass:    { signal: "computerClassReady",    unpack: m => [m] },   // what kind of computer DLA is on
  cameraFrame:      { signal: "cameraFrameReady",      raw: true },
  cameraStreamEnd:  { signal: "cameraStreamEndReady",  raw: true }
};

// The DLC function handling each message from DLA (registered with onDLAMessage)
const handlers = {};

// Every message DLC sends DLA: its type, and the DLA receiver that takes it
const TO_DLA = {
  diceRequest: "receiveDiceRequest",
  diceUsed: "receiveDiceUsed",   // the dice of a finished roll that counted
  playerModesUpdate: "receivePlayerModesUpdate",
  chatMessage: "receiveChatMessage",
  chatInit: "receiveChatMessage",
  chatSetup: "receiveChatMessage",
  chatParts: "receiveChatMessage",
  chatVisibilityState: "receiveChatMessage",
  foundryPerformance: "receiveFoundryPerformance",   // Foundry's graphics settings and changes to them
  timeVision: "receiveVisionTimingRequest",          // how fast is DLA's dice reading going?
  nothingLeftToTurnDown: "receiveNothingLeftToTurnDown"   // Foundry is as low as it goes and that's still slow
};

// ---- Connecting to DLA ----

/**
 * Connect to DLA: wait for its dlaInterface to appear in the page, then announce DLC to it.
 * @returns {Promise<boolean>} True if connected to DLA
 */
export async function connect() {
  // DLA's interface is already there
  if (window.dlaInterface) {
    return announceDLCReady(window.dlaInterface);
  }

  // Otherwise wait for it to appear
  return new Promise((resolve) => {
    const checkInterval = setInterval(() => {
      if (window.dlaInterface) {
        clearInterval(checkInterval);
        const result = announceDLCReady(window.dlaInterface);
        resolve(result);
      }
    }, 100);

    // Stop waiting after 10 seconds
    setTimeout(() => {
      clearInterval(checkInterval);
      if (!window.dlaInterface) {
        debugQWebChannel("No DLA after 10 seconds: Foundry is not running inside the Dice Link App");
        resolve(false);
      }
    }, 10000);
  });
}

/** Tell DLA that DLC has loaded, and wait for its answer (true once connected). */
async function announceDLCReady(dlaIface) {
  try {
    if (typeof dlaIface.dlcModuleInitialized !== "function") {
      debugError("dlcModuleInitialized is not a function", {
        type: typeof dlaIface.dlcModuleInitialized,
        availableKeys: Object.keys(dlaIface)
      });
      return false;
    }
    if (!dlaIface.dlcModuleReady) {
      debugError("dlcModuleReady signal not found on dlaInterface", {});
      return false;
    }

    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        debugError("dlcModuleReady signal timed out: DLA did not answer", {});
        resolve(false);
      }, 5000);

      // Listen for DLA's answer
      dlaIface.dlcModuleReady.connect(function(ackJson) {
        clearTimeout(timeout);
        debugQWebChannel("DLA answered: connected", { ackJson });

        const setupSuccess = setupDLAInterface(dlaIface);
        resolve(setupSuccess);
      });

      // Then tell DLA that DLC has loaded
      dlaIface.dlcModuleInitialized();
    });
  } catch (error) {
    debugError("Exception in announceDLCReady", { message: error.message, stack: error.stack });
    return false;
  }
}

/** DLA answered: listen to every signal it sends, and tell DLC it's connected. */
function setupDLAInterface(dlaIface) {
  try {
    dlaInterface = dlaIface;
    isConnected = true;

    // Each message DLA sends goes to the script that registered for it (see FROM_DLA)
    for (const [name, { signal, unpack, raw }] of Object.entries(FROM_DLA)) {
      if (!dlaInterface[signal]) continue;
      dlaInterface[signal].connect((...received) => {
        if (!raw) debugQWebChannel(`From DLA: ${name}`);
        const handler = handlers[name];
        if (handler) handler(...(raw ? received : unpack(JSON.parse(received[0]))));
      });
    }

    // DLA says when the connection changes
    if (dlaInterface.connectionStatusReady) {
      dlaInterface.connectionStatusReady.connect((status) => {
        handleConnectionStatusChange(status);
      });
    }

    // Tell DLA the game is still here: when it asks, and every STILL_HERE_MS
    if (dlaInterface.receiveConnectionPong) {
      const stillHere = () => dlaInterface.receiveConnectionPong();
      dlaInterface.connectionPingReady?.connect(stillHere);
      setInterval(stillHere, STILL_HERE_MS);
    } else {
      debugError("receiveConnectionPong method not available", {});
    }

    // Tell DLA which version of DLC this is
    dlaInterface.receiveDLCVersion?.(game.modules.get(MODULE_ID)?.version ?? "");

    notifyConnectionChange(true);
    return true;

  } catch (error) {
    debugError("QWebChannel setup failed", error);
    isConnected = false;
    return false;
  }
}

/** DLA reported its connection status: "connected", "disconnected" or "error". */
function handleConnectionStatusChange(status) {
  const wasConnected = isConnected;

  if (status === "connected") {
    isConnected = true;
  } else if (status === "disconnected" || status === "error") {
    isConnected = false;
  }

  debugQWebChannel("Connection status from DLA", { status, wasConnected, isConnected });

  if (wasConnected !== isConnected) {
    notifyConnectionChange(isConnected);
  }
}

/** Tell every DLC script that registered (onConnectionChange) that the link came or went. */
function notifyConnectionChange(connected) {
  connectionChangeCallbacks.forEach(callback => {
    try {
      callback(connected);
    } catch (error) {
      debugError("Connection change callback error", error);
    }
  });
}

// ---- Sending to DLA ----

/** Whether this DLA takes messages of this type. */
export function canSend(type) {
  return isConnected && typeof dlaInterface?.[TO_DLA[type]] === "function";
}

/**
 * Send a message to DLA, through the DLA receiver for its type. Without DLA, nothing is sent.
 * @param {Object} data - The message, with a "type"
 */
export function sendMessage(data) {
  if (!isConnected || !dlaInterface) return;

  try {
    const jsonData = JSON.stringify(data);
    debugQWebChannel(`To DLA: ${data.type}`);

    const receiver = TO_DLA[data.type];
    if (receiver && dlaInterface[receiver]) {
      dlaInterface[receiver](jsonData);
    } else {
      debugError("Unknown message type or handler not available", { type: data.type, receiver });
    }
  } catch (error) {
    debugError("QWebChannel message send error", error);
  }
}

// ---- Registering for DLA's messages ----

/**
 * Register the DLC function that handles one message from DLA (a name in FROM_DLA).
 * It receives the message's unpacked data, e.g. onDLAMessage("diceResult", (rollId, results) => ...).
 */
export function onDLAMessage(name, handler) {
  if (!FROM_DLA[name]) {
    debugError("onDLAMessage: no such message from DLA", { name });
    return;
  }
  handlers[name] = handler;
}

export function onConnectionChange(callback) {
  connectionChangeCallbacks.push(callback);
}

// ---- Connection status ----

export function getConnectionStatus() {
  return isConnected;
}
