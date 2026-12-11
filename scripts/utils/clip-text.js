// Character limits for the Community page's fields (/jsw/community): a text past its limit is
// cut there and ends in "...", on the published page and in Universal Editor's canvas alike.
// Editing in place never sees the cut: a field's element gets its whole authored text back when
// it takes focus, and the cut one back when it is left unchanged (an edit re-renders the block
// from the saved content, editor-support.js, which cuts it again). The Properties Panel always
// shows the saved, whole value.

const ELLIPSIS = '...';
// the editable elements cut, each with its whole and its cut HTML
const guarded = new WeakMap();

/** The text cut to `max` characters (trailing space trimmed) plus "...", else as it is */
export const clipString = (text, max) => (text.length > max
  ? `${text.slice(0, max).trimEnd()}${ELLIPSIS}` : text);

/**
 * Cuts the text of an element, or of a run of elements read as one field, to `max` characters
 * in all, keeping its markup (bold, links, line breaks, paragraphs): the text past the limit is
 * removed, elements it leaves empty too, and the last text kept ends in "...". Runs of white
 * space count as one character.
 * @param {Element|Element[]} target the element(s): a heading, a paragraph, a cell
 * @param {number} max the field's limit
 * @returns {boolean} true if the text was cut
 */
function cut(target, max) {
  const els = (Array.isArray(target) ? target : [target]).filter(Boolean);
  let left = max;
  let kept = null;
  let cutAt = null;
  const rest = [];
  els.forEach((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent.replace(/\s+/g, ' ');
      if (cutAt) rest.push(node);
      else if (!text.trim()) {
        // the white space between elements: not counted
      } else if (text.length <= left) {
        left -= text.length;
        kept = node;
      } else if (left > 0 || !kept) {
        node.textContent = clipString(text, left);
        cutAt = node;
      } else {
        // the limit fell at the end of the text before: the "..." goes there
        kept.textContent = `${kept.textContent.trimEnd()}${ELLIPSIS}`;
        cutAt = kept;
        rest.push(node);
      }
    }
  });
  if (!cutAt) return false;
  rest.forEach((node) => node.remove());
  // the line breaks and elements after the cut left without text (whole elements of the run too)
  els.flatMap((el) => [el, ...el.querySelectorAll('*')]).reverse().forEach((el) => {
    // eslint-disable-next-line no-bitwise
    const after = cutAt.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING;
    const media = el.matches('img, picture') || el.querySelector('img');
    if (after && !media && !el.textContent.trim()) el.remove();
  });
  return true;
}

// the guarded element an event happened in
const guardedOf = (node) => {
  for (let el = node; el instanceof Element; el = el.parentElement) {
    if (guarded.has(el)) return el;
  }
  return null;
};

let listening = false;
function listen() {
  if (listening) return;
  listening = true;
  // capture: before the editor's own handlers, so editing starts on the whole text (an edit
  // saved re-renders the block, so a guarded element only ever holds its decorated, cut text)
  document.addEventListener('focusin', ({ target }) => {
    const el = guardedOf(target);
    const state = el && guarded.get(el);
    if (!state || el.innerHTML === state.whole) return;
    state.cut = el.innerHTML;
    el.innerHTML = state.whole;
  }, true);
  // left unchanged: back to the cut text (never while it still has focus)
  document.addEventListener('focusout', ({ target, relatedTarget }) => {
    const el = guardedOf(target);
    const state = el && guarded.get(el);
    if (!state || el.contains(relatedTarget)) return;
    if (el.innerHTML === state.whole) el.innerHTML = state.cut;
  }, true);
}

/**
 * Records an editable element whose text was cut: `whole` is its HTML before the cut (the
 * element's current HTML is the cut one). For a field rebuilt after the cut (the Manifesto's
 * lines), call it on the element that ends up with the field's instrumentation.
 * @param {Element} el the element with the field's data-aue-prop
 * @param {string} whole its HTML before the cut
 */
export function guardEditable(el, whole) {
  if (!el || el.innerHTML === whole) return;
  guarded.set(el, { whole, cut: el.innerHTML });
  listen();
}

/**
 * Cuts a field's text (see cut); in Universal Editor, a text the author edits in place (inside
 * an element with data-aue-prop) is guarded, so it is edited whole.
 * @param {Element|Element[]} target the element(s) of one field
 * @param {number} max the field's limit
 * @returns {boolean} true if the text was cut
 */
export default function clipText(target, max) {
  const first = (Array.isArray(target) ? target : [target]).find(Boolean);
  const editable = first?.closest('[data-aue-prop]');
  if (!editable) return cut(target, max);
  // a field cut in several parts (a heading and its eyebrow): the HTML before the first cut
  const whole = guarded.get(editable)?.whole ?? editable.innerHTML;
  const done = cut(target, max);
  if (done) guardEditable(editable, whole);
  return done;
}
