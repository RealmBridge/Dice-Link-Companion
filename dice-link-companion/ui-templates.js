/**
 * ui-templates.js - the HTML of the DLC panel: the GM panel (settings: permissions, group
 * override, the GM's own mode; pending requests; player modes) and the player panel
 * (player modes, request manual dice / switch to digital). Builds HTML only; the buttons
 * are handled in dice-panel.js. Its words come from DLC's language files, and the role names
 * from Foundry's own; players' names come from Foundry's user list and go in as plain text
 * (foundry.utils.escapeHTML).
 */

import {
  REALM_BRIDGE_URL,
  LOGO_URL,
  ROLE_NAME_KEYS,
  GLOBAL_OVERRIDE_MODES,
  PLAYER_MODES
} from "./constants.js";

import {
  getGlobalOverride,
  getPlayerMode,
  getPendingRequests,
  getCollapsedSections,
  getPlayerModes,
  overrideAllowsManualRequest,
  overrideAllowsSwitchToDigital
} from "./settings.js";

import { getManualRollsPermissions } from "./settings-helpers.js";

// ---- Pieces both panels use ----

/** The Realm Bridge logo header at the top of the panel. */
function headerHTML() {
  return `
      <div class="dlc-header">
        <a href="${REALM_BRIDGE_URL}" target="_blank" class="dlc-logo-link" title="${game.i18n.localize("DICE_LINK.Panel.LogoTooltip")}">
          <img src="${LOGO_URL}" alt="${game.i18n.localize("DICE_LINK.Panel.LogoAlt")}" class="dlc-logo" onerror="this.style.display='none'">
        </a>
      </div>`;
}

/**
 * A panel section that folds: its heading (the +/- button, icon and title) and its content.
 * Its folded state is saved under the section's key (collapsedSections); extraClass is the
 * Settings and Pending Requests sections' own styling.
 */
function sectionHTML(section, collapsed, icon, title, contentHTML, extraClass = "") {
  return `
        <div class="dlc-section ${extraClass} ${collapsed ? 'collapsed' : ''}">
          <div class="dlc-section-header" data-section="${section}">
            <span class="dlc-collapse-btn">${collapsed ? '+' : '−'}</span>
            <h3><i class="fas ${icon}"></i> ${title}</h3>
          </div>
          <div class="dlc-section-content">
            ${contentHTML}
          </div>
        </div>`;
}

/** A player's mode dot and name (and "(You)" on the player's own card). */
function playerInfoHTML(player, isYou = false) {
  return `
                  <div class="dlc-player-info">
                    <span class="dlc-mode-dot ${player.isPending ? 'pending' : player.mode}"></span>
                    <span class="dlc-player-name">${foundry.utils.escapeHTML(player.name)}</span>${isYou ? `
                    <span class="dlc-self-indicator">${game.i18n.localize("DICE_LINK.Panel.You")}</span>` : ''}
                  </div>`;
}

/** The colour key under "Player Modes"; the GM's also explains the revoke corner. */
function modeLegendHTML(withRevoke) {
  return `
            <div class="dlc-mode-legend">
              <span class="dlc-legend-item"><span class="dlc-mode-dot digital"></span>${game.i18n.localize("DICE_LINK.Digital")}</span>
              <span class="dlc-legend-item"><span class="dlc-mode-dot manual"></span>${game.i18n.localize("DICE_LINK.Manual")}</span>
              <span class="dlc-legend-item"><span class="dlc-mode-dot pending"></span>${game.i18n.localize("DICE_LINK.Panel.Pending")}</span>${withRevoke ? `
              <span class="dlc-legend-item"><span class="dlc-revoke-dot"></span>${game.i18n.localize("DICE_LINK.Panel.Revoke")}</span>` : ''}
            </div>`;
}

// ---- The GM panel ----

/**
 * A switch with its label: one row in the Settings section.
 * @param {string} attributes - the switch's own, e.g. its class
 * @param {string} [rowClass] - the row's extra class
 */
function switchRowHTML(attributes, on, label, rowClass = "") {
  return `
            <div class="dlc-toggle-row ${rowClass}">
              <label class="dlc-switch">
                <input type="checkbox" ${attributes} ${on ? 'checked' : ''}>
                <span class="dlc-slider"></span>
              </label>
              <span class="dlc-toggle-label">${label}</span>
            </div>`;
}

/**
 * The GM panel: settings (permissions, override, the GM's own mode), pending requests and
 * player modes.
 */
function generateGMPanelContent() {
  const globalOverride = getGlobalOverride();
  const pendingRequests = getPendingRequests();
  const gmMode = getPlayerMode();
  const rolePermissions = getManualRollsPermissions();
  const collapsedSections = getCollapsedSections();

  // Everyone in the world, the GM included
  const players = getPlayerModes(globalOverride, pendingRequests).map(player => ({
    ...player,
    canRevoke: globalOverride === GLOBAL_OVERRIDE_MODES.INDIVIDUAL && getPlayerMode(player.id) === PLAYER_MODES.MANUAL
  }));

  return `
    <div class="dlc-panel">
      ${headerHTML()}

      ${sectionHTML("topRow", collapsedSections.topRow, "fa-cog", game.i18n.localize("DICE_LINK.Panel.Settings"), `
          <div class="dlc-top-row">
            <div class="dlc-mini-section">
              <h4>${game.i18n.localize("DICE_LINK.Panel.Permissions")}</h4>
              <div class="dlc-role-toggles">
                ${[1, 2, 3].map(role => switchRowHTML(`class="dlc-role-toggle" data-role="${role}"`, rolePermissions[role], game.i18n.localize(ROLE_NAME_KEYS[role]))).join('')}
                ${switchRowHTML("disabled", true, `${game.i18n.localize(ROLE_NAME_KEYS[4])} <em>${game.i18n.localize("DICE_LINK.Panel.Always")}</em>`, "dlc-disabled")}
              </div>
            </div>

            <div class="dlc-mini-section dlc-mini-compact">
              <h4>${game.i18n.localize("DICE_LINK.Panel.Override")}</h4>
              <div class="dlc-role-toggles">
                ${switchRowHTML('class="dlc-override-manual"', globalOverride === GLOBAL_OVERRIDE_MODES.FORCE_ALL_MANUAL, game.i18n.localize("DICE_LINK.Manual"))}
                ${switchRowHTML('class="dlc-override-digital"', globalOverride === GLOBAL_OVERRIDE_MODES.FORCE_ALL_DIGITAL, game.i18n.localize("DICE_LINK.Digital"))}
              </div>
            </div>

            <div class="dlc-mini-section dlc-mini-compact">
              <h4>${game.i18n.localize("DICE_LINK.Panel.YourMode")}</h4>
              <div class="dlc-role-toggles">
                ${switchRowHTML('class="dlc-gm-mode-toggle"', gmMode === PLAYER_MODES.MANUAL, game.i18n.localize(gmMode === PLAYER_MODES.MANUAL ? "DICE_LINK.Manual" : "DICE_LINK.Digital"))}
                <button type="button" class="dlc-refresh-icon-btn dlc-refresh-btn" title="${game.i18n.localize("DICE_LINK.Panel.Refresh")}">
                  <i class="fas fa-sync-alt"></i>
                </button>
              </div>
            </div>
        </div>`, "dlc-top-section")}

      <div class="dlc-bottom-sections">
        ${pendingRequests.length > 0 ? `
          ${sectionHTML("pending", collapsedSections.pending, "fa-clock", game.i18n.format("DICE_LINK.Panel.PendingRequests", { count: pendingRequests.length }), `
              <div class="dlc-pending-list">
                ${pendingRequests.map(req => `
                  <div class="dlc-pending-item">
                    <span class="dlc-pending-name">${foundry.utils.escapeHTML(game.users.get(req.playerId)?.name ?? req.playerName)}</span>
                    <div class="dlc-player-actions">
                      <button type="button" class="dlc-btn dlc-btn-sm dlc-btn-success dlc-panel-approve" data-player-id="${foundry.utils.escapeHTML(req.playerId)}">
                        <i class="fas fa-check"></i> ${game.i18n.localize("DICE_LINK.Approve")}
                      </button>
                      <button type="button" class="dlc-btn dlc-btn-sm dlc-btn-danger dlc-panel-deny" data-player-id="${foundry.utils.escapeHTML(req.playerId)}">
                        <i class="fas fa-times"></i> ${game.i18n.localize("DICE_LINK.Deny")}
                      </button>
                    </div>
                  </div>
                `).join('')}
              </div>`, "dlc-pending-section")}
        ` : ''}

        ${sectionHTML("playerModes", collapsedSections.playerModes, "fa-users", game.i18n.localize("DICE_LINK.Panel.PlayerModes"), `
            ${modeLegendHTML(true)}
            <div class="dlc-players-grid">
              ${players.map(player => `
                <div class="dlc-player-card${player.canRevoke ? ' dlc-player-card-revokable' : ''}">
                  ${playerInfoHTML(player)}
                  ${player.canRevoke ? `
                    <button type="button" class="dlc-revoke-corner dlc-panel-revoke" data-player-id="${player.id}" title="${game.i18n.localize("DICE_LINK.Panel.RevokeTooltip")}">
                      <i class="fas fa-times"></i>
                    </button>
                  ` : ''}
                </div>
              `).join('')}
            </div>`)}

      </div>
    </div>
  `;
}

// ---- The player panel ----

/**
 * The player panel: player modes, with the Request Manual and To Digital buttons.
 */
function generatePlayerPanelContent() {
  const globalOverride = getGlobalOverride();
  const pendingRequests = getPendingRequests();
  const myMode = getPlayerMode();
  const myPending = pendingRequests.some(req => req.playerId === game.user.id);
  const collapsedSections = getCollapsedSections();

  const players = getPlayerModes(globalOverride, pendingRequests);

  const canRequest = !myPending && myMode === PLAYER_MODES.DIGITAL && overrideAllowsManualRequest(globalOverride);
  const canSwitchToDigital = myMode === PLAYER_MODES.MANUAL && overrideAllowsSwitchToDigital(globalOverride);

  const otherPlayers = players.filter(p => !p.isSelf);
  const selfPlayer = players.find(p => p.isSelf);

  return `
    <div class="dlc-panel dlc-player-panel">
      ${headerHTML()}

      <div class="dlc-bottom-sections">
        ${sectionHTML("playerModes", collapsedSections.playerModes, "fa-users", game.i18n.localize("DICE_LINK.Panel.PlayerModes"), `
            ${modeLegendHTML(false)}
            <div class="dlc-players-grid">
              ${canRequest ? `
                <button type="button" class="dlc-player-card dlc-player-action-card dlc-btn-success dlc-player-request">
                  <i class="fas fa-dice"></i> ${game.i18n.localize("DICE_LINK.Panel.RequestManual")}
                </button>
              ` : ''}
              ${myPending ? `
                <div class="dlc-player-card dlc-player-pending-card">
                  <i class="fas fa-clock"></i> ${game.i18n.localize("DICE_LINK.Panel.AwaitingGM")}
                </div>
              ` : ''}
              ${canSwitchToDigital ? `
                <button type="button" class="dlc-player-card dlc-player-action-card dlc-btn-secondary dlc-player-digital">
                  <i class="fas fa-desktop"></i> ${game.i18n.localize("DICE_LINK.Panel.ToDigital")}
                </button>
              ` : ''}
              ${selfPlayer ? `
                <div class="dlc-player-card dlc-player-card-self">
                  ${playerInfoHTML(selfPlayer, true)}
                </div>
              ` : ''}
              ${otherPlayers.map(player => `
                <div class="dlc-player-card">
                  ${playerInfoHTML(player)}
                </div>
              `).join('')}
            </div>
            ${globalOverride !== GLOBAL_OVERRIDE_MODES.INDIVIDUAL ? `
              <p class="dlc-override-lock">
                <i class="fas fa-lock"></i> ${game.i18n.localize(globalOverride === GLOBAL_OVERRIDE_MODES.FORCE_ALL_MANUAL ? "DICE_LINK.Notify.GMSetManual" : "DICE_LINK.Notify.GMSetDigital")}
              </p>
            ` : ''}`)}

      </div>
    </div>
  `;
}

/** The panel's HTML: the GM panel, or the player panel. */
export function generatePanelContent(isGM) {
  return isGM ? generateGMPanelContent() : generatePlayerPanelContent();
}
