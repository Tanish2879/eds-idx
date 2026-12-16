// Hero "Experience Center Tour" style, loaded by hero.js only when the style is used: up to five
// Hero Slides in one screen. It opens on the first photo, wide and without text; each scroll then
// moves on one step: the camera moves in and the first caption comes up, then each next photo
// crossfades in with its caption (a slide with no text keeps the caption before). The editor and
// reduced motion show the slides one under the other.

import { moveInstrumentation } from '../../scripts/scripts.js';
import { blockPicture, imageSrc, mobileSources } from '../../scripts/utils/block-picture.js';
import { attachToSnap, createGestureStepper, onLeftUpward } from '../../scripts/utils/gesture-stepper.js';

const MAX_SLIDES = 5;
const IMAGE_RE = /\.(avif|gif|jpe?g|png|webp)([?#]|$)/i;
const MOBILE = '(width < 900px)';
// a step's crossfade and caption change (hero-experience-tour.css)
const STEP_MS = 1100;

const propOf = (c) => c.dataset.aueProp || c.querySelector('[data-aue-prop]')?.dataset.aueProp;

// a cell's image, authored as an <img> or as the plain link AEM delivers for an asset it can't
// resolve; a placeholder under a /drafts/ folder then comes from this repository
function imageOf(cell) {
  const img = cell?.querySelector('img');
  if (img) return { src: imageSrc(img.getAttribute('src')), alt: img.alt || '', node: img };
  const link = cell?.querySelector('a[href]');
  const href = link?.getAttribute('href') || '';
  if (!IMAGE_RE.test(href)) return null;
  const { pathname } = new URL(href, window.location.href);
  const drafts = pathname.indexOf('/drafts/');
  const src = drafts > 0 ? `${window.hlx?.codeBasePath || ''}${pathname.slice(drafts)}` : href;
  const text = link.textContent.trim();
  return { src, alt: text === href || text.includes('/') ? '' : text, node: link };
}

// the title's words, each rising inside its own mask (--w staggers them)
function splitTitle(title) {
  const words = title.textContent.trim().split(/\s+/);
  title.replaceChildren();
  words.forEach((text, i) => {
    const mask = document.createElement('span');
    mask.className = 'mask';
    const word = document.createElement('span');
    word.className = 'word';
    word.style.setProperty('--w', i);
    word.textContent = text;
    mask.append(word);
    title.append(...(i ? [' ', mask] : [mask]));
  });
}

// a Hero Slide: its photo (.shot) and, if authored, its caption (.copy: heading, then paragraphs)
function buildSlide(row, index, split) {
  const cells = [...row.children];
  const byProp = (name) => cells.find((c) => propOf(c) === name);
  const image = imageOf(byProp('image') || cells[0]);
  const mobile = imageOf(byProp('mobileImage') || cells[1]);
  const textCell = byProp('text') || cells.slice(1).find((c) => c.querySelector('h1, h2, h3, h4, h5, h6, p')
    && !/^(true|false)?$/.test(c.textContent.trim()));

  const slide = document.createElement('div');
  slide.className = 'slide';
  moveInstrumentation(row, slide);
  const shot = document.createElement('div');
  shot.className = 'shot';
  if (image) {
    const pic = blockPicture(image.src, image.alt, index === 0, [
      { media: '(min-width: 900px)', width: '2000' },
      { width: '1200' },
    ]);
    if (mobile) pic.prepend(...mobileSources(mobile.src, image.alt, index === 0, MOBILE));
    const img = pic.querySelector('img');
    img.className = 'photo';
    moveInstrumentation(image.node, img);
    shot.append(pic);
  }
  slide.append(shot);

  let copy = null;
  if (textCell?.textContent.trim()) {
    // the authored cell itself, so the editor keeps its rich-text instrumentation
    copy = textCell;
    copy.className = 'copy';
    const title = copy.querySelector('h1, h2, h3, h4, h5, h6');
    if (title) {
      title.classList.add('title');
      if (split) splitTitle(title);
    }
    copy.querySelectorAll('p').forEach((p) => {
      if (p.textContent.trim()) p.classList.add('text');
    });
    slide.append(copy);
  }
  return { slide, shot, copy };
}

// Step 0: the first photo, wide, no caption. Step n: photo n - 1, with the last caption authored
// up to it; the first `close` photos are shown moved in (is-close). The photo coming in fades in
// over the one leaving (is-leaving), so the crossfade never dips to black.
function stepTour(block, built, close) {
  const section = block.closest('.section');
  const count = built.length + 1;
  let step = 0;
  let busyUntil = 0;
  let leaveTimer = 0;
  const captionAt = (index) => {
    for (let i = index; i >= 0; i -= 1) if (built[i].copy) return i;
    return -1;
  };
  const show = (to) => {
    const from = Math.max(step - 1, 0);
    step = to;
    const current = Math.max(step - 1, 0);
    const caption = step ? captionAt(current) : -1;
    clearTimeout(leaveTimer);
    built.forEach(({ slide, shot, copy }, i) => {
      shot.classList.toggle('is-active', i === current);
      shot.classList.toggle('is-leaving', i === from && from !== current);
      shot.classList.toggle('is-close', step > 0 && i < close);
      shot.classList.toggle('is-near', Math.abs(i - current) <= 1);
      copy?.classList.toggle('is-active', i === caption);
      slide.setAttribute('aria-hidden', i === current ? 'false' : 'true');
    });
    leaveTimer = setTimeout(() => built[from].shot.classList.remove('is-leaving'), STEP_MS);
    block.classList.toggle('is-captioned', caption >= 0);
    return STEP_MS;
  };
  show(0);
  // decode the photos once loaded, while the page is idle, so a step never waits on it
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
  block.querySelectorAll('.photo').forEach((img) => {
    const decode = () => idle(() => img.decode().catch(() => {}));
    if (img.complete) decode();
    else img.addEventListener('load', decode, { once: true });
  });
  const stepper = createGestureStepper({
    count,
    current: () => step,
    play: (to) => { busyUntil = performance.now() + show(to); },
    busy: () => performance.now() < busyUntil,
  });
  // the steps play forward only: scrolling up moves the page straight to the section above, and
  // the tour starts over once it has gone
  const controller = { ...stepper, canScrollUp: () => false };
  onLeftUpward(section, () => show(0));
  block.classList.add('is-paged');
  attachToSnap(section, controller, () => {
    // no snap engine after all: the slides one under the other, scrolling natively
    block.classList.remove('is-paged', 'is-captioned');
    block.classList.add('is-static');
    built.forEach(({ slide }) => slide.removeAttribute('aria-hidden'));
    section.classList.add('no-snap');
  });
}

/**
 * @param {Element} block the hero, with the Experience Center Tour style
 */
export default function decorateExperienceTour(block) {
  // only the Hero Slides are used (several cells, or the editor's item model)
  const slideRows = [...block.children]
    .filter((row) => row.children.length > 1 || row.dataset.aueModel === 'hero-slide')
    .slice(0, MAX_SLIDES);
  // Universal Editor: no adding slides past MAX_SLIDES
  if (block.dataset.aueFilter) block.dataset.aueFilter = slideRows.length >= MAX_SLIDES ? 'hero-full' : 'hero';

  const section = block.closest('.section');
  const editing = document.querySelector('[data-aue-resource]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const paged = section && !editing && !reduce && slideRows.length > 0;

  const built = slideRows.map((row, i) => buildSlide(row, i, paged));
  const slides = document.createElement('div');
  slides.className = 'slides';
  // absolute and clipped, so section snap would take it for a floating layer and ignore the wheel
  slides.dataset.snapPassthrough = '';
  slides.append(...built.map(({ slide }) => slide));
  // a shade at the foot for the captions
  const shade = document.createElement('div');
  shade.className = 'shade';
  block.replaceChildren(slides, shade);

  // Close-up Photos: the first photo by default
  const closeClass = [...block.classList].find((c) => /^closeup(\d+|none)$/.test(c));
  const close = closeClass ? Number(closeClass.slice(7)) || 0 : 1;

  // tall in the editor and under reduced motion (everything stacked); paged below otherwise
  section?.classList.add('no-snap');
  if (paged) stepTour(block, built, close);
  else block.classList.add('is-static');
}
