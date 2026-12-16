// Hero "Experience Center" style, loaded by hero.js only when the style is used: a full-screen
// photo with the copy and two buttons at its foot and an event card, coming in from either side
// on load; then (one scroll each) the card opening from the next event into the list, and the
// Scroll Manifesto popping up on white and lighting up, as the Community hero's statement.

import { moveInstrumentation } from '../../scripts/scripts.js';
import { blockPicture, imageSrc, mobileSources } from '../../scripts/utils/block-picture.js';
import { attachToSnap, createGestureStepper } from '../../scripts/utils/gesture-stepper.js';

// the Hero's rows in model order (_hero.json); alt texts merge into their images
const FIELDS = [
  'image', 'mobileImage', 'thumbnail', 'mobileThumbnail', 'text', 'manifesto', 'backgroundImage',
  'logo', 'videoControls', 'eventLabel', 'eventDetails', 'eventImage', 'eventLink', 'eventCopy',
];

const MOBILE = '(width < 900px)';
const IMAGE_RE = /\.(avif|gif|jpe?g|png|webp)([?#]|$)/i;
// a step's transition, and the lighting's pace (as --l and --c in hero-experience-center.css)
const STEP_MS = 650;
const LINE_STAGGER_MS = 100;
const CHAR_MS = 10;
// the event card opening (--ec-open there), and the entrance; the entrance never waits longer
// than ENTER_WAIT for the photo
const OPEN_MS = 1100;
const ENTER_MS = 1400;
const ENTER_WAIT = 2500;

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

// the photo: the desktop file, with the mobile field's (else the same) file for phones
function buildPhoto(image, mobile, eager) {
  const pic = blockPicture(image.src, image.alt, eager, [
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

// the copy: the line above the heading is the eyebrow, paragraphs under it the text, and
// paragraphs that are only a link the buttons (the first solid, the others outlined)
function buildCopy(cell) {
  const copy = document.createElement('div');
  copy.className = 'copy';
  if (!cell) return copy;
  moveInstrumentation(cell, copy);
  const actions = document.createElement('div');
  actions.className = 'actions';
  const heading = cell.querySelector('h1, h2, h3, h4, h5, h6');
  let afterHeading = !heading;
  [...cell.children].forEach((el) => {
    const link = el.querySelector('a[href]');
    if (el === heading) {
      el.classList.add('title');
      afterHeading = true;
      copy.append(el);
    } else if (link && el.textContent.trim() === link.textContent.trim()) {
      link.className = actions.children.length ? 'action' : 'action is-primary';
      actions.append(link);
    } else if (el.textContent.trim()) {
      el.classList.add(afterHeading ? 'text' : 'eyebrow');
      copy.append(el);
    }
  });
  if (actions.children.length) copy.append(actions);
  return copy;
}

// The event card: its label over its photo, then the next event (the Event Card Text before its
// list: the date above the heading, the heading, the place) and, once the card opens, the list
// (each item's first line its title, the rest its date) with the See all link after it
function buildEvent({
  label, image, link, cell,
}) {
  const card = document.createElement('div');
  card.className = 'event';
  // absolute and clipped, so section snap would take it for a floating overlay and ignore a swipe
  card.dataset.snapPassthrough = '';
  const media = document.createElement('div');
  media.className = 'event-media';
  if (image) {
    const pic = blockPicture(image.src, image.alt, false, [{ width: '800' }]);
    moveInstrumentation(image.node, pic.querySelector('img'));
    media.append(pic);
  }
  card.append(media);
  // beside the photo, not in it: the photo's frame is scaled as the card opens
  if (label) {
    const tag = document.createElement('p');
    tag.className = 'event-label';
    tag.textContent = label;
    card.append(tag);
  }

  const body = document.createElement('div');
  body.className = 'event-body';
  if (cell) moveInstrumentation(cell, body);
  const next = document.createElement('div');
  next.className = 'event-next';
  const all = document.createElement('div');
  all.className = 'event-all';
  const source = cell?.querySelector('ul, ol');
  const heading = cell?.querySelector('h1, h2, h3, h4, h5, h6');
  let afterHeading = !heading;
  // the list and anything after it belong to the open card
  const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
  // eslint-disable-next-line no-bitwise
  const afterList = (el) => !!source && !!(source.compareDocumentPosition(el) & FOLLOWING);
  [...(cell?.children || [])].forEach((el) => {
    if (el === source || afterList(el) || !el.textContent.trim()) return;
    if (el === heading) {
      el.classList.add('event-title');
      if (link) {
        const a = document.createElement('a');
        a.href = link;
        a.append(...el.childNodes);
        el.append(a);
      }
      afterHeading = true;
    } else {
      el.classList.add(afterHeading ? 'event-place' : 'event-when');
    }
    next.append(el);
  });
  if (source) {
    const items = document.createElement('ul');
    items.className = 'event-list';
    [...source.querySelectorAll(':scope > li')].forEach((li) => {
      const [title = '', ...rest] = li.innerHTML.split(/<br\s*\/?>/i);
      const item = document.createElement('li');
      item.innerHTML = '<p class="event-title"></p><p class="event-when"></p>';
      item.firstChild.innerHTML = title.trim();
      item.lastChild.innerHTML = rest.join(' ').trim();
      items.append(item);
    });
    all.append(items);
    const more = [...cell.querySelectorAll('a[href]')].find(afterList);
    if (more) {
      more.className = 'event-more';
      all.append(more);
    }
  }
  body.append(next);
  if (all.children.length) body.append(all);
  card.append(body);
  return card;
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

// Without the snap engine (a page of one section) the block takes the scroll itself while it
// fills the screen and has a step that way; only a new gesture moves the page on.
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

// One step per scroll gesture: the scene, the statement popping up on white (grey), then the
// whole text lighting up line after line; back from the lit text skips the grey statement. A
// gesture over the event card (on the scene) opens it, its photo shrinking and the list coming up
// in its place, or closes it again; anywhere else the scroll moves the section on as usual.
function stepScene(block, lines, card) {
  const names = ['scene', ...(lines ? ['statement', 'lit'] : [])];
  if (names.length < 2 && !card) return;
  let step = 0;
  let open = false;
  let busyUntil = 0;
  let resetTimer = 0;
  // where the gesture happens: the snap engine asks the stepper only once it has started
  let onCard = false;
  const where = ({ target }) => { onCard = !!card && card.contains(target); };
  document.addEventListener('wheel', where, { capture: true, passive: true });
  document.addEventListener('touchstart', where, { capture: true, passive: true });
  document.addEventListener('keydown', () => { onCard = false; }, { capture: true });
  // the card's own turn: opening it (down) or closing it (up), only on the scene
  const cardTurn = (dir) => onCard && step === 0 && (dir > 0 ? !open : open);

  const longest = lines ? Math.max(...lines.map((line) => line.textContent.length)) : 0;
  const lightMs = lines ? (lines.length - 1) * LINE_STAGGER_MS + longest * CHAR_MS + 200 : 0;
  const setLit = (on) => lines?.forEach((line) => line.classList.toggle('is-lit', on));
  const play = (to) => {
    if (cardTurn(to > step ? 1 : -1)) {
      open = !open;
      block.classList.toggle('is-open', open);
      busyUntil = performance.now() + OPEN_MS;
      return;
    }
    step = names[step] === 'lit' && to === step - 1 ? to - 1 : to;
    const name = names[step];
    clearTimeout(resetTimer);
    block.classList.toggle('is-statement', name === 'statement' || name === 'lit');
    // the text stays lit as the statement fades on the way back, and is reset once it's hidden
    if (lines && step === 0) resetTimer = setTimeout(() => setLit(false), STEP_MS);
    else setLit(name === 'lit');
    busyUntil = performance.now() + (name === 'lit' ? lightMs : STEP_MS);
  };
  const stepper = createGestureStepper({
    count: names.length,
    current: () => step,
    play,
    busy: () => performance.now() < busyUntil,
  });
  const controller = {
    ...stepper,
    canScrollDown: () => cardTurn(1) || stepper.canScrollDown(),
    canScrollUp: () => cardTurn(-1) || stepper.canScrollUp(),
  };
  const editing = document.querySelector('[data-aue-resource]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  attachToSnap(block.closest('.section'), controller, () => {
    // the editor and reduced motion: everything shown at once, the statement a second screen, lit
    if (editing || reduce) {
      block.classList.add('is-static');
      setLit(true);
    } else {
      driveSteps(block, controller);
    }
  });
}

// On load the copy comes in from the left and the event card from the right, once the photo is
// in (or ENTER_WAIT has passed) and the block is in view
function playEntrance(block, img) {
  block.classList.add('is-entering');
  const loaded = img && !img.complete ? new Promise((resolve) => {
    img.addEventListener('load', resolve, { once: true });
    img.addEventListener('error', resolve, { once: true });
  }) : Promise.resolve();
  const timeout = new Promise((resolve) => { setTimeout(resolve, ENTER_WAIT); });
  Promise.race([loaded, timeout]).then(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      // two frames: the start state is painted before the transition begins
      requestAnimationFrame(() => requestAnimationFrame(() => {
        block.classList.add('is-arriving');
        block.classList.remove('is-entering');
        setTimeout(() => block.classList.remove('is-arriving'), ENTER_MS);
      }));
    });
    observer.observe(block);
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
 * @param {Element} block the hero, with the Experience Center style
 */
export default function decorateExperienceCenter(block) {
  const field = fieldCells(block);
  const image = imageOf(field('image'));
  const firstSection = !block.closest('.section')?.previousElementSibling;

  const media = document.createElement('div');
  media.className = 'media';
  if (image) media.append(buildPhoto(image, imageOf(field('mobileImage')), firstSection));

  const scene = document.createElement('div');
  scene.className = 'scene';
  scene.append(media, buildCopy(field('text')));
  // the event card, whenever it has a label (as the Community hero's)
  const label = field('eventLabel')?.textContent.trim() || '';
  const card = label ? buildEvent({
    label,
    image: imageOf(field('eventImage')),
    link: field('eventLink')?.querySelector('a[href]')?.getAttribute('href') || '',
    cell: field('eventCopy'),
  }) : null;
  if (card) scene.append(card);

  const statementCell = field('manifesto');
  const { statement, lines } = statementCell?.textContent.trim()
    ? buildStatement(statementCell) : {};
  block.replaceChildren(scene, ...(statement ? [statement] : []));

  const editing = document.querySelector('[data-aue-resource]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!editing && !reduce) playEntrance(block, media.querySelector('img'));
  stepScene(block, lines, card);
}
