// Hero "Community Slides" style, loaded by hero.js only when the style is used: up to three Hero
// Slides, each a full-screen photo with a counter (1/3), a heading and a short paragraph. With
// the section snap engine one scroll brings in the next slide, rising over the one before; the
// editor and reduced motion show the slides one under the other.

import { createOptimizedPicture } from '../../scripts/aem.js';
import { moveInstrumentation } from '../../scripts/scripts.js';
import { attachToSnap, createGestureStepper } from '../../scripts/utils/gesture-stepper.js';

const MAX_SLIDES = 3;
const IMAGE_RE = /\.(avif|gif|jpe?g|png|webp)([?#]|$)/i;
// a slide change (hero-community-slides.css)
const STEP_MS = 1100;
const MOBILE = '(width < 900px)';

const propOf = (c) => c.dataset.aueProp || c.querySelector('[data-aue-prop]')?.dataset.aueProp;

// a cell's image, authored as an <img> or as the plain link AEM delivers for an asset it can't
// resolve; a placeholder under a /drafts/ folder then comes from this repository (as cards.js)
function imageOf(cell) {
  const img = cell?.querySelector('img');
  if (img) return { src: img.getAttribute('src'), alt: img.alt || '', node: img };
  const link = cell?.querySelector('a[href]');
  const href = link?.getAttribute('href') || '';
  if (!IMAGE_RE.test(href)) return null;
  const { pathname } = new URL(href, window.location.href);
  const drafts = pathname.indexOf('/drafts/');
  const src = drafts > 0 ? `${window.hlx?.codeBasePath || ''}${pathname.slice(drafts)}` : href;
  const text = link.textContent.trim();
  return { src, alt: text === href || text.includes('/') ? '' : text, node: link };
}

// this site's own raster images are optimised; another origin's (e.g. the code host seen from
// the Universal Editor) keeps its full URL, which createOptimizedPicture would cut to a path
const isLocal = (src) => {
  const url = new URL(src, window.location.href);
  return url.origin === window.location.origin && !/\.svg$/i.test(url.pathname);
};

function picture(src, alt, breakpoints) {
  if (isLocal(src)) return createOptimizedPicture(src, alt, false, breakpoints);
  const pic = document.createElement('picture');
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt;
  img.loading = 'lazy';
  pic.append(img);
  return pic;
}

// the slide's photo: the desktop file, with the mobile field's (else the same) file for phones
function buildPhoto(image, mobile) {
  const pic = picture(image.src, image.alt, [
    { media: '(min-width: 900px)', width: '2000' },
    { width: '1200' },
  ]);
  if (mobile) {
    const sources = isLocal(mobile.src)
      ? [...createOptimizedPicture(mobile.src, image.alt, false, [{ width: '1200' }])
        .querySelectorAll('source')]
      : [Object.assign(document.createElement('source'), { srcset: mobile.src })];
    sources.forEach((source) => source.setAttribute('media', MOBILE));
    pic.prepend(...sources);
  }
  const img = pic.querySelector('img');
  img.className = 'photo';
  moveInstrumentation(image.node, img);
  return pic;
}

// A Hero Slide's cells in model order (_hero.json): image, mobile image, thumbnail, mobile
// thumbnail, video controls, text, tile positions. The text is found by its Universal Editor
// prop, else as the cell with a heading or paragraph that isn't a switch or a position.
function readSlide(row) {
  const cells = [...row.children];
  const byProp = (name) => cells.find((c) => propOf(c) === name);
  const imageCell = byProp('image') || cells[0];
  const mobileCell = byProp('mobileImage') || cells[1];
  const textCell = byProp('text') || cells.slice(1).find((c) => c.querySelector('h1, h2, h3, h4, h5, h6, p')
    && !/^(true|false)?$/.test(c.textContent.trim()));
  return { image: imageOf(imageCell), mobile: imageOf(mobileCell), textCell };
}

function buildSlide(row, i, count) {
  const { image, mobile, textCell } = readSlide(row);
  const slide = document.createElement('div');
  slide.className = 'slide';
  moveInstrumentation(row, slide);
  const media = document.createElement('div');
  media.className = 'media';
  if (image) media.append(buildPhoto(image, mobile));

  const content = document.createElement('div');
  content.className = 'caption';
  const counter = document.createElement('p');
  counter.className = 'counter';
  counter.setAttribute('aria-hidden', 'true');
  counter.textContent = `${i + 1}/${count}`;
  content.append(counter);
  if (textCell) {
    // the authored cell itself, so the editor keeps its rich-text instrumentation
    textCell.className = 'copy';
    const heading = textCell.querySelector('h1, h2, h3, h4, h5, h6');
    heading?.classList.add('title');
    textCell.querySelectorAll('p').forEach((p) => {
      if (p.textContent.trim()) p.classList.add('text');
    });
    content.append(textCell);
  }
  slide.append(media, content);
  return slide;
}

// One slide per scroll gesture: the next rises from below over the one showing, which drifts up
// under it; back up, the same in reverse. Only the slides either side of the one showing are
// drawn (is-near, hero-community-slides.css).
function stepSlides(block, slides) {
  const section = block.closest('.section');
  let step = 0;
  let busyUntil = 0;
  const show = (to) => {
    step = to;
    slides.forEach((slide, i) => {
      slide.classList.toggle('is-active', i === step);
      slide.classList.toggle('is-past', i < step);
      slide.classList.toggle('is-near', Math.abs(i - step) <= 1);
      slide.setAttribute('aria-hidden', i === step ? 'false' : 'true');
    });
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
    count: slides.length,
    current: () => step,
    play: (to) => {
      show(to);
      busyUntil = performance.now() + STEP_MS;
    },
    busy: () => performance.now() < busyUntil,
  });
  block.classList.add('is-paged');
  attachToSnap(section, stepper, () => {
    // no snap engine after all: the slides one under the other, scrolling natively
    block.classList.remove('is-paged');
    slides.forEach((slide) => slide.removeAttribute('aria-hidden'));
    section.classList.add('no-snap');
  });
}

/**
 * @param {Element} block the hero, with the Community Slides style
 */
export default function decorateCommunitySlides(block) {
  // the Hero Slides (several cells, or the editor's item model); the hero's own fields are unused
  const rows = [...block.children]
    .filter((row) => row.children.length > 1 || row.dataset.aueModel === 'hero-slide')
    .slice(0, MAX_SLIDES);
  // Universal Editor: no adding slides past MAX_SLIDES
  if (block.dataset.aueFilter) block.dataset.aueFilter = rows.length >= MAX_SLIDES ? 'hero-full' : 'hero';
  const slides = rows.map((row, i) => buildSlide(row, i, rows.length));
  const track = document.createElement('div');
  track.className = 'slides';
  // absolute and clipped, so section snap would take it for a floating layer and ignore the wheel
  track.dataset.snapPassthrough = '';
  track.append(...slides);
  block.replaceChildren(track);

  const section = block.closest('.section');
  // tall in the editor and under reduced motion (the slides stacked); stepped below otherwise
  section?.classList.add('no-snap');
  const editing = document.querySelector('[data-aue-resource]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (slides.length > 1 && section && !editing && !reduce) stepSlides(block, slides);
}
