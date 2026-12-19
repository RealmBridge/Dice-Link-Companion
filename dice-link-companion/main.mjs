/**
 * main.mjs - the starting point of Dice Link Companion (DLC), by Realm Bridge: registers the
 * settings, adds the D20 button that opens the DLC panel, starts every other DLC script, and
 * connects to the Dice Link App (DLA). When the connection comes or goes it updates this user's
 * dice, the chat copy and the player list.
 */

import { ASYNC_OPERATION_DELAY_MS } from "./constants.js";
import { registerCoreSettings, registerPlayerModeSettings, registerPlayerModeSetting } from "./settings.js";
import { setupApprovalButtons } from "./approval.js";
import { setupSocketListeners } from "./socket.js";
import { setupDiceMethod, applyStartingMode, applyModeForConnection } from "./mode-application.js";
import { setupDiceEntryWindow } from "./dice-entry-window.js";
import { setupChatLog, startDLAChat } from "./chat-log.js";
import { debug, debugError, installErrorDiagnostics } from "./debug.js";
import { openPanel, setupPanelMessages, sendPlayerModesToDLA, modesChanged } from "./dice-panel.js";
import { setupDiceFulfillment } from "./dice-fulfillment.js";
import { connect as connectToDLA, onConnectionChange as onDLAConnectionChange } from "./qwebchannel-client.js";
import { setupDiceClips } from "./video-feed.js";
import { setupBreaks } from "./break-manager.js";
import { setupDiceSoNiceCounter } from "./dice-so-nice-counter.js";
import { setupFoundryPerformance } from "./foundry-performance.js";

// ---- The D20 button in Foundry's scene controls ----

Hooks.on("getSceneControlButtons", (controls) => {
  if (!controls.tokens?.tools) return;

  controls.tokens.tools.diceLinkCompanion = {
    name: "diceLinkCompanion",
    title: "DICE_LINK.Title",   // its key in the language file
    icon: "fa-solid fa-dice-d20",
    button: true,
    visible: true,
    order: 100,
    onChange: () => {
      openPanel();
    }
  };
});

// ---- Start-up ----

/**
 * Foundry is starting: log errors in full from here on, and register DLC's settings.
 */
Hooks.once("init", async () => {
  installErrorDiagnostics();
  registerCoreSettings();
});

/**
 * The game is ready: start every DLC script and connect to DLA.
 */
Hooks.once("ready", async () => {
  try {
    // Each player's mode setting
    registerPlayerModeSettings();
    // The same for a player added later, shown at once in the panel and DLA's player list
    Hooks.on("createUser", (user) => {
      registerPlayerModeSetting(user.id);
      modesChanged();
    });

    // A short pause before the scripts start
    await new Promise(resolve => setTimeout(resolve, ASYNC_OPERATION_DELAY_MS));

    // Start each script
    setupSocketListeners();
    setupApprovalButtons();
    setupPanelMessages();
    setupDiceEntryWindow();
    setupChatLog();
    setupDiceMethod();
    setupDiceFulfillment();
    setupDiceClips();
    setupBreaks();
    setupDiceSoNiceCounter();
    setupFoundryPerformance();

    // Connect to DLA, if Foundry is running inside it
    connectToDLA();

    // The link to DLA came or went: this user's dice follow it, and DLA gets the chat and players
    onDLAConnectionChange((connected) => {
      debug("Dice Link App connection status:", connected ? "connected" : "disconnected");
      applyModeForConnection(connected);
      if (connected) {
        ui.notifications?.info(game.i18n.localize("DICE_LINK.Notify.Connected"));
        startDLAChat();
        setTimeout(sendPlayerModesToDLA, 100);
      }
    });

    applyStartingMode();
  } catch (error) {
    debugError("Error while starting DLC:", error, error.stack);
  }
});
