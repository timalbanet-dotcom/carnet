'use strict';
const opening = document.querySelector('#opening');
const notice = opening.querySelector('[role=status]');
const retry = opening.querySelector('button');
const encoder = new TextEncoder();
const urls = new Map();
let key;

// The fragment is kept solely in the browser. No cookies, analytics or storage.
async function fetchPart(name) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 60000);
  try {
    const response = await fetch('./' + name, {
      credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'same-origin',
      redirect: 'error', signal: abort.signal
    });
    if (!response.ok) throw Error('network');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length < 29 || (response.headers.get('content-type') || '').includes('text/html')) throw Error('network');
    return await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: bytes.subarray(0,12), additionalData: encoder.encode(name)
    }, key, bytes.subarray(12));
  } finally { clearTimeout(timeout); }
}

function picture(name) {
  if (!urls.has(name)) {
    urls.set(name, fetchPart(name).then(bytes => URL.createObjectURL(new Blob([bytes], {type:'image/jpeg'})))
      .catch(error => { urls.delete(name); throw error; }));
  }
  return urls.get(name);
}

async function start() {
  notice.textContent = 'Ouverture de la carte…';
  retry.hidden = true;
  const fragment = location.hash.slice(1);
  if (!/^[\w-]{43}$/.test(fragment)) {
    notice.textContent = 'Ce carnet est privé. Ouvre le lien complet reçu dans la discussion, y compris la partie après le signe #.';
    return;
  }
  if (!window.crypto?.subtle || !window.HTMLDialogElement) {
    notice.textContent = 'Ouvre le lien complet dans Safari ou Chrome pour consulter le carnet.';
    return;
  }
  try {
    const base64 = fragment.replaceAll('-', '+').replaceAll('_', '/') + '=';
    const raw = atob(base64);
    if (btoa(raw) !== base64) throw Error('invalid');
    key = await crypto.subtle.importKey('raw', Uint8Array.from(raw, c => c.charCodeAt(0)), 'AES-GCM', false, ['decrypt']);
    const body = new TextDecoder().decode(await fetchPart('album.bin'));
    const template = document.createElement('template');
    template.innerHTML = body;
    opening.replaceWith(template.content);
  } catch (error) {
    if (error.name === 'OperationError' || error.message === 'invalid') {
      notice.textContent = 'Ce lien ne déverrouille pas le carnet. Recopie le lien complet depuis la discussion.';
    } else {
      notice.textContent = 'La carte n’a pas pu se charger. Vérifie ta connexion, puis réessaie.';
      retry.hidden = false;
    }
    return;
  }
  bindAlbum();
}

// Keep all names and route details in the encrypted album.
function formatItinerary() {
  const panel = document.querySelector('.overview-index');
  const links = panel.querySelectorAll('a');
  const heading = document.createElement('div');
  heading.className = 'itinerary-title';
  const title = document.createElement('span');
  title.textContent = document.querySelector('.subtitle').textContent;
  const count = document.createElement('small');
  count.textContent = links.length + (links.length === 1 ? ' étape' : ' étapes');
  heading.append(title, count);
  panel.prepend(heading);
  for (const link of links) {
    const frame = document.getElementById(link.getAttribute('href').slice(1));
    const stop = frame?.closest('.stop');
    const badge = stop?.querySelector('.badge');
    const shape = badge && Array.from(badge.classList).find(c => c.startsWith('shape-'));
    if (shape) link.querySelector('.mini-badge').classList.add(shape);
    const kind = stop?.querySelector('.kind')?.textContent;
    if (kind) link.setAttribute('aria-label', Array.from(link.children, c => c.textContent).join(' · ') + ' · ' + kind);
  }
}

function bindAlbum() {
  const $ = selector => document.querySelector(selector);
  const viewer = $('#photo-viewer');
  const preview = $('.viewer-image');
  const frame = $('.viewer-frame');
  const status = $('.viewer-note span');
  const again = $('.again');
  const back = $('.to-map');
  const atlas = $('.atlas');
  const all = Array.from(document.querySelectorAll('.photo'));
  const images = all.map(item => item.querySelector('img'));
  document.title = $('h1').textContent + ' · ' + $('.subtitle').textContent;
  formatItinerary();
  let index = 0;
  let generation = 0;
  document.querySelectorAll('.map-hit').forEach(a => {
    a.style.left = a.dataset.x;
    a.style.top = a.dataset.y;
  });
  function thumb(img) {
    const item = img.closest('.photo');
    item.classList.remove('failed');
    return picture('p' + img.dataset.number + '.bin').then(src => {
      if (img.src !== src) img.src = src;
      return src;
    }).catch(() => { item.classList.add('failed'); return null; });
  }
  if ('IntersectionObserver' in window) {
    const lazy = new IntersectionObserver(records => {
      for (const entry of records) if (entry.isIntersecting) {
        lazy.unobserve(entry.target);
        thumb(entry.target);
      }
    }, { rootMargin:'500px 0px' });
    images.forEach(img => lazy.observe(img));
  } else images.forEach(thumb);

  function show(n) {
    const ticket = ++generation;
    index = (n + all.length) % all.length;
    const img = images[index];
    const target = all[index];
    const hd = 'h' + img.dataset.number + '.bin';
    let loaded = false;
    preview.removeAttribute('src');
    preview.alt = img.alt;
    $('.viewer-count').textContent = (index + 1) + ' / ' + all.length;
    $('#viewer-caption').textContent = target.dataset.caption;
    status.textContent = 'Chargement HD…';
    again.hidden = true;
    if (!viewer.open) {
      viewer.showModal();
      document.documentElement.classList.add('viewing');
    }
    if (img.hasAttribute('src')) preview.src = img.src;
    else thumb(img).then(src => { if (ticket === generation && !loaded && src) preview.src = src; });
    picture(hd).then(async src => {
      if (ticket !== generation) return;
      const preload = new Image();
      preload.src = src;
      await preload.decode();
      if (ticket !== generation) return;
      loaded = true;
      preview.src = src;
      status.textContent = 'HD';
    }).catch(() => {
      if (ticket !== generation) return;
      urls.delete(hd);
      status.textContent = 'Photo HD indisponible';
      again.hidden = false;
    });
  }
  all.forEach((button, n) => button.addEventListener('click', () => show(n)));
  again.addEventListener('click', () => show(index));
  $('.viewer-prev').addEventListener('click', () => show(index - 1));
  $('.viewer-next').addEventListener('click', () => show(index + 1));
  $('.viewer-close').addEventListener('click', () => viewer.close());
  viewer.addEventListener('close', () => {
    if (viewer.open) return;
    generation++;
    document.documentElement.classList.remove('viewing');
    preview.removeAttribute('src');
  });
  viewer.addEventListener('keydown', e => {
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    show(index + (e.key === 'ArrowRight' ? 1 : -1));
  });
  let startTouch;
  frame.addEventListener('touchstart', e => {
    startTouch = e.touches.length === 1 && (window.visualViewport?.scale ?? 1) <= 1.01 ? e.touches[0] : null;
  }, {passive:true});
  frame.addEventListener('touchcancel', () => { startTouch = null; });
  frame.addEventListener('touchend', e => {
    const first = startTouch;
    startTouch = null;
    if (!first || e.touches.length) return;
    const dx = e.changedTouches[0].clientX - first.clientX;
    const dy = e.changedTouches[0].clientY - first.clientY;
    if (Math.abs(dx) > Math.max(42,Math.abs(dy)*1.5)) show(index + (dx < 0 ? 1 : -1));
  }, {passive:true});
  function updateBack() { back.hidden = atlas.getBoundingClientRect().bottom > 0; }
  window.addEventListener('scroll', updateBack, {passive:true});
  window.addEventListener('resize', updateBack);
  updateBack();
  // Every action keeps the original link fragment intact, also in iOS web views.
  document.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', event => {
    event.preventDefault();
    const to = document.getElementById(a.getAttribute('href').slice(1));
    if (!to) return;
    const shot = all.indexOf(to.querySelector('.photo'));
    if (shot >= 0) {
      show(shot);
      return;
    }
    to.setAttribute('tabindex', '-1');
    to.focus({preventScroll:true});
    to.scrollIntoView({block:'start'});
  }));
  window.addEventListener('online', () => {
    for (const img of images) if (img.closest('.failed')) thumb(img);
    if (viewer.open && !again.hidden) show(index);
  });
}
retry.addEventListener('click', start);
window.addEventListener('online', () => { if (opening.isConnected && !retry.hidden) start(); });
window.addEventListener('hashchange', () => location.reload());
start();
