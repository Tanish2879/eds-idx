// Register Form "Experience Center" style, loaded by register-form.js only when the style is
// used: a visit booking in four steps, beside the centre's photo (step 1), then a map of the
// chosen centre: 1 the centre (Centres field), 2 a date and a time (Time Slots field), 3 the
// visitor's details (the form's own fields and checks), 4 a review. Confirm booking shows the
// confirmation pop-up (Request Sent Pop-up's heading); nothing is sent yet, as there is no
// booking service to send it to.

const STEPS = 4;
const DEFAULT_SLOTS = '10:00 AM, 10:30 AM, 11:00 AM, 11:30 AM, 12:00 PM, 12:30 PM, 2:00 PM, 2:30 PM, 3:00 PM, 3:30 PM, 4:00 PM, 4:30 PM';
// a slot this soon (or already gone) can't be booked today
const LEAD_MINUTES = 30;
const MODAL_OPEN = 'is-modal-open'; // pauses the section snap (scripts/section-snap.js)

// "10:30 AM" → minutes after midnight
const minutesOf = (time) => {
  const [, h, m, half] = time.match(/(\d{1,2})[:.](\d{2})\s*([AP])?/i) || [];
  if (!h) return NaN;
  const hours = (Number(h) % 12) + (/p/i.test(half || '') ? 12 : 0);
  return hours * 60 + Number(m);
};
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const mobileLabel = (digits) => (digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits);

/**
 * The Centres field: a paragraph per centre, its name in bold, then its address and hours;
 * after a line break, the full address the map finds (else the first line's).
 * @param {Element|null} cell
 * @returns {Array<{name: string, line: string, address: string}>}
 */
function readCentres(cell) {
  return [...(cell?.querySelectorAll('p') || [])].map((p) => {
    const name = p.querySelector('strong, b')?.textContent.trim() || '';
    const parts = [''];
    p.childNodes.forEach((node) => {
      if (node.nodeName === 'BR') parts.push('');
      else if (!node.matches?.('strong, b')) parts[parts.length - 1] += node.textContent;
    });
    const [line = '', address = ''] = parts.map((t) => t.trim());
    return { name, line, address: address || line.split('. ')[0] };
  }).filter((c) => c.name);
}

/**
 * @param {Element} block the register form
 * @param {object} ctx built by register-form.js
 */
export default function decorateExperience(block, {
  form, fields, ph, createEl, requestSent, centres, slots, setAfterFieldsValid,
}) {
  const content = block.querySelector(':scope > .content');
  const media = block.querySelector(':scope > .media');
  const notice = content.querySelector(':scope > .notice');
  const list = readCentres(centres);
  const times = (slots || DEFAULT_SLOTS).split(',').map((t) => t.trim()).filter(Boolean);
  const id = (name) => `${block.id || 'register-form'}-xc-${name}`;
  const suffix = ph('registerFormXcCentreSuffix', 'Experience Centre');

  const head = (n, title) => createEl(
    'div',
    { class: 'step-head' },
    createEl('h3', { class: 'step-title', id: id(`step-${n}`), tabindex: '-1' }, title),
    createEl('p', { class: 'step-count' }, createEl('b', {}, String(n)), `/${STEPS}`),
  );
  const button = (className, text) => createEl('button', { type: 'button', class: className }, text);
  const actions = (...buttons) => createEl('div', { class: 'actions' }, ...buttons);
  // a choice of radios with its error line (the form's own .field / .error look)
  const choice = (className, labelId, errorText, ...items) => createEl(
    'div',
    {
      class: `field choice ${className}`, role: 'radiogroup', 'aria-labelledby': labelId, 'aria-describedby': id(`${className}-error`),
    },
    ...items,
    createEl('p', { class: 'error', id: id(`${className}-error`) }, errorText),
  );
  const radio = (name, value, ...label) => createEl(
    'label',
    { class: `option ${name}-option` },
    createEl('input', {
      class: 'option-input', type: 'radio', name: `xc-${name}`, value,
    }),
    ...label,
  );

  // --- 1: the centre ---
  const centreChoice = choice(
    'centres',
    id('step-1'),
    ph('registerFormXcCentreRequired', 'Choose a centre'),
    ...list.map((c, i) => radio(
      'centre',
      String(i),
      createEl('span', { class: 'option-name' }, c.name),
      createEl('span', { class: 'option-line' }, c.line),
      createEl('span', { class: 'option-mark', 'aria-hidden': 'true' }),
    )),
  );
  const toWhen = button('submit', ph('registerFormXcContinue', 'Continue'));
  const stepCentre = createEl(
    'section',
    { class: 'step', 'data-step': '1' },
    head(1, ph('registerFormXcCentreTitle', 'Which centre suits you?')),
    centreChoice,
    actions(toWhen),
  );

  // --- 2: the date and a time ---
  const now = new Date();
  const date = createEl('input', {
    class: 'input date', id: id('date'), type: 'date', name: 'xc-date', min: isoDate(now), required: true,
  });
  const slotChoice = choice(
    'slots',
    id('slots-label'),
    ph('registerFormXcSlotRequired', 'Choose a time'),
    ...times.map((t) => radio('slot', t, createEl('span', { class: 'option-name' }, t))),
  );
  const backToCentre = button('back-step', ph('registerFormBack', 'Back'));
  const toDetails = button('submit', ph('registerFormXcContinue', 'Continue'));
  const stepWhen = createEl(
    'section',
    { class: 'step', 'data-step': '2' },
    head(2, ph('registerFormXcWhenTitle', 'When works for you?')),
    createEl('label', { class: 'label', for: id('date') }, ph('registerFormXcDate', 'Date')),
    createEl('div', { class: 'field date-field' }, date),
    createEl('p', { class: 'label', id: id('slots-label') }, ph('registerFormXcSlots', 'Available slots')),
    slotChoice,
    actions(backToCentre, toDetails),
  );

  // --- 3: the details (the form's own screen: names, email, mobile, consent) ---
  const fieldsScreen = form.querySelector('[data-screen="fields"]');
  // no pincode here: the field goes, and with it its check (register-form.js skips missing ones)
  fields.pincode?.closest('.field')?.remove();
  delete fields.pincode;
  fieldsScreen.prepend(head(3, ph('registerFormXcAboutTitle', 'Tell us about you')));
  const review = fieldsScreen.querySelector('.submit');
  review.textContent = ph('registerFormXcReview', 'Review booking');
  const backToWhen = button('back-step', ph('registerFormBack', 'Back'));
  const detailsActions = actions(backToWhen, review);
  fieldsScreen.querySelector('.status')?.before(detailsActions);
  if (notice) detailsActions.before(notice);
  form.classList.add('step');
  form.dataset.step = '3';

  // --- 4: the review ---
  const summary = createEl('dl', { class: 'summary' });
  const backToDetails = button('back-step', ph('registerFormBack', 'Back'));
  const confirm = button('submit', ph('registerFormXcConfirm', 'Confirm booking'));
  const stepReview = createEl(
    'section',
    { class: 'step', 'data-step': '4' },
    head(4, ph('registerFormXcReviewTitle', 'Check your booking')),
    summary,
    notice ? notice.cloneNode(true) : null,
    actions(backToDetails, confirm),
  );

  const stepEls = [stepCentre, stepWhen, form, stepReview];
  const steps = createEl('div', { class: 'steps' });
  form.before(steps);
  steps.append(...stepEls);

  // --- the map of the chosen centre (steps 2 to 4), over the photo ---
  const mapName = createEl('p', { class: 'map-name' });
  const mapAddress = createEl('p', { class: 'map-address' });
  const map = createEl(
    'div',
    { class: 'map' },
    createEl('div', { class: 'map-card' }, mapName, mapAddress),
    createEl('span', { class: 'map-pin', 'aria-hidden': 'true' }),
  );
  media?.append(map);
  let frame = null;

  const centre = () => list[Number(stepCentre.querySelector('input:checked')?.value)] || null;
  const slot = () => slotChoice.querySelector('input:checked')?.value || '';
  const centreName = (c) => `${c.name} ${suffix}`;
  const showMap = () => {
    const c = centre();
    if (!c) return;
    mapName.textContent = centreName(c);
    mapAddress.textContent = c.address;
    // Google's own embed (no key): loaded once a centre is chosen, moved on as it changes
    const src = `https://maps.google.com/maps?q=${encodeURIComponent(c.address)}&z=14&output=embed`;
    if (!frame) {
      frame = createEl('iframe', {
        class: 'map-frame', title: centreName(c), loading: 'lazy', referrerpolicy: 'no-referrer-when-downgrade',
      });
      map.prepend(frame);
    }
    if (frame.getAttribute('src') !== src) frame.src = src;
    frame.title = centreName(c);
  };

  // the times already gone (or too soon) on the chosen day can't be picked
  const refreshSlots = () => {
    const today = date.value === isoDate(new Date());
    const soonest = new Date().getHours() * 60 + new Date().getMinutes() + LEAD_MINUTES;
    slotChoice.querySelectorAll('input').forEach((input) => {
      input.disabled = today && minutesOf(input.value) <= soonest;
      if (input.disabled) input.checked = false;
    });
  };
  // the first day with a time left: today, else tomorrow
  const last = Math.max(...times.map(minutesOf));
  const first = new Date(now);
  const soonestToday = now.getHours() * 60 + now.getMinutes() + LEAD_MINUTES;
  if (soonestToday >= last) first.setDate(first.getDate() + 1);
  date.value = isoDate(first);
  refreshSlots();
  date.addEventListener('change', () => {
    if (!date.value || date.value < date.min) date.value = date.min;
    refreshSlots();
  });

  const when = () => {
    const [y, m, d] = date.value.split('-').map(Number);
    const day = new Date(y, m - 1, d);
    const weekday = day.toLocaleDateString('en-GB', { weekday: 'long' });
    const rest = day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    return `${weekday}, ${rest}, ${slot()}`;
  };
  const where = (c) => [centreName(c), ...c.address.split(',').map((x) => x.trim()).slice(0, 2)].join(', ');
  const name = () => [fields.firstname, fields.lastname].map((el) => el?.value.trim() || '')
    .join(' ').trim();
  const contact = () => {
    const digits = fields.mobile?.value.replace(/\D/g, '') || '';
    return [digits ? `+91 ${mobileLabel(digits)}` : '', fields.email?.value.trim() || ''].filter(Boolean).join(', ');
  };
  const rows = (dl, entries) => dl.replaceChildren(...entries.filter(([, v]) => v)
    .flatMap(([term, value]) => [createEl('dt', {}, term), createEl('dd', {}, value)]));
  const centreTerm = ph('registerFormXcCentreTerm', 'Centre');
  const whenTerm = ph('registerFormXcWhenTerm', 'Date and time');

  // --- moving between the steps: the one showing slides in, the others wait either side ---
  let step = 1;
  const go = (to, focus = true) => {
    step = to;
    stepEls.forEach((el, i) => {
      el.classList.toggle('is-active', i + 1 === step);
      el.classList.toggle('is-before', i + 1 < step);
      el.inert = i + 1 !== step;
    });
    block.dataset.step = String(step);
    block.classList.toggle('is-map', step > 1);
    if (step > 1) showMap();
    if (step === 4) {
      const c = centre();
      rows(summary, [
        [centreTerm, c && where(c)],
        [whenTerm, when()],
        [ph('registerFormXcNameTerm', 'Name'), name()],
        [ph('registerFormXcContactTerm', 'Contact'), contact()],
      ]);
    }
    if (focus) stepEls[step - 1].querySelector('.step-title')?.focus({ preventScroll: true });
  };
  const check = (group, ok) => {
    group.classList.toggle('has-error', !ok);
    if (!ok) group.querySelector('input:not(:disabled)')?.focus();
    return ok;
  };
  [centreChoice, slotChoice].forEach((group) => group.addEventListener('change', () => group.classList.remove('has-error')));

  toWhen.addEventListener('click', () => { if (check(centreChoice, !!centre())) go(2); });
  backToCentre.addEventListener('click', () => go(1));
  toDetails.addEventListener('click', () => { if (check(slotChoice, !!slot())) go(3); });
  backToWhen.addEventListener('click', () => go(2));
  // the form's own checks pass: on to the review (instead of the OTP)
  setAfterFieldsValid(() => go(4));
  backToDetails.addEventListener('click', () => go(3));

  // --- the confirmation pop-up ---
  const titleId = id('done-title');
  const sent = createEl('p', { class: 'modal-sub' });
  const ref = createEl('p', { class: 'modal-sub' });
  const doneRows = createEl('dl', { class: 'summary' });
  const calendar = button('back-step', ph('registerFormXcCalendar', 'Add to calendar'));
  const done = button('submit', ph('registerFormBookingDone', 'Done'));
  const title = requestSent?.querySelector('h1, h2, h3, h4, h5, h6')?.textContent.trim()
    || ph('registerFormXcDoneTitle', 'See you at the centre');
  const dialog = createEl(
    'dialog',
    { class: 'modal', 'aria-labelledby': titleId },
    createEl('h3', { class: 'modal-title', id: titleId }, title),
    sent,
    ref,
    doneRows,
    actions(calendar, done),
  );
  block.append(dialog);
  const root = document.documentElement;
  const close = () => {
    dialog.close();
    root.classList.remove(MODAL_OPEN);
  };

  confirm.addEventListener('click', () => {
    const email = fields.email?.value.trim();
    // a reference for the visitor to quote (made here: nothing is sent yet)
    const number = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e8).padStart(8, '0');
    sent.textContent = email ? `${ph('registerFormXcSentTo', 'Confirmation sent to')} ${email}.` : '';
    sent.hidden = !email;
    ref.textContent = `${ph('registerFormXcBookingId', 'Booking ID')} JSW-XC-${number}`;
    const c = centre();
    rows(doneRows, [[centreTerm, c && where(c)], [whenTerm, when()]]);
    dialog.showModal();
    root.classList.add(MODAL_OPEN);
    done.focus();
  });

  // Add to calendar: the visit as an .ics file, an hour long, at the centre's address
  calendar.addEventListener('click', () => {
    const c = centre();
    const minutes = minutesOf(slot());
    const start = `${date.value.replace(/-/g, '')}T${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}00`;
    const esc = (t) => t.replace(/([,;\\])/g, '\\$1');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JSW Motors//Experience Centre//EN', 'BEGIN:VEVENT',
      `UID:${Date.now()}@jswmotors.com`, `DTSTART:${start}`, 'DURATION:PT1H',
      `SUMMARY:${esc(`${ph('registerFormXcVisit', 'Visit')}: ${c ? centreName(c) : suffix}`)}`,
      `LOCATION:${esc(c?.address || '')}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const link = createEl('a', { href: URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })), download: 'jsw-experience-centre.ics' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });

  // Done: the pop-up closes and the booking starts over, empty
  const reset = () => {
    close();
    ['firstname', 'lastname', 'email', 'mobile'].forEach((key) => {
      const el = fields[key];
      if (!el) return;
      el.value = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    ['consent', 'marketingConsent'].forEach((key) => { if (fields[key]?.checked) fields[key].click(); });
    block.querySelectorAll('.option-input:checked').forEach((input) => { input.checked = false; });
    go(1);
  };
  done.addEventListener('click', reset);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    reset();
  });

  go(1, false);
}
