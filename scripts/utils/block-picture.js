// Pictures for blocks whose authored images may live on another Edge Delivery host: a page
// can point at a published copy (a branch preview's media, so a content push can upload it
// into AEM Assets) or at this code's /drafts/ placeholders there.

import { createOptimizedPicture } from '../aem.js';

const EDS_HOST = /\.aem\.(page|live)$/;

/**
 * An image's source: a /drafts/ placeholder on an Edge Delivery host is this code's copy (so
 * the local preview shows the local file); anything else is kept.
 * @param {string} src
 * @returns {string}
 */
export function imageSrc(src) {
  const url = new URL(src, window.location.href);
  const drafts = url.pathname.indexOf('/drafts/');
  if (url.origin === window.location.origin || !EDS_HOST.test(url.hostname) || drafts < 0) {
    return src;
  }
  return `${window.hlx?.codeBasePath || ''}${url.pathname.slice(drafts)}`;
}

/**
 * A raster image of this site, or of another Edge Delivery host, as resized renditions on its
 * own host (createOptimizedPicture alone would cut another host's URL to a path); anything
 * else (e.g. the author's DAM in the Universal Editor) as it is.
 * @param {string} src
 * @param {string} alt
 * @param {boolean} eager
 * @param {Array} breakpoints as createOptimizedPicture
 * @returns {HTMLPictureElement}
 */
export function blockPicture(src, alt, eager, breakpoints) {
  const url = new URL(src, window.location.href);
  const raster = !/\.svg$/i.test(url.pathname);
  if (raster && url.origin === window.location.origin) {
    return createOptimizedPicture(src, alt, eager, breakpoints);
  }
  if (raster && EDS_HOST.test(url.hostname)) {
    const pic = createOptimizedPicture(url.pathname, alt, eager, breakpoints);
    // the renditions it built for this site, moved to the image's own host
    const onHost = (value) => {
      const rendition = new URL(value, window.location.href);
      return `${url.origin}${rendition.pathname}${rendition.search}`;
    };
    pic.querySelectorAll('source').forEach((source) => {
      source.setAttribute('srcset', onHost(source.getAttribute('srcset')));
    });
    const img = pic.querySelector('img');
    img.setAttribute('src', onHost(img.getAttribute('src')));
    return pic;
  }
  const pic = document.createElement('picture');
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt;
  img.loading = eager ? 'eager' : 'lazy';
  pic.append(img);
  return pic;
}

/**
 * The <source>s that give phones another image: its renditions, else the file itself.
 * @param {string} src the phone image
 * @param {string} alt
 * @param {boolean} eager
 * @param {string} media the phone media query
 * @returns {HTMLSourceElement[]}
 */
export function mobileSources(src, alt, eager, media) {
  let sources = [...blockPicture(src, alt, eager, [{ width: '1200' }]).querySelectorAll('source')];
  if (!sources.length) sources = [Object.assign(document.createElement('source'), { srcset: src })];
  sources.forEach((source) => source.setAttribute('media', media));
  return sources;
}
