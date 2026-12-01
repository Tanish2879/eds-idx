// Header/footer by page hierarchy: the page's own child first, then each parent's, up to the root.

import { buildFragment, fetchFragment } from '../../blocks/fragment/fragment.js';

// pages with no nav/footer of their own: the site's /nav and /footer, without probing for one
const SITE_FRAGMENT_PAGES = ['/code-t'];

/** The candidate paths of a fragment for the current page, most specific first. */
export function hierarchyPaths(name, pathname = window.location.pathname) {
  // the page path without .html, a trailing slash or a trailing index
  const page = pathname.replace(/(\.plain)?\.html$/, '').replace(/\/$/, '').replace(/\/index$/, '');
  if (SITE_FRAGMENT_PAGES.includes(page)) return [`/${name}`];
  const parts = page.split('/').filter(Boolean);
  return parts.map((_, i) => `/${parts.slice(0, parts.length - i).join('/')}/${name}`).concat(`/${name}`);
}

/** The most specific existing fragment: all candidates start at once, first existing wins. */
export async function findFragment(name) {
  const pending = hierarchyPaths(name).map(fetchFragment);
  let found = null;
  // eslint-disable-next-line no-restricted-syntax
  for (const candidate of pending) {
    // eslint-disable-next-line no-await-in-loop
    found = await candidate;
    if (found) break;
  }
  const main = await buildFragment(found);
  return main ? { main, path: found.path } : null;
}
