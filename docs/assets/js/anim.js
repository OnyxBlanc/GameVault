'use strict';
(function () {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const title = document.querySelector('#accueil h2');
  title.dataset.text = title.textContent;
  if (calm) return;

  /* écran de démarrage, une fois par session */
  let seen = false;
  try { seen = sessionStorage.getItem('gv-boot') === '1'; sessionStorage.setItem('gv-boot', '1'); } catch (e) { /* stockage indisponible */ }
  if (!seen) {
    const boot = document.createElement('div');
    boot.id = 'boot';
    boot.setAttribute('aria-hidden', 'true');
    boot.textContent = '> GAMEVAULT.SYS\n> chargement du catalogue...\n> OK';
    document.body.append(boot);
    setTimeout(() => boot.remove(), 1500);
  }

  /* transition entre les pages */
  let timer;
  document.getElementById('menu').addEventListener('click', (event) => {
    if (!event.target.closest('button')) return;
    clearTimeout(timer);
    document.body.classList.remove('page-glitch');
    void document.body.offsetWidth;
    document.body.classList.add('page-glitch');
    timer = setTimeout(() => document.body.classList.remove('page-glitch'), 300);
  });

  /* décryptage du nom de la rareté à partir d'Épique */
  const RARE = ['epique', 'legendaire', 'mythique', 'ethere'];
  const SIGNS = '#%&/<>01?=+*';
  function decrypt(scene) {
    const line = scene.querySelector('.gv-reveal-tier');
    const label = line.textContent;
    let step = 0;
    let last = label;
    scene.classList.add('decrypt');
    const id = setInterval(() => {
      if (line.textContent !== last) { clearInterval(id); return; }
      step += 1;
      last = Array.from(label, (c, i) => (i < step / 2 ? c : SIGNS[Math.floor(Math.random() * SIGNS.length)])).join('');
      if (step / 2 >= label.length) {
        last = label;
        clearInterval(id);
        scene.classList.remove('decrypt');
      }
      line.textContent = last;
    }, 45);
  }
  new MutationObserver((changes) => {
    changes.forEach((change) => {
      const scene = change.target;
      if (!scene.classList.contains('gv-reveal')) return;
      scene.classList.remove('decrypt');
      if (RARE.includes(scene.dataset.tier)) decrypt(scene);
    });
  }).observe(document.getElementById('booster'), { subtree: true, attributes: true, attributeFilter: ['data-tier'] });
})();
