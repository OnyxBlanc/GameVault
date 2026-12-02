'use strict';
/* Cinématiques plein écran : Légendaire, Mythique, Éthéré */
(function () {
  const WING = 'M382 190L340 168L290 150L220 138L140 132L10 140L70 160L30 168L110 184L72 196L150 208L118 224L196 228L176 248L242 240L232 266L288 246L286 272L328 244L338 262L384 236Z';
  const BODY = 'M390 108h20v10h8v28h-8v14h18l10 30-6 60 14 70h-16l-6 40h-8v-30h-8v70h-6v-52h-10v34h-8v-60h-12l10-80-8-62 12-30h16v-14h-8v-28h8z';
  const SCENES = {
    legendaire: { ms: 3200, title: 'LÉGENDAIRE', sub: '> artefact extrait', bits: 40 },
    mythique: { ms: 3800, title: 'MYTHIQUE', sub: '> ALERTE : brèche dans le système', bits: 28 },
    ethere: { ms: 6000, title: 'ÉTHÉRÉ', sub: '> une entité traverse l’écran', bits: 70 }
  };
  let current = null;

  const angel = () => `<svg class='c-angel' viewBox='0 0 800 520' shape-rendering='crispEdges'>
    <g class='c-wing c-left'><path d='${WING}'/></g>
    <g class='c-wing c-right'><path d='${WING}' transform='translate(800 0) scale(-1 1)'/></g>
    <path d='${BODY}'/></svg>`;

  function bits(n) {
    let out = '';
    for (let i = 0; i < n; i += 1) {
      out += `<i style='--x:${(Math.random() * 100).toFixed(1)}vw;--y:${(Math.random() * 100).toFixed(1)}vh;--d:${(Math.random() * 1.6).toFixed(2)}s;--s:${4 + Math.floor(Math.random() * 12)}px'></i>`;
    }
    return out;
  }

  function stop() {
    if (!current) return;
    clearTimeout(current.timer);
    current.node.remove();
    document.removeEventListener('keydown', current.key, true);
    if (current.host !== document.body) current.host.classList.remove('c-host');
    current = null;
  }

  window.gvCinematic = function (tier) {
    const s = SCENES[tier];
    if (!s || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    stop();
    const node = document.createElement('div');
    node.className = 'cine c-' + tier;
    node.setAttribute('role', 'status');
    let art = `<div class='c-beam'></div><div class='c-ring'></div><div class='c-ring r2'></div><div class='c-star'>★</div>`;
    if (tier === 'mythique') {
      art = `<div class='c-crack'></div><div class='c-core'>✦</div>`
        + [8, 26, 47, 63, 82].map((y, i) => `<div class='c-tear' style='top:${y}%;--d:${i * 0.11}s'></div>`).join('');
    } else if (tier === 'ethere') {
      art = `<div class='c-halo'></div><div class='c-fall'>${angel()}</div><div class='c-white'></div>`;
    }
    node.innerHTML = `<div class='c-bits' aria-hidden='true'>${bits(s.bits)}</div><div aria-hidden='true'>${art}</div>`
      + `<div class='c-text'><strong>${s.title}</strong><span>${s.sub}</span></div><small>clic ou Échap pour passer</small>`;
    const key = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (['Escape', 'Enter', ' '].includes(event.key) && !event.repeat) stop();
    };
    const host = document.querySelector('dialog[open]') || document.body;
    host.append(node);
    node.addEventListener('click', (event) => { event.stopPropagation(); stop(); });
    document.addEventListener('keydown', key, true);
    current = { node, key, host, timer: setTimeout(stop, s.ms) };
  };

  /* déclenchement : carte retournée une à une, ou meilleure carte après « Tout révéler » */
  const booster = document.getElementById('booster');
  let played = false;
  new MutationObserver((changes) => {
    changes.forEach((change) => {
      if (change.type === 'childList') {
        change.addedNodes.forEach((n) => {
          if (n.nodeType !== 1) return;
          if (n.classList.contains('gv-reveal')) played = false;
          if (n.classList.contains('best-card') && !played) {
            const tier = Object.keys(SCENES).find((t) => n.classList.contains('r-' + t));
            if (tier) { played = true; window.gvCinematic(tier); }
          }
        });
      } else if (change.target.classList.contains('gv-reveal') && SCENES[change.target.dataset.tier]) {
        played = true;
        window.gvCinematic(change.target.dataset.tier);
      }
    });
  }).observe(booster, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-tier'] });
})();
