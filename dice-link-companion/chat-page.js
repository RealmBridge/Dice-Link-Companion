/**
 * chat-page.js - the page Foundry's chat sits in, for DLA's copy of the chat: Foundry's own styles and
 * fonts, and the parts of the page round the chat list.
 */

import { sendMessage } from "./qwebchannel-client.js";
import { debugChatLog } from "./debug.js";

// ---- Style sheets ----

const ADDRESS_IN_CSS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]*))\s*\)/g;
const IMPORT_IN_CSS = /@import\s+(?:url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)|"[^"]*"|'[^']*')[^;]*;/g;
const FONT_FACE = /@font-face\s*\{[^}]+\}/gi;
const FONT_FILE = /url\("([^"]+\.(?:woff2?|ttf|otf)(?:[?#][^"]*)?)"\)/i;

/** A style sheet with its addresses in full. */
function withFullAddresses(css, base) {
  return css.replace(ADDRESS_IN_CSS, (match, double, single, bare) => {
    const address = double ?? single ?? bare;
    if (!address || /^(?:#|data:|blob:)/i.test(address)) return match;
    try {
      return `url("${new URL(address, base).href}")`;
    } catch (e) {
      return match;
    }
  });
}

/** A sheet's own rules under what it was pulled in with: its layers, and when it applies. */
function underImports(css, imports) {
  return imports.reduceRight((inner, { layerName, supportsText, media }) => {
    if (layerName !== null) inner = `@layer ${layerName} {\n${inner}\n}`;
    if (supportsText) inner = `@supports (${supportsText}) {\n${inner}\n}`;
    if (media?.mediaText && media.mediaText !== "all") inner = `@media ${media.mediaText} {\n${inner}\n}`;
    return inner;
  }, css);
}

/** A sheet that can't be read here, as an @import of its address. */
function byAddress(sheet, imports) {
  const layers = imports.filter(i => i.layerName !== null).map(i => i.layerName);
  const media = imports.map(i => i.media?.mediaText).filter(Boolean).join(" and ");
  return `@import url("${sheet.href}")${layers.length ? ` layer(${layers.join(".")})` : ""} ${media};`;
}

/** A sheet's text as it was written; the rules themselves for one a script made. */
async function writtenText(sheet) {
  let text = sheet.ownerNode && !sheet.href ? sheet.ownerNode.textContent : "";
  if (sheet.href) {
    const response = await fetch(sheet.href).catch(() => null);
    if (response?.ok) text = await response.text();
  }
  return text.trim() ? text : Array.from(sheet.cssRules, rule => rule.cssText).join("\n");
}

/** One sheet, after the ones it pulls in, added to `styles` in the order the browser applies them. */
async function addSheet(sheet, imports, styles) {
  let rules;
  try {
    rules = Array.from(sheet.cssRules);
  } catch (e) {
    styles.push(byAddress(sheet, imports));
    return;
  }
  for (const rule of rules) {
    if (rule instanceof CSSImportRule && rule.styleSheet) await addSheet(rule.styleSheet, [...imports, rule], styles);
  }
  const css = (await writtenText(sheet)).replace(IMPORT_IN_CSS, "").trim();
  if (css) styles.push(underImports(withFullAddresses(css, sheet.href || document.baseURI), imports));
}

// ---- Fonts ----

const FONT_DETAILS = {
  weight: "font-weight", style: "font-style", stretch: "font-stretch", unicodeRange: "unicode-range",
  featureSettings: "font-feature-settings", display: "font-display"
};

/** The fonts Foundry loads by script (its own, the game system's, the GM's), as style rules. */
function foundryFonts() {
  const families = { ...CONFIG.fontDefinitions, ...game.settings.get("core", "fonts") };
  return Object.entries(families).flatMap(([family, { fonts }]) => (fonts ?? []).map(font => {
    const details = Object.entries(FONT_DETAILS).filter(([key]) => font[key]).map(([key, name]) => `${name}: ${font[key]};`);
    const files = (font.urls ?? []).map(url => `url("${url}")`).join(", ");
    return files && `@font-face { font-family: "${family}"; src: ${files}; ${details.join(" ")} }`;
  })).filter(Boolean).join("\n");
}

async function inBase64(response) {
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

/** The font files the styles use: address -> file, in base64. */
async function fontFiles(styles) {
  const addresses = new Set(styles.flatMap(css => (css.match(FONT_FACE) ?? []).map(face => FONT_FILE.exec(face)?.[1])));
  addresses.delete(undefined);
  const fonts = {};
  for (const address of addresses) {
    const response = await fetch(address).catch(() => null);
    if (response?.ok) fonts[address] = await inBase64(response);
    else debugChatLog(`chat page: font not found: ${address}`);
  }
  return fonts;
}

// ---- The parts round the chat list ----

const DEFAULT_WIDTH = 300;
let _partsSent = null;   // as DLA last got them, or null before it has had the page

/** Foundry's chat list, once Foundry has drawn it. */
function chatList() {
  return ui.chat.element?.querySelector(".chat-log");
}

/** From <html> down to the chat list: each part's tag and attributes, its light or dark theme among them. */
function partsRoundChat() {
  const parts = [];
  for (let el = chatList(); el; el = el.parentElement) {
    parts.unshift({ tag: el.localName, attributes: Object.fromEntries(Array.from(el.attributes, a => [a.name, a.value])) });
  }
  return parts;
}

/** The chat list's width, or the sidebar's if the list is hidden. */
function chatWidth() {
  return chatList().clientWidth
    || parseFloat(getComputedStyle(document.body).getPropertyValue("--sidebar-width")) || DEFAULT_WIDTH;
}

/** Send DLA the parts round the chat list, if they've changed. */
const sendPartsIfChanged = foundry.utils.debounce(() => {
  if (_partsSent === null) return;
  const parts = partsRoundChat();
  if (JSON.stringify(parts) === _partsSent) return;
  _partsSent = JSON.stringify(parts);
  sendMessage({ type: "chatParts", parts });
}, 500);

/** Watch the parts round the chat list for the rest of the game. */
export function watchChatPage() {
  const watch = new MutationObserver(sendPartsIfChanged);
  const start = () => {
    watch.disconnect();
    for (let el = chatList(); el; el = el.parentElement) {
      watch.observe(el, { attributes: true, attributeFilter: ["class", "style"] });
    }
    sendPartsIfChanged();
  };
  Hooks.on("renderChatLog", start);
  if (chatList()) start();
}

// ---- Sending it ----

/** Send DLA everything its chat page is built from. */
export async function sendChatPage() {
  if (!chatList()) await new Promise(drawn => Hooks.once("renderChatLog", drawn));
  const styles = [];
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    if (!sheet.disabled) await addSheet(sheet, [{ layerName: null, media: sheet.media }], styles);
  }
  styles.push(withFullAddresses(foundryFonts(), document.baseURI));
  const fonts = await fontFiles(styles);
  const parts = partsRoundChat();
  _partsSent = JSON.stringify(parts);
  debugChatLog(`chat page: ${styles.length} style sheets, ${Object.keys(fonts).length} fonts, list ${chatWidth()} px wide`);
  sendMessage({
    type: "chatSetup", styles, fonts, parts, address: document.baseURI, listWidth: chatWidth(),
    windowWidth: window.innerWidth, windowHeight: window.innerHeight
  });
}
