'use strict';
/* Appli installable : manifeste, service worker et bouton d'installation. */
(function () {
  const base = document.currentScript ? document.currentScript.src : location.href;
  const add = (tag, attrs) => {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    document.head.append(node);
  };
  if (!document.querySelector('link[rel="manifest"]')) {
    add('link', { rel: 'manifest', href: new URL('../manifest.webmanifest?v=20261207', base).href });
  }
  add('meta', { name: 'mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  add('meta', { name: 'apple-mobile-web-app-title', content: 'GameVault' });
  add('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'default' });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(new URL('../sw.js', base).href).catch(() => {});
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
