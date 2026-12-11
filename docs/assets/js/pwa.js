'use strict';
/* Appli installable compatible InfinityFree : manifeste Blob + icônes PNG générées. */
(function () {
  const base = document.currentScript ? document.currentScript.src : location.href;
  const root = new URL('../../', base).href;
  const add = (tag, attrs) => {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    document.head.append(node);
  };

  function makeIcon(size, maskable) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const s = size / 512;
    ctx.fillStyle = '#07060a';
    ctx.fillRect(0, 0, size, size);
    if (!maskable) {
      ctx.strokeStyle = '#9fd6ff';
      ctx.lineWidth = 12 * s;
      ctx.strokeRect(20 * s, 20 * s, 472 * s, 472 * s);
    }
    ctx.strokeStyle = '#9fd6ff';
    ctx.lineWidth = 22 * s;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(256 * s, 110 * s);
    ctx.lineTo(372 * s, 174 * s);
    ctx.lineTo(372 * s, 338 * s);
    ctx.lineTo(256 * s, 402 * s);
    ctx.lineTo(140 * s, 338 * s);
    ctx.lineTo(140 * s, 174 * s);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#9fd6ff';
    ctx.beginPath();
    ctx.moveTo(256 * s, 204 * s);
    ctx.lineTo(308 * s, 256 * s);
    ctx.lineTo(256 * s, 308 * s);
    ctx.lineTo(204 * s, 256 * s);
    ctx.closePath();
    ctx.fill();
    return c.toDataURL('image/png');
  }

  const icon192 = makeIcon(192, false);
  const icon512 = makeIcon(512, false);
  const mask512 = makeIcon(512, true);

  const manifest = {
    id: root,
    name: 'GameVault',
    short_name: 'GameVault',
    description: 'Collectionne des jeux vidéo sous forme de cartes.',
    lang: 'fr',
    start_url: root,
    scope: root,
    display: 'standalone',
    orientation: 'any',
    background_color: '#07060a',
    theme_color: '#07060a',
    icons: [
      { src: icon192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: mask512, sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  };

  document.querySelectorAll('link[rel="manifest"]').forEach((n) => n.remove());
  const blob = new Blob([JSON.stringify(manifest)], { type: 'application/json' });
  add('link', { rel: 'manifest', href: URL.createObjectURL(blob) });
  if (!document.querySelector('link[rel="apple-touch-icon"]')) {
    add('link', { rel: 'apple-touch-icon', sizes: '192x192', href: icon192 });
  }
  add('meta', { name: 'mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'apple-mobile-web-app-title', content: 'GameVault' });
  add('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'default' });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(new URL('../../sw.js', base).href, { scope: root }).catch(() => {});
    });
  }

  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) return;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const links = document.querySelector('.site-footer-links');
  if (!links) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'footer-install';
  button.textContent = 'Installer l’appli';
  button.hidden = true;
  links.prepend(button);
  let promptEvent = null;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    promptEvent = event;
    button.hidden = false;
  });
  window.addEventListener('appinstalled', () => { button.hidden = true; promptEvent = null; });
  if (ios) button.hidden = false;
  button.addEventListener('click', async () => {
    if (promptEvent) {
      promptEvent.prompt();
      await promptEvent.userChoice.catch(() => null);
      promptEvent = null;
      button.hidden = true;
    } else if (ios) {
      window.alert('Dans Safari : touche Partager, puis « Sur l’écran d’accueil ».');
    }
  });
})();
