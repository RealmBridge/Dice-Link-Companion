/**
 * dice-panel.js - the DLC panel (opened from the D20 button in Foundry's scene controls):
 * the panel window itself, opening it, refreshing it, and every button and switch on it,
 * for the GM panel and the player panel, including what the other screens do when the GM
 * changes the group override. The panel's HTML comes from ui-templates.js.
 * Also sends DLA the player list for its own Player Modes list, whenever a mode or a request changes.
 */

import { ROLE_NAME_KEYS, GLOBAL_OVERRIDE_MODES, PLAYER_MODES } from "./constants.js";
import { debug } from "./debug.js";
import {
  getCurrentPanelDialog,
  setCurrentPanelDialog
} from "./state-management.js";
import {
  setGlobalOverride,
  setPlayerMode,
  getGlobalOverride,
  getPendingRequests,
  getPlayerModes,
  getCollapsedSections,
  setCollapsedSections
} from "./settings.js";
import { setManualRollsPermission } from "./settings-helpers.js";
import { applyMode, applyModeForOverride } from "./mode-application.js";
import {
  approveManualRequest,
  denyManualRequest,
  revokeManualDice,
  playerRequestManual,
  playerSwitchToDigital
} from "./approval.js";
import { emitToPlayers, onPlayerMessage } from "./socket.js";
import { sendMessage } from "./qwebchannel-client.js";
import { generatePanelContent } from "./ui-templates.js";

// What the GM sees when they change the group override
const OVERRIDE_NOTICES = {
  [GLOBAL_OVERRIDE_MODES.FORCE_ALL_MANUAL]: "DICE_LINK.Notify.AllManual",
  [GLOBAL_OVERRIDE_MODES.FORCE_ALL_DIGITAL]: "DICE_LINK.Notify.AllDigital",
  [GLOBAL_OVERRIDE_MODES.INDIVIDUAL]: "DICE_LINK.Notify.ChooseOwn"
};

// What each player sees when the GM changes it
const PLAYER_OVERRIDE_NOTICES = {
  [GLOBAL_OVERRIDE_MODES.FORCE_ALL_MANUAL]: "DICE_LINK.Notify.GMSetManual",
  [GLOBAL_OVERRIDE_MODES.FORCE_ALL_DIGITAL]: "DICE_LINK.Notify.GMSetDigital",
  [GLOBAL_OVERRIDE_MODES.INDIVIDUAL]: "DICE_LINK.Notify.ChooseOwn"
};

// ---- The panel window ----

const { ApplicationV2 } = foundry.applications.api;

class DiceLinkCompanionApp extends ApplicationV2 {
  constructor(isGM, options = {}) {
    super(options);
    this._isGM = isGM;
  }

  static DEFAULT_OPTIONS = {
    id: "dice-link-companion-panel",
    classes: ["dlc-dialog"],
    position: {
      width: 480,
      height: "auto"
    },
    window: {
      title: "DICE_LINK.Title",   // Foundry looks this key up in the language file
      resizable: true,
      minimizable: true,
      positioned: true
    }
  };

  get isGM() {
    return this._isGM;
  }

  async _prepareContext(options) {
    return {};
  }

  async _renderHTML(context, options) {
    const wrapper = document.createElement("div");
    wrapper.classList.add("window-content");
    wrapper.innerHTML = generatePanelContent(this._isGM);
    return wrapper;
  }

  _replaceHTML(result, content, options) {
    content.replaceChildren(result);
  }

  _onRender(context, options) {
    attachPanelListeners($(this.element), this._isGM);

    // Fit the window to its content once it's on the page
    requestAnimationFrame(() => {
      if (this.element?.offsetParent) {   // only while it's showing
        this.setPosition({ height: "auto", width: "auto" });
      }
    });
  }

  async close(options = {}) {
    setCurrentPanelDialog(null);
    return super.close(options);
  }
}

// ---- Opening and redrawing the panel ----

/**
 * Send DLA the player list for its Player Modes list: every player's mode and whether
 * their request is waiting (the same list the panel shows), with their character's name
 * and portrait.
 */
export function sendPlayerModesToDLA() {
  const globalOverride = getGlobalOverride();
  const pending = getPendingRequests();
  const players = getPlayerModes(globalOverride, pending).map(player => {
    const actor = game.users.get(player.id)?.character;
    let portraitUrl = null;
    if (actor?.img) {
      const img = actor.img;
      portraitUrl = (img.startsWith('http://') || img.startsWith('https://'))
        ? img
        : window.location.origin + foundry.utils.getRoute(img);
    }
    return { ...player, characterName: actor?.name || null, portraitUrl };
  });
  debug("Sending player modes to DLA", {
    playerCount: players.length,
    globalOverride,
    pendingCount: pending.length
  });

  sendMessage({
    type: "playerModesUpdate",
    players,
    worldId: game.world.id,
    worldTitle: game.world.title
  });
}

/**
 * Listen for a GM changing the group override on their screen: switch this screen's dice to
 * match, and tell the player. Called from main.mjs setup.
 */
export function setupPanelMessages() {
  onPlayerMessage("globalOverride", ({ mode }) => {
    if (!PLAYER_OVERRIDE_NOTICES[mode]) return;
    applyModeForOverride(mode);
    ui.notifications.info(game.i18n.localize(PLAYER_OVERRIDE_NOTICES[mode]));
  }, { from: "gm" });
}

/**
 * Players' modes or requests were saved (settings.js calls this on every screen): send DLA
 * the player list and redraw the panel.
 */
export function modesChanged() {
  sendPlayerModesToDLA();
  refreshPanel();
}

/**
 * Redraw the open panel's content, in the window it's already in.
 */
function refreshPanel() {
  const panelDialog = getCurrentPanelDialog();
  if (panelDialog && panelDialog.rendered) {
    const $element = $(panelDialog.element);
    const contentElement = $element.find(".window-content");

    contentElement.html(generatePanelContent(panelDialog.isGM));
    attachPanelListeners($element, panelDialog.isGM);

    // Fit the window to the new content
    const fixedWidth = panelDialog.position?.width || 480;
    panelDialog.setPosition({ height: "auto", width: fixedWidth });
  }
}

/**
 * Open the DLC panel, or bring it to the front if it's already open.
 */
export function openPanel() {
  const panelDialog = getCurrentPanelDialog();
  if (panelDialog && panelDialog.rendered) {
    panelDialog.bringToFront();
    return;
  }

  // A panel that isn't showing is closed, and a new one opened
  if (panelDialog) {
    try {
      panelDialog.close();
    } catch (e) {
      // it may be closed already
    }
  }

  const isGM = game.user.isGM;
  const newPanelDialog = new DiceLinkCompanionApp(isGM);
  setCurrentPanelDialog(newPanelDialog);
  newPanelDialog.render(true);
}

// ---- The panel's buttons and switches ----

/**
 * Fold or unfold a section when its heading is clicked (both panels), and remember it.
 */
function attachSectionToggles(html) {
  html.find(".dlc-section-header").click( function() {
    const section = $(this).data("section");
    const currentCollapsed = getCollapsedSections();
    if (section && currentCollapsed.hasOwnProperty(section)) {
      currentCollapsed[section] = !currentCollapsed[section];
      setCollapsedSections(currentCollapsed);
      refreshPanel();
    }
  });
}

/**
 * Hook up the panel's buttons and switches: the GM panel's or the player panel's.
 */
function attachPanelListeners(html, isGM) {
  if (isGM) attachGMPanelListeners(html);
  else attachPlayerPanelListeners(html);
}

/**
 * The GM panel's buttons and switches.
 */
function attachGMPanelListeners(html) {
  attachSectionToggles(html);

  // Permissions: Foundry's manual rolls permission for a role
  html.find(".dlc-role-toggle").change(async function() {
    const role = parseInt($(this).data("role"));
    const enabled = $(this).is(":checked");
    const success = await setManualRollsPermission(role, enabled);
    if (success) {
      ui.notifications.info(game.i18n.format(enabled ? "DICE_LINK.Notify.RoleEnabled" : "DICE_LINK.Notify.RoleDisabled",
        { role: game.i18n.localize(ROLE_NAME_KEYS[role]) }));
    }
    refreshPanel();
  });

  html.find(".dlc-refresh-btn").click( function() {
    refreshPanel();
    ui.notifications.info(game.i18n.localize("DICE_LINK.Notify.PanelRefreshed"));
  });

  // Group override switches: ticking Manual or Digital forces every player into it; unticking
  // returns them to their own setting. The GM's own dice follow Your Mode, not this.
  html.find(".dlc-override-manual, .dlc-override-digital").change(async function() {
    const forced = $(this).hasClass("dlc-override-manual")
      ? GLOBAL_OVERRIDE_MODES.FORCE_ALL_MANUAL : GLOBAL_OVERRIDE_MODES.FORCE_ALL_DIGITAL;
    const mode = $(this).is(":checked") ? forced : GLOBAL_OVERRIDE_MODES.INDIVIDUAL;
    await setGlobalOverride(mode);
    emitToPlayers({ action: "globalOverride", mode });
    ui.notifications.info(game.i18n.localize(OVERRIDE_NOTICES[mode]));
  });

  // The GM's own dice: manual or digital
  html.find(".dlc-gm-mode-toggle").change(async function() {
    const isManual = $(this).is(":checked");
    const newMode = isManual ? PLAYER_MODES.MANUAL : PLAYER_MODES.DIGITAL;

    await setPlayerMode(game.user.id, newMode);
    applyMode(newMode);
    ui.notifications.info(game.i18n.localize(isManual ? "DICE_LINK.Notify.YourDiceManual" : "DICE_LINK.Notify.YourDiceDigital"));
  });

  // Approve, Deny and Revoke (approval.js)
  html.find(".dlc-panel-approve").click(function() {
    approveManualRequest($(this).data("player-id"));
  });

  html.find(".dlc-panel-deny").click(function() {
    denyManualRequest($(this).data("player-id"));
  });

  html.find(".dlc-panel-revoke").click(function() {
    revokeManualDice($(this).data("player-id"));
  });
}

/**
 * The player panel's buttons.
 */
function attachPlayerPanelListeners(html) {
  attachSectionToggles(html);

  // Request Manual and To Digital (approval.js). The GM's screen saves the change, and the
  // panel redraws when that save arrives (settings.js).
  html.find(".dlc-player-request").click(function() {
    playerRequestManual();
  });

  html.find(".dlc-player-digital").click(function() {
    playerSwitchToDigital();
  });
}
