/**
 * dice-so-nice-counter.js - keeps Dice So Nice's sidebar counter from holding up the Foundry page.
 * Dice So Nice's sidebar tab shows its 3D dice's draw calls, triangles and textures, and rewrites those three numbers
 * every second, whether or not anyone can see the tab. Each rewrite makes the browser work out the look of the whole
 * Foundry page again (about 7,000 parts): about 0.2 s of every second in Dice Link's browser and 0.1 s in Chrome - the
 * page's short hold-ups, measured with the browser's own recorder on 30 Nov 2026. Here the numbers are only rewritten
 * while the tab is open (the sidebar's open tab with the sidebar expanded, or the tab popped out); open it and they
 * come back within a second. Nothing else of Dice So Nice changes.
 */

/** Started from main.mjs once the game is ready (Dice So Nice has set up its tab by then). */
export function setupDiceSoNiceCounter() {
  if (!game.modules.get("dice-so-nice")?.active) return;
  const tab = CONFIG.ui?.["dice-so-nice"];   // Dice So Nice's sidebar tab (none when its tab is switched off)
  const rewrite = tab?.prototype?._updateStatsFooter;
  if (typeof rewrite !== "function" || rewrite.dlcOnlyWhenOpen) return;   // another Dice So Nice version, or done
  const onlyWhenOpen = function (...args) {
    // Foundry's sidebar tab says whether it's the open one (13 and 14); if it can't say, rewrite as before
    if (typeof this.active !== "boolean") return rewrite.apply(this, args);
    const open = this.isPopout || (this.active && ui.sidebar?.expanded !== false);
    if (open) return rewrite.apply(this, args);
  };
  onlyWhenOpen.dlcOnlyWhenOpen = true;
  tab.prototype._updateStatsFooter = onlyWhenOpen;
}
