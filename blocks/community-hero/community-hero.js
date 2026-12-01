import { createOptimizedPicture } from '../../scripts/aem.js';
import { moveInstrumentation } from '../../scripts/scripts.js';
import { attachToSnap, createGestureStepper } from '../../scripts/utils/gesture-stepper.js';

const MOBILE = '(width < 900px)';
const IMAGE_RE = /\.(avif|gif|jpe?g|png|webp)([?#]|$)/i;
// the opening never waits longer than this for the photo
const MAX_WAIT = 2500;
// the opening has played out (community-hero.css: copy and card in by ~2.9s)
const SETTLE_MS = 3000;
// the statement's words start lighting this long after its step, one every WORD_MS
const READ_DELAY_MS = 2000;
const WORD_MS = 65;

// a cell's image, authored as an <img> or as a link to an image (DAM reference)
function imageOf(cell) {
  const img = cell?.querySelector('img');
  if (img) return { src: img.getAttribute('src'), alt: img.alt || '', node: img };
  const link = cell?.querySelector('a[href]');
  const href = link?.getAttribute('href') || '';
  if (!IMAGE_RE.test(href)) return null;
  const text = link.textContent.trim();
  return { src: href, alt: text === href ? '' : text, node: link };
}

// the photo: the desktop file, with the mobile field's (else the same) file for phones
function buildPhoto(image, mobile, eager) {
  const pic = createOptimizedPicture(image.src, image.alt, eager, [
    { media: '(min-width: 900px)', width: '2000' },
    { width: '1200' },
  ]);
  if (mobile) {
    const phone = createOptimizedPicture(mobile.src, image.alt, eager, [{ width: '1200' }]);
    const sources = [...phone.querySelectorAll('source')];
    sources.forEach((source) => source.setAttribute('media', MOBILE));
    pic.prepend(...sources);
  }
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
    const pic = createOptimizedPicture(image.src, image.alt, false, [{ width: '400' }]);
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

// the statement: its paragraphs, each word a span lit in turn (--i, community-hero.css)
function buildStatement(cell) {
  const statement = document.createElement('div');
  statement.className = 'statement';
  // absolute and clipped, so section snap would take it for a floating overlay and ignore the wheel
  statement.dataset.snapPassthrough = '';
  const text = document.createElement('div');
  text.className = 'statement-text';
  moveInstrumentation(cell, text);
  let i = 0;
  const paragraphs = cell.querySelectorAll('p').length ? [...cell.querySelectorAll('p')] : [cell];
  paragraphs.forEach((source) => {
    const p = document.createElement('p');
    source.childNodes.forEach((node) => {
      if (node.nodeName === 'BR') {
        p.append(document.createElement('br'));
        return;
      }
      node.textContent.split(/(\s+)/).forEach((part) => {
        if (!part.trim()) {
          if (part) p.append(' ');
          return;
        }
        const word = document.createElement('span');
        word.className = 'word';
        word.style.setProperty('--i', i);
        i += 1;
        word.textContent = part;
        p.append(word);
      });
    });
    if (p.textContent.trim()) text.append(p);
  });
  statement.append(text);
  return { statement, words: i };
}

// two steps with the section snap (one per scroll gesture): the scene, then the statement;
// without the snap engine the statement is a second screen, lit when it comes into view
function stepStatement(block, statement, words) {
  let step = 0;
  let busyUntil = 0;
  const readMs = READ_DELAY_MS + words * WORD_MS + 400;
  const play = (to) => {
    step = to;
    block.classList.remove('is-hurried');
    block.classList.toggle('is-statement', to === 1);
    block.classList.toggle('is-reading', to === 1);
    busyUntil = performance.now() + (to === 1 ? readMs : 600);
  };
  // a scroll while the words still light: they all light now, the next one moves on
  const hurry = () => {
    if (step !== 1 || performance.now() >= busyUntil) return false;
    // restart the words' transitions: a running one keeps its long delay
    block.classList.remove('is-reading');
    block.getBoundingClientRect();
    block.classList.add('is-hurried', 'is-reading');
    busyUntil = performance.now() + 400;
    return true;
  };
  const stepper = createGestureStepper({
    count: 2,
    current: () => step,
    play,
    busy: () => performance.now() < busyUntil || !block.classList.contains('is-settled'),
    hurry,
  });
  attachToSnap(block.closest('.section'), stepper, () => {
    block.classList.add('is-static');
    new IntersectionObserver((entries, observer) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      block.classList.add('is-reading');
    }, { threshold: 0.5 }).observe(statement);
  });
}

/**
 * @param {Element} block
 */
export default function decorate(block) {
  // rows in model order (_community-hero.json); alt texts merge into their images
  const cells = [...block.children].map((row) => row.firstElementChild || row);
  const [
    imageCell, mobileCell, textCell, labelCell, detailsCell,
    eventImageCell, linkCell, statementCell,
  ] = cells;
  const image = imageOf(imageCell);
  const firstSection = !block.closest('.section')?.previousElementSibling;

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
  }

  const parts = [media, intro];
  const label = labelCell?.textContent.trim();
  if (label) {
    const link = linkCell?.querySelector('a[href]')?.getAttribute('href') || '';
    parts.push(buildEvent(
      label,
      detailsCell?.textContent.trim() || '',
      imageOf(eventImageCell),
      link,
    ));
  }
  const scene = document.createElement('div');
  scene.className = 'scene';
  scene.append(...parts);
  const { statement, words } = statementCell?.textContent.trim()
    ? buildStatement(statementCell) : {};
  block.replaceChildren(scene, ...(statement ? [statement] : []));

  const skip = document.querySelector('[data-aue-resource]')
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (photo && !skip) playOpening(block, photo.querySelector('img'));
  else block.classList.add('is-settled');

  if (!statement) return;
  // the statement's backdrop is the photo the browser picked, blurred (community-hero.css)
  const img = photo?.querySelector('img');
  const setPhoto = () => {
    if (img.currentSrc) block.style.setProperty('--ch-photo', `url("${img.currentSrc}")`);
  };
  if (img) {
    img.addEventListener('load', setPhoto);
    if (img.complete) setPhoto();
  }
  stepStatement(block, statement, words);
}
