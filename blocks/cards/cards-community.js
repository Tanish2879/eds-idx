// Cards "Community" style (/jsw/community), loaded by cards.js only when the style is used: each
// card a row, its text (label, heading, body with a bold lead) beside its photo. With the section
// snap engine the section holds the screen and plays a card per scroll (stepCards); the editor
// and reduced motion keep the rows.

import { createOptimizedPicture } from '../../scripts/aem.js';
import { moveInstrumentation } from '../../scripts/scripts.js';
import { attachToSnap, createGestureStepper } from '../../scripts/utils/gesture-stepper.js';

const IMAGE_RE = /\.(avif|gif|jpe?g|png|webp)([?#]|$)/i;
// a card change (cards-community.css: the photos' transform, the text's cross-fade)
const STEP_MS = 800;
// the photo shows at most 504px wide (cards-community.css): 1200 keeps it sharp at 2x
const SIZES = [{ media: '(min-width: 900px)', width: '1200' }, { width: '750' }];

// this site's own raster images are optimised; another origin's (e.g. the code host seen from
// the Universal Editor) keeps its full URL, which createOptimizedPicture would cut to a path
const isLocal = (src) => {
  const url = new URL(src, window.location.href);
  return url.origin === window.location.origin && !/\.svg$/i.test(url.pathname);
};

function picture(src, alt) {
  let pic;
  if (isLocal(src)) {
    pic = createOptimizedPicture(src, alt, false, SIZES);
  } else {
    pic = document.createElement('picture');
    const img = document.createElement('img');
    img.src = src;
    img.alt = alt;
    img.loading = 'lazy';
    pic.append(img);
  }
  pic.querySelector('img').classList.add('card-img');
  return pic;
}

// The card's photo cell. AEM delivers an asset it can't resolve as a plain link: a placeholder
// under a /drafts/ folder then comes from this repository (as cards.js does for Pillars).
function photoCell(li) {
  const cell = li.querySelector(':scope > .card-image');
  const img = cell?.querySelector('img');
  if (img) {
    const pic = picture(img.getAttribute('src'), img.alt);
    moveInstrumentation(img, pic.querySelector('img'));
    img.closest('picture')?.replaceWith(pic);
    return;
  }
  const first = li.firstElementChild;
  const link = first?.querySelector('a[href]');
  if (!link || first.querySelector('h1, h2, h3, h4, h5, h6')
    || !IMAGE_RE.test(link.getAttribute('href'))) return;
  const { pathname } = new URL(link.href, window.location.href);
  const drafts = pathname.indexOf('/drafts/');
  const src = drafts > 0 ? `${window.hlx?.codeBasePath || ''}${pathname.slice(drafts)}` : link.href;
  const label = link.textContent.trim();
  const pic = picture(src, label && !label.includes('/') ? label : '');
  moveInstrumentation(link, pic.querySelector('img'));
  first.className = 'card-image';
  first.replaceChildren(pic);
}

// the text: the line above the heading is the label, the rest under it the copy
function textCell(li) {
  const body = li.querySelector(':scope > .card-body');
  const heading = body?.querySelector('h1, h2, h3, h4, h5, h6');
  if (!heading) return;
  heading.classList.add('card-title');
  let afterHeading = false;
  // the heading's siblings: in the Universal Editor the text sits in a rich-text wrapper
  [...heading.parentElement.children].forEach((el) => {
    if (el === heading) {
      afterHeading = true;
      return;
    }
    if (el.textContent.trim()) el.classList.add(afterHeading ? 'card-copy' : 'card-label');
  });
}

// One card per scroll gesture: the photos move as a strip (the next one waiting smaller below,
// growing as it rises; the last shrinking as it leaves), the text cross-fades in place.
function stepCards(block, cards) {
  const section = block.closest('.section');
  let step = 0;
  let busyUntil = 0;
  // --d: the card's place from the one showing; --o: its side (-1 above, 1 below)
  const show = (to) => {
    step = to;
    cards.forEach((card, i) => {
      card.style.setProperty('--d', i - step);
      card.style.setProperty('--o', Math.sign(i - step));
      card.classList.toggle('is-active', i === step);
      card.classList.toggle('is-past', i < step);
      // only the photos either side of the one showing are drawn (cards-community.css)
      card.classList.toggle('is-near', Math.abs(i - step) <= 1);
    });
  };
  show(0);
  // decode the photos once loaded, while the page is idle, so a hand-over or a step never waits
  // on it in its first frames
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
  block.querySelectorAll('.card-img').forEach((img) => {
    const decode = () => idle(() => img.decode().catch(() => {}));
    if (img.complete) decode();
    else img.addEventListener('load', decode, { once: true });
  });
  const stepper = createGestureStepper({
    count: cards.length,
    current: () => step,
    play: (to) => {
      show(to);
      busyUntil = performance.now() + STEP_MS;
    },
    busy: () => performance.now() < busyUntil,
  });

  // A mouse wheel steps the cards only over a photo: anywhere else in the section, the snap
  // engine (finding no step) moves the page on to the next section, or back to the one above.
  // Touch and keys have no pointer to aim with, so they always step. This listener runs before
  // the engine's (capture), so each gesture is judged where it happens.
  let overPhoto = true;
  window.addEventListener('wheel', (e) => {
    overPhoto = !!e.target.closest?.('.card-image');
  }, { capture: true, passive: true });
  ['touchstart', 'keydown'].forEach((type) => {
    window.addEventListener(type, () => { overPhoto = true; }, { capture: true, passive: true });
  });
  const controller = {
    ...stepper,
    canScrollDown: () => overPhoto && stepper.canScrollDown(),
    canScrollUp: () => overPhoto && stepper.canScrollUp(),
  };

  // The hand-over from the hero: while the page moves, the photos rise a little faster than it
  // and the text darkens from grey (is-in); leaving back up to a section above reverses it.
  // A page opened (or restored) at this section is already in: until the first snap, whether
  // the section fills most of the screen once it shows
  const opened = new IntersectionObserver(([entry]) => {
    if (entry.intersectionRatio >= 0.5) block.classList.add('is-in');
  }, { threshold: 0.5 });
  opened.observe(section);
  // a section above this one (the footer is not in main)
  const siblings = [...section.parentElement.children];
  const above = (el) => siblings.includes(el) && siblings.indexOf(el) < siblings.indexOf(section);
  document.addEventListener('snap:start', ({ detail: { to } }) => {
    opened.disconnect();
    if (to === section) block.classList.add('is-in');
    else if (above(to)) block.classList.remove('is-in');
  });

  block.classList.add('is-stepped');
  attachToSnap(section, controller, () => {
    // no snap engine after all: the rows, scrolling natively
    block.classList.remove('is-stepped');
    section.classList.add('no-snap');
  });
}

/**
 * @param {Element} block the cards block, with the Community style
 * @param {HTMLUListElement} ul its card list (cards.js)
 */
export default function decorateCommunity(block, ul) {
  // a tall list of rows: its section scrolls natively instead of snapping a screen at a time
  block.closest('.section')?.classList.add('no-snap');
  const cards = [...ul.querySelectorAll(':scope > .card')];
  cards.forEach((li) => {
    photoCell(li);
    textCell(li);
  });
  const editing = document.querySelector('[data-aue-resource]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (cards.length > 1 && !editing && !reduce) stepCards(block, cards);
}
