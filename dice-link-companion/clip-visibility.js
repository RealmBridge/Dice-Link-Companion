/**
 * clip-visibility.js - who may see a player's dice clip.
 * video-feed.js uses these rules when it sends this player's clip and shows the others'.
 *
 * The chat visibility (Foundry 14's "messageMode", 13's "rollMode", which DLA's Public /
 * Whisper / Self only buttons set too) decides who sees the clip:
 *
 *   Who rolls | Visibility          | Who sees the clip
 *   ----------+---------------------+------------------------------------------
 *   anyone    | public              | everyone
 *   player    | gm (Whisper)        | that player and the GM
 *   player    | blind               | that player and the GM (the roller always sees
 *             |                     | their own clip, so the same as Whisper)
 *   player    | self (Self only)    | only that player
 *   GM        | gm / blind / self   | only the GM
 *
 * The roller always sees their own clip. A clip message without a visibility (from an older
 * DLC) is shown to everyone. Nothing here calls Foundry.
 */

const NORMALISE = {
  public: "public", publicroll: "public", ic: "public",
  gm: "gm", gmroll: "gm",
  blind: "blind", blindroll: "blind",
  self: "self", selfroll: "self",
};

/** Map any Foundry roll/message mode name (v13 "gmroll", v14 "gm", ...) to one of
 *  public / gm / blind / self, or null if unknown. */
export function normaliseVisibility(mode) {
  return NORMALISE[String(mode ?? "").trim().toLowerCase()] || null;
}

/** Whether the roller's screen sends the clip to the other players at all. */
export function clipGoesToOthers(visibility, rollerIsGM) {
  if (!visibility || visibility === "public") return true;
  if (visibility === "self") return false;
  if (rollerIsGM) return false;          // a GM's private roll: no clip for anyone else
  return true;                           // a player's gm/blind roll: sent, only GMs show it
}

/** Whether this player's screen shows a clip it received from another player. */
export function clipShownToMe(visibility, rollerIsGM, iAmGM) {
  if (!visibility || visibility === "public") return true;
  if (visibility === "self" || rollerIsGM) return false;
  return !!iAmGM;                        // a player's gm/blind roll: GMs only
}
