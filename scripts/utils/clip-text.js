// Character limits for the Community page's fields (/jsw/community): a text past its limit is
// cut there and ends in "...". Only the rendered copy is cut: callers skip it in Universal
// Editor, so authors always see and edit their whole text.

const ELLIPSIS = '...';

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
export default function clipText(target, max) {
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
