/**
 * card-copy.js - one chat card as Foundry shows it, written out for DLA, with its clickable parts
 * numbered and whatever its parts draw out of sight (in a closed shadow root) put in.
 */

const CARD = ".chat-message[data-message-id]";
const CLICKABLE = "button, select, input, details > summary, [data-action], .collapsible > label, .dice-result";

// ---- What parts draw out of sight ----

// Keep each closed shadow root as its part makes it
const _closedRoots = new WeakMap();
const attachShadow = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (options) {
  const root = attachShadow.call(this, options);
  if (options?.mode === "closed") _closedRoots.set(this, root);
  return root;
};

function hiddenRoot(part) {
  return part.shadowRoot || _closedRoots.get(part);
}

/** Everything a card's parts draw out of sight, as roots that can be watched for changes. */
export function hiddenRoots(card) {
  return Array.from(card.querySelectorAll("*"), hiddenRoot).filter(Boolean)
    .flatMap(root => [root, ...hiddenRoots(root)]);
}

/** The card a part of the page belongs to, also for something drawn out of sight; or null. */
export function cardRound(node) {
  for (let at = node; at; at = at.getRootNode().host) {
    const card = (at.nodeType === Node.ELEMENT_NODE ? at : at.parentElement)?.closest(CARD);
    if (card) return card;
  }
  return null;
}

/** Every card in, or that is, something just added to the page. */
export function cardsIn(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  return node.matches(CARD) ? [node] : Array.from(node.querySelectorAll(CARD));
}

// ---- The copy ----

/** A copy in `page`, with each part's hidden drawing put in as a template. */
function copyInto(page, node) {
  const copy = page.importNode(node, true);
  if (node.nodeType !== Node.ELEMENT_NODE) return copy;
  const copies = [copy, ...copy.querySelectorAll("*")];
  [node, ...node.querySelectorAll("*")].forEach((part, i) => {
    const root = hiddenRoot(part);
    if (!root) return;
    const drawing = page.createElement("template");
    drawing.setAttribute("shadowrootmode", "open");
    for (const sheet of root.adoptedStyleSheets) {
      const style = page.createElement("style");
      style.textContent = Array.from(sheet.cssRules, rule => rule.cssText).join("\n");
      drawing.content.append(style);
    }
    drawing.content.append(...Array.from(root.childNodes, child => copyInto(page, child)));
    copies[i].prepend(drawing);
  });
  return copy;
}

/**
 * Number a card's clickable parts and write the card out.
 * @returns {{html: string, clickable: Map<number, Element>}} the copy, and number -> real part
 */
export function copyCard(card) {
  card.querySelectorAll("[data-dla-id]").forEach(el => el.removeAttribute("data-dla-id"));
  const clickable = new Map();
  card.querySelectorAll(CLICKABLE).forEach((el, i) => {
    el.setAttribute("data-dla-id", String(i + 1));
    clickable.set(i + 1, el);
  });
  return { html: copyInto(document.implementation.createHTMLDocument(""), card).outerHTML, clickable };
}
