'use strict';
(function () {
  const WING = 'M382 190L340 168L290 150L220 138L140 132L10 140L70 160L30 168L110 184L72 196L150 208L118 224L196 228L176 248L242 240L232 266L288 246L286 272L328 244L338 262L384 236Z';
  const BODY = 'M390 108h20v10h8v28h-8v14h18l10 30-6 60 14 70h-16l-6 40h-8v-30h-8v70h-6v-52h-10v34h-8v-60h-12l10-80-8-62 12-30h16v-14h-8v-28h8z';
  const SCENES = {
    legendaire: { ms: 3200, title: 'LÉGENDAIRE', sub: '> artefact extrait', bits: 40 },
    mythique: { ms: 3800, title: 'MYTHIQUE', sub: '> ALERTE : brèche dans le système', bits: 28 },
    ethere: { ms: 6000, title: 'ÉTHÉRÉ', sub: '> une entité traverse l’écran', bits: 70 }
  };
  const HIGH = ['epique', 'legendaire', 'mythique', 'ethere'];
  const booster = document.getElementById('booster');
  if (!booster) return;
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let current = null;
  let played = false;
  let jumping = false;
  const angel = () => `<svg class='c-angel' viewBox='0 0 800 520' shape-rendering='crispEdges'><g class='c-wing c-left'><path d='${WING}'/></g><g class='c-wing c-right'><path d='${WING}' transform='translate(800 0) scale(-1 1)'/></g><path d='${BODY}'/></svg>`;

  function bits(n) {
    let out = '';
    for (let i = 0; i < n; i += 1) {
      out += `<i style='--x:${(Math.random() * 100).toFixed(1)}vw;--y:${(Math.random() * 100).toFixed(1)}vh;--d:${(Math.random() * 1.6).toFixed(2)}s;--s:${4 + Math.floor(Math.random() * 12)}px'></i>`;
    }
    return out;
  }

  function stop(arrive = true) {
    const c = current;
    if (!c) return;
    current = null;
    clearTimeout(c.timer);
    document.removeEventListener('keydown', c.key, true);
    c.node.remove();
    c.hidden.forEach(([node, visibility]) => { node.style.visibility = visibility; });
    c.buttons.forEach(([node, disabled]) => { node.disabled = disabled; });
    if (c.scene) c.scene.inert = c.wasInert;
    if (arrive && c.target && c.target.isConnected && !calm() && c.target.animate) {
      c.target.animate([
        { opacity: 0, transform: 'translateY(18px) scale(.96)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' }
      ], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    if (arrive && c.focus && c.focus.isConnected) c.focus.focus({ preventScroll: true });
  }

  window.gvCinematic = function (tier, target = null, scene = null) {
    const s = SCENES[tier];
    if (!s || calm()) return;
    stop(false);
    const node = document.createElement('div');
    node.className = 'cine c-' + tier;
    node.setAttribute('role', 'status');
    let art = `<div class='c-beam'></div><div class='c-ring'></div><div class='c-ring r2'></div><div class='c-star'>★</div>`;
    if (tier === 'mythique') {
      art = `<div class='c-crack'></div><div class='c-core'>✦</div>` + [8, 26, 47, 63, 82].map((y, i) => `<div class='c-tear' style='top:${y}%;--d:${i * .11}s'></div>`).join('');
    } else if (tier === 'ethere') {
      art = `<div class='c-halo'></div><div class='c-fall'>${angel()}</div><div class='c-white'></div>`;
    }
    node.innerHTML = `<div class='c-bits' aria-hidden='true'>${bits(s.bits)}</div><div aria-hidden='true'>${art}</div><div class='c-text'><strong>${s.title}</strong><span>${s.sub}</span></div><small>clic ou Échap pour passer</small>`;
    const key = (event) => {
      if (!['Escape', 'Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) stop();
    };
    const hidden = [];
    const conceal = (element) => {
      if (!element) return;
      hidden.push([element, element.style.visibility]);
      element.style.visibility = 'hidden';
    };
    conceal(target);
    if (scene) {
      conceal(scene.querySelector('.gv-reveal-tier'));
      conceal(scene.querySelector('.gv-reveal-caption'));
    }
    const buttons = scene ? Array.from(scene.querySelectorAll('button')).map((b) => [b, b.disabled]) : [];
    buttons.forEach(([b]) => { b.disabled = true; });
    const wasInert = scene ? scene.inert : false;
    if (scene) scene.inert = true;
    const focus = document.activeElement;
    const host = document.querySelector('dialog[open]') || document.body;
    host.append(node);
    node.addEventListener('click', (event) => { event.stopPropagation(); stop(); });
    document.addEventListener('keydown', key, true);
    const c = { node, key, hidden, buttons, scene, wasInert, target, focus, timer: null };
    current = c;
    void node.offsetWidth;
    const finite = node.getAnimations ? node.getAnimations({ subtree: true }).filter((a) => Number.isFinite(a.effect.getComputedTiming().endTime)) : [];
    if (finite.length) {
      Promise.all(finite.map((a) => a.finished.catch(() => {}))).then(() => { if (current === c) stop(); });
    }
    c.timer = setTimeout(() => { if (current === c) stop(); }, s.ms + 1000);
  };

  function installJump(scene) {
    const controls = scene.querySelector('.gv-reveal-controls');
    const next = controls && controls.querySelector('button');
    if (!next || controls.querySelector('.gv-skip-epic')) return;
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'ghost gv-skip-epic';
    jump.textContent = 'Passer à la prochaine Épique ou +';
    jump.title = 'Révéler les cartes intermédiaires et s’arrêter à la prochaine Épique, Légendaire, Mythique ou Éthéré. Sinon, afficher le bilan.';
    controls.insertBefore(jump, controls.lastElementChild);
    jump.addEventListener('click', async () => {
      if (jumping || current || !scene.isConnected) return;
      jumping = true;
      jump.disabled = true;
      try {
        if (scene.querySelector('.gv-reveal-pile .flip.open')) {
          next.click();
          await Promise.resolve();
        }
        for (let steps = 0; steps < 1000 && scene.isConnected; steps += 1) {
          if (current) break;
          const card = scene.querySelector('.gv-reveal-pile .flip');
          if (!card || next.disabled) break;
          if (!card.classList.contains('open')) {
            next.click();
            await Promise.resolve();
          }
          if (!scene.isConnected || current || HIGH.includes(scene.dataset.tier)) break;
          next.click();
          await Promise.resolve();
        }
      } finally {
        jumping = false;
        if (current) {
          const saved = current.buttons.find(([b]) => b === jump);
          if (saved) saved[1] = false;
        } else {
          jump.disabled = false;
        }
      }
    });
  }

  new MutationObserver((changes) => {
    if (current && ((current.scene && !current.scene.isConnected) || booster.hidden)) stop(false);
    changes.forEach((change) => {
      if (change.type === 'childList') {
        change.addedNodes.forEach((n) => {
          if (n.nodeType !== 1) return;
          if (n.classList.contains('gv-reveal')) {
            played = false;
            installJump(n);
          }
          if (n.classList.contains('best-card') && !played) {
            const tier = Object.keys(SCENES).find((t) => n.classList.contains('r-' + t));
            if (tier) { played = true; window.gvCinematic(tier, n); }
          }
        });
      } else if (change.attributeName === 'data-tier' && change.target.classList.contains('gv-reveal') && SCENES[change.target.dataset.tier]) {
        played = true;
        window.gvCinematic(change.target.dataset.tier, change.target.querySelector('.gv-reveal-pile'), change.target);
      }
    });
  }).observe(booster, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-tier', 'hidden'] });
  booster.querySelectorAll('.gv-reveal').forEach(installJump);
})();
