'use strict';

(function () {
  const ENDPOINT = 'api/collection.php';
  const GENRES = 'api/index.php?a=genres';
  const TIERS = [
    ['commun', 'C'], ['peu_commun', 'U'], ['rare', 'R'], ['epique', 'E'],
    ['legendaire', 'L'], ['mythique', 'M'], ['ethere', '✦']
  ];
  const SCOPES = [
    ['owned', 'Possédées'], ['all', 'Toutes'], ['missing', 'Manquantes'], ['dupes', 'Doublons']
  ];
  const SORTS = [
    ['rarete_desc', 'Rareté (plus rares)'], ['rarete_asc', 'Rareté (plus communes)'],
    ['nom_asc', 'Nom A → Z'], ['nom_desc', 'Nom Z → A'], ['quantite_desc', 'Exemplaires']
  ];
  const DEFAULTS = { scope: 'owned', sort: 'rarete_desc', genre: '' };
  const f = { q: '', rar: new Set(), genre: '', scope: 'owned', sort: 'rarete_desc', page: 1, pages: 1 };
  let reqId = 0;
  let timer;
  let genresLoaded = false;

  const byId = (id) => document.getElementById(id);
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function option(value, label) {
    const o = el('option', '', label);
    o.value = value;
    return o;
  }
  function field(label, select) {
    const l = el('label', '', label);
    l.append(select);
    return l;
  }

  const section = el('section');
  section.id = 'col';
  section.hidden = true;

  const bar = el('div', 'col-bar');
  const searchWrap = el('label', 'col-search');
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Rechercher un jeu…';
  search.maxLength = 100;
  searchWrap.append(search);

  const chips = el('div', 'col-chips');
  const allChip = el('button', 'col-chip all', 'Toutes');
  allChip.type = 'button';
  chips.append(allChip);
  const chipNodes = TIERS.map(([tier, letter]) => {
    const b = el('button', 'col-chip t-' + tier, letter);
    b.type = 'button';
    b.title = RARETES[tier] || tier;
    b.dataset.tier = tier;
    chips.append(b);
    return b;
  });

  const filterBtn = el('button', 'col-filter-btn');
  filterBtn.type = 'button';
  const filterLabel = el('span', '', 'Filtres');
  const badge = el('span', 'col-badge', '0');
  filterBtn.append(filterLabel, badge);
  bar.append(searchWrap, chips, filterBtn);

  const pop = el('div', 'col-pop');
  pop.hidden = true;
  const genreSel = el('select');
  genreSel.append(option('', 'Tous'));
  const scopeSel = el('select');
  SCOPES.forEach(([v, l]) => scopeSel.append(option(v, l)));
  const sortSel = el('select');
  SORTS.forEach(([v, l]) => sortSel.append(option(v, l)));
  const actions = el('div', 'col-pop-actions');
  const reset = el('button', 'ghost', 'Réinitialiser');
  reset.type = 'button';
  const apply = el('button', 'primary', 'Appliquer');
  apply.type = 'button';
  actions.append(reset, apply);
  pop.append(field('Genre', genreSel), field('Cartes', scopeSel), field('Tri', sortSel), actions);

  const count = el('p', 'col-count');
  count.setAttribute('role', 'status');
  const grid = el('div', 'grid');
  const pager = el('nav', 'pager');
  const prev = el('button', '', 'Précédent');
  prev.type = 'button';
  const info = el('span');
  const next = el('button', '', 'Suivant');
  next.type = 'button';
  pager.append(prev, info, next);

  section.append(bar, pop, count, grid, pager);
  byId('browse').after(section);

  function syncChips() {
    allChip.classList.toggle('active', f.rar.size === 0);
    chipNodes.forEach((b) => b.classList.toggle('active', f.rar.has(b.dataset.tier)));
  }

  function syncBadge() {
    let n = 0;
    if (f.genre) n += 1;
    if (f.scope !== DEFAULTS.scope) n += 1;
    if (f.sort !== DEFAULTS.sort) n += 1;
    badge.textContent = String(n);
    badge.hidden = n === 0;
  }

  function syncPop() {
    genreSel.value = f.genre;
    scopeSel.value = f.scope;
    sortSel.value = f.sort;
  }

  async function loadGenres() {
    if (genresLoaded) return;
    try {
      const res = await fetch(GENRES, { credentials: 'same-origin' });
      const data = await res.json();
      data.items.forEach((g) => genreSel.append(option(String(g.id), g.nom)));
      genresLoaded = true;
      syncPop();
    } catch (e) { /* ignore */ }
  }

  async function load() {
    const id = ++reqId;
    count.textContent = 'Chargement…';
    const qs = new URLSearchParams({ a: 'list', page: String(f.page), scope: f.scope, sort: f.sort });
    if (f.q) qs.set('q', f.q);
    if (f.genre) qs.set('genre', f.genre);
    if (f.rar.size) qs.set('rarete', [...f.rar].join(','));
    try {
      const res = await fetch(ENDPOINT + '?' + qs.toString(), { credentials: 'same-origin' });
      const data = await res.json().catch(() => null);
      if (id !== reqId) return;
      if (!res.ok || !data) {
        throw new Error(data && data.error === 'unauthenticated'
          ? 'Connecte-toi pour voir ta collection.'
          : 'Erreur serveur. Vérifie que collection.php est déployé.');
      }
      f.pages = data.pages;
      grid.replaceChildren(...data.items.map((it) => {
        const card = renderCard(it);
        if (!it.quantite) card.classList.add('col-missing');
        return card;
      }));
      count.textContent = data.total === 0
        ? 'Aucune carte.'
        : `${data.total.toLocaleString('fr-FR')} carte${data.total > 1 ? 's' : ''}`;
      info.textContent = `Page ${data.page} / ${data.pages}`;
      prev.disabled = data.page <= 1;
      next.disabled = data.page >= data.pages;
    } catch (err) {
      if (id !== reqId) return;
      grid.replaceChildren();
      count.textContent = err.message;
    }
  }

  function reloadFirst() {
    f.page = 1;
    load();
  }

  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      f.q = search.value.trim();
      reloadFirst();
    }, 400);
  });
  allChip.addEventListener('click', () => {
    f.rar.clear();
    syncChips();
    reloadFirst();
  });
  chipNodes.forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.tier;
    if (f.rar.has(t)) f.rar.delete(t);
    else f.rar.add(t);
    syncChips();
    reloadFirst();
  }));
  filterBtn.addEventListener('click', () => {
    pop.hidden = !pop.hidden;
    if (!pop.hidden) syncPop();
  });
  apply.addEventListener('click', () => {
    f.genre = genreSel.value;
    f.scope = scopeSel.value;
    f.sort = sortSel.value;
    pop.hidden = true;
    syncBadge();
    reloadFirst();
  });
  reset.addEventListener('click', () => {
    Object.assign(f, DEFAULTS);
    f.rar.clear();
    search.value = '';
    f.q = '';
    syncChips();
    syncPop();
    syncBadge();
    pop.hidden = true;
    reloadFirst();
  });
  prev.addEventListener('click', () => { if (f.page > 1) { f.page -= 1; load(); } });
  next.addEventListener('click', () => { if (f.page < f.pages) { f.page += 1; load(); } });

  function showCol() {
    section.hidden = false;
    byId('browse').hidden = true;
    setTimeout(() => {
      if (!section.hidden) byId('browse').hidden = true;
    }, 0);
    syncChips();
    syncBadge();
    loadGenres();
    load();
  }

  function hideCol() {
    if (section.hidden) return;
    section.hidden = true;
    byId('browse').hidden = false;
  }

  const originalSetView = window.setView;
  window.setView = function (view) {
    originalSetView(view);
    if (view === 'collection' && state.user && state.view === 'collection') {
      showCol();
    } else if (view !== 'collection') {
      hideCol();
    }
  };

  document.querySelectorAll('.tabs button:not(.tab)').forEach((b) => {
    b.addEventListener('click', () => {
      section.hidden = true;
    });
  });

  syncChips();
  syncBadge();
})();
