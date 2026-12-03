// "Cards Rise In" section style (styles/section-cards-rise.css): once the section snap has
// brought the section in, its block's cards rise and fade in one after another; when the page
// leaves for a section above, they drop away, ready to play again. Safe to run again.

/**
 * @param {Element} section
 */
export default function decorate(section) {
  if (section.dataset.cardsRise !== undefined) return;
  section.dataset.cardsRise = '';
  const sections = [...section.parentElement.children];
  const above = (el) => sections.includes(el) && sections.indexOf(el) < sections.indexOf(section);

  // a page opened (or restored) at this section shows its cards: until the first snap, whether
  // the section fills most of the screen once it shows
  const opened = new IntersectionObserver(([entry]) => {
    if (entry.intersectionRatio >= 0.5) section.classList.add('is-in');
  }, { threshold: 0.5 });
  opened.observe(section);

  // in once the page has arrived (as the reference: the cards follow the move, not during it)
  document.addEventListener('snap:end', ({ detail: { to } }) => {
    if (to === section) section.classList.add('is-in');
  });
  document.addEventListener('snap:start', ({ detail: { to } }) => {
    opened.disconnect();
    if (above(to)) section.classList.remove('is-in');
  });
}
