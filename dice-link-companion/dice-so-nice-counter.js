/**
 * dice-so-nice-counter.js - Dice So Nice's sidebar counter (its 3D dice's draw calls, triangles and
 * textures): rewrites the numbers only while its tab is open.
 */

/** Make Dice So Nice's counter rewrite its numbers only while its tab is open. */
export function setupDiceSoNiceCounter() {
  if (!game.modules.get("dice-so-nice")?.active) return;
  const tab = CONFIG.ui?.["dice-so-nice"];   // Dice So Nice's sidebar tab
  const rewrite = tab?.prototype?._updateStatsFooter;
  if (typeof rewrite !== "function" || rewrite.dlcOnlyWhenOpen) return;   // no counter to change, or already changed
  const onlyWhenOpen = function (...args) {
    // Always rewrite if the tab doesn't say whether it's open
    if (typeof this.active !== "boolean") return rewrite.apply(this, args);
    const open = this.isPopout || (this.active && ui.sidebar?.expanded !== false);
    if (open) return rewrite.apply(this, args);
  };
  onlyWhenOpen.dlcOnlyWhenOpen = true;
  tab.prototype._updateStatsFooter = onlyWhenOpen;
}
