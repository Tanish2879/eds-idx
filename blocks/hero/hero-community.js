// Hero "Community" style, loaded by hero.js only when the style is used; it renders the whole
// block: the photo growing from a card, the eyebrow and heading, the event card, then (one scroll
// each) the Scroll Manifesto over the blurred photo and the manifesto turning white.

import { moveInstrumentation } from '../../scripts/scripts.js';
import { blockPicture as picture, imageSrc, mobileSources } from '../../scripts/utils/block-picture.js';
import { attachToSnap, createGestureStepper } from '../../scripts/utils/gesture-stepper.js';
import clipText, { clipString, guardEditable } from '../../scripts/utils/clip-text.js';

// the Hero's rows in model order (_hero.json); alt texts merge into their images
const FIELDS = [
  'image', 'mobileImage', 'thumbnail', 'mobileThumbnail', 'text', 'manifesto', 'backgroundImage',
  'logo', 'videoControls', 'eventLabel', 'eventDetails', 'eventImage', 'eventLink',
];

const MOBILE = '(width < 900px)';
const IMAGE_RE = /\.(avif|gif|jpe?g|png|webp)([?#]|$)/i;
// the opening never waits longer than this for the photo
const MAX_WAIT = 2500;
// the opening has played out (hero-community.css: copy and card in by ~1.95s)
const SETTLE_MS = 2100;
// a step's transition (hero-community.css): the statement over the hero; lighting the text
// takes a line every LINE_STAGGER_MS, its letters CHAR_MS apart (as --l and --c there)
const STEP_MS = 650;
const LINE_STAGGER_MS = 100;
const CHAR_MS = 10;
// the fields' character limits (as their _hero.json descriptions; Event Label and Event Details
// are also the editor's maxLength): longer text is shown cut there with "...", in Universal
// Editor's canvas too (scripts/utils/clip-text.js)
const LIMITS = {
  eyebrow: 30, title: 40, manifesto: 130, eventLabel: 24, eventDetails: 140,
};

// a cell's image, authored as an <img> or as the plain link AEM delivers for an asset it can't
// resolve; a placeholder under a /drafts/ folder then comes from this repository (as cards.js)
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
  return { src, alt: text === href ? '' : text, node: link };
}

// the photo: the desktop file, with the mobile field's (else the same) file for phones
function buildPhoto(image, mobile, eager) {
  const pic = picture(image.src, image.alt, eager, [
    { media: '(min-width: 900px)', width: '2000' },
    { width: '1200' },
  ]);
  if (mobile) pic.prepend(...mobileSources(mobile.src, image.alt, eager, MOBILE));
  const img = pic.querySelector('img');
  img.className = 'photo';
  if (eager) img.setAttribute('fetchpriority', 'high');
  moveInstrumentation(image.node, img);
  return pic;
}

function buildEvent(label, text, image, link) {
  const card = document.createElement(link ? 'a' : 'div');
  card.className = 'event';
  if (link) card.href = link;
  const copy = document.createElement('div');
  copy.className = 'event-copy';
  const title = document.createElement('p');
  title.className = 'event-label';
  title.textContent = label;
  copy.append(title);
  if (text) {
    const details = document.createElement('p');
    details.className = 'event-text';
    details.textContent = text;
    copy.append(details);
  }
  card.append(copy);
  if (image) {
    const pic = picture(image.src, image.alt, false, [{ width: '400' }]);
    pic.classList.add('event-media');
    moveInstrumentation(image.node, pic.querySelector('img'));
    card.append(pic);
  }
  return card;
}

// plays the opening once the photo is in (or MAX_WAIT has passed), when the block is in view
function playOpening(block, img) {
  block.classList.add('is-pending');
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    // two frames, so the small-card state is painted before the transition starts
    requestAnimationFrame(() => requestAnimationFrame(() => block.classList.remove('is-pending')));
    setTimeout(() => block.classList.add('is-settled'), SETTLE_MS);
  };
  const whenReady = () => {
    if (img.complete) start();
    else img.addEventListener('load', start, { once: true });
    setTimeout(start, MAX_WAIT);
  };
  new IntersectionObserver((entries, observer) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    observer.disconnect();
    whenReady();
  }, { threshold: 0.3 }).observe(block);
}

// the statement: each authored line (paragraph or line break) a .line, its letters lit left to
// right (--c, hero-community.css); a hidden plain copy keeps it readable for screen readers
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
      // its length, for the hand-over's right-to-left dimming (hero-community.css)
      line?.style.setProperty('--n', col);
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
        // a word stays whole when the line wraps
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
        // the word rises into place inside its own mask (hero-community.css), wherever it wraps
        const mask = document.createElement('span');
        mask.className = 'mask';
        mask.append(word);
        line.append(mask);
      });
    });
    if (line.textContent.trim()) lines.push(line);
    line.style.setProperty('--n', col);
    shown.append(line);
    p.append(shown, plain);
    text.append(p);
  });
  statement.append(text);
  lines.forEach((line, i) => line.style.setProperty('--l', i));
  return { statement, lines };
}

// Without the snap engine (a page of one section) the block takes the scroll itself while it
// fills the screen and has a step that way; the gesture that played the last step is held, so
// only a new one moves the page on.
function driveSteps(block, stepper) {
  const pinned = () => Math.abs(block.getBoundingClientRect().top) < 2;
  const take = (dir, e) => {
    if (!dir || !pinned()) return;
    const busy = stepper.isBusy();
    const can = dir > 0 ? stepper.canScrollDown() : stepper.canScrollUp();
    if (!can && !busy) return;
    if (e.cancelable) e.preventDefault();
    if (busy || !can) return;
    if (dir > 0) stepper.scrollDown();
    else stepper.scrollUp();
  };
  window.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) take(Math.sign(e.deltaY), e);
  }, { passive: false });
  let touchY = null;
  window.addEventListener('touchstart', (e) => { touchY = e.touches[0].clientY; }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    const dy = touchY === null ? 0 : touchY - e.touches[0].clientY;
    if (Math.abs(dy) > 8) take(Math.sign(dy), e);
  }, { passive: false });
  const KEYS = {
    ArrowDown: 1, PageDown: 1, ' ': 1, ArrowUp: -1, PageUp: -1,
  };
  window.addEventListener('keydown', (e) => {
    if (KEYS[e.key] && !e.target.closest('input, textarea, select')) take(KEYS[e.key], e);
  });
}

// One step per scroll gesture: the scene, the statement over the blurred hero (dim), then the
// whole text turning white (line after line). Scrolling back from the white text goes straight
// to the scene: the text stays white as the statement fades and is reset once it's hidden.
function stepStatement(block, lines) {
  const count = 3;
  let step = 0;
  let busyUntil = 0;
  let resetTimer = 0;
  const longest = Math.max(...lines.map((line) => line.textContent.length));
  const lightMs = (lines.length - 1) * LINE_STAGGER_MS + longest * CHAR_MS + 200;
  const setLit = (on) => lines.forEach((line) => line.classList.toggle('is-lit', on));
  const play = (to) => {
    const next = step === 2 && to === 1 ? 0 : to;
    block.classList.remove('is-handoff');
    clearTimeout(resetTimer);
    step = next;
    block.classList.toggle('is-statement', step >= 1);
    if (step === 0) resetTimer = setTimeout(() => setLit(false), STEP_MS);
    else setLit(step === 2);
    busyUntil = performance.now() + (step === 2 ? lightMs : STEP_MS);
  };
  const stepper = createGestureStepper({
    count,
    current: () => step,
    play,
    busy: () => performance.now() < busyUntil || !block.classList.contains('is-settled'),
  });
  // the hand-over to the next section: the white text dims right to left as the page moves on,
  // and lights again left to right on the way back (hero-community.css)
  const section = block.closest('.section');
  document.addEventListener('snap:start', ({ detail: { from, to } }) => {
    if (from === section && to !== section) block.classList.add('is-handoff', 'is-leaving');
    else if (to === section) block.classList.remove('is-leaving');
  });
  const editing = document.querySelector('[data-aue-resource]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  attachToSnap(section, stepper, () => {
    // the editor and reduced motion: the statement as a second screen, all lit
    if (editing || reduce) {
      block.classList.add('is-static');
      lines.forEach((line) => line.classList.add('is-lit'));
    } else {
      driveSteps(block, stepper);
    }
  });
}

// a field's cell: by its Universal Editor prop, else by its place in the model
function fieldCells(block) {
  const cells = [...block.children].map((row) => row.firstElementChild || row);
  const propOf = (c) => c.dataset.aueProp || c.querySelector('[data-aue-prop]')?.dataset.aueProp;
  const named = cells.some(propOf);
  return (name) => (named ? cells.find((c) => propOf(c) === name)
    : cells[FIELDS.indexOf(name)]) || null;
}

/**
 * @param {Element} block the hero, with the Community style
 */
export default function decorateCommunity(block) {
  const field = fieldCells(block);
  const imageCell = field('image');
  const mobileCell = field('mobileImage');
  const textCell = field('text');
  const labelCell = field('eventLabel');
  const detailsCell = field('eventDetails');
  const eventImageCell = field('eventImage');
  const linkCell = field('eventLink');
  const statementCell = field('manifesto');
  const image = imageOf(imageCell);
  const firstSection = !block.closest('.section')?.previousElementSibling;
  const editing = document.querySelector('[data-aue-resource]');

  const media = document.createElement('div');
  media.className = 'media';
  const photo = image ? buildPhoto(image, imageOf(mobileCell), firstSection) : null;
  if (photo) media.append(photo);

  const intro = document.createElement('div');
  intro.className = 'intro';
  if (textCell) {
    moveInstrumentation(textCell, intro);
    const heading = textCell.querySelector('h1, h2, h3, h4, h5, h6');
    [...textCell.children].forEach((el) => {
      if (el === heading) el.classList.add('title');
      else if (el.tagName === 'P' && el.textContent.trim()) el.classList.add('eyebrow');
    });
    intro.append(...textCell.childNodes);
    // cut once in the element with the field's instrumentation, so editing in place gets it whole
    clipText(intro.querySelector('.title'), LIMITS.title);
    intro.querySelectorAll('.eyebrow').forEach((el) => clipText(el, LIMITS.eyebrow));
  }

  const parts = [media, intro];
  const label = labelCell?.textContent.trim();
  if (label) {
    const link = linkCell?.querySelector('a[href]')?.getAttribute('href') || '';
    const details = detailsCell?.textContent.trim() || '';
    parts.push(buildEvent(
      clipString(label, LIMITS.eventLabel),
      clipString(details, LIMITS.eventDetails),
      imageOf(eventImageCell),
      link,
    ));
  }
  const scene = document.createElement('div');
  scene.className = 'scene';
  scene.append(...parts);
  // the Manifesto is cut before it is split into lines: the animation's lines are the cut ones;
  // in the editor its lines' element is the one edited in place, with the whole text
  const wholeManifesto = statementCell?.innerHTML;
  const hasManifesto = !!statementCell?.textContent.trim();
  const manifestoCut = hasManifesto && clipText(statementCell, LIMITS.manifesto);
  const { statement, lines } = hasManifesto ? buildStatement(statementCell) : {};
  if (manifestoCut) guardEditable(statement.querySelector('.statement-text'), wholeManifesto);
  block.replaceChildren(scene, ...(statement ? [statement] : []));

  const skip = editing
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (photo && !skip) playOpening(block, photo.querySelector('img'));
  else block.classList.add('is-settled');

  if (!statement) return;
  // the statement's backdrop is the photo the browser picked, blurred (hero-community.css)
  const img = photo?.querySelector('img');
  const setPhoto = () => {
    if (img.currentSrc) block.style.setProperty('--ch-photo', `url("${img.currentSrc}")`);
  };
  if (img) {
    img.addEventListener('load', setPhoto);
    if (img.complete) setPhoto();
  }
  stepStatement(block, lines);
}
