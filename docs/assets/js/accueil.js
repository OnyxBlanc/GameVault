'use strict';
/* Page d'accueil, menu mobile et couche responsive commune. */
(function () {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../css/responsive.css?v=20261207', document.currentScript.src).href;
  link.id = 'gv-responsive';
  if (!document.getElementById(link.id)) document.head.append(link);
  const pwa = document.createElement('script');
  pwa.src = new URL('pwa.js?v=20261207b', document.currentScript.src).href;
  pwa.defer = true;
  document.head.append(pwa);
  const main = document.querySelector('main');
  const nav = document.getElementById('menu');
  const toggle = document.getElementById('menu-toggle');
  const homeBtn = document.getElementById('tab-home');
  function closeMenu() {
    nav.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  }
  function home() {
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.remove('active'));
    homeBtn.classList.add('active');
    main.classList.add('home');
    history.replaceState(null, '', location.pathname + location.search);
    window.scrollTo({ top: 0 });
  }
  window.showHome = home;
  nav.addEventListener('click', (event) => {
    const b = event.target.closest('button');
    if (!b) return;
    closeMenu();
    if (state.user && state.user.starter_claimed) document.getElementById('starter').hidden = true;
    if (b === homeBtn) { home(); return; }
    homeBtn.classList.remove('active');
    main.classList.remove('home');
    if (b.id === 'tab-wiki') { window.openWiki(); b.classList.add('active'); }
  });
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(nav.classList.toggle('open')));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && nav.classList.contains('open')) { closeMenu(); toggle.focus(); }
  });
  document.querySelector('.brand').addEventListener('click', (event) => { event.preventDefault(); homeBtn.click(); });
  document.getElementById('footer-wiki').addEventListener('click', () => {
    homeBtn.classList.remove('active'); main.classList.remove('home');
  });
  document.getElementById('home-start').addEventListener('click', () => {
    if (state.user) document.getElementById('tab-booster').click();
    else { setAuthMode('register'); document.getElementById('auth').showModal(); }
  });
  document.getElementById('home-cards').addEventListener('click', () => document.getElementById('tab-wiki').click());
  document.getElementById('auth-form').addEventListener('submit', () => {
    setTimeout(() => {
      if (state.user && main.classList.contains('home')) document.querySelector('[data-view="collection"]').click();
    }, 300);
  });
  home();
})();
