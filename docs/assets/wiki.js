'use strict';

(function () {
  const API = 'api/wiki.php';
  const GENRES = 'api/index.php?a=genres';
  const TIERS = [
    ['commun', 'C'], ['peu_commun', 'U'], ['rare', 'R'], ['epique', 'E'],
    ['legendaire', 'L'], ['mythique', 'M'], ['ethere', '✦']
  ];
  const SORTS = [
    ['nom_asc', 'Nom A → Z'], ['nom_desc', 'Nom Z → A'],
    ['rarete_desc', 'Rareté (plus rares)'], ['rarete_asc', 'Rareté (plus communes)']
  ];
  const HIDE = ['browse', 'booster', 'market', 'players', 'succes', 'profile', 'admin', 'col'];
  const NS = 'http://www.w3.org/2000/svg';
  const f = { q: '', genre: '', rar: new Set(), sort: 'nom_asc', page: 1, pages: 1 };
  let reqId = 0;
  let timer;
  let genresLoaded = false;

  const byId = (id) => document.getElementById(id);
  const fmt = (n) => Number(n).toLocaleString('fr-FR');
  const pad4 = (n) => String(n).padStart(4, '0');
  const pct = (v) => Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 4 }) + ' %';

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function svg(tag, attrs, text) {
    const n = document.createElementNS(NS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, String(v)));
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function btn(label, cls) {
    const b = el('button', cls || '', label);
    b.type = 'button';
    return b;
  }
  function option(value, label) {
    const o = el('option', '', label);
    o.value = value;
    return o;
  }
  function plain(html) {
    const doc = new DOMParser().parseFromString(html || '', 'text/html');
    return (doc.body.textContent || '').trim();
  }
  function shortDate(d) {
    return new Date(d + 'T00:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }

  async function api(params) {
    const res = await fetch(API + '?' + new URLSearchParams(params).toString(), { credentials: 'same-origin' });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      throw new Error(data && data.error === 'not_found'
        ? 'Jeu introuvable.'
        : 'Erreur serveur. Vérifie que wiki.php est déployé.');
    }
    return data;
  }

  const section = el('section');
  section.id = 'wiki';
  section.hidden = true;
  const listView = el('div');
  const detailView = el('div');
  detailView.hidden = true;
  section.append(listView, detailView);
  byId('browse').after(section);

  const head = el('div', 'wk-head');
  head.append(
    el('p', 'wk-kicker', 'Wiki'),
    el('h2', '', 'Le Wiki des jeux'),
    el('p', 'wk-sub', 'Toutes les cartes du catalogue : description, rareté et cote du marché.')
  );
  const bar = el('div', 'col-bar');
  const searchWrap = el('label', 'col-search');
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Rechercher un jeu…';
  search.maxLength = 100;
  searchWrap.append(search);
  const chips = el('div', 'col-chips');
  const allChip = btn('Toutes', 'col-chip all');
  chips.append(allChip);
  const chipNodes = TIERS.map(([tier, letter]) => {
    const b = btn(letter, 'col-chip t-' + tier);
    b.title = RARETES[tier] || tier;
    b.dataset.tier = tier;
    chips.append(b);
    return b;
  });
  const genreSel = el('select', 'wk-select');
  genreSel.append(option('', 'Tous les genres'));
  const sortSel = el('select', 'wk-select');
  SORTS.forEach(([v, l]) => sortSel.append(option(v, l)));
  bar.append(searchWrap, chips, genreSel, sortSel);
  const count = el('p', 'col-count');
  count.setAttribute('role', 'status');
  const grid = el('div', 'grid');
  const pager = el('nav', 'pager');
  const prev = btn('Précédent');
  const info = el('span');
  const next = btn('Suivant');
  pager.append(prev, info, next);
  listView.append(head, bar, count, grid, pager);

  function syncChips() {
    allChip.classList.toggle('active', f.rar.size === 0);
    chipNodes.forEach((b) => b.classList.toggle('active', f.rar.has(b.dataset.tier)));
  }

  async function loadGenres() {
    if (genresLoaded) return;
    try {
      const res = await fetch(GENRES, { credentials: 'same-origin' });
      const data = await res.json();
      data.items.forEach((g) => genreSel.append(option(String(g.id), g.nom)));
      genresLoaded = true;
    } catch (e) { /* ignore */ }
  }

  async function loadList() {
    const id = ++reqId;
    count.textContent = 'Chargement…';
    const p = { a: 'list', page: String(f.page), sort: f.sort };
    if (f.q) p.q = f.q;
    if (f.genre) p.genre = f.genre;
    if (f.rar.size) p.rarete = [...f.rar].join(',');
    try {
      const data = await api(p);
      if (id !== reqId) return;
      f.pages = data.pages;
      grid.replaceChildren(...data.items.map((it) => {
        const wrap = el('div', 'wk-item');
        const fiche = btn('Voir la fiche', 'wk-fiche');
        fiche.addEventListener('click', () => window.openWiki(it.id));
        wrap.append(renderCard(it), fiche);
        return wrap;
      }));
      count.textContent = data.total === 0 ? 'Aucun jeu trouvé.' : `${fmt(data.total)} jeu${data.total > 1 ? 'x' : ''}`;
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
    loadList();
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
  genreSel.addEventListener('change', () => {
    f.genre = genreSel.value;
    reloadFirst();
  });
  sortSel.addEventListener('change', () => {
    f.sort = sortSel.value;
    reloadFirst();
  });
  prev.addEventListener('click', () => { if (f.page > 1) { f.page -= 1; loadList(); } });
  next.addEventListener('click', () => { if (f.page < f.pages) { f.page += 1; loadList(); } });

  function chart(series) {
    if (series.length < 2) {
      return el('p', 'wk-empty', 'Pas assez de ventes sur 30 jours pour tracer une courbe.');
    }
    const W = 760;
    const H = 240;
    const L = 12;
    const R = 64;
    const T = 16;
    const B = 28;
    const BAR = 46;
    const t = series.map((p) => Date.parse(p.d + 'T00:00:00'));
    const t0 = t[0];
    const t1 = t[t.length - 1];
    const vals = series.map((p) => p.median);
    const rawLo = Math.min(...vals);
    const rawHi = Math.max(...vals);
    let lo = rawLo;
    let hi = rawHi;
    if (lo === hi) {
      lo *= 0.95;
      hi = hi * 1.05 + 1;
    }
    const qmax = Math.max(...series.map((p) => p.qty), 1);
    const x = (i) => L + ((t[i] - t0) / ((t1 - t0) || 1)) * (W - L - R);
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B - BAR);
    const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'wk-chart', role: 'img', 'aria-label': 'Evolution du prix médian sur 30 jours' });
    series.forEach((p, i) => {
      const h = Math.max(2, (p.qty / qmax) * BAR);
      root.append(svg('rect', { x: x(i) - 4, y: H - B - h, width: 8, height: h, class: 'wk-bar' }));
    });
    root.append(svg('polyline', {
      points: series.map((p, i) => `${x(i).toFixed(1)},${y(p.median).toFixed(1)}`).join(' '),
      class: 'wk-line',
      fill: 'none'
    }));
    series.forEach((p, i) => root.append(svg('circle', { cx: x(i), cy: y(p.median), r: 3, class: 'wk-dot' })));
    root.append(svg('text', { x: W - R + 8, y: y(hi) + 4, class: 'wk-axis' }, fmt(Math.round(rawHi))));
    root.append(svg('text', { x: W - R + 8, y: y(lo) + 4, class: 'wk-axis' }, fmt(Math.round(rawLo))));
    root.append(svg('text', { x: L, y: H - 8, class: 'wk-axis' }, shortDate(series[0].d)));
    root.append(svg('text', { x: W - R, y: H - 8, 'text-anchor': 'end', class: 'wk-axis' }, shortDate(series[series.length - 1].d)));
    return root;
  }

  function stat(label, value, sub) {
    const box = el('div', 'wk-stat');
    box.append(el('span', '', label), el('strong', '', value));
    if (sub) box.append(el('small', '', sub));
    return box;
  }

  function price(v) {
    return v === null || v === undefined ? '—' : fmt(v) + ' cr.';
  }

  function goMarket() {
    byId('tab-market').click();
  }

  function sourcesSection(d) {
    const box = el('section', 'wk-section');
    box.append(el('p', 'wk-kicker', '05 — Tirage'), el('h2', '', 'Où l’obtenir'));
    const table = el('table', 'wk-table');
    const header = el('tr');
    ['Source', 'Coût', 'Par carte', 'Par booster'].forEach((t) => header.append(el('td', 'wk-empty', t)));
    table.append(header);
    d.sources.forEach((s) => {
      let name;
      let cost;
      if (s.type === 'classic') {
        name = 'Booster classique';
        cost = 'Gratuit (1 / 5 min) ou 100 cr.';
      } else if (s.type === 'genre') {
        name = `Booster ${s.genre}`;
        cost = '150 cr.';
      } else {
        let when = '';
        if (s.today) when = ' · aujourd’hui';
        else if (s.next) when = ` · le ${shortDate(s.next)}`;
        name = `Pack du jour ${s.genre}${when}`;
        cost = 'Gratuit, 1 par jour';
      }
      const tr = el('tr');
      tr.append(
        el('td', '', name),
        el('td', '', cost),
        el('td', '', `${pct(s.per_card)} (1 sur ${fmt(Math.round(100 / s.per_card))})`),
        el('td', '', pct(s.per_booster))
      );
      table.append(tr);
    });
    box.append(table);
    const hasGenre = d.sources.some((s) => s.type === 'genre');
    const note = hasGenre
      ? 'Un booster contient 5 cartes. Les boosters de genre ne donnent que des cartes Rare ou mieux, le pack du jour que des cartes Épique ou mieux.'
      : 'Un booster contient 5 cartes. Cette carte est trop commune pour apparaître dans les boosters de genre et le pack du jour.';
    box.append(el('p', 'wk-empty', note));
    return box;
  }

  function renderDetail(d) {
    const g = d.game;
    const m = d.market;
    const tierName = RARETES[g.rarete] || g.rarete;
    const root = el('div', 'wk-detail');

    const back = btn('← Retour au wiki', 'ghost wk-back');
    back.addEventListener('click', () => window.openWiki());

    const hero = el('header', 'wk-hero');
    const pills = el('div', 'wk-pills');
    if (g.genres[0]) pills.append(el('span', 'wk-pill accent', g.genres[0]));
    pills.append(el('span', 'wk-pill tier', tierName));
    pills.append(el('span', 'wk-pill', d.mine === null ? 'Connecte-toi pour voir ta collection' : (d.mine > 0 ? `Possédée ×${d.mine}` : 'Non possédée')));
    const year = g.date_sortie ? ` · sorti en ${String(g.date_sortie).slice(0, 4)}` : '';
    hero.append(
      pills,
      el('h1', '', g.titre),
      el('p', 'wk-num', (g.rang ? `#${pad4(g.rang)}/${g.rang_max || '?'}` : '') + year)
    );

    const grid2 = el('div', 'wk-grid');
    const main = el('div', 'wk-main');
    const nav = el('div', 'wk-nav');
    const sections = [];
    const addNav = (label, node) => {
      const b = btn(label);
      b.addEventListener('click', () => node.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      nav.append(b);
      sections.push(node);
    };

    const desc = el('section', 'wk-section wk-desc');
    desc.append(el('p', 'wk-kicker', '01 — Description'));
    const text = plain(g.description);
    if (text) {
      text.split(/\n{2,}/).forEach((para) => desc.append(el('p', '', para.trim())));
    } else {
      desc.append(el('p', 'wk-empty', 'Aucune description disponible pour ce jeu.'));
    }

    const infos = el('section', 'wk-section');
    infos.append(el('p', 'wk-kicker', '02 — Informations'));
    const table = el('table', 'wk-table');
    const rows = [
      ['Date de sortie', g.date_sortie ? new Date(g.date_sortie + 'T00:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Inconnue'],
      ['Genres', g.genres.length ? g.genres.join(', ') : '—'],
      ['Rareté', tierName],
      ['Numéro', g.rang ? `#${pad4(g.rang)} sur ${g.rang_max || '?'}` : '—'],
      ['Joueurs qui la possèdent', fmt(d.proprietaires)],
      ['Exemplaires en circulation', fmt(d.total)]
    ];
    rows.forEach(([k, v]) => {
      const tr = el('tr');
      tr.append(el('td', '', k), el('td', '', v));
      table.append(tr);
    });
    infos.append(table);

    const market = el('section', 'wk-section');
    market.append(el('p', 'wk-kicker', '03 — Marché'), el('h2', '', 'Cote de la carte'));
    const stats1 = el('div', 'wk-stats');
    stats1.append(
      stat('Médiane 24 h', price(m.median_24h)),
      stat('Médiane 7 j', price(m.median_7d)),
      stat('Médiane 30 j', price(m.median_30d)),
      stat('Médiane globale', price(m.median_all))
    );
    const stats2 = el('div', 'wk-stats');
    stats2.append(
      stat('Ventes 24 h', fmt(m.vol_24h), `${fmt(m.vol_24h_credits)} cr. échangés`),
      stat('Ventes 30 j', fmt(m.vol_30d)),
      stat('Ventes totales', fmt(m.vol_total), `${fmt(m.vol_total_credits)} cr. échangés`),
      stat('Dernier prix', price(m.last_price))
    );
    const links = el('div', 'wk-links');
    const a1 = btn(`Voir les ${m.listed} annonce${m.listed > 1 ? 's' : ''}`);
    const a2 = btn(`Voir les ${m.auctions} enchère${m.auctions > 1 ? 's' : ''}`);
    a1.addEventListener('click', goMarket);
    a2.addEventListener('click', goMarket);
    links.append(a1, a2);
    market.append(stats1, stats2, chart(m.series), links);

    addNav('Description', desc);
    addNav('Informations', infos);
    addNav('Marché', market);
    main.append(nav, desc, infos, market);

    if (d.similar.length) {
      const sim = el('section', 'wk-section');
      sim.append(el('p', 'wk-kicker', '04 — Même genre'), el('h2', '', g.genres[0] || 'Même genre'));
      const list = el('div', 'wk-similar');
      d.similar.forEach((s) => {
        const b = btn('');
        if (typeof s.image_url === 'string' && s.image_url.startsWith('https://')) {
          const img = document.createElement('img');
          img.loading = 'lazy';
          img.alt = '';
          img.referrerPolicy = 'no-referrer';
          img.src = s.image_url;
          b.append(img);
        }
        b.append(el('span', '', s.titre));
        b.addEventListener('click', () => window.openWiki(s.id));
        list.append(b);
      });
      sim.append(list);
      addNav('Même genre', sim);
      main.append(sim);
    }

    const src = sourcesSection(d);
    addNav('Où l\u2019obtenir', src);
    main.append(src);

    const aside = el('aside', 'wk-aside');
    aside.append(renderCard(Object.assign({}, g, { quantite: d.mine || 0 })));
    aside.append(el('p', 'wk-tier', `${tierName}${d.mine ? ` · possédée ×${d.mine}` : ''}`));
    if (d.odds_booster !== null) {
      aside.append(el('p', 'wk-odds', `${d.odds_booster.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} % / booster`));
    }
    const ref = m.median_24h ?? m.median_7d ?? m.median_30d ?? m.median_all;
    const box = el('div', 'wk-price');
    const line1 = el('div', '', 'Médiane récente');
    line1.append(el('b', '', ref !== null && ref !== undefined ? price(ref) : (g.prix_min ? `plancher ${price(g.prix_min)}` : 'aucune vente')));
    box.append(line1);
    if (m.listed > 0) {
      const line2 = el('div', '', `${fmt(m.listed_qty)} en vente dès`);
      line2.append(el('b', '', price(m.listed_min)));
      box.append(line2);
    }
    aside.append(box);
    const market2 = btn('Voir sur le marché', 'primary');
    market2.addEventListener('click', goMarket);
    aside.append(market2);
    const rowsBox = el('div', 'wk-rows');
    [['Genre', g.genres[0] || '—'], ['Joueurs', fmt(d.proprietaires)], ['Exemplaires', fmt(d.total)]].forEach(([k, v]) => {
      const r = el('div');
      r.append(el('span', '', k), el('b', '', v));
      rowsBox.append(r);
    });
    aside.append(rowsBox);

    grid2.append(main, aside);
    root.append(back, hero, grid2);
    return root;
  }

  async function showDetail(id) {
    listView.hidden = true;
    detailView.hidden = false;
    detailView.replaceChildren(el('p', 'wk-empty', 'Chargement…'));
    window.scrollTo({ top: 0 });
    try {
      const data = await api({ a: 'game', id: String(id) });
      detailView.replaceChildren(renderDetail(data));
      document.title = data.game.titre + ' — GameVault';
    } catch (err) {
      detailView.replaceChildren(el('p', 'wk-empty', err.message));
    }
  }

  function showList() {
    detailView.hidden = true;
    listView.hidden = false;
    document.title = 'GameVault';
    syncChips();
    loadGenres();
    loadList();
  }

  function openSection() {
    HIDE.forEach((id) => {
      const node = byId(id);
      if (node) node.hidden = true;
    });
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.remove('active'));
    section.hidden = false;
  }

  function route() {
    const m = location.hash.match(/^#wiki(?:\/(\d+))?$/);
    if (!m) return false;
    openSection();
    if (m[1]) showDetail(Number(m[1]));
    else showList();
    return true;
  }

  window.openWiki = function (id) {
    const target = id ? '#wiki/' + id : '#wiki';
    if (location.hash === target) {
      route();
    } else {
      location.hash = target;
    }
  };
  window.addEventListener('hashchange', route);

  document.querySelectorAll('.tabs button').forEach((b) => {
    b.addEventListener('click', () => {
      if (section.hidden) return;
      section.hidden = true;
      document.title = 'GameVault';
      history.replaceState(null, '', location.pathname + location.search);
    });
  });
  byId('footer-wiki').addEventListener('click', () => window.openWiki());

  const originalSetView = window.setView;
  window.setView = function (view) {
    originalSetView(view);
    if (view === 'catalogue') {
      window.openWiki();
    }
  };

  (async function landing() {
    if (route()) return;
    let user = null;
    try {
      const res = await fetch('api/index.php?a=me', { credentials: 'same-origin' });
      user = (await res.json()).user;
    } catch (e) { /* ignore */ }
    if (!user) {
      window.openWiki();
      return;
    }
    for (let i = 0; i < 40 && !state.user; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (state.user && state.user.starter_claimed) {
      byId('tab-booster').click();
    } else if (!state.user) {
      window.openWiki();
    }
  })();
})();
