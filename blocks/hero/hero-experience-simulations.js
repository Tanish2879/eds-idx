// Hero "Experience Center Simulations" style, loaded by hero.js only when the style is used: a
// picker of simulations (Hero Slides: a photo, a name and a line), each opening full screen with
// a view to drag around. With the section snap engine it opens on the first photo full screen,
// and one scroll shrinks it into its card as the picker comes in. "Enter simulation" grows the
// card back to full screen and shows the view, a strip of the simulations and the 360° dial;
// the grid button or Escape goes back to the picker, and scrolling up moves the page straight to
// the section above. The editor and reduced motion open on the picker.

import { moveInstrumentation } from '../../scripts/scripts.js';
import { blockPicture, imageSrc, mobileSources } from '../../scripts/utils/block-picture.js';
import { fetchPlaceholders } from '../../scripts/utils/common.js';
import { attachToSnap, createGestureStepper, onLeftUpward } from '../../scripts/utils/gesture-stepper.js';

const MAX_SLIDES = 6;
const IMAGE_RE = /\.(avif|gif|jpe?g|png|webp)([?#]|$)/i;
const MOBILE = '(width < 900px)';
// the card growing or shrinking (hero-experience-simulations.css)
const STEP_MS = 1100;
// the view is drawn this much larger than the screen, so it can be dragged sideways
const ZOOM = 1.15;
// a sideways swipe on the picker past this many px moves it on
const SWIPE_PX = 40;
// how far the dial turns at either end of the view
const DIAL_DEG = 90;

const ICONS = {
  prev: '<path d="M10 3 5 8l5 5"/>',
  next: '<path d="m6 3 5 5-5 5"/>',
  reset: '<path d="M3 8a5 5 0 1 0 1.5-3.5M3 2.5V5h2.5"/>',
  full: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  grid: '<path d="M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h4v4h-4z"/>',
};

const propOf = (c) => c.dataset.aueProp || c.querySelector('[data-aue-prop]')?.dataset.aueProp;
const clamp = (v, max) => Math.max(-max, Math.min(max, v));

function button(className, label, iconName) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = className;
  el.setAttribute('aria-label', label);
  el.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[iconName]}</svg>`;
  return el;
}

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

function photo(image, mobile, eager, widths, className) {
  const pic = blockPicture(image.src, image.alt, eager, widths);
  if (mobile) pic.prepend(...mobileSources(mobile.src, image.alt, eager, MOBILE));
  pic.querySelector('img').className = className;
  return pic;
}

// a Hero Slide in model order: image, mobile image, thumbnail, mobile thumbnail, video controls,
// text, tile positions. Its card (the authored row, instrumented) and what the view shows of it
function buildSimulation(row, index, labels) {
  const cells = [...row.children];
  const byProp = (name) => cells.find((c) => propOf(c) === name);
  const image = imageOf(byProp('image') || cells[0]);
  const mobile = imageOf(byProp('mobileImage') || cells[1]);
  const thumb = imageOf(byProp('thumbnail') || cells[2]) || image;
  const textCell = byProp('text') || cells.slice(1).find((c) => c.querySelector('h1, h2, h3, h4, h5, h6, p')
    && !/^(true|false)?$/.test(c.textContent.trim()));

  const card = document.createElement('div');
  card.className = 'card';
  moveInstrumentation(row, card);
  const media = document.createElement('div');
  media.className = 'card-media';
  if (image) {
    const pic = photo(image, mobile, index === 0, [{ media: '(min-width: 900px)', width: '2000' }, { width: '1200' }], 'card-photo');
    moveInstrumentation(image.node, pic.querySelector('img'));
    media.append(pic);
  }
  card.append(media);
  const copy = textCell || document.createElement('div');
  copy.className = 'card-copy';
  const heading = copy.querySelector('h1, h2, h3, h4, h5, h6');
  heading?.classList.add('name');
  copy.querySelector('p')?.classList.add('line');
  const enter = document.createElement('button');
  enter.type = 'button';
  enter.className = 'enter';
  enter.textContent = labels.enter;
  card.append(copy, enter);

  const name = heading?.textContent.trim() || '';
  const scene = document.createElement('div');
  scene.className = 'scene';
  if (image) scene.append(photo(image, mobile, false, [{ media: '(min-width: 900px)', width: '2400' }, { width: '1600' }], 'view-photo'));
  const backdrop = image ? blockPicture(image.src, '', false, [{ width: '400' }]) : document.createElement('span');
  backdrop.classList.add('backdrop-photo');
  return {
    card, scene, backdrop, name, thumb,
  };
}

// the view's controls: the name, the strip of simulations, the 360° dial, the tools
function buildViewer(sims, labels) {
  const viewer = document.createElement('div');
  viewer.className = 'viewer';
  viewer.setAttribute('aria-hidden', 'true');
  // absolute and clipped, so section snap would take it for a floating layer and ignore the wheel
  viewer.dataset.snapPassthrough = '';
  const scenes = document.createElement('div');
  scenes.className = 'scenes';
  scenes.append(...sims.map((s) => s.scene));

  const now = document.createElement('div');
  now.className = 'now';
  now.innerHTML = '<p class="now-label"></p><p class="now-name" aria-live="polite"></p>';
  now.firstElementChild.textContent = labels.nowViewing;

  const strip = document.createElement('div');
  strip.className = 'strip';
  const thumbs = document.createElement('ul');
  thumbs.className = 'thumbs';
  sims.forEach((s) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'thumb';
    b.setAttribute('aria-label', s.name);
    if (s.thumb) b.append(blockPicture(s.thumb.src, '', false, [{ width: '200' }]));
    li.append(b);
    thumbs.append(li);
  });
  strip.append(button('prev', labels.previous, 'prev'), thumbs, button('next', labels.next, 'next'));

  const dial = document.createElement('div');
  dial.className = 'dial';
  dial.innerHTML = '<span class="compass" aria-hidden="true"><span class="needle"></span></span><p class="dial-deg">360°</p><p class="dial-hint"></p>';
  dial.querySelector('.dial-hint').textContent = labels.dragHint;

  const tools = document.createElement('div');
  tools.className = 'tools';
  tools.append(button('reset', labels.reset, 'reset'), button('full', labels.fullscreen, 'full'), button('back', labels.back, 'grid'));
  viewer.append(scenes, now, strip, dial, tools);
  return viewer;
}

/**
 * @param {Element} block the hero, with the Experience Center Simulations style
 */
export default async function decorateSimulations(block) {
  const placeholders = await fetchPlaceholders();
  const ph = (key, fallback) => placeholders[key] || fallback;
  const labels = {
    enter: ph('simulationEnter', 'Enter simulation'),
    nowViewing: ph('simulationNowViewing', 'Now viewing'),
    dragHint: ph('simulationDragHint', 'Drag to look around'),
    previous: ph('simulationPrevious', 'Previous simulation'),
    next: ph('simulationNext', 'Next simulation'),
    reset: ph('simulationReset', 'Reset view'),
    fullscreen: ph('simulationFullscreen', 'Full screen'),
    back: ph('simulationBack', 'All simulations'),
  };

  const rows = [...block.children];
  const slideRows = rows
    .filter((row) => row.children.length > 1 || row.dataset.aueModel === 'hero-slide')
    .slice(0, MAX_SLIDES);
  // of the hero's own fields only the Text (the heading) is used
  const ownCells = rows.filter((row) => !slideRows.includes(row) && row.dataset.aueModel !== 'hero-slide')
    .map((row) => row.firstElementChild || row);
  const textCell = ownCells.find((c) => propOf(c) === 'text') || ownCells[4];
  // Universal Editor: no adding simulations past MAX_SLIDES
  if (block.dataset.aueFilter) block.dataset.aueFilter = slideRows.length >= MAX_SLIDES ? 'hero-full' : 'hero';

  const head = document.createElement('div');
  head.className = 'head';
  if (textCell) {
    moveInstrumentation(textCell, head);
    head.append(...textCell.childNodes);
    head.querySelector('h1, h2, h3, h4, h5, h6')?.classList.add('heading');
  }
  const sims = slideRows.map((row, i) => buildSimulation(row, i, labels));
  const backdrop = document.createElement('div');
  backdrop.className = 'backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.append(...sims.map((s) => s.backdrop));
  const stage = document.createElement('div');
  stage.className = 'stage';
  stage.dataset.snapPassthrough = '';
  stage.append(...sims.map((s) => s.card));
  const viewer = buildViewer(sims, labels);
  block.replaceChildren(backdrop, head, stage, viewer);
  if (!sims.length) return;

  const section = block.closest('.section');
  const nameEl = viewer.querySelector('.now-name');
  const thumbs = [...viewer.querySelectorAll('.thumb')];
  let active = 0;
  let viewing = false;
  let busyUntil = 0;
  let pan = 0;
  let maxPan = 0;

  // the card scaled from its own centre to cover the block: the opening and the view (CSS --cover)
  const measure = () => {
    const { card } = sims[0];
    const w = block.clientWidth;
    const h = block.clientHeight;
    const s = Math.max(w / card.offsetWidth, h / card.offsetHeight);
    const x = w / 2 - (card.offsetLeft + card.offsetWidth / 2);
    const y = h / 2 - (card.offsetTop + card.offsetHeight / 2);
    block.style.setProperty('--cover', `translate(${x}px, ${y}px) scale(${s})`);
  };

  // the view: the photo sized to cover the screen, ZOOM larger, and moved sideways by `pan`
  const fitView = () => {
    const img = sims[active].scene.querySelector('img');
    if (!img?.naturalWidth) return;
    const cw = viewer.clientWidth;
    const ch = viewer.clientHeight;
    const s = Math.max(cw / img.naturalWidth, ch / img.naturalHeight) * ZOOM;
    img.style.width = `${img.naturalWidth * s}px`;
    img.style.height = `${img.naturalHeight * s}px`;
    maxPan = Math.max(0, (img.naturalWidth * s - cw) / 2);
  };
  const setPan = (x) => {
    pan = clamp(x, maxPan);
    sims[active].scene.style.setProperty('--pan', `${pan}px`);
    block.style.setProperty('--turn', `${maxPan ? (-pan / maxPan) * DIAL_DEG : 0}deg`);
  };

  const select = (to) => {
    active = Math.max(0, Math.min(sims.length - 1, to));
    sims.forEach((s, i) => {
      const o = i - active;
      s.card.style.setProperty('--o', o);
      s.card.classList.toggle('is-active', o === 0);
      s.card.classList.toggle('is-near', Math.abs(o) === 1);
      s.card.querySelector('.enter').tabIndex = o === 0 ? 0 : -1;
      s.scene.classList.toggle('is-active', o === 0);
      s.backdrop.classList.toggle('is-active', o === 0);
    });
    thumbs.forEach((t, i) => t.setAttribute('aria-current', i === active ? 'true' : 'false'));
    nameEl.textContent = sims[active].name;
    viewer.querySelector('.prev').disabled = active === 0;
    viewer.querySelector('.next').disabled = active === sims.length - 1;
    const img = sims[active].scene.querySelector('img');
    if (img && !img.complete) img.addEventListener('load', () => { fitView(); setPan(0); }, { once: true });
    fitView();
    setPan(0);
  };

  const enter = () => {
    if (viewing) return;
    viewing = true;
    busyUntil = performance.now() + STEP_MS;
    // the view's photos load once a simulation is entered
    sims.forEach((s) => s.scene.querySelector('img')?.setAttribute('loading', 'eager'));
    measure();
    block.classList.add('is-viewing');
    viewer.setAttribute('aria-hidden', 'false');
    fitView();
    setPan(0);
    setTimeout(() => viewer.querySelector('.back').focus({ preventScroll: true }), STEP_MS / 2);
  };
  const exit = (focus = true) => {
    if (!viewing) return;
    viewing = false;
    busyUntil = performance.now() + STEP_MS;
    if (document.fullscreenElement === block) document.exitFullscreen().catch(() => {});
    block.classList.remove('is-viewing');
    viewer.setAttribute('aria-hidden', 'true');
    if (focus) sims[active].card.querySelector('.enter').focus({ preventScroll: true });
  };

  // the picker: a side card or a sideways swipe moves it; the front card's button enters
  let swiped = false;
  stage.addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    // (the click that ends a swipe isn't one)
    if (!card || swiped || block.classList.contains('is-opening')) return;
    const i = sims.findIndex((s) => s.card === card);
    if (i !== active) select(i);
    else if (e.target.closest('.enter')) enter();
  });
  let swipeX = null;
  stage.addEventListener('pointerdown', (e) => {
    swipeX = e.clientX;
    swiped = false;
  });
  stage.addEventListener('pointerup', (e) => {
    if (swipeX === null) return;
    const dx = e.clientX - swipeX;
    swipeX = null;
    swiped = Math.abs(dx) > SWIPE_PX;
    if (swiped) select(active - Math.sign(dx));
  });

  // the view: the strip, the tools, and the photo dragged sideways
  viewer.addEventListener('click', (e) => {
    const thumb = e.target.closest('.thumb');
    if (thumb) select(thumbs.indexOf(thumb));
    else if (e.target.closest('.prev')) select(active - 1);
    else if (e.target.closest('.next')) select(active + 1);
    else if (e.target.closest('.reset')) setPan(0);
    else if (e.target.closest('.back')) exit();
    else if (e.target.closest('.full')) {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else block.requestFullscreen?.().catch(() => {});
    }
  });
  const scenes = viewer.querySelector('.scenes');
  let drag = null;
  scenes.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, from: pan };
    scenes.setPointerCapture(e.pointerId);
    block.classList.add('is-dragging');
  });
  scenes.addEventListener('pointermove', (e) => { if (drag) setPan(drag.from + e.clientX - drag.x); });
  const drop = () => {
    drag = null;
    block.classList.remove('is-dragging');
  };
  scenes.addEventListener('pointerup', drop);
  scenes.addEventListener('pointercancel', drop);
  block.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') exit();
    else if (viewing && e.key === 'ArrowLeft') setPan(pan + maxPan / 2);
    else if (viewing && e.key === 'ArrowRight') setPan(pan - maxPan / 2);
  });
  new ResizeObserver(() => {
    measure();
    fitView();
    setPan(pan);
  }).observe(block);
  select(0);
  measure();

  // tall in the editor and under reduced motion (the picker as it is); one screen paged otherwise
  section?.classList.add('no-snap');
  const editing = document.querySelector('[data-aue-resource]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!section || editing || reduce) {
    block.classList.add('is-static');
    return;
  }
  // two steps: the opening (the first photo full screen), then the picker; the view is entered
  // by its button. They play forward only: scrolling up (the view open or not) moves the page
  // straight to the section above, and the section starts over once it has gone
  let step = 0;
  const show = (to) => {
    step = to;
    block.classList.toggle('is-opening', step === 0);
    busyUntil = performance.now() + STEP_MS;
  };
  show(0);
  const stepper = createGestureStepper({
    count: 2,
    current: () => step,
    play: show,
    busy: () => performance.now() < busyUntil,
  });
  const controller = {
    ...stepper,
    canScrollUp: () => false,
    canScrollDown: () => !viewing && stepper.canScrollDown(),
  };
  onLeftUpward(section, () => {
    exit(false);
    select(0);
    show(0);
  });
  block.classList.add('is-paged');
  attachToSnap(section, controller, () => {
    // no snap engine after all: the picker as it is, scrolling natively
    block.classList.remove('is-paged', 'is-opening');
    block.classList.add('is-static');
    section.classList.add('no-snap');
  });
}
