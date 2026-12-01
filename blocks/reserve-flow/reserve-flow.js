import { createOptimizedPicture, getMetadata } from '../../scripts/aem.js';
import { moveInstrumentation } from '../../scripts/scripts.js';
import {
  createBooking, getBookingStatus, redirectToPayU, normaliseStatus, resolveBase, statusPath,
  isTransactionId,
} from './reserve-payment.js';
import {
  dropIn, drawer, glitchButtons, intro, leave, reduced, reservedIn, reveal, shake,
} from './reserve-motion.js';
import { callApi, captchaLoader, captchaRequired } from '../../scripts/utils/web-api.js';
import { getAttribution } from '../../scripts/utils/attribution.js';
import { getDealers } from '../dealer-locator/dealer-data.js';
import { fetchPlaceholders } from '../../scripts/utils/common.js';

const OTP_LENGTH = 6;
const RESEND_SECONDS = 30;
const LIST_GAP = 4;
const LIST_EDGE = 12;
const LIST_MIN = 160;
const LIST_MAX = 320;
const STORAGE_KEY = 'jsw-reserve-order';
// a verification is kept for Try again until this long before the service lets it expire
const TOKEN_MARGIN_MS = 30 * 1000;
// the default showroom's option in the list (it has no dealer code)
const DEFAULT_DEALER_ID = 'default-showroom';
// demo mode: this pincode finds no dealership (the default showroom is offered)
const DEMO_NO_DEALERS = '999999';
const ITEM_IDS = ['reserve-flow-content', 'reserve-flow-option'];

// the editor list's labels for the Content For values (_reserve-flow.json)
const CONTENT_LABELS = {
  details: 'Step 1 heading',
  consent: 'Consent',
  legal: 'Data-protection notice',
  configure: 'Step 2 heading',
  'price-mobile': 'Mobile price label',
};
const PINCODE_RE = /^[1-9]\d{5}$/;
// names: letters (with their combining marks, as Hindi's vowel signs), at most one space
// between two words
const NAME_RE = /^\p{L}[\p{L}\p{M}]*(?: \p{L}[\p{L}\p{M}]*)?$/u;
const NAME_MAX = 50;
// an email address: a local part (no leading or doubled dots), @, then domain labels and a
// letters-only ending of 2 or more (test@test.123 is refused)
const EMAIL_RE = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+.-]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9-]*\.)+[A-Z]{2,}$/i;
const MOBILE_RE = /^[6-9]\d{9}$/;
const MESSAGES = {
  firstName: { empty: 'Enter your first name', short: 'First name must be at least 2 letters' },
  lastName: { empty: 'Enter your last name', short: 'Last name must be at least 2 letters' },
  nameChars: 'Use letters only, with at most one space',
  nameLong: `Use at most ${NAME_MAX} characters`,
  email: 'Enter a valid email',
  mobile: 'Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9',
  consent: 'Please accept the Terms & Conditions to continue',
  marketingConsent: 'Please accept to continue',
};

/** A name as typed or pasted: letters and their marks, one space between two words, no more. */
const cleanName = (value) => {
  const name = value
    .replace(/[^\p{L}\p{M} ]/gu, '')
    .replace(/(^| )\p{M}+/gu, '$1')
    .replace(/ {2,}/g, ' ')
    .replace(/^ /, '');
  const space = name.indexOf(' ');
  return space < 0 ? name : `${name.slice(0, space + 1)}${name.slice(space + 1).replace(/ /g, '')}`;
};

/** A mobile number as typed or pasted: digits only, a pasted +91 / 91 dropped, at most 10. */
const cleanMobile = (value) => {
  let digits = value.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
  return digits.slice(0, 10);
};
const POLL_MS = 10000;
const POLL_MAX = 12; // about two minutes

// the attribution values as the booking API names them (as in the register form)
const UTM_PARAMS = {
  utmSource: 'utm_source',
  utmMedium: 'utm_medium',
  utmCampaign: 'utm_campaign',
  utmTerm: 'utm_term',
  utmContent: 'utm_content',
  gclId: 'gclid',
  fbclId: 'fbclid',
};
const ATTRIBUTION_KEYS = {
  utmSource: 'source',
  utmMedium: 'medium',
  utmCampaign: 'campaign',
  utmTerm: 'term',
  utmContent: 'content',
  gclId: 'gclid',
  fbclId: 'fbclid',
};

const LOCKED_MSG = 'Too many incorrect attempts.';
// what the shopper reads for each API error code (the API's own messages are not shown)
const ERRORS = {
  INVALID_PHONE: 'Enter a valid 10-digit mobile number.',
  INVALID_PAYLOAD: 'Please check your details and try again.',
  CAPTCHA_FAILED: 'We could not verify your request. Please try again.',
  ORIGIN_REJECTED: 'This request is not permitted from here. Please try again later.',
  RESEND_TOO_SOON: 'Please wait before requesting another code.',
  PHONE_RATE_LIMITED: 'Too many codes requested for this number. Please try later.',
  IP_RATE_LIMITED: 'Too many requests just now. Please try later.',
  LOCKED: LOCKED_MSG,
  TOO_MANY_ATTEMPTS: LOCKED_MSG,
  INVALID_CODE: 'Please enter correct OTP.',
  CODE_EXPIRED: 'That code has expired. Request a new one.',
  SMS_DISPATCH_FAILED: 'We could not send the code just now. Please try again.',
  TOKEN_INVALID: 'Please verify your mobile number again.',
  TOKEN_EXPIRED: 'Your verification expired. Please verify your mobile number again.',
  PHONE_MISMATCH: 'Please verify your mobile number again.',
  MODEL_NOT_FOUND: 'This combination is not available right now. Please choose again.',
  BOOKING_RATE_LIMITED: 'Too many attempts for this number. Please try again later.',
  PAYMENT_UNAVAILABLE: 'Payment is not available right now. Please try again later.',
  INTERNAL_ERROR: 'Something went wrong. Please try again.',
  NETWORK: 'Check your connection and try again.',
};
// the codes that mean the verified number can no longer be used: verify again
const REVERIFY = ['TOKEN_INVALID', 'TOKEN_EXPIRED', 'PHONE_MISMATCH'];

const errorText = (code, data = {}) => {
  let text = ERRORS[code] || ERRORS.INTERNAL_ERROR;
  if (['LOCKED', 'TOO_MANY_ATTEMPTS', 'RESEND_TOO_SOON'].includes(code) && data.retryAfter) {
    text += code === 'RESEND_TOO_SOON'
      ? ` Try again in ${data.retryAfter} seconds.`
      : ` Try again in ${Math.ceil(data.retryAfter / 60)} minute(s).`;
  }
  return text;
};

/* -------------------------------------------------------------------------
 * The reservation uses the web APIs (otp-send, otp-verify, booking/init,
 * booking/status) and the dealer API; PayU takes the payment (reserve-payment.js).
 * Page metadata "Reserve API" can point at another API base; the value "demo" runs
 * the page without any backend (author previews): OTP, dealers and payment are
 * simulated, and payments always succeed.
 * ---------------------------------------------------------------------- */

/** Demo mode: any code passes except 000000. */
const demoOtp = {
  async send() {
    await new Promise((r) => { setTimeout(r, 300); });
    return { code: 'OTP_SENT', data: { resendAfter: RESEND_SECONDS, maskedPhone: '•••••0000' } };
  },
  async verify(code) {
    await new Promise((r) => { setTimeout(r, 600); });
    return /^\d{6}$/.test(code) && code !== '000000'
      ? { code: 'OTP_VERIFIED', data: { verificationToken: 'demo', expiresIn: 900 } }
      : { code: 'INVALID_CODE', data: {} };
  },
};

/** Demo mode: dealers near a pincode. */
async function demoDealers(pincode) {
  await new Promise((r) => { setTimeout(r, 300); });
  if (!PINCODE_RE.test(pincode) || pincode === DEMO_NO_DEALERS) return null;
  return {
    city: 'Delhi',
    total: 3,
    dealers: [
      { id: 'DEMO-1', name: 'JSW Motors, Mathura Road', area: 'Delhi, Delhi' },
      { id: 'DEMO-2', name: 'JSW Motors, Okhla Phase 3', area: 'Delhi, Delhi' },
      { id: 'DEMO-3', name: 'JSW Motors, Nehru Place', area: 'Delhi, Delhi' },
    ],
  };
}

/**
 * The dealers with a pincode, from the dealer API (exact pincode, no distance).
 * @returns {Promise<{city: string, total: number, dealers: object[]}|null|{error: true}>}
 *   null when there is none
 */
async function findDealers(pincode, demo) {
  if (!PINCODE_RE.test(pincode)) return null;
  if (demo) return demoDealers(pincode);
  try {
    const dealers = await getDealers({ pincode });
    return dealers.length ? { city: dealers[0].city, total: dealers.length, dealers } : null;
  } catch (e) {
    // "No dealers found" is an answer (none near this pincode), not a failed lookup
    return e.notFound ? null : { error: true };
  }
}

/**
 * The showroom offered when a pincode has no dealership: placeholder defaultDealerShowroom, its
 * name (a "Name | code" or JSON value gives the name). Shown only: the booking goes without a
 * dealer, so no code is needed. Null without a name.
 */
function parseDefaultDealer(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  let name = '';
  if (text.startsWith('{')) {
    try {
      name = String(JSON.parse(text).name || '').trim();
    } catch (e) {
      return null;
    }
  } else {
    [name = ''] = text.split(/\s*[|\n]\s*/);
  }
  return name ? {
    id: DEFAULT_DEALER_ID, name, area: '', isDefault: true,
  } : null;
}

// how long "Copied" shows after the booking reference is copied
const COPIED_MS = 2000;

/** Copies text to the clipboard; resolves whether it worked. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // older browsers, or no clipboard permission: a selected, hidden field and the copy command
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.append(field);
    field.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    field.remove();
    return ok;
  }
}

/** Demo-mode payment: always succeeds. */
async function demoPayment() {
  await new Promise((r) => { setTimeout(r, 1200); });
  return { status: 'success' };
}

/* ---------------------------------------------------------------------- */

const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (v === false || v === null || v === undefined) return;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  });
  node.append(...children.filter(Boolean));
  return node;
};

const cellText = (cell) => (cell ? cell.textContent.trim() : '');

function edgeColourOf(img, edge) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const rows = Math.max(1, img.naturalHeight * 0.02);
    const y = edge === 'bottom' ? img.naturalHeight - rows : 0;
    ctx.drawImage(img, 0, y, img.naturalWidth, rows, 0, 0, 16, 1);
    const { data } = ctx.getImageData(0, 0, 16, 1);
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      sum[0] += data[i];
      sum[1] += data[i + 1];
      sum[2] += data[i + 2];
    }
    const [r, g, b] = sum.map((v) => Math.round(v / 16));
    return `rgb(${r} ${g} ${b})`;
  } catch (e) {
    return '';
  }
}

/** Copies of a node's children (authored content is cloned as nodes, never parsed as HTML). */
const cloneKids = (node) => (node ? [...node.childNodes].map((n) => n.cloneNode(true)) : []);

/** Copies of each paragraph's children, a <br> between paragraphs. */
const joinParas = (paras) => paras.flatMap((p, i) => (i ? [document.createElement('br')] : [])
  .concat(cloneKids(p)));

const readOrder = () => {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || {};
  } catch (e) {
    return {};
  }
};

const saveOrder = (order) => {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(order));
  } catch (e) { /* storage unavailable */ }
};

const clearOrder = () => {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch (e) { /* storage unavailable */ }
};

// the Reserved screen's name and email, kept for a reload of that booking (this tab only)
const RESERVED_KEY = 'jsw-reserve-reserved';
const readReserved = (transactionId) => {
  try {
    const kept = JSON.parse(sessionStorage.getItem(RESERVED_KEY)) || {};
    return kept.transactionId === transactionId ? kept : {};
  } catch (e) {
    return {};
  }
};
const saveReserved = ({ transactionId, firstName, email }) => {
  if (!firstName && !email) return;
  try {
    sessionStorage.setItem(RESERVED_KEY, JSON.stringify({ transactionId, firstName, email }));
  } catch (e) { /* storage unavailable */ }
};

// the parts of a step that come in one after another (reserve-motion.js reveal)
const STEP_PARTS = [
  ':scope > .reserve-flow-group > .reserve-flow-head',
  ':scope > .reserve-flow-head',
  '.reserve-flow-form > .reserve-flow-fields > *',
  '.reserve-flow-form > .reserve-flow-consent',
  '.reserve-flow-form > .reserve-flow-actions',
  ':scope > .reserve-flow-config > *',
  ':scope > .reserve-flow-actions',
  ':scope > .reserve-flow-legal',
].join(', ');

/** The visible parts of a step, in page order. */
const stepParts = (step) => (step
  ? [...step.querySelectorAll(STEP_PARTS)].filter((n) => !n.closest('[hidden]'))
  : []);

/**
 * The reservation journey's path: this page on the journey; on the status page the journey
 * is metadata "reserve-path" (default /reserve), as the status page is /status.
 * @param {boolean} onStatusPage
 */
function journeyPath(onStatusPage) {
  if (onStatusPage) {
    return `/${(getMetadata('reserve-path') || '/reserve').replace(/^\/+|\/+$/g, '')}`.replace(/^\/$/, '');
  }
  return window.location.pathname.replace(/\/$/, '') || '';
}

// the status page's ?payment= values
const STATUS_PARAM = { success: 'success', pending: 'pending', failed: 'failed' };

/**
 * The status page's URL: <status path>?payment=<success|pending|failed>&transactionId=<id>.
 * The payment value is only a hint (and the demo mode's choice): the page shows what the
 * booking API confirms.
 * @param {string} [status] success | pending | failed
 * @param {string} [transactionId]
 */
async function statusUrl(status, transactionId) {
  const url = new URL(await statusPath(), window.location.origin);
  if (status) url.searchParams.set('payment', STATUS_PARAM[status] || 'pending');
  if (transactionId) url.searchParams.set('transactionId', transactionId);
  return url.href;
}

/**
 * Split authored rich text (a cell) into its heading, paragraphs and link.
 * @param {Element} cell
 */
function parseRich(cell) {
  const out = {
    tag: '', heading: null, subheading: null, body: [], button: '', note: '',
  };
  if (!cell) return out;
  const root = cell.querySelector(':scope > div') || cell;
  let seenHeading = false;
  [...root.children].forEach((child) => {
    // skip empty paragraphs (rich text from AEM can wrap headings in <p>)
    if (child.tagName === 'P' && !child.textContent.trim() && !child.querySelector('img')) return;
    if (/^H[1-6]$/.test(child.tagName)) {
      if (!out.heading) out.heading = child;
      else out.subheading = child;
      seenHeading = true;
      return;
    }
    const link = child.querySelector('a');
    if (link && !out.button && seenHeading) {
      out.button = link.textContent.trim();
      return;
    }
    if (!seenHeading) {
      out.tag = child.textContent.trim();
      return;
    }
    if (out.button) out.note = child;
    else out.body.push(child);
  });
  return out;
}

/**
 * Authored structure:
 *   rows 1-4 (one cell each): car image, price label, price, price note
 *   item rows may start with the component id (reserve-flow-content or
 *   reserve-flow-option), which is ignored
 *   content rows (key | text | image), keys:
 *     details     heading + intro of step 1
 *     consent     paragraph 1: the Terms consent; paragraph 2 (after Enter): the
 *                 privacy consent (marketing, personalisation, event invites); both required
 *     legal       data-protection notice
 *     configure   heading + "Select your variant" label of step 2
 *     price-mobile  price label on mobile
 *   (pending, failed, reserved and reserved-car come from the Reserve Status block)
 *   option rows (type | name | swatch colours | image | code | exteriors | variants),
 *     types: variant, exterior, interior
 *     code: sent with the reservation as variantCode / exteriorCode /
 *     interiorCode
 *     variants (colour rows): comma-separated variant names or codes the colour is
 *     offered with; empty = every variant.
 *     exteriors (interior rows): comma-separated exterior colour names or
 *     codes the interior is offered with; empty = offered with every exterior.
 *     The same interior name may be authored more than once (e.g. a different
 *     swatch per exterior colour).
 * @param {Element} block
 */
export default function decorate(block) {
  // the steps grow past one screen (OTP, Build your Combat, phones): the section scrolls
  // natively instead of snapping (scripts/section-snap.js reads the class later)
  block.closest('.section')?.classList.add('no-snap');
  // the reservation journey, or the payment status page (the Reserve Status block, which
  // hands its rows over in this block's shape with the class "status": reserve-status.js)
  const statusPage = block.classList.contains('status');
  const journey = journeyPath(statusPage);
  const fieldRows = [];
  const itemRows = [];
  const authored = {};
  const options = { variant: [], exterior: [], interior: [] };

  [...block.children].forEach((row) => {
    const cells = [...row.children];
    // authored/imported item rows may start with the child component id
    // (needed by md2jcr); the published markup has no such cell
    if (cells.length > 2 && ITEM_IDS.includes(cellText(cells[0]).toLowerCase())) cells.shift();
    if (cells.length < 2) {
      fieldRows.push(cells[0]);
      return;
    }
    const key = cellText(cells[0]).toLowerCase();
    itemRows.push({ row, key, name: cellText(cells[1]) });
    if (options[key]) {
      options[key].push({
        name: cellText(cells[1]),
        swatch: cellText(cells[2]).split(/[\s,/]+/).filter(Boolean),
        img: cells[3] ? cells[3].querySelector('img') : null,
        code: cellText(cells[4]),
        exteriors: cellText(cells[5]).split(/\s*[,;]\s*/)
          .map((n) => n.toLowerCase()).filter(Boolean),
        variants: cellText(cells[6]).split(/\s*[,;]\s*/)
          .map((n) => n.toLowerCase()).filter(Boolean),
      });
    } else if (key) {
      authored[key] = { text: cells[1], img: cells[2] ? cells[2].querySelector('img') : null };
    }
  });

  const [imageCell, priceLabelCell, priceCell, priceNoteCell, modelLineCell] = fieldRows;
  // the model line, as the product master has it (e.g. COMBAT): the Model Line field, else metadata
  const modelLine = cellText(modelLineCell) || getMetadata('model-line').trim();
  const textOf = (key) => (authored[key] ? authored[key].text : null);
  const imgOf = (key) => (authored[key] ? authored[key].img : null);
  const priceLabelMobileCell = textOf('price-mobile');
  const consentCell = textOf('consent');
  const legalCell = textOf('legal');

  const details = parseRich(textOf('details'));
  const configure = parseRich(textOf('configure'));
  const pending = parseRich(textOf('pending'));
  const failed = parseRich(textOf('failed'));
  const reserved = parseRich(textOf('reserved'));
  // the consent: its first paragraph is the privacy consent, the next ones the marketing one
  const consentParas = consentCell
    ? [...consentCell.querySelectorAll('p')].filter((p) => p.textContent.trim()) : [];
  const consentNodes = consentParas[0] ? cloneKids(consentParas[0]) : cloneKids(consentCell);
  const marketingNodes = joinParas(consentParas.slice(1));
  const legalNodes = legalCell ? cloneKids(legalCell.querySelector('p') || legalCell) : [];

  /* ---------------- media column ---------------- */
  const media = el('div', { class: 'reserve-flow-media' });
  const defaultImg = imageCell && imageCell.querySelector('img');
  const pictures = new Map();
  const addPicture = (img, eager) => {
    if (!img || pictures.has(img.src)) return;
    const pic = createOptimizedPicture(img.src, img.alt || '', eager, [
      { media: '(min-width: 900px)', width: '1200' }, { width: '750' },
    ]);
    pic.classList.add('reserve-flow-car');
    pictures.set(img.src, pic);
    media.append(pic);
    const shown = pic.querySelector('img');
    const sample = () => {
      const sky = edgeColourOf(shown, 'top');
      const floor = edgeColourOf(shown, 'bottom');
      if (sky) pic.style.setProperty('--rf-car-sky', sky);
      if (floor) pic.style.setProperty('--rf-car-floor', floor);
    };
    if (shown.complete && shown.naturalWidth) sample();
    else shown.addEventListener('load', sample, { once: true });
  };
  addPicture(defaultImg, true);
  options.exterior.forEach((o) => addPicture(o.img, false));
  const broken = new Set();
  // a car that failed to load or was dropped (iOS) is fetched again before it shows
  const ensureCar = (pic) => {
    const img = pic.querySelector('img');
    if (!img) return;
    img.loading = 'eager';
    if (img.complete && !img.naturalWidth) img.src = img.getAttribute('src');
    else if (img.complete && img.decode) img.decode().catch(() => {});
  };
  const activate = (src) => {
    pictures.forEach((pic, key) => pic.classList.toggle('is-active', key === src));
  };
  // a car that can't load never leaves an empty frame: the car on show (or one that loads) stays
  const fallbackCar = () => {
    const current = [...pictures].find(([k, p]) => p.classList.contains('is-active') && !broken.has(k));
    if (current) return current[0];
    const ok = [...pictures].find(([k, p]) => !broken.has(k) && p.querySelector('img')?.naturalWidth);
    return ok && ok[0];
  };
  let wantedCar = null;
  const showCar = (src) => {
    if (!src || !pictures.has(src)) return;
    wantedCar = src;
    ensureCar(pictures.get(src));
    const other = broken.has(src) && fallbackCar();
    activate(other || src);
  };
  pictures.forEach((pic, key) => {
    const img = pic.querySelector('img');
    img?.addEventListener('error', () => {
      broken.add(key);
      if (!pic.classList.contains('is-active')) return;
      const other = fallbackCar();
      if (other) activate(other);
    });
    // a retried car that loads takes its place again; any car beats an empty frame
    img?.addEventListener('load', () => {
      const retried = broken.delete(key);
      const active = [...pictures].find(([, p]) => p.classList.contains('is-active'));
      if ((retried && wantedCar === key) || (active && broken.has(active[0]))) activate(key);
    });
  });
  showCar(defaultImg ? defaultImg.src : [...pictures.keys()][0]);

  const priceLabel = cellText(priceLabelCell);
  const priceLabelMobile = cellText(priceLabelMobileCell) || priceLabel;
  media.append(el(
    'div',
    { class: 'reserve-flow-price' },
    el(
      'p',
      { class: 'reserve-flow-price-label' },
      el('span', { class: 'reserve-flow-desktop-only', text: priceLabel }),
      el('span', { class: 'reserve-flow-mobile-only', text: priceLabelMobile }),
    ),
    el('p', { class: 'reserve-flow-price-amount', text: cellText(priceCell) }),
    cellText(priceNoteCell) && el('p', { class: 'reserve-flow-price-note', text: cellText(priceNoteCell) }),
  ));

  /* ---------------- step 1: details + OTP ---------------- */
  const otpBoxes = Array.from({ length: OTP_LENGTH }, (_, i) => el('input', {
    class: 'reserve-flow-otp-box',
    type: 'text',
    inputmode: 'numeric',
    maxlength: String(OTP_LENGTH),
    placeholder: '-',
    'aria-label': `Digit ${i + 1} of ${OTP_LENGTH}`,
    autocomplete: i === 0 ? 'one-time-code' : 'off',
  }));

  const field = (name, attrs, error) => el(
    'div',
    { class: `reserve-flow-field reserve-flow-field-${name}` },
    el('input', { name, ...attrs }),
    el('p', { class: 'reserve-flow-error', id: `rf-${name}-error`, text: error }),
  );

  const detailsStep = el('section', { class: 'reserve-flow-step', 'data-step': 'details' });
  const detailsHead = el('div', { class: 'reserve-flow-head' });
  if (details.heading) {
    detailsHead.append(el('h2', {}, ...cloneKids(details.heading)));
  }
  details.body.forEach((p) => { p.classList.add('reserve-flow-intro'); detailsHead.append(p); });

  // a checkbox and, right after it, the message it shows when it's required and unticked
  const consentLabel = (name, nodes, attrs = {}) => {
    const label = el(
      'label',
      { class: 'reserve-flow-consent', ...attrs },
      el('input', { type: 'checkbox', name }),
      el('span', { class: 'reserve-flow-check', 'aria-hidden': 'true' }),
      el('span', { class: 'reserve-flow-consent-text' }, el('span', { class: 'reserve-flow-consent-words' }, ...nodes)),
    );
    // only the box and the words tick it; the row's empty space takes the click and does nothing
    // (still the label's, so a tap there isn't moved onto a nearby link)
    label.addEventListener('click', (e) => {
      if (!e.target.closest('input, a, .reserve-flow-check, .reserve-flow-consent-words')) e.preventDefault();
    });
    return [label, el('div', { class: 'reserve-flow-error reserve-flow-consent-error', id: `rf-${name}-error`, text: MESSAGES[name] })];
  };
  const form = el(
    'form',
    { class: 'reserve-flow-form', novalidate: true },
    el(
      'div',
      { class: 'reserve-flow-fields' },
      el('div', { class: 'reserve-flow-row reserve-flow-row-name' }),
      el('div', { class: 'reserve-flow-row reserve-flow-row-phone' }, el('span', {
        class: 'reserve-flow-code', text: '+91',
      })),
    ),
    // Terms, then the privacy consent (both required)
    ...consentLabel('consent', consentNodes),
    // without a second paragraph there is no privacy consent to give
    ...(marketingNodes.length ? consentLabel('marketingConsent', marketingNodes, { 'data-consent': 'marketing' }) : []),
    el('p', {
      class: 'reserve-flow-alert', role: 'alert', 'data-for': 'details', hidden: true,
    }),
    el(
      'div',
      { class: 'reserve-flow-actions' },
      el('button', {
        type: 'submit', class: 'reserve-flow-btn', 'data-action': 'get-otp', text: 'Get OTP',
      }),
      // holds the phone keyboard open while the code is sent (see requestOtp)
      el('input', {
        class: 'reserve-flow-keyhold', type: 'text', inputmode: 'numeric', tabindex: '-1', autocomplete: 'off', 'aria-label': 'Sending the code',
      }),
    ),
  );
  const nameRow = form.querySelector('.reserve-flow-row-name');
  nameRow.append(
    field('firstName', {
      type: 'text', placeholder: 'First Name*', autocomplete: 'given-name', maxlength: String(NAME_MAX), required: true,
    }, MESSAGES.firstName.empty),
    field('lastName', {
      type: 'text', placeholder: 'Last Name*', autocomplete: 'family-name', maxlength: String(NAME_MAX), required: true,
    }, MESSAGES.lastName.empty),
  );
  form.querySelector('.reserve-flow-row-phone').append(field('mobile', {
    type: 'tel',
    placeholder: 'Mobile Number*',
    autocomplete: 'tel-national',
    inputmode: 'numeric',
    // no maxlength: a pasted "+91 98765 43210" is trimmed to its 10 digits as it comes in
    required: true,
  }, MESSAGES.mobile));
  form.querySelector('.reserve-flow-fields').append(field('email', {
    type: 'email', inputmode: 'email', placeholder: 'Email Address*', autocomplete: 'email', required: true,
  }, MESSAGES.email));
  const consentBoxes = () => [form.elements.consent, form.elements.marketingConsent]
    .filter(Boolean);

  const otpNumber = el('button', { type: 'button', class: 'reserve-flow-otp-number', 'aria-label': 'Change mobile number' });
  const otpStatus = el('p', { class: 'reserve-flow-otp-status', role: 'status', 'aria-live': 'polite' });
  const resendRow = el('p', { class: 'reserve-flow-resend' });
  const otpSection = el(
    'div',
    { class: 'reserve-flow-otp', hidden: true },
    el(
      'div',
      { class: 'reserve-flow-head' },
      el('h3', { text: 'Enter your OTP' }),
      el('p', { class: 'reserve-flow-intro' }, `Enter the ${OTP_LENGTH} Digit code sent on `, otpNumber),
    ),
    el('div', { class: 'reserve-flow-otp-group' }, el('div', { class: 'reserve-flow-otp-boxes', role: 'group', 'aria-label': 'One-time password' }, ...otpBoxes), otpStatus),
    resendRow,
  );
  const legal = el('p', { class: 'reserve-flow-legal' }, ...legalNodes);
  detailsStep.append(el('div', { class: 'reserve-flow-group' }, detailsHead, form), otpSection, legal);

  /* ---------------- step 2: configure ---------------- */
  const configureStep = el('section', { class: 'reserve-flow-step', 'data-step': 'configure', hidden: true });
  const configureHead = el('div', { class: 'reserve-flow-head' });
  if (configure.heading) {
    configureHead.append(el('h2', {}, ...cloneKids(configure.heading)));
  }
  const variantLabel = configure.body[0] ? configure.body[0].textContent.trim() : 'Select your variant';

  const variantTabs = el('div', { class: 'reserve-flow-tabs', role: 'radiogroup', 'aria-label': variantLabel });
  options.variant.forEach((v, i) => {
    variantTabs.append(el('button', {
      type: 'button',
      role: 'radio',
      'aria-checked': i === 0 ? 'true' : 'false',
      'data-value': v.name,
      'data-code': v.code || false,
      text: v.name,
    }));
  });

  const swatchGroup = (type, label) => {
    const list = options[type];
    if (!list.length) return null;
    const current = el('span', { class: 'reserve-flow-swatch-name', text: list[0].name });
    const swatches = el('div', { class: 'reserve-flow-swatches', role: 'radiogroup', 'aria-label': label });
    list.forEach((o, i) => {
      const [c1, c2] = o.swatch.length ? o.swatch : ['#808080'];
      const btn = el('button', {
        type: 'button',
        role: 'radio',
        class: `reserve-flow-swatch${c2 ? ' is-split' : ''}`,
        'aria-checked': i === 0 ? 'true' : 'false',
        'aria-label': o.name,
        title: o.name,
        'data-value': o.name,
        'data-code': o.code || false,
        'data-img': o.img ? o.img.src : '',
        'data-exteriors': o.exteriors && o.exteriors.length ? o.exteriors.join('|') : false,
        'data-variants': o.variants && o.variants.length ? o.variants.join('|') : false,
      });
      btn.style.setProperty('--swatch-1', c1);
      btn.style.setProperty('--swatch-2', c2 || c1);
      swatches.append(btn);
    });
    return el(
      'div',
      { class: 'reserve-flow-colour', 'data-type': type },
      el('p', { class: 'reserve-flow-label' }, `${label} `, current),
      swatches,
    );
  };

  const pincode = field('pincode', {
    type: 'text', placeholder: 'Pincode*', inputmode: 'numeric', maxlength: '6', autocomplete: 'postal-code',
  }, 'Enter a valid 6-digit pincode');
  const pincodeHint = el('p', { class: 'reserve-flow-hint', 'aria-live': 'polite' });
  pincode.append(pincodeHint);

  const dealerButton = el(
    'button',
    {
      type: 'button',
      class: 'reserve-flow-select',
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      'aria-controls': 'rf-dealer-list',
      disabled: true,
    },
    el('span', { class: 'reserve-flow-select-value', text: 'Select dealership*' }),
    el('span', { class: 'reserve-flow-chevron', 'aria-hidden': 'true' }),
  );
  const dealerList = el('ul', {
    class: 'reserve-flow-listbox', id: 'rf-dealer-list', role: 'listbox', 'aria-label': 'Dealership', tabindex: '-1', hidden: true,
  });
  const dealerField = el(
    'div',
    { class: 'reserve-flow-field reserve-flow-field-dealer' },
    dealerButton,
    dealerList,
    el('p', { class: 'reserve-flow-hint', text: 'The first dealership is pre-selected. You can change it.' }),
  );

  const backBtn = el('button', {
    type: 'button', class: 'reserve-flow-btn is-outline', 'data-action': 'back', text: 'Go back',
  });
  const payBtn = el('button', {
    type: 'button', class: 'reserve-flow-btn', 'data-action': 'pay', disabled: true, text: 'Proceed to pay',
  });

  configureStep.append(
    configureHead,
    el(
      'div',
      { class: 'reserve-flow-config' },
      options.variant.length ? el('div', { class: 'reserve-flow-variant' }, el('p', { class: 'reserve-flow-label is-muted', text: variantLabel }), variantTabs) : null,
      el('div', { class: 'reserve-flow-colours' }, swatchGroup('exterior', 'Exterior Colour'), swatchGroup('interior', 'Interior Colour')),
      el('div', { class: 'reserve-flow-location' }, pincode, dealerField),
    ),
    el('div', { class: 'reserve-flow-actions' }, backBtn, payBtn),
    el('p', {
      class: 'reserve-flow-alert', role: 'alert', 'data-for': 'pay', hidden: true,
    }),
    legal.cloneNode(true),
  );

  /* ---------------- payment status ---------------- */
  const statusStep = (name, content, tone) => {
    const step = el('section', {
      class: 'reserve-flow-step reserve-flow-status', 'data-step': name, hidden: true,
    });
    const head = el('div', { class: 'reserve-flow-head' });
    if (content.tag) head.append(el('p', { class: `reserve-flow-tag is-${tone}`, text: content.tag }));
    if (content.heading) {
      head.append(el('h2', {}, ...cloneKids(content.heading)));
    }
    content.body.forEach((p) => { p.classList.add('reserve-flow-intro'); head.append(p); });
    step.append(head);
    if (content.button) {
      step.append(el('div', { class: 'reserve-flow-actions' }, el('button', {
        type: 'button', class: 'reserve-flow-btn', 'data-action': `${name}-retry`, text: content.button,
      })));
      step.append(el('p', { class: 'reserve-flow-alert', role: 'alert', hidden: true }));
    }
    if (content.note) {
      step.append(el('p', { class: 'reserve-flow-legal' }, ...cloneKids(content.note)));
    }
    return step;
  };
  const pendingStep = statusStep('pending', pending, 'warning');
  const failedStep = statusStep('failed', failed, 'error');

  const panel = el('div', { class: 'reserve-flow-panel' }, detailsStep, configureStep, pendingStep, failedStep);

  /* ---------------- reserved ---------------- */
  const reservedScreen = el('section', { class: 'reserve-flow-reserved', 'data-step': 'reserved', hidden: true });
  const reservedBg = imgOf('reserved');
  if (reservedBg) {
    const bg = createOptimizedPicture(reservedBg.src, '', false, [{ width: '1600' }]);
    bg.classList.add('reserve-flow-reserved-bg');
    reservedScreen.append(bg);
  }
  const reservedHero = el('div', { class: 'reserve-flow-reserved-hero' });
  if (reserved.heading) reservedHero.append(el('h2', { text: reserved.heading.textContent.trim() }));
  const reservedCar = imgOf('reserved-car');
  if (reservedCar) {
    const car = createOptimizedPicture(reservedCar.src, reservedCar.alt || '', false, [{ width: '1600' }]);
    car.classList.add('reserve-flow-reserved-car');
    reservedHero.append(car);
  }
  const reservedTitle = el('h3');
  const reservedBody = el('p');
  reservedScreen.append(reservedHero, el('div', { class: 'reserve-flow-reserved-text' }, reservedTitle, reservedBody));
  const reservedTitleTpl = reserved.subheading ? reserved.subheading.textContent.trim() : "You're in, {firstName}.";
  const reservedBodyNodes = joinParas(reserved.body);

  block.replaceChildren(media, panel, reservedScreen);

  // Universal Editor: the items (Reserve Content / Reserve Option) listed under the step, each
  // carrying its row's instrumentation, so they can be selected, edited, moved and added to
  if (block.hasAttribute('data-aue-resource')) {
    const authoredItems = itemRows.filter(({ row }) => row.hasAttribute('data-aue-resource'));
    const tray = el('ol', { class: 'reserve-flow-editor-items', 'aria-label': 'Reserve Flow items' });
    authoredItems.forEach(({ row, key, name }) => {
      const option = !!options[key];
      const type = option
        ? `${key.charAt(0).toUpperCase()}${key.slice(1)} option`
        : (CONTENT_LABELS[key] || 'Content (choose Content For)');
      const item = el(
        'li',
        { class: 'reserve-flow-editor-item' },
        el('span', { class: 'reserve-flow-editor-type', text: type }),
        option ? name : name.slice(0, 60),
      );
      moveInstrumentation(row, item);
      tray.append(item);
    });
    panel.append(tray);
  }

  /* ======================= behaviour ======================= */
  const state = {
    otpSent: false,
    verified: false,
    variant: options.variant[0] ? options.variant[0].name : '',
    exterior: options.exterior[0] ? options.exterior[0].name : '',
    interior: options.interior[0] ? options.interior[0].name : '',
    variantCode: options.variant[0] ? options.variant[0].code : '',
    exteriorCode: options.exterior[0] ? options.exterior[0].code : '',
    interiorCode: options.interior[0] ? options.interior[0].code : '',
    dealers: [],
    dealer: null,
  };
  const inputs = {
    firstName: form.elements.firstName,
    lastName: form.elements.lastName,
    mobile: form.elements.mobile,
    email: form.elements.email,
  };
  const getOtpBtn = form.querySelector('[data-action="get-otp"]');

  const showStep = (name) => {
    block.dataset.step = name;
    panel.querySelectorAll('.reserve-flow-step').forEach((s) => { s.hidden = s.dataset.step !== name; });
    reservedScreen.hidden = name !== 'reserved';
    // step 2 previews the chosen exterior colour; other steps show the hero car
    const chosen = configureStep.querySelector('[data-type="exterior"] [aria-checked="true"]');
    if (name === 'configure' && chosen && chosen.dataset.img) showCar(chosen.dataset.img);
    else if (defaultImg) showCar(defaultImg.src);
    if (name === 'reserved') {
      [media, panel].forEach((n) => { n.hidden = true; });
    } else {
      [media, panel].forEach((n) => { n.hidden = false; });
    }
    const focusTarget = block.querySelector(`[data-step="${name}"] h2`);
    if (focusTarget) {
      focusTarget.setAttribute('tabindex', '-1');
      focusTarget.focus({ preventScroll: true });
    }
    if (block.getBoundingClientRect().top < 0) block.scrollIntoView({ behavior: 'smooth' });
  };

  // a step change: the current step leaves (12px up, into a blur), the next arrives part by
  // part; the Reserved screen has its own entrance. The first step of a page shows at once
  // (the page's intro brings it in)
  let leaving = null;
  const setStep = (name, { animate = true } = {}) => {
    const prev = block.dataset.step;
    const from = prev && prev !== name && panel.querySelector(`.reserve-flow-step[data-step="${prev}"]:not([hidden])`);
    const arrive = () => {
      showStep(name);
      if (!animate || !prev || prev === name) return;
      if (name === 'reserved') {
        reservedIn({
          bg: reservedScreen.querySelector('.reserve-flow-reserved-bg'),
          car: reservedScreen.querySelector('.reserve-flow-reserved-car'),
          word: reservedScreen.querySelector('.reserve-flow-reserved-hero h2'),
          text: [...reservedScreen.querySelectorAll('.reserve-flow-reserved-text > *')],
        });
      } else {
        reveal(stepParts(panel.querySelector(`.reserve-flow-step[data-step="${name}"]`)));
      }
    };
    if (!animate || !from) {
      arrive();
      return;
    }
    const token = {};
    leaving = token;
    leave(from).then(() => { if (leaving === token) arrive(); });
  };

  /* ---- API ---- */
  const demo = getMetadata('reserve-api').trim() === 'demo';
  const base = resolveBase();
  const captcha = captchaLoader();
  // from otp-verify to booking/init; also kept with the order for this tab (sessionStorage)
  // until it expires, so Try again after a failed payment books again without a new OTP
  let verificationToken = null;
  let tokenExpires = 0;
  const phoneDigits = () => inputs.mobile.value.replace(/\D/g, '');
  // the showroom offered when a pincode has no dealership (placeholder defaultDealerShowroom)
  const defaultDealer = fetchPlaceholders()
    .then((p) => parseDefaultDealer(p.defaultDealerShowroom))
    .catch(() => null);

  const setBusy = (btn, busy, label) => {
    if (busy && !btn.classList.contains('is-busy')) btn.dataset.idleLabel = btn.textContent;
    btn.disabled = busy;
    btn.classList.toggle('is-busy', busy);
    if (label) btn.textContent = label;
  };

  const showAlert = (scope, message) => {
    const alert = scope.querySelector('.reserve-flow-alert');
    if (!alert) return;
    alert.textContent = message || '';
    alert.hidden = !message;
  };

  /* ---- validation ---- */
  // each returns the field's error message, or '' when it's valid
  const nameError = (name) => (raw) => {
    const value = raw.trim();
    if (!value) return MESSAGES[name].empty;
    if (!NAME_RE.test(value)) return MESSAGES.nameChars;
    if (value.length > NAME_MAX) return MESSAGES.nameLong;
    // the space doesn't count
    if (value.replace(/ /g, '').length < 2) return MESSAGES[name].short;
    return '';
  };
  const validators = {
    firstName: nameError('firstName'),
    lastName: nameError('lastName'),
    mobile: (v) => (MOBILE_RE.test(v.trim()) ? '' : MESSAGES.mobile),
    email: (v) => (EMAIL_RE.test(v.trim()) ? '' : MESSAGES.email),
  };
  // what typing or pasting keeps (the email is taken as typed)
  const cleaners = { firstName: cleanName, lastName: cleanName, mobile: cleanMobile };
  /**
   * Shows or clears a field's error: `invalid` is its message, or true to keep the authored one.
   */
  const setInvalid = (input, invalid) => {
    const wrap = input.closest('.reserve-flow-field');
    wrap.classList.toggle('has-error', !!invalid);
    const error = wrap.querySelector('.reserve-flow-error');
    if (typeof invalid === 'string' && error) error.textContent = invalid;
    if (invalid) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', error?.id || `rf-${input.name}-error`);
    } else {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  };
  const setBoxInvalid = (box, invalid) => {
    const error = form.querySelector(`#rf-${box.name}-error`);
    box.closest('.reserve-flow-consent').classList.toggle('has-error', invalid);
    error?.classList.toggle('is-shown', invalid);
    if (invalid) {
      box.setAttribute('aria-invalid', 'true');
      if (error) box.setAttribute('aria-describedby', error.id);
    } else {
      box.removeAttribute('aria-invalid');
      box.removeAttribute('aria-describedby');
    }
  };
  // a field to fix, in the middle of the screen (clear of the fixed header) and focused; still
  // within the tap, so phones open the keyboard
  const focusField = (control) => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    (control.closest('.reserve-flow-field, .reserve-flow-consent') || control)
      .scrollIntoView({ behavior: calm ? 'instant' : 'smooth', block: 'center' });
    control.focus({ preventScroll: true });
  };
  // on submit: every field and box, empty ones too, from the values in the page now (autofill
  // may not have sent an input event); the first invalid one, or null
  const validateAll = () => {
    let first = null;
    Object.entries(inputs).forEach(([name, input]) => {
      if (cleaners[name]) input.value = cleaners[name](input.value);
      const message = validators[name](input.value);
      setInvalid(input, message);
      if (message && !first) first = input;
    });
    consentBoxes().forEach((box) => {
      setBoxInvalid(box, !box.checked);
      if (!box.checked && !first) first = box;
    });
    return first;
  };

  /* ---- resend timer ---- */
  let locked = false; // too many wrong codes: the boxes and the resend are off
  let timerId = null;
  const stopTimer = () => { clearInterval(timerId); timerId = null; };
  const renderResend = (remaining) => {
    resendRow.replaceChildren();
    if (state.verified || locked) return;
    if (remaining > 0) {
      resendRow.append('Resend code in ', el('span', { class: 'reserve-flow-link', text: `${remaining} sec` }));
    } else {
      resendRow.append("Didn't get the code? ", el('button', {
        type: 'button', class: 'reserve-flow-link', 'data-action': 'resend', text: 'Resend code',
      }));
    }
  };
  const startTimer = (seconds = RESEND_SECONDS) => {
    stopTimer();
    let remaining = seconds;
    renderResend(remaining);
    timerId = setInterval(() => {
      remaining -= 1;
      renderResend(remaining);
      if (remaining <= 0) stopTimer();
    }, 1000);
  };

  /* ---- OTP ---- */
  const otpValue = () => otpBoxes.map((b) => b.value).join('');
  const setOtpState = (name, message = '') => {
    otpSection.dataset.state = name;
    otpStatus.textContent = message;
    otpStatus.hidden = !message;
    otpBoxes.forEach((b) => {
      b.classList.toggle('is-error', name === 'error');
      b.classList.toggle('is-verified', name === 'verified');
      b.readOnly = name === 'verified' || name === 'verifying';
      b.disabled = locked;
    });
  };
  /**
   * While a code is out for the number: the details, the consents and Get OTP can't be changed
   * (the number in the OTP intro changes the number, which unlocks them); once it's verified,
   * Continue is the button's and works.
   */
  const lockDetails = (on) => {
    form.classList.toggle('is-locked', on);
    Object.values(inputs).forEach((input) => {
      input.readOnly = on;
      if (on) input.tabIndex = -1;
      else input.removeAttribute('tabindex');
    });
    consentBoxes().forEach((box) => { box.disabled = on; });
    getOtpBtn.disabled = on && !state.verified;
  };
  const resetOtp = () => {
    stopTimer();
    locked = false;
    verificationToken = null;
    state.otpSent = false;
    state.verified = false;
    otpBoxes.forEach((b) => { b.value = ''; });
    setOtpState('empty');
    otpSection.hidden = true;
    getOtpBtn.textContent = 'Get OTP';
    block.classList.remove('is-verified');
    lockDetails(false);
  };
  const lockOtp = (message) => {
    locked = true;
    stopTimer();
    resendRow.replaceChildren();
    setOtpState('error', message);
  };

  // phones open the keyboard only for a focus made in the tap, not after the code request
  // returns: the tap focuses a hidden field, and the section opens (and takes the focus, the
  // keyboard staying up) only once the code is sent
  const keyHold = form.querySelector('.reserve-flow-keyhold');
  // it scrolls into view before it grows, so the browser aims at its open size
  const openOtp = () => {
    otpBoxes.forEach((b) => { b.value = ''; });
    setOtpState('empty');
    otpSection.hidden = false;
    otpBoxes[0].focus({ preventScroll: true });
    otpSection.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' });
    drawer(otpSection, [...otpSection.querySelectorAll(':scope > *')]);
  };

  let sending = false;
  const requestOtp = async (isResend = false) => {
    if (sending) return;
    sending = true;
    const opening = !isResend && otpSection.hidden;
    if (opening) {
      keyHold.value = '';
      keyHold.focus({ preventScroll: true });
    }
    showAlert(form, '');
    if (!isResend) setBusy(getOtpBtn, true);
    const done = () => {
      sending = false;
      setBusy(getOtpBtn, false);
      // a resend that fails keeps the code that is out, and the lock
      if (state.otpSent) lockDetails(true);
    };
    const fail = (code, data = {}) => {
      done();
      const message = errorText(code, data);
      if (code === 'INVALID_PHONE') {
        resetOtp();
        setInvalid(inputs.mobile, MESSAGES.mobile);
        focusField(inputs.mobile);
      } else if (opening || otpSection.hidden) {
        // the code wasn't sent: the section stays closed, the focus back on the button
        if (document.activeElement === keyHold) getOtpBtn.focus({ preventScroll: true });
        showAlert(form, message);
      } else if (['LOCKED', 'TOO_MANY_ATTEMPTS'].includes(code)) {
        lockOtp(message);
      } else {
        setOtpState('empty', message);
        if (code === 'RESEND_TOO_SOON' && data.retryAfter) startTimer(data.retryAfter);
        else renderResend(0);
      }
    };

    let captchaToken;
    if (!demo && captchaRequired()) {
      try {
        captchaToken = await captcha.token();
      } catch (e) {
        fail('CAPTCHA_FAILED');
        return;
      }
    }
    const res = demo
      ? await demoOtp.send()
      : await callApi(base, 'otp-send', {
        phone: phoneDigits(),
        ...(captchaToken ? { captchaToken } : {}),
      });
    if (res.code !== 'OTP_SENT') {
      fail(res.code, res.data);
      return;
    }
    done();
    locked = false;
    otpNumber.textContent = `+91 ${(res.data && res.data.maskedPhone) || phoneDigits()}`;
    state.otpSent = true;
    lockDetails(true);
    startTimer((res.data && res.data.resendAfter) || RESEND_SECONDS);
    if (opening) {
      openOtp();
      return;
    }
    otpBoxes.forEach((b) => { b.value = ''; });
    setOtpState('empty');
    otpBoxes[0].focus({ preventScroll: true });
  };

  let verifying = false;
  const tryVerify = async () => {
    const code = otpValue();
    if (code.length !== OTP_LENGTH || verifying || locked) return;
    verifying = true;
    setOtpState('verifying', 'Verifying your code...');
    const res = demo
      ? await demoOtp.verify(code)
      : await callApi(base, 'otp-verify', { phone: phoneDigits(), code });
    verifying = false;
    if (res.code === 'OTP_VERIFIED' && res.data && res.data.verificationToken) {
      stopTimer();
      verificationToken = res.data.verificationToken;
      tokenExpires = Date.now() + (Number(res.data.expiresIn) || 900) * 1000 - TOKEN_MARGIN_MS;
      state.verified = true;
      lockDetails(true);
      setOtpState('verified');
      otpStatus.hidden = false;
      otpStatus.replaceChildren(el('span', { class: 'reserve-flow-verified', text: 'Number verified' }));
      renderResend(0);
      getOtpBtn.textContent = 'Continue';
      block.classList.add('is-verified');
      reveal([otpStatus], { y: 6, duration: 0.45 });
      // as the prototype, the flow moves on by itself a moment later (Continue does the same)
      setTimeout(() => {
        if (state.verified && block.dataset.step === 'details') form.requestSubmit(getOtpBtn);
      }, 950);
      return;
    }
    const data = res.data || {};
    let message = errorText(res.code, data);
    if (res.code === 'INVALID_CODE' && Number.isInteger(data.attemptsRemaining)) {
      message += ` ${data.attemptsRemaining} attempt${data.attemptsRemaining === 1 ? '' : 's'} left.`;
    }
    if (['LOCKED', 'TOO_MANY_ATTEMPTS'].includes(res.code)) {
      lockOtp(message);
      return;
    }
    setOtpState('error', message);
    shake(otpSection.querySelector('.reserve-flow-otp-boxes'));
    if (res.code === 'CODE_EXPIRED') {
      stopTimer();
      renderResend(0);
    } else if (!timerId) {
      renderResend(0);
    }
  };

  // OS code autofill (iOS "From Messages", Android SMS) puts the whole code in one box:
  // spread the digits across the boxes from `start`
  const fillFrom = (start, raw) => {
    const digits = String(raw).replace(/\D/g, '').slice(0, OTP_LENGTH - start);
    if (!digits) return;
    [...digits].forEach((d, n) => { otpBoxes[start + n].value = d; });
    if (otpSection.dataset.state === 'error' && !locked) setOtpState('empty');
    (otpBoxes[start + digits.length] || otpBoxes[OTP_LENGTH - 1]).focus();
    tryVerify();
  };

  otpBoxes.forEach((box, i) => {
    // a box's digit is selected when it gets the focus, so typing replaces it (after a wrong
    // code the digits stay, in red, as the design shows)
    box.addEventListener('focus', () => box.select());
    box.addEventListener('input', () => {
      const digits = box.value.replace(/\D/g, '');
      if (digits.length > 1) {
        box.value = '';
        fillFrom(digits.length >= OTP_LENGTH ? 0 : i, digits);
        return;
      }
      box.value = digits;
      if (otpSection.dataset.state === 'error' && !locked) setOtpState('empty');
      if (box.value && i < OTP_LENGTH - 1) otpBoxes[i + 1].focus();
      tryVerify();
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && i > 0) otpBoxes[i - 1].focus();
    });
    box.addEventListener('paste', (e) => {
      e.preventDefault();
      if (box.readOnly) return;
      const digits = (e.clipboardData.getData('text') || '').replace(/\D/g, '');
      fillFrom(digits.length >= OTP_LENGTH ? 0 : i, digits);
    });
  });

  otpNumber.addEventListener('click', () => {
    resetOtp();
    focusField(inputs.mobile);
  });

  resendRow.addEventListener('click', (e) => {
    if (!e.target.closest('[data-action="resend"]')) return;
    requestOtp(true);
  });

  if (!demo && captchaRequired()) {
    inputs.mobile.addEventListener('focus', () => { captcha.load().catch(() => {}); }, { once: true });
  }
  consentBoxes().forEach((box) => box.addEventListener('change', () => {
    showAlert(form, '');
    if (box.checked) setBoxInvalid(box, false);
  }));

  Object.entries(inputs).forEach(([name, input]) => {
    input.addEventListener('input', () => {
      if (cleaners[name]) {
        const clean = cleaners[name](input.value);
        if (clean !== input.value) input.value = clean;
      }
      if (name === 'mobile' && state.otpSent) resetOtp();
      // re-checked as typed only once it shows an error, so the message goes when it's fixed
      if (input.closest('.has-error')) setInvalid(input, validators[name](input.value));
    });
    // on blur only once something was typed: tabbing past an empty field shows nothing
    input.addEventListener('blur', () => {
      if (input.value.trim()) setInvalid(input, validators[name](input.value));
    });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const invalid = validateAll();
    if (invalid) {
      focusField(invalid);
      return;
    }
    showAlert(form, '');
    if (state.verified && verificationToken) {
      setStep('configure');
      return;
    }
    requestOtp();
  });

  /* ---- configure ---- */
  const radioGroup = (group, onChange) => {
    const allRadios = () => [...group.querySelectorAll('[role="radio"]')];
    const radios = () => allRadios().filter((r) => !r.hidden);
    const select = (btn) => {
      allRadios().forEach((r) => {
        r.setAttribute('aria-checked', r === btn ? 'true' : 'false');
        r.tabIndex = r === btn ? 0 : -1;
      });
      onChange(btn);
    };
    radios().forEach((r) => { r.tabIndex = r.getAttribute('aria-checked') === 'true' ? 0 : -1; });
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('[role="radio"]');
      if (btn) select(btn);
    });
    group.addEventListener('keydown', (e) => {
      const list = radios();
      const idx = list.indexOf(document.activeElement);
      if (idx < 0) return;
      let next = null;
      if (['ArrowRight', 'ArrowDown'].includes(e.key)) next = list[(idx + 1) % list.length];
      if (['ArrowLeft', 'ArrowUp'].includes(e.key)) next = list[(idx - 1 + list.length) % list.length];
      if (next) {
        e.preventDefault();
        next.focus();
        select(next);
      }
    });
    return select;
  };

  /* the colours offered depend on the chosen variant (exterior and interior) and on the chosen
     exterior colour (interior); each lists them by name or code, empty meaning all */
  const exteriorGroup = configureStep.querySelector('.reserve-flow-colour[data-type="exterior"]');
  const interiorGroup = configureStep.querySelector('.reserve-flow-colour[data-type="interior"]');
  let selectExterior = null;
  let selectInterior = null;
  const keysOf = (btn) => (btn ? [btn.dataset.value, btn.dataset.code] : [])
    .filter(Boolean).map((v) => v.toLowerCase());
  const offered = (list, keys) => !list || list.split('|').some((a) => keys.includes(a));
  const chosenVariant = () => variantTabs.querySelector('[aria-checked="true"]');
  const filterInteriors = (exteriorBtn) => {
    if (!interiorGroup || !options.exterior.length) return;
    const ext = keysOf(exteriorBtn);
    const variant = keysOf(chosenVariant());
    const all = [...interiorGroup.querySelectorAll('[role="radio"]')];
    all.forEach((b) => {
      b.hidden = !offered(b.dataset.exteriors, ext)
        || (variant.length > 0 && !offered(b.dataset.variants, variant));
    });
    const available = all.filter((b) => !b.hidden);
    interiorGroup.hidden = !available.length;
    if (!available.length) {
      state.interior = '';
      state.interiorCode = '';
      return;
    }
    const current = all.find((b) => b.getAttribute('aria-checked') === 'true');
    // keep the shopper's interior if it is also offered with this exterior
    // (re-selecting also restores it after an exterior with no interiors)
    const same = current && (current.hidden
      ? available.find((b) => b.dataset.value === current.dataset.value)
      : current);
    selectInterior(same || available[0]);
  };

  // exterior colours offered with the chosen variant; the shopper's colour stays if offered
  const filterExteriors = (variantBtn) => {
    if (!exteriorGroup || !selectExterior) return;
    const variant = keysOf(variantBtn);
    const all = [...exteriorGroup.querySelectorAll('[role="radio"]')];
    all.forEach((b) => { b.hidden = variant.length > 0 && !offered(b.dataset.variants, variant); });
    const available = all.filter((b) => !b.hidden);
    exteriorGroup.hidden = !available.length;
    if (!available.length) {
      state.exterior = '';
      state.exteriorCode = '';
      showCar(defaultImg?.src);
      filterInteriors(null);
      return;
    }
    const current = all.find((b) => b.getAttribute('aria-checked') === 'true');
    selectExterior(current && !current.hidden ? current : available[0]);
  };

  radioGroup(variantTabs, (btn) => {
    state.variant = btn.dataset.value;
    state.variantCode = btn.dataset.code || '';
    filterExteriors(btn);
  });
  configureStep.querySelectorAll('.reserve-flow-colour').forEach((group) => {
    const { type } = group.dataset;
    const nameEl = group.querySelector('.reserve-flow-swatch-name');
    const select = radioGroup(group.querySelector('.reserve-flow-swatches'), (btn) => {
      state[type] = btn.dataset.value;
      state[`${type}Code`] = btn.dataset.code || '';
      nameEl.textContent = btn.dataset.value;
      if (type === 'exterior') {
        // a colour without a picture of its own shows the block's car (not the last colour's)
        showCar(btn.dataset.img || defaultImg?.src);
        filterInteriors(btn);
      }
    });
    if (type === 'interior') selectInterior = select;
    if (type === 'exterior') selectExterior = select;
  });
  filterExteriors(chosenVariant());
  filterInteriors(configureStep.querySelector('[data-type="exterior"] [aria-checked="true"]'));

  const refreshPay = () => { payBtn.disabled = !state.dealer; };
  const placeDealers = () => {
    if (dealerList.hidden) return;
    const box = dealerButton.getBoundingClientRect();
    const view = window.visualViewport?.height || window.innerHeight;
    const ceiling = document.querySelector('header .nav')?.getBoundingClientRect().bottom || 0;
    const below = view - box.bottom - LIST_GAP - LIST_EDGE;
    const above = box.top - Math.max(0, ceiling) - LIST_GAP - LIST_EDGE;
    dealerList.style.maxHeight = '';
    const wanted = Math.min(dealerList.scrollHeight, LIST_MAX);
    let up = false;
    if (wanted > below) up = wanted <= above || above > below;
    dealerList.classList.toggle('is-above', up);
    const room = up ? above : below;
    dealerList.style.maxHeight = `${Math.round(Math.max(LIST_MIN, Math.min(LIST_MAX, room)))}px`;
  };
  const closeDealers = () => {
    dealerList.hidden = true;
    dealerButton.setAttribute('aria-expanded', 'false');
    window.removeEventListener('scroll', placeDealers);
    window.removeEventListener('resize', placeDealers);
  };
  const selectDealer = (dealer) => {
    state.dealer = dealer;
    dealerButton.querySelector('.reserve-flow-select-value').textContent = dealer
      ? dealer.name : 'Select dealership*';
    dealerList.querySelectorAll('[role="option"]').forEach((o) => {
      o.setAttribute('aria-selected', dealer && o.dataset.id === dealer.id ? 'true' : 'false');
    });
    refreshPay();
  };
  const openDealers = () => {
    if (dealerButton.disabled) return;
    dealerList.hidden = false;
    placeDealers();
    dropIn(dealerList);
    dealerButton.setAttribute('aria-expanded', 'true');
    window.addEventListener('scroll', placeDealers, { passive: true });
    window.addEventListener('resize', placeDealers, { passive: true });
    const current = dealerList.querySelector('[aria-selected="true"]') || dealerList.firstElementChild;
    if (current) current.focus({ preventScroll: true });
    current?.scrollIntoView({ block: 'nearest' });
  };

  dealerButton.addEventListener('click', () => {
    if (dealerList.hidden) openDealers(); else closeDealers();
  });
  dealerList.addEventListener('click', (e) => {
    const opt = e.target.closest('[role="option"]');
    if (!opt) return;
    selectDealer(state.dealers.find((d) => d.id === opt.dataset.id));
    closeDealers();
    dealerButton.focus();
  });
  dealerList.addEventListener('keydown', (e) => {
    const list = [...dealerList.children];
    const idx = list.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      list[(idx + step + list.length) % list.length].focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (list[idx]) list[idx].click();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      closeDealers();
      if (e.key === 'Escape') dealerButton.focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (!dealerField.contains(e.target)) closeDealers();
  });

  const pincodeInput = pincode.querySelector('input');
  let lookupId = 0;
  pincodeInput.addEventListener('input', async () => {
    pincodeInput.value = pincodeInput.value.replace(/\D/g, '').slice(0, 6);
    setInvalid(pincodeInput, false);
    pincodeHint.textContent = '';
    if (pincodeInput.value.length < 6) {
      state.dealers = [];
      dealerList.replaceChildren();
      dealerButton.disabled = true;
      selectDealer(null);
      return;
    }
    lookupId += 1;
    const id = lookupId;
    pincodeHint.textContent = 'Finding dealerships near you...';
    const result = await findDealers(pincodeInput.value, demo);
    if (id !== lookupId) return;
    if (result && result.error) {
      pincodeHint.textContent = "We couldn't look up dealerships just now. Please try again.";
      // not the last pincode's dealership
      state.dealers = [];
      dealerList.replaceChildren();
      dealerButton.disabled = true;
      selectDealer(null);
      return;
    }
    let found = result && result.dealers.length ? result : null;
    // a valid pincode with no dealership: the default showroom takes the reservation
    const fallback = !found && PINCODE_RE.test(pincodeInput.value) ? await defaultDealer : null;
    if (id !== lookupId) return;
    if (fallback) found = { dealers: [fallback], fallback: true };
    if (!found) {
      pincodeHint.textContent = '';
      setInvalid(pincodeInput, true);
      return;
    }
    pincodeHint.textContent = found.fallback
      ? `No dealership found near ${pincodeInput.value} yet. ${fallback.name} will take your reservation.`
      : `${[found.city, `${found.total} ${found.total === 1 ? 'dealership' : 'dealerships'} found near ${pincodeInput.value}`].filter(Boolean).join(' · ')}`;
    state.dealers = found.dealers;
    dealerList.replaceChildren(...found.dealers.map((d) => el(
      'li',
      {
        role: 'option', tabindex: '-1', 'data-id': d.id, 'aria-selected': 'false',
      },
      el('span', { text: d.name }),
      d.area && el('span', { class: 'reserve-flow-distance', text: d.area }),
    )));
    dealerButton.disabled = false;
    selectDealer(found.dealers[0]);
  });

  backBtn.addEventListener('click', () => {
    resetOtp();
    setStep('details');
  });

  const orderFromState = () => ({
    firstName: inputs.firstName.value.trim(),
    lastName: inputs.lastName.value.trim(),
    email: inputs.email.value.trim(),
    mobile: phoneDigits(),
    variant: state.variant,
    variantCode: state.variantCode,
    exterior: state.exterior,
    exteriorCode: state.exteriorCode,
    interior: state.interior,
    interiorCode: state.interiorCode,
    // kept with the order: the status page (Try again) has no Model Line of its own
    modelLine,
    pincode: pincodeInput.value,
    // the default showroom (no dealership near the pincode) is sent as no dealer
    dealer: state.dealer && !state.dealer.isDefault ? state.dealer.id : '',
    dealerName: state.dealer && !state.dealer.isDefault ? state.dealer.name : '',
    dealerDefault: !!state.dealer?.isDefault,
    ...(form.elements.marketingConsent
      ? { marketingConsent: form.elements.marketingConsent.checked } : {}),
  });

  /**
   * The booking/init request, all from the order (so Try again can send it again): the API
   * takes the amount from its product master.
   */
  const bookingBody = (order, token = verificationToken) => {
    const query = new URLSearchParams(window.location.search);
    const stored = getAttribution();
    const utm = {};
    Object.entries(UTM_PARAMS).forEach(([key, param]) => {
      const value = query.get(param) || stored[ATTRIBUTION_KEYS[key]];
      if (value) utm[key] = value;
    });
    return {
      productInfo: {
        modelLine: order.modelLine || modelLine,
        variant: order.variantCode || order.variant,
        colorCode: order.exteriorCode || order.exterior,
        interiorCode: order.interiorCode || order.interior,
      },
      mobile: order.mobile,
      verificationToken: token,
      firstMiddleName: order.firstName,
      lastName: order.lastName,
      email: order.email,
      pinCode: order.pincode,
      // none with the default showroom
      ...(order.dealer ? { dealerCodeSalesUnit: order.dealer } : {}),
      ...(order.dealer && order.dealerName ? { dealerName: order.dealerName.slice(0, 255) } : {}),
      privacyConsent: true,
      // the second consent covers marketing, personalisation and event invites
      ...('marketingConsent' in order ? {
        marketingConsent: order.marketingConsent,
        personalization: order.marketingConsent,
        modelEventInvites: order.marketingConsent,
      } : {}),
      preReserve: true,
      ...utm,
    };
  };

  /** Back to the first step to verify the number again (the verification can't be reused). */
  const backToVerify = (message) => {
    resetOtp();
    setStep('details');
    showAlert(form, message);
  };

  /* ---- status screens ---- */
  const fillReserved = (order) => {
    const title = order.firstName
      ? reservedTitleTpl.replace('{firstName}', order.firstName)
      : reservedTitleTpl.replace(/,?\s*\{firstName\}/, '');
    reservedTitle.textContent = title;
    // the authored text with {email} as the buyer's email (text only), or without it
    const nodes = reservedBodyNodes.map((n) => n.cloneNode(true));
    const holder = el('span', {}, ...nodes);
    const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    texts.filter((t) => t.data.includes('{email}')).forEach((t) => {
      if (!order.email) {
        t.data = t.data.replace(/\s*to\s*\{email\}/, '').replace('{email}', '');
        return;
      }
      const [before, ...after] = t.data.split('{email}');
      t.replaceWith(before, el('span', { class: 'reserve-flow-highlight', text: order.email }), after.join('{email}'));
    });
    reservedBody.replaceChildren(...holder.childNodes);
  };

  /** The Transaction ID as the booking reference, on each status screen. */
  const showReference = (id) => {
    if (!isTransactionId(id)) return;
    [pendingStep, failedStep, reservedScreen.querySelector('.reserve-flow-reserved-text')].forEach((host) => {
      if (!host) return;
      const target = host.querySelector(':scope > .reserve-flow-head') || host;
      const found = target.querySelector(':scope > .reserve-flow-reference');
      if (found) found.remove();
      const copied = el('span', { class: 'reserve-flow-copied', 'aria-live': 'polite' });
      const copy = el('button', {
        type: 'button', class: 'reserve-flow-copy', 'aria-label': 'Copy booking reference', title: 'Copy',
      });
      copy.addEventListener('click', () => copyText(id).then((ok) => {
        copy.classList.toggle('is-copied', ok);
        copied.textContent = ok ? 'Copied' : '';
        clearTimeout(copy.copiedTimer);
        copy.copiedTimer = setTimeout(() => {
          copy.classList.remove('is-copied');
          copied.textContent = '';
        }, COPIED_MS);
      }));
      target.append(el('p', { class: 'reserve-flow-reference' }, 'Booking reference: ', el('strong', { text: id }), copy, copied));
    });
  };

  // the journey's result (demo mode): on to the status page
  const showStatus = (status) => {
    statusUrl(status, readOrder().transactionId).then((url) => window.location.assign(url));
  };

  // back from PayU with the browser's Back (the back-forward cache): Proceed to pay or Try
  // again still read "Redirecting to PayU..."
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    const active = media.querySelector('.reserve-flow-car.is-active');
    if (active) ensureCar(active);
    block.querySelectorAll('.reserve-flow-btn.is-busy').forEach((btn) => {
      setBusy(btn, false, btn.dataset.idleLabel);
    });
    refreshPay();
  });

  payBtn.addEventListener('click', async () => {
    if (!demo && !verificationToken) {
      backToVerify('Please verify your mobile number again to continue to payment.');
      return;
    }
    const order = orderFromState();
    saveOrder(order);
    showAlert(configureStep, '');
    const label = payBtn.textContent;
    setBusy(payBtn, true, 'Processing...');
    if (demo) {
      const { status } = await demoPayment(order);
      setBusy(payBtn, false, label);
      showStatus(status);
      return;
    }
    try {
      const data = await createBooking(base, bookingBody(order));
      saveOrder({
        ...order, transactionId: data.transactionId, token: verificationToken, tokenExpires,
      });
      setBusy(payBtn, true, 'Redirecting to PayU...');
      await redirectToPayU(data);
    } catch (err) {
      setBusy(payBtn, false, label);
      if (REVERIFY.includes(err.code)) {
        backToVerify(errorText(err.code));
        return;
      }
      showAlert(configureStep, err.code
        ? errorText(err.code, err.data)
        : "We couldn't start the payment. Please check your connection and try again.");
    }
  });

  const UNREACHABLE = "We couldn't check your payment just now. Please try again in a moment.";

  // the status page's display of an answer from the booking API (set in the initial state)
  let display = () => {};
  let polls = 0;
  let knownId = '';

  /** Retry on the pending screen: the API's answer now. */
  const refreshStatus = async (btn) => {
    const label = btn.textContent;
    setBusy(btn, true, 'Checking...');
    showAlert(pendingStep, '');
    polls = 0;
    try {
      const data = demo ? await demoPayment() : await getBookingStatus(base, knownId);
      setBusy(btn, false, label);
      display(data);
    } catch (err) {
      setBusy(btn, false, label);
      showAlert(pendingStep, UNREACHABLE);
    }
  };

  pendingStep.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="pending-retry"]');
    if (btn) refreshStatus(btn);
  });

  /** The form filled in from an order: the details, the car, the pincode and dealership. */
  const restoreOrder = (order) => {
    Object.keys(inputs).forEach((k) => { if (order[k]) inputs[k].value = order[k]; });
    // given for this reservation, before the payment that failed
    consentBoxes().forEach((box) => {
      box.checked = box.name !== 'marketingConsent' || order.marketingConsent !== false;
    });
    ['variant', 'exterior', 'interior'].forEach((key) => {
      if (!order[key]) return;
      const btn = [...configureStep.querySelectorAll('[role="radio"]')]
        .find((r) => r.dataset.value === order[key] && !r.hidden
          && (!order[`${key}Code`] || r.dataset.code === order[`${key}Code`])
          && (key === 'variant' ? r.closest('.reserve-flow-tabs') : r.closest(`[data-type="${key}"]`)));
      if (btn) btn.click();
    });
    if (order.pincode) {
      pincodeInput.value = order.pincode;
      pincodeInput.dispatchEvent(new Event('input'));
      const waitForDealers = setInterval(() => {
        if (!state.dealers.length) return;
        clearInterval(waitForDealers);
        const saved = state.dealers.find((d) => d.id === order.dealer
          || (order.dealerDefault && d.isDefault));
        if (saved) selectDealer(saved);
      }, 100);
      setTimeout(() => clearInterval(waitForDealers), 5000);
    }
  };

  const REFILL_MESSAGE = 'Your details are filled in. Please verify your mobile number again to pay.';

  /** Try again: a new booking from the saved order and its verification, straight to PayU. */
  const payAgain = async (btn) => {
    const saved = readOrder();
    showAlert(failedStep, '');
    setBusy(btn, true, 'Processing...');
    if (demo) {
      const { status } = await demoPayment(saved);
      setBusy(btn, false, btn.dataset.idleLabel);
      showStatus(status);
      return;
    }
    const usable = saved.token && saved.tokenExpires > Date.now() && saved.mobile
      && (saved.dealer || saved.dealerDefault);
    if (usable) {
      try {
        const data = await createBooking(base, bookingBody(saved, saved.token));
        saveOrder({ ...saved, transactionId: data.transactionId });
        setBusy(btn, true, 'Redirecting to PayU...');
        await redirectToPayU(data);
        return;
      } catch (err) {
        if (!REVERIFY.includes(err.code)) {
          setBusy(btn, false, btn.dataset.idleLabel);
          showAlert(failedStep, err.code
            ? errorText(err.code, err.data)
            : "We couldn't start the payment. Please check your connection and try again.");
          return;
        }
      }
    }
    // the verification is used or has expired: the form again, filled in, for a new OTP
    const { token, tokenExpires: expired, ...order } = saved;
    if (statusPage) {
      saveOrder({ ...order, refill: true });
      window.location.assign(journey || '/');
      return;
    }
    setBusy(btn, false, btn.dataset.idleLabel);
    saveOrder(order);
    restoreOrder(order);
    backToVerify(REFILL_MESSAGE);
  };

  failedStep.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="failed-retry"]');
    if (btn && !btn.disabled) payAgain(btn);
  });

  /* ---- initial state ----
   * PayU returns via the booking service to the status page,
   * /status?payment=<pending|success|failed>&transactionId=<id>. Its Reserve Status block asks
   * the booking API about the transaction and shows the screen of the confirmed status:
   * changing ?payment= in the address changes nothing. In demo mode ?payment= picks the
   * screen. */
  setOtpState('empty');
  const params = new URLSearchParams(window.location.search);
  const returned = params.get('payment');
  const returnedId = params.get('transactionId') || params.get('txnid') || '';
  const txnid = isTransactionId(returnedId) ? returnedId : '';
  const editing = !!document.querySelector('[data-aue-resource]');
  // the page's arrival: the car panel, the car, the price card and the step (or the Reserved
  // screen's own entrance)
  const arrive = () => {
    const firstStep = block.dataset.step;
    if (firstStep === 'reserved') {
      reservedIn({
        bg: reservedScreen.querySelector('.reserve-flow-reserved-bg'),
        car: reservedScreen.querySelector('.reserve-flow-reserved-car'),
        word: reservedScreen.querySelector('.reserve-flow-reserved-hero h2'),
        text: [...reservedScreen.querySelectorAll('.reserve-flow-reserved-text > *')],
      });
    } else if (firstStep) {
      intro({
        media,
        car: media.querySelector('.reserve-flow-car.is-active'),
        price: media.querySelector('.reserve-flow-price'),
        parts: stepParts(panel.querySelector(`.reserve-flow-step[data-step="${firstStep}"]`)),
      });
    }
  };
  glitchButtons(block, '.reserve-flow-btn');

  if (statusPage) {
    let shown = false;
    let pollTimer = null;
    // a pending payment is checked again every few seconds, for about two minutes
    const schedulePoll = () => {
      clearTimeout(pollTimer);
      if (demo || !knownId || polls >= POLL_MAX) return;
      pollTimer = setTimeout(async () => {
        polls += 1;
        try {
          display(await getBookingStatus(base, knownId));
        } catch (e) {
          schedulePoll();
        }
      }, POLL_MS);
    };
    display = (result) => {
      const status = normaliseStatus(result.status);
      showReference(result.transactionId || knownId);
      if (status === 'success') {
        const id = result.transactionId || knownId || '';
        const order = { ...readReserved(id), ...readOrder(), ...result };
        fillReserved(order);
        // the name and email stay for a reload; the rest of the order goes
        if (demo || isTransactionId(id)) {
          saveReserved({ transactionId: id, firstName: order.firstName, email: order.email });
        }
        clearOrder();
      }
      // the first answer arrives with the page's entrance, a later one (Retry) as a step change
      setStep(status === 'success' ? 'reserved' : status, { animate: shown });
      showAlert(pendingStep, result.unreachable ? UNREACHABLE : '');
      block.style.visibility = '';
      if (!shown) arrive();
      shown = true;
      if (status === 'pending') schedulePoll();
      else clearTimeout(pollTimer);
    };

    const known = txnid || readOrder().transactionId || '';
    if (editing) {
      // authors see the pending screen (every screen's text is in the block's fields)
      setStep('pending');
    } else if (!demo && isTransactionId(known)) {
      // hidden until the API answers; an unreachable API reads as pending (don't pay again)
      knownId = known;
      block.style.visibility = 'hidden';
      saveOrder({ ...readOrder(), transactionId: known });
      getBookingStatus(base, known)
        .catch((err) => {
          if (['BOOKING_NOT_FOUND', 'INVALID_PAYLOAD'].includes(err.code)) {
            // not a booking: back to the journey
            window.location.replace(journey || '/');
            return new Promise(() => {});
          }
          return { status: 'pending', unreachable: true };
        })
        .then(display);
    } else if (demo) {
      // demo mode: ?payment= (success, pending or failed) picks the screen
      display({ status: normaliseStatus(returned || 'pending') });
    } else {
      // no transaction to check: back to the journey
      window.location.replace(journey || '/');
    }
    return;
  }

  if (editing) {
    block.dataset.step = 'details';
  } else if (txnid) {
    // back from PayU on the journey itself: on to the status page, which confirms it
    saveOrder({ ...readOrder(), transactionId: txnid });
    statusUrl(returned ? normaliseStatus(returned) : '', txnid).then((url) => window.location.replace(url));
    return;
  } else if (demo && returned) {
    // demo mode: ?payment= opens the status page with that screen
    statusUrl(normaliseStatus(returned)).then((url) => window.location.replace(url));
    return;
  } else {
    block.dataset.step = 'details';
    // Try again after a failed payment whose verification had gone: the form filled in once
    const saved = readOrder();
    if (saved.refill) {
      const { refill, ...order } = saved;
      saveOrder(order);
      restoreOrder(order);
      showAlert(form, REFILL_MESSAGE);
    }
  }
  if (!editing) arrive();

  // the media column is 100vh tall; while the header is still on screen, lift
  // the price card by the amount of the column hidden below the fold
  const updateOffset = () => {
    const top = Math.max(0, Math.round(media.getBoundingClientRect().top));
    block.style.setProperty('--rf-header-offset', `${top}px`);
  };
  new ResizeObserver(updateOffset).observe(media);
  window.addEventListener('scroll', updateOffset, { passive: true });
  window.addEventListener('resize', updateOffset, { passive: true });
  window.addEventListener('pagehide', stopTimer, { once: true });
}
