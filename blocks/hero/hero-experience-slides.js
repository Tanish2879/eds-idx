// Hero "Experience Center Slides" style, loaded by hero.js only when the style is used: up to
// three Hero Slides (a full-screen photo, a heading and a paragraph at its foot, the slides'
// thumbnails at the bottom right), then the Scroll Manifesto. With the section snap engine one
// scroll brings in the next slide, rising over the one before (as Community Slides), then the
// Manifesto pops up on white and lights up (as the Community hero); the editor and reduced motion
// show everything one under the other.

import { moveInstrumentation } from '../../scripts/scripts.js';
import { blockPicture, imageSrc, mobileSources } from '../../scripts/utils/block-picture.js';
import { attachToSnap, createGestureStepper, onLeftUpward } from '../../scripts/utils/gesture-stepper.js';

const MAX_SLIDES = 3;
// the Hero's own rows in model order (_hero.json): the Manifesto is the sixth
const MANIFESTO_ROW = 5;
const IMAGE_RE = /\.(avif|gif|jpe?g|png|webp)([?#]|$)/i;
const MOBILE = '(width < 900px)';
// a slide change and a statement step (hero-experience-slides.css); the lighting's pace
const SLIDE_MS = 1100;
const STEP_MS = 650;
const LINE_STAGGER_MS = 100;
const CHAR_MS = 10;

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

// a Hero Slide's cells in model order: image, mobile image, thumbnails, video controls, text, …
function readSlide(row) {
  const cells = [...row.children];
  const byProp = (name) => cells.find((c) => propOf(c) === name);
  const textCell = byProp('text') || cells.slice(1).find((c) => c.querySelector('h1, h2, h3, h4, h5, h6, p')
    && !/^(true|false)?$/.test(c.textContent.trim()));
  return {
    image: imageOf(byProp('image') || cells[0]),
    mobile: imageOf(byProp('mobileImage') || cells[1]),
    textCell,
  };
}

function buildSlide(row) {
  const { image, mobile, textCell } = readSlide(row);
  const slide = document.createElement('div');
  slide.className = 'slide';
  moveInstrumentation(row, slide);
  const media = document.createElement('div');
  media.className = 'media';
  if (image) {
    const pic = blockPicture(image.src, image.alt, false, [
      { media: '(min-width: 900px)', width: '2000' },
      { width: '1200' },
    ]);
    if (mobile) pic.prepend(...mobileSources(mobile.src, image.alt, false, MOBILE));
    const img = pic.querySelector('img');
    img.className = 'photo';
    moveInstrumentation(image.node, img);
    media.append(pic);
  }
  slide.append(media);
  if (textCell) {
    // the authored cell itself, so the editor keeps its rich-text instrumentation
    textCell.className = 'copy';
    textCell.querySelector('h1, h2, h3, h4, h5, h6')?.classList.add('title');
    textCell.querySelectorAll('p').forEach((p) => {
      if (p.textContent.trim()) p.classList.add('text');
    });
    slide.append(textCell);
  }
  return { slide, image };
}

// the slides' thumbnails, the one showing outlined; each a button to its slide
function buildThumbs(built) {
  const thumbs = document.createElement('ul');
  thumbs.className = 'thumbs';
  built.forEach(({ image, slide }, i) => {
    const li = document.createElement('li');
    li.className = 'thumb';
    const button = document.createElement('button');
    button.type = 'button';
    const title = slide.querySelector('.title')?.textContent.trim();
    button.setAttribute('aria-label', title || `Slide ${i + 1}`);
    if (image) button.append(blockPicture(image.src, '', false, [{ width: '200' }]));
    li.append(button);
    thumbs.append(li);
  });
  return thumbs;
}

// the statement: each authored line (paragraph or line break) a .line, its words rising inside
// their masks and its letters lit left to right (--c); a hidden plain copy for screen readers
function buildStatement(cell) {
  const statement = document.createElement('div');
  statement.className = 'statement';
  // absolute and clipped, so section snap would take it for a floating overlay and ignore the wheel
  statement.dataset.snapPassthrough = '';
  const text = document.createElement('div');
  text.className = 'statement-text';
  moveInstrumentation(cell, text);
  const lines = [];
  const paragraphs = cell.querySelectorAll('p').length ? [...cell.querySelectorAll('p')] : [cell];
  paragraphs.forEach((source) => {
    if (!source.textContent.trim()) return;
    const p = document.createElement('p');
    const shown = document.createElement('span');
    shown.setAttribute('aria-hidden', 'true');
    const plain = document.createElement('span');
    plain.className = 'visually-hidden';
    plain.textContent = [...source.childNodes]
      .map((n) => (n.nodeName === 'BR' ? ' ' : n.textContent)).join('').trim();
    let line = null;
    let col = 0;
    const newLine = () => {
      if (line?.textContent.trim()) lines.push(line);
      if (line) shown.append(line, document.createElement('br'));
      line = document.createElement('span');
      line.className = 'line';
      col = 0;
    };
    newLine();
    source.childNodes.forEach((node) => {
      if (node.nodeName === 'BR') {
        newLine();
        return;
      }
      node.textContent.split(/(\s+)/).forEach((part) => {
        if (!part.trim()) {
          if (part && col) {
            line.append(' ');
            col += 1;
          }
          return;
        }
        const word = document.createElement('span');
        word.className = 'word';
        [...part].forEach((letter) => {
          const char = document.createElement('span');
          char.className = 'char';
          char.style.setProperty('--c', col);
          char.textContent = letter;
          word.append(char);
          col += 1;
        });
        const mask = document.createElement('span');
        mask.className = 'mask';
        mask.append(word);
        line.append(mask);
      });
    });
    if (line.textContent.trim()) lines.push(line);
    shown.append(line);
    p.append(shown, plain);
    text.append(p);
  });
  statement.append(text);
  lines.forEach((line, i) => line.style.setProperty('--l', i));
  return { statement, lines };
}

// One step per scroll gesture: each slide in turn (the next rising over the one showing, which
// drifts up under it), then the statement popping up (grey), then lighting up; a thumbnail goes
// straight to its slide. Only the slides either side of the one showing are drawn (is-near,
// hero-experience-slides.css).
function stepSlides(block, slides, thumbs, lines) {
  const section = block.closest('.section');
  const last = slides.length - 1;
  const count = slides.length + (lines ? 2 : 0);
  let step = 0;
  let busyUntil = 0;
  let resetTimer = 0;
  const longest = lines ? Math.max(...lines.map((line) => line.textContent.length)) : 0;
  const lightMs = lines ? (lines.length - 1) * LINE_STAGGER_MS + longest * CHAR_MS + 200 : 0;
  const setLit = (on) => lines?.forEach((line) => line.classList.toggle('is-lit', on));
  const show = (to) => {
    const from = step;
    step = to;
    const current = Math.min(step, last);
    slides.forEach((slide, i) => {
      slide.classList.toggle('is-active', i === current);
      slide.classList.toggle('is-past', i < current);
      slide.classList.toggle('is-near', Math.abs(i - current) <= 1);
      slide.setAttribute('aria-hidden', i === current && step <= last ? 'false' : 'true');
    });
    [...thumbs.children].forEach((thumb, i) => {
      thumb.classList.toggle('is-active', i === current);
      thumb.firstElementChild?.setAttribute('aria-current', i === current && step <= last ? 'true' : 'false');
    });
    block.classList.toggle('is-statement', step > last);
    clearTimeout(resetTimer);
    // the text stays lit as the statement fades on the way back, and is reset once it's hidden
    if (step <= last && from > last) resetTimer = setTimeout(() => setLit(false), STEP_MS);
    else setLit(step === last + 2);
    if (step === last + 2) return lightMs;
    return step > last || from > last ? STEP_MS : SLIDE_MS;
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
    play: (to) => {
      // back from the statement (grey or lit): straight to the last slide
      const target = step > last && to < step ? last : to;
      busyUntil = performance.now() + show(target);
    },
    busy: () => performance.now() < busyUntil,
  });
  // a thumbnail: straight to its slide
  thumbs.addEventListener('click', (e) => {
    const i = [...thumbs.children].indexOf(e.target.closest('.thumb'));
    if (i < 0 || (i === step && step <= last) || performance.now() < busyUntil) return;
    busyUntil = performance.now() + show(i);
  });
  // the slides play forward only: back up, the statement first returns to the last slide, then
  // the page moves straight to the section above, and the slides start over once it has gone
  const controller = { ...stepper, canScrollUp: () => step > last };
  onLeftUpward(section, () => show(0));
  block.classList.add('is-paged');
  attachToSnap(section, controller, () => {
    // no snap engine after all: everything one under the other, scrolling natively
    block.classList.remove('is-paged', 'is-statement');
    block.classList.add('is-static');
    slides.forEach((slide) => slide.removeAttribute('aria-hidden'));
    setLit(true);
    section.classList.add('no-snap');
  });
}

/**
 * @param {Element} block the hero, with the Experience Center Slides style
 */
export default function decorateExperienceSlides(block) {
  const rows = [...block.children];
  // the Hero Slides (several cells, or the editor's item model); of the hero's own rows only
  // the Manifesto is used
  const slideRows = rows
    .filter((row) => row.children.length > 1 || row.dataset.aueModel === 'hero-slide')
    .slice(0, MAX_SLIDES);
  const ownCells = rows.filter((row) => !slideRows.includes(row) && row.dataset.aueModel !== 'hero-slide')
    .map((row) => row.firstElementChild || row);
  const named = ownCells.some(propOf);
  const manifesto = named ? ownCells.find((c) => propOf(c) === 'manifesto') : ownCells[MANIFESTO_ROW];
  // Universal Editor: no adding slides past MAX_SLIDES
  if (block.dataset.aueFilter) block.dataset.aueFilter = slideRows.length >= MAX_SLIDES ? 'hero-full' : 'hero';

  const built = slideRows.map(buildSlide);
  const slides = built.map(({ slide }) => slide);
  const track = document.createElement('div');
  track.className = 'slides';
  // absolute and clipped, so section snap would take it for a floating layer and ignore the wheel
  track.dataset.snapPassthrough = '';
  track.append(...slides);
  const thumbs = buildThumbs(built);
  const { statement, lines } = manifesto?.textContent.trim() ? buildStatement(manifesto) : {};
  block.replaceChildren(track, thumbs, ...(statement ? [statement] : []));

  const section = block.closest('.section');
  // tall in the editor and under reduced motion (everything stacked); paged below otherwise
  section?.classList.add('no-snap');
  const editing = document.querySelector('[data-aue-resource]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (section && !editing && !reduce && (slides.length > 1 || statement)) {
    stepSlides(block, slides, thumbs, lines);
  } else {
    block.classList.add('is-static');
    lines?.forEach((line) => line.classList.add('is-lit'));
  }
}
