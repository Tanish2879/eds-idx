// Register Form "Community" style (/jsw/community), loaded by register-form.js only when the style
// is used. The form is the default one; this lays its section out: the Decorative Image fills the
// section behind the section's own text (default content: eyebrow, heading, text) and the card.

import { createOptimizedPicture } from '../../scripts/aem.js';
import { moveInstrumentation } from '../../scripts/scripts.js';
import { contentChildren } from '../../scripts/utils/section-styles.js';

/**
 * @param {Element} block the register form, with the Community style
 */
export default function decorateCommunity(block) {
  // absolute and clipped behind the section, so section snap would take it for a floating
  // layer and ignore the wheel over it
  const media = block.querySelector('.media');
  if (media) media.dataset.snapPassthrough = '';

  // full-bleed now: the photo at screen sizes (the default form asks for a half-screen 750)
  const img = media?.querySelector('img');
  const { origin, pathname } = new URL(img?.currentSrc || img?.src || '', window.location.href);
  if (img && origin === window.location.origin && !/\.svg$/i.test(pathname)) {
    const pic = createOptimizedPicture(pathname, img.alt, false, [
      { media: '(min-width: 900px)', width: '2000' },
      { width: '1200' },
    ]);
    moveInstrumentation(img, pic.querySelector('img'));
    img.closest('picture')?.replaceWith(pic);
  }

  // the section's text: the line above the heading is the eyebrow, the lines under it the text
  const copy = block.closest('.section')?.querySelector(':scope > .default-content-wrapper');
  if (!copy) return;
  const items = contentChildren(copy);
  const title = items.findIndex((el) => /^H[1-6]$/.test(el.tagName));
  items.forEach((el, i) => {
    if (i === title) el.classList.add('title');
    else if (el.tagName === 'P' && el.textContent.trim()) {
      el.classList.add(title >= 0 && i < title ? 'eyebrow' : 'text');
    }
  });
}
