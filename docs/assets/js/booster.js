'use strict';

(function () {
  const ENDPOINT = 'api/booster.php';
  const MSG = {
    unauthenticated: 'Connecte-toi pour ouvrir des boosters.',
    insufficient_credits: 'Pas assez de crédits.',
    invalid_count: 'Nombre de boosters invalide.',
    invalid_pack: 'Type de booster inconnu.',
    invalid_genre: 'Genre invalide.',
    invalid_tier: 'Booster inconnu.',
    admin_only: 'Réservé aux administrateurs.',
    daily_used: 'Tu as déjà ouvert le pack du jour. Reviens demain !',
    catalogue_empty: 'Le catalogue est vide pour le moment.',
    server_error: 'Erreur serveur. Réessaie plus tard.',
    forbidden: 'Requête refusée.'
  };
  const TIERS = ['commun', 'peu_commun', 'rare', 'epique', 'legendaire', 'mythique', 'ethere'];
  const LABELS = {
    commun: 'Commun',
    peu_commun: 'Peu commun',
    rare: 'Rare',
    epique: 'Épique',
    legendaire: 'Légendaire',
    mythique: 'Mythique',
    ethere: 'Éthéré'
  };
  const WEIGHTS = { commun: 0.62974, peu_commun: 0.25, rare: 0.10, epique: 0.015, legendaire: 0.0045, mythique: 0.00075, ethere: 0.00001 };
  const SHOWN = ['peu_commun', 'rare', 'epique', 'legendaire', 'mythique', 'ethere'];
  const BASE_COUNTS = [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
  const TABS = [['free', 'Gratuits'], ['daily', 'Du jour & saison'], ['shop', 'Boutique']];
  const GOLD = ['#bfe6ff', '#3f6fd0', '#080b14'];
  const SEASON_SYM = { hiver: '冬', printemps: '春', ete: '夏', automne: '秋' };
  const SEASON_PAL = {
    hiver: ['#bfe3ff', '#3b78c4', '#0b1a33'],
    printemps: ['#ffc9e0', '#d9528f', '#33101f'],
    ete: ['#fff08a', '#e8a317', '#3a2405'],
    automne: ['#ffb36b', '#b8481a', '#2e1105']
  };
  const SHOP_STYLE = {
    legendaire: { sym: '★', pal: ['#ffd84a', '#b47a00', '#080b14'], name: 'Légendaire', sub: 'Légendaire garanti' },
    mythique: { sym: '✦', pal: ['#ff4d6d', '#b0103a', '#080b14'], name: 'Mythique', sub: 'Mythique garanti' },
    ethere: { sym: '∞', pal: ['#5ff4ff', '#7a3cff', '#080b14'], name: 'Éthéré', sub: 'Éthéré garanti · ADMIN' }
  };
  const VAULT = "<svg width='64' height='64' viewBox='0 0 32 32' aria-hidden='true'><path d='M16 5l9 5v12l-9 5-9-5V10z' fill='none' stroke='#9fd6ff' stroke-width='2' stroke-linejoin='round'/><path d='M16 11l5 5-5 5-5-5z' fill='#9fd6ff'/></svg>";
  const byId = (id) => document.getElementById(id);
  let info = null;
  let busy = false;
  let visible = false;
  let timer = null;
  let revealTimers = [];
  let activeReveal = null;
  let showingResult = false;
  let lastKey = '';
  let selected = 1;
  let dragStart = null;
  let tab = 'free';
  let view = 'shop';
  let product = null;
  let lastOpen = null;
  let uidSeq = 0;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function button(label, className) {
    const b = el('button', className || '', label);
    b.type = 'button';
    return b;
  }

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function call(action, method, body) {
    const init = { method, credentials: 'same-origin', headers: {} };
    if (method === 'POST') {
      init.headers['Content-Type'] = 'application/json';
      init.headers['X-Requested-With'] = 'GameVault';
      init.body = JSON.stringify(body || {});
    }
    let response;
    try {
      response = await fetch(ENDPOINT + '?a=' + action, init);
    } catch (error) {
      throw new Error('Serveur injoignable.');
    }
    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }
    if (!response.ok || data === null) {
      throw new Error(MSG[data && data.error] || 'Réponse invalide du serveur.');
    }
    return data;
  }

  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function plural(n, word) {
    return n + ' ' + word + (n > 1 ? 's' : '');
  }

  function hue(name) {
    let h = 0;
    for (const ch of name) {
      h = (h * 31 + ch.charCodeAt(0)) % 360;
    }
    return h;
  }

  function palette(h) {
    return [`hsl(${h},85%,64%)`, `hsl(${h},70%,38%)`, `hsl(${h},60%,12%)`];
  }

  function classicProduct() {
    return { key: 'classic', pack: 'classic', name: 'Classique', sub: 'Tout le catalogue', sym: '◆', pal: GOLD, mode: 'free' };
  }

  function genreProduct(g, rare) {
    const first = Array.from(g.nom)[0] || '?';
    return {
      key: (rare ? 'gr' : 'gs') + g.id,
      pack: rare ? 'genre' : 'genre_std',
      genre_id: g.id,
      name: g.nom,
      sub: rare ? 'Rare garanti' : `${g.count.toLocaleString('fr-FR')} jeux`,
      sym: first.toUpperCase(),
      pal: palette(hue(g.nom)),
      mode: rare ? 'fixed' : 'free',
      price: rare ? info.genre_price : 0,
      min: rare ? 'rare' : null
    };
  }

  function dailyProduct() {
    const theme = info.daily && info.daily.theme ? info.daily.theme : { nom: '?' };
    return {
      key: 'daily', pack: 'daily', name: theme.nom, sub: 'Épique garanti · 1 par jour',
      sym: (Array.from(theme.nom)[0] || '?').toUpperCase(), pal: palette(hue(theme.nom)), mode: 'daily', min: 'epique'
    };
  }

  function seasonProduct() {
    const s = info.season;
    return {
      key: 'season', pack: 'season', name: s.label, sub: 'Jeux de la saison',
      sym: SEASON_SYM[s.key] || '❄', pal: SEASON_PAL[s.key] || GOLD, mode: 'fixed', price: s.price, min: null
    };
  }

  function shopProduct(entry) {
    const style = SHOP_STYLE[entry.tier];
    return {
      key: 'shop-' + entry.tier, pack: 'shop', tier: entry.tier, name: style.name, sub: style.sub,
      sym: style.sym, pal: style.pal, mode: entry.admin ? 'admin' : 'fixed', price: entry.price, guar: entry.tier
    };
  }

  function describe(p, n) {
    if (p.mode === 'free') {
      const freeUsed = Math.min(n, info.free);
      const paid = n - freeUsed;
      const cost = paid * info.price;
      let text;
      if (paid === 0) {
        text = `Gratuit · ${info.free} restant${info.free > 1 ? 's' : ''}`;
      } else if (freeUsed === 0) {
        text = cost.toLocaleString('fr-FR') + ' crédits';
      } else {
        text = `${freeUsed} gratuit${freeUsed > 1 ? 's' : ''} + ${cost.toLocaleString('fr-FR')} crédits`;
      }
      return { text, cost, paid, ok: true };
    }
    if (p.mode === 'daily') {
      const ok = Boolean(info.daily && info.daily.available);
      return { text: ok ? 'Gratuit · 1 par jour' : 'Déjà ouvert aujourd’hui', cost: 0, paid: 0, ok };
    }
    if (p.mode === 'admin') {
      return { text: 'Admin · gratuit', cost: 0, paid: 0, ok: true };
    }
    const cost = n * p.price;
    return { text: cost.toLocaleString('fr-FR') + ' crédits', cost, paid: n, ok: true };
  }

  function optionList(p) {
    if (p.mode === 'daily') {
      return [1];
    }
    const set = new Set(BASE_COUNTS.filter((n) => n <= info.max_open));
    if (p.mode === 'free' && info.free > 0) {
      set.add(Math.min(info.free, info.max_open));
    }
    return Array.from(set).sort((a, b) => a - b);
  }

  function normalized(minTier) {
    const allowed = TIERS.slice(TIERS.indexOf(minTier));
    const total = allowed.reduce((acc, t) => acc + WEIGHTS[t], 0);
    const out = {};
    allowed.forEach((t) => { out[t] = WEIGHTS[t] / total; });
    return out;
  }

  function atLeastOne(p, tier, n) {
    const std = WEIGHTS[tier];
    if (p.guar) {
      const pg = normalized(p.guar)[tier] || 0;
      return 1 - Math.pow(1 - std, 4 * n) * Math.pow(1 - pg, n);
    }
    const pc = p.min ? (normalized(p.min)[tier] || 0) : std;
    return 1 - Math.pow(1 - pc, 5 * n);
  }

  function packSvg(p, n, uid) {
    const c = p.pal[0];
    const c2 = p.pal[1];
    const special = p.pack === 'shop';
    const id = (s) => s + '-' + uid;
    const symSize = Array.from(p.sym).length > 2 ? 34 : 74;
    const nameSize = p.name.length > 12 ? 24 : 34;
    const mono = "font-family='VT323, monospace'";
    let bars = '';
    for (let i = 0, x = 34; x < 220; i += 1) {
      const w = 1 + ((p.name.charCodeAt(i % p.name.length) + i * 7) % 4);
      bars += `<rect x='${x}' y='318' width='${w}' height='16'/>`;
      x += w + 3;
    }
    const corner = [[22, 34], [238, 34], [22, 342], [238, 342]]
      .map(([x, y]) => `<rect x='${x - 3}' y='${y - 3}' width='6' height='6' fill='#fff'/>`).join('');
    const body = `<path d='M10 4H250V344L230 364H10Z' fill='#080b14'/>`
      + `<path d='M10 4H250V344L230 364H10Z' fill='url(#${id('dot')})'/>`
      + `<path d='M10 4H250V344L230 364H10Z' fill='url(#${id('fade')})' stroke='${c}' stroke-width='2'/>`
      + `<rect x='11' y='5' width='238' height='18' fill='url(#${id('crimp')})'/>`
      + `<rect x='22' y='34' width='216' height='308' fill='none' stroke='${c}' stroke-opacity='.6'/>${corner}`
      + `<text x='32' y='54' ${mono} font-size='17' fill='${c}'>GAMEVAULT</text>`
      + `<text x='228' y='54' ${mono} font-size='17' text-anchor='end' fill='#e4f3ff'>${special ? 'SPECIAL' : 'MODULE'}</text>`
      + `<path d='M22 64H238' stroke='${c}' stroke-opacity='.6'/>`
      + `<rect x='54' y='80' width='152' height='152' fill='${c}'/>`
      + `<rect x='54' y='80' width='152' height='152' fill='url(#${id('grain')})'/>`
      + `<path d='M46 94V72H68M192 72H214V94M214 218V240H192M68 240H46V218' fill='none' stroke='#e4f3ff' stroke-width='2'/>`
      + `<rect x='80' y='106' width='100' height='100' fill='#080b14'/>`
      + `<text x='130' y='${156 + symSize * 0.32}' ${mono} font-size='${symSize}' text-anchor='middle' fill='${c}'>${esc(p.sym)}</text>`
      + `<text x='130' y='268' ${mono} font-size='${nameSize}' text-anchor='middle' fill='#fff'>${esc(p.name.toUpperCase())}</text>`
      + `<text x='130' y='287' ${mono} font-size='16' text-anchor='middle' fill='${c}'>${esc(p.sub)}</text>`
      + `<path d='M22 297H238' stroke='${c}' stroke-opacity='.6'/>`
      + `<text x='130' y='312' ${mono} font-size='15' text-anchor='middle' fill='#e4f3ff'>${n > 1 ? '×' + n + ' // ' : ''}${plural(n * info.count, 'carte').toUpperCase()}</text>`
      + `<g fill='#e4f3ff'>${bars}</g>`;
    const slices = special
      ? [[92, 22, 'a'], [170, 14, 'b'], [252, 30, 'c']].map(([y, h, k]) =>
        `<clipPath id='${id('cl' + k)}'><rect x='0' y='${y}' width='260' height='${h}'/></clipPath>`).join('')
      : '';
    const glitch = special
      ? ['a', 'b', 'c'].map((k) => `<g class='gp-slice gp-${k}'><use href='#${id('body')}' clip-path='url(#${id('cl' + k)})'/></g>`).join('')
        + `<rect class='gp-scan' x='11' y='24' width='238' height='3' fill='#fff'/>`
      : '';
    return `<svg class='gp${special ? ' gp-special' : ''}' viewBox='0 0 260 368' xmlns='http://www.w3.org/2000/svg' aria-hidden='true' style='--c:${c}'>`
      + `<defs>`
      + `<pattern id='${id('dot')}' width='6' height='6' patternUnits='userSpaceOnUse'><rect width='1.6' height='1.6' fill='${c}' opacity='.28'/></pattern>`
      + `<pattern id='${id('grain')}' width='3' height='3' patternUnits='userSpaceOnUse'><rect width='1.2' height='1.2' fill='#080b14'/></pattern>`
      + `<pattern id='${id('crimp')}' width='8' height='18' patternUnits='userSpaceOnUse'><rect width='4' height='18' fill='${c}' opacity='.55'/></pattern>`
      + `<linearGradient id='${id('fade')}' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${c2}' stop-opacity='.45'/><stop offset='.55' stop-color='${c2}' stop-opacity='0'/><stop offset='1' stop-color='${c2}' stop-opacity='.35'/></linearGradient>`
      + slices
      + `</defs>`
      + `<g id='${id('body')}'>${body}</g>${glitch}</svg>`;
  }

  const shopEl = el('div');
  shopEl.id = 'b-shop';
  shopEl.hidden = true;
  const shopHead = el('div', 'b-head');
  shopHead.append(el('h2', '', 'Choisis ton booster'));
  const tabsEl = el('div', 'b-tabs');
  tabsEl.setAttribute('role', 'tablist');
  const tabButtons = TABS.map(([key, label]) => {
    const b = button(label);
    b.dataset.tab = key;
    b.addEventListener('click', () => {
      tab = key;
      lastKey = '';
      render();
    });
    tabsEl.append(b);
    return b;
  });
  shopHead.append(tabsEl);
  const freeLine = el('p', 'b-free-line');
  const rowsEl = el('div');
  rowsEl.id = 'b-rows';
  shopEl.append(shopHead, freeLine, rowsEl);
  byId('b-stage').before(shopEl);

  const stageHead = el('div', 'b-stage-head');
  const backBtn = button('← Boosters', 'ghost b-back');
  const stageTitle = el('h3');
  const stageSub = el('p');
  stageHead.append(backBtn, stageTitle, stageSub);
  byId('b-stage').prepend(stageHead);

  function clearResult() {
    byId('b-result').replaceChildren();
    byId('b-result').className = 'grid';
    byId('b-summary').textContent = '';
    byId('b-reveal').hidden = true;
  }

  backBtn.addEventListener('click', () => {
    view = 'shop';
    lastKey = '';
    render();
  });

  function tileLabel(p) {
    if (p.mode === 'free') {
      return info.free > 0 ? 'Gratuit' : info.price + ' cr.';
    }
    if (p.mode === 'daily') {
      return info.daily && info.daily.available ? 'Gratuit' : 'Déjà ouvert';
    }
    if (p.mode === 'admin') {
      return 'ADMIN';
    }
    return p.price.toLocaleString('fr-FR') + ' cr.';
  }

  function selectProduct(p) {
    product = p;
    selected = 1;
    view = 'stage';
    lastKey = '';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function tile(p) {
    const b = button('', 'b-tile' + (p.pack === 'shop' ? ' b-special t-' + p.tier : ''));
    const art = el('div', 'b-tile-art');
    art.innerHTML = packSvg(p, 1, 't' + (++uidSeq));
    b.append(art, el('span', 'b-tile-price', tileLabel(p)));
    b.setAttribute('aria-label', p.name + ' — ' + p.sub);
    b.disabled = p.mode === 'daily' && !(info.daily && info.daily.available);
    b.addEventListener('click', () => selectProduct(p));
    return b;
  }

  function railSection(title, sub, products) {
    const sec = el('section', 'b-rail-sec');
    const head = el('div', 'b-rail-head');
    head.append(el('h3', '', title), el('p', '', sub));
    const rail = el('div', 'b-rail');
    products.forEach((p) => rail.append(tile(p)));
    rail.addEventListener('wheel', (event) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
        return;
      }
      const max = rail.scrollWidth - rail.clientWidth;
      if (max <= 0) {
        return;
      }
      const atStart = rail.scrollLeft <= 0 && event.deltaY < 0;
      const atEnd = rail.scrollLeft >= max - 1 && event.deltaY > 0;
      if (atStart || atEnd) {
        return;
      }
      event.preventDefault();
      rail.scrollLeft += event.deltaY;
    }, { passive: false });
    sec.append(head, rail);
    return sec;
  }

  function renderShop() {
    tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    const saved = Array.from(rowsEl.querySelectorAll('.b-rail')).map((r) => r.scrollLeft);
    const sections = [];
    const genres = info.genres || [];
    if (tab === 'free') {
      sections.push(railSection(
        'Boosters gratuits',
        `Utilise ton stock gratuit (${info.free}/${info.max_free}), ensuite ${info.price} crédits par booster.`,
        [classicProduct()].concat(genres.map((g) => genreProduct(g, false)))
      ));
    } else if (tab === 'daily') {
      sections.push(railSection('Pack du jour', 'Épique garanti sur 5 cartes · gratuit une fois par jour.', [dailyProduct()]));
      sections.push(railSection(`Saison · ${info.season.label}`, `Jeux sortis en ${info.season.label.toLowerCase()} · ${info.season.price} crédits.`, [seasonProduct()]));
    } else {
      sections.push(railSection('Boosters spéciaux', 'Une carte de rareté garantie par booster, les 4 autres au tirage classique.', (info.shop || []).map(shopProduct)));
      sections.push(railSection(`Genres · Rare garanti`, `${info.genre_price} crédits · 5 cartes Rare ou mieux.`, genres.map((g) => genreProduct(g, true))));
    }
    rowsEl.replaceChildren(...sections);
    rowsEl.querySelectorAll('.b-rail').forEach((r, i) => {
      if (saved[i]) {
        r.scrollLeft = saved[i];
      }
    });
  }

  function renderOdds(p, n) {
    byId('b-odds').replaceChildren(...SHOWN.map((t) => {
      const pct = atLeastOne(p, t, n) * 100;
      const row = document.createElement('li');
      row.className = 'r-' + t;
      const dot = document.createElement('i');
      const name = document.createElement('span');
      name.textContent = LABELS[t];
      const bar = document.createElement('span');
      bar.className = 'bar';
      const fill = document.createElement('b');
      fill.style.width = pct.toFixed(2) + '%';
      bar.append(fill);
      const value = document.createElement('span');
      value.className = 'pct';
      const formatted = pct < 0.1 ? pct.toFixed(3) : (pct < 10 ? pct.toFixed(2) : pct.toFixed(1));
      value.textContent = formatted.replace('.', ',') + ' %';
      row.append(dot, name, bar, value);
      return row;
    }));
  }

  function renderStage() {
    const p = product;
    if (!p) {
      view = 'shop';
      renderShop();
      return;
    }
    const list = optionList(p);
    if (!list.includes(selected)) {
      selected = 1;
    }
    const detail = describe(p, selected);
    stageTitle.textContent = p.name;
    stageSub.textContent = p.sub;
    byId('b-pack-art').innerHTML = packSvg(p, selected, 's');
    byId('b-pack').classList.toggle('b-special', p.pack === 'shop');
    byId('b-options').replaceChildren(...list.map((n) => {
      const d = describe(p, n);
      const b = button('×' + n, 'b-pill' + (p.mode === 'free' && n > 1 && n === info.free ? ' best' : ''));
      b.setAttribute('aria-pressed', n === selected ? 'true' : 'false');
      b.disabled = busy || !d.ok || d.cost > info.credits;
      b.addEventListener('click', () => {
        selected = n;
        lastKey = '';
        render();
      });
      return b;
    }));
    byId('b-options').hidden = list.length < 2;
    byId('b-open').disabled = busy || !detail.ok || detail.cost > info.credits;
    byId('b-open-sub').textContent = detail.text;
    byId('b-info').textContent = `${info.credits.toLocaleString('fr-FR')} crédits`
      + (p.mode === 'free' ? ` · ${info.free}/${info.max_free} gratuits · ${info.price} crédits/booster payant` : '');
    renderOdds(p, selected);
  }

  function render() {
    const stage = byId('b-stage');
    if (!state.user || !info) {
      stage.hidden = true;
      shopEl.hidden = true;
      byId('b-msg').textContent = !state.user ? 'Connecte-toi pour ouvrir des boosters.' : 'Chargement…';
      lastKey = '';
      return;
    }
    const hideAll = Boolean(activeReveal) || showingResult;
    stage.hidden = hideAll || view !== 'stage';
    shopEl.hidden = hideAll || view !== 'shop';
    const freeText = info.free >= info.max_free
      ? `Stock plein (${info.max_free}/${info.max_free})`
      : 'Prochain booster gratuit dans ' + formatTime(info.next_in);
    freeLine.textContent = `${info.free}/${info.max_free} gratuits · ${freeText} · ${info.credits.toLocaleString('fr-FR')} crédits`;
    byId('b-timer').textContent = product && product.mode === 'free' ? freeText : '';
    const key = [view, tab, info.free, info.credits, busy, selected, product ? product.key : '', info.daily && info.daily.available, (info.genres || []).length, info.is_admin].join('|');
    if (key !== lastKey) {
      lastKey = key;
      if (view === 'shop') {
        renderShop();
      } else {
        renderStage();
      }
    }
  }

  function applyState(next) {
    info = next;
    if (state.user) {
      state.user = Object.assign({}, state.user, { credits: next.credits });
      renderAccount();
    }
    render();
  }

  async function openProduct(p, n) {
    if (busy || !info) {
      return;
    }
    const d = describe(p, n);
    if (!d.ok) {
      byId('b-msg').textContent = MSG.daily_used;
      return;
    }
    if (d.cost > info.credits) {
      byId('b-msg').textContent = MSG.insufficient_credits;
      return;
    }
    if (d.cost > 0 && !window.confirm(`Dépenser ${d.cost.toLocaleString('fr-FR')} crédits pour ${plural(n, 'booster')} ?`)) {
      return;
    }
    busy = true;
    showingResult = false;
    render();
    byId('b-msg').textContent = '';
    byId('b-summary').textContent = '';
    try {
      const data = await call('open', 'POST', { count: n, pack: p.pack, genre_id: p.genre_id || 0, tier: p.tier || '' });
      lastOpen = { p, n };
      applyState(data.state);
      if (visible && state.user) {
        startCardReveal(data);
      }
    } catch (error) {
      byId('b-msg').textContent = error.message;
    }
    busy = false;
    lastKey = '';
    render();
    if (!info) {
      refresh();
    }
  }

  function triggerOpen() {
    if (!info || busy || !product) {
      return;
    }
    const pack = byId('b-pack');
    pack.classList.remove('rip');
    void pack.offsetWidth;
    pack.classList.add('rip');
    openProduct(product, selected);
  }

  function updateRevealButton() {
    const b = byId('b-reveal');
    const closed = document.querySelectorAll('#b-result .flip:not(.open)').length;
    b.hidden = closed === 0;
  }

  function reveal(wrap) {
    if (wrap.classList.contains('open')) {
      return;
    }
    wrap.classList.add('open');
    wrap.setAttribute('aria-pressed', 'true');
    updateRevealButton();
  }

  function makeCard(game, index, opened) {
    const tier = TIERS.includes(game.rarete) ? game.rarete : 'commun';
    const wrap = document.createElement('div');
    wrap.className = 'flip r-' + tier;
    if (opened) {
      wrap.classList.add('open');
      wrap.style.animationDelay = (Math.min(index, 12) * 40) + 'ms';
    } else {
      if (TIERS.indexOf(tier) >= 3) {
        wrap.classList.add('teaser');
      }
      wrap.style.animationDelay = (index * 120) + 'ms';
    }
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'button');
    wrap.setAttribute('aria-pressed', opened ? 'true' : 'false');
    wrap.setAttribute('aria-label', opened ? game.titre : 'Carte face cachée, appuie pour la retourner');
    const inner = document.createElement('div');
    inner.className = 'flip-inner';
    const back = document.createElement('div');
    back.className = 'face back';
    back.innerHTML = VAULT;
    const front = document.createElement('div');
    front.className = 'face front';
    const tag = document.createElement('span');
    tag.className = 'rarity';
    tag.textContent = LABELS[tier];
    const holo = document.createElement('span');
    holo.className = 'holo';
    front.append(renderCard(game), tag, holo);
    inner.append(back, front);
    wrap.append(inner);
    if (opened && game.nouveau) {
      wrap.append(el('span', 'new-tag', 'Nouveau'));
    }
    wrap.addEventListener('click', () => reveal(wrap));
    wrap.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        reveal(wrap);
      }
    });
    return wrap;
  }

  function showSummary(data) {
    revealTimers.forEach(clearTimeout);
    revealTimers = [];
    const sorted = data.items.slice().sort((a, b) => {
      const diff = TIERS.indexOf(b.rarete) - TIERS.indexOf(a.rarete);
      return diff !== 0 ? diff : a.titre.localeCompare(b.titre);
    });
    const isFan = sorted.length > 0 && sorted.length <= 5;
    const ordered = sorted.slice();
    let bestIndex = 0;
    if (isFan && ordered.length >= 3) {
      const best = ordered.shift();
      bestIndex = Math.floor(ordered.length / 2);
      ordered.splice(bestIndex, 0, best);
    }
    const result = byId('b-result');
    result.className = isFan ? 'grid gv-fan' : 'grid';
    result.replaceChildren(...ordered.map((game, index) => {
      const wrap = makeCard(game, index, true);
      if (index === bestIndex && ordered.length > 0) {
        wrap.classList.add('best-card');
        const badge = document.createElement('span');
        badge.className = 'best-tag';
        badge.textContent = 'Meilleure carte';
        wrap.append(badge);
      }
      return wrap;
    }));
    updateRevealButton();
  }

  function summaryText(data) {
    const tally = {};
    let cards = 0;
    for (const game of data.items) {
      tally[game.rarete] = (tally[game.rarete] || 0) + game.obtenu;
      cards += game.obtenu;
    }
    const parts = TIERS.slice().reverse().filter((t) => tally[t]).map((t) => `${tally[t]} ${LABELS[t]}`);
    const o = data.opened;
    const list = `${cards} cartes : ${parts.join(', ')}`;
    if (o.pack === 'daily') {
      return `Pack du jour · ${list}`;
    }
    if (o.pack === 'classic' || o.pack === 'genre_std') {
      return `${plural(o.boosters, 'booster')} ouvert${o.boosters > 1 ? 's' : ''} (${o.free} gratuit${o.free > 1 ? 's' : ''}, ${o.paid} payant${o.paid > 1 ? 's' : ''}, ${o.cost} crédits) · ${list}`;
    }
    return `${plural(o.boosters, 'booster')} ouvert${o.boosters > 1 ? 's' : ''} (${o.cost.toLocaleString('fr-FR')} crédits) · ${list}`;
  }

  function recapText(o) {
    return `${o.new} nouvelle${o.new > 1 ? 's' : ''} carte${o.new > 1 ? 's' : ''}, ${o.dupes} doublon${o.dupes > 1 ? 's' : ''}`;
  }

  function revealAll() {
    const closed = Array.from(document.querySelectorAll('#b-result .flip:not(.open)'));
    closed.forEach((wrap, index) => {
      revealTimers.push(setTimeout(() => reveal(wrap), index * 450));
    });
  }

  function cancelCardReveal() {
    if (activeReveal) {
      activeReveal();
    }
  }

  function startCardReveal(data) {
    cancelCardReveal();
    const stage = byId('b-stage');
    const result = byId('b-result');
    const summary = byId('b-summary');
    const revealAllButton = byId('b-reveal');

    const cards = data.items
      .slice()
      .sort((a, b) => TIERS.indexOf(a.rarete) - TIERS.indexOf(b.rarete))
      .flatMap((game) => Array.from({ length: game.obtenu }, (_, i) => Object.assign({}, game, { obtenu: 1, nouveau: Boolean(game.nouveau) && i === 0 })));

    if (!cards.length) {
      showingResult = true;
      showSummary(data);
      summary.textContent = summaryText(data);
      render();
      return;
    }

    const scene = el('section', 'gv-reveal');
    scene.setAttribute('aria-label', 'Révélation des cartes');
    const pile = el('div', 'gv-reveal-pile');
    const tierLine = el('p', 'gv-reveal-tier');
    const caption = el('p', 'gv-reveal-caption');
    caption.setAttribute('aria-live', 'polite');

    const showThumbs = cards.length <= 10;
    const thumbs = showThumbs ? el('div', 'gv-reveal-thumbs') : null;
    const thumbNodes = showThumbs ? cards.map(() => {
      const slot = el('span', 'gv-thumb');
      thumbs.append(slot);
      return slot;
    }) : [];

    const progress = el('p', 'gv-reveal-progress');
    const controls = el('div', 'gv-reveal-controls');
    const next = el('button', 'primary');
    const skip = el('button', 'ghost', 'Tout révéler');
    next.type = 'button';
    skip.type = 'button';
    controls.append(next, skip);
    scene.append(pile, tierLine, caption);
    if (thumbs) {
      scene.append(thumbs);
    }
    scene.append(progress, controls);

    let index = 0;
    let faceUp = false;
    let card = null;

    function cleanup() {
      scene.remove();
      activeReveal = null;
      render();
    }

    function finish() {
      showingResult = true;
      cleanup();
      showSummary(data);
      const recap = el('strong', 'b-recap-main', recapText(data.opened));
      const detail = document.createTextNode(summaryText(data));
      const actions = el('div', 'gv-reveal-controls');
      const again = button('Ouvrir un autre', 'primary');
      const change = button('Changer de booster', 'ghost');
      const collection = button('Voir ma collection', 'ghost');
      again.addEventListener('click', () => {
        clearResult();
        showingResult = false;
        if (lastOpen) {
          product = lastOpen.p;
          selected = lastOpen.n;
          view = 'stage';
        }
        lastKey = '';
        render();
        if (lastOpen) {
          openProduct(lastOpen.p, lastOpen.n);
        }
      });
      change.addEventListener('click', () => {
        clearResult();
        showingResult = false;
        view = 'shop';
        lastKey = '';
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      collection.addEventListener('click', () => {
        const t = document.querySelector('[data-view="collection"]');
        if (t) {
          t.click();
        }
      });
      actions.append(again, change, collection);
      summary.replaceChildren(recap, detail, actions);
      summary.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function updateThumbs(revealed) {
      if (!showThumbs) {
        return;
      }
      thumbNodes.forEach((slot, i) => {
        slot.classList.toggle('now', i === index);
        if (i === index && revealed && !slot.classList.contains('done')) {
          const game = cards[i];
          const tier = TIERS.includes(game.rarete) ? game.rarete : 'commun';
          slot.classList.add('done', 'r-' + tier);
          if (typeof game.image_url === 'string' && game.image_url.startsWith('https://')) {
            const img = document.createElement('img');
            img.src = game.image_url;
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            slot.replaceChildren(img);
          }
        }
      });
    }

    function showFaceDown() {
      const game = cards[index];
      faceUp = false;
      scene.dataset.tier = 'commun';
      const visual = makeCard(game, 0, true);
      card = visual.cloneNode(true);
      card.classList.remove('open', 'teaser');
      card.removeAttribute('tabindex');
      card.removeAttribute('role');
      card.removeAttribute('aria-pressed');
      card.removeAttribute('aria-label');
      card.setAttribute('aria-hidden', 'true');
      pile.replaceChildren(card);
      tierLine.textContent = '';
      caption.textContent = 'Touche la carte pour la retourner';
      progress.textContent = `${index + 1} / ${cards.length}`;
      next.textContent = 'Retourner la carte';
      updateThumbs(false);
    }

    function advance() {
      if (!faceUp) {
        const game = cards[index];
        const tier = TIERS.includes(game.rarete) ? game.rarete : 'commun';
        faceUp = true;
        card.classList.add('open');
        scene.dataset.tier = tier;
        tierLine.textContent = LABELS[tier];
        caption.textContent = game.nouveau ? game.titre + ' · Nouveau !' : game.titre;
        next.textContent = index + 1 === cards.length ? 'Voir le bilan' : 'Carte suivante';
        updateThumbs(true);
        return;
      }
      if (++index >= cards.length) {
        finish();
      } else {
        showFaceDown();
      }
    }

    revealTimers.forEach(clearTimeout);
    revealTimers = [];
    result.replaceChildren();
    result.className = 'grid';
    revealAllButton.hidden = true;
    summary.textContent = '';
    activeReveal = cleanup;
    stage.hidden = true;
    shopEl.hidden = true;
    stage.after(scene);

    pile.addEventListener('click', advance);
    next.addEventListener('click', advance);
    skip.addEventListener('click', finish);
    next.addEventListener('keydown', (event) => {
      if (event.repeat && (event.key === ' ' || event.key === 'Enter')) {
        event.preventDefault();
      }
    });

    showFaceDown();
    next.focus();
  }

  async function refresh() {
    if (!state.user || busy) {
      render();
      return;
    }
    busy = true;
    try {
      applyState(await call('status', 'GET'));
      byId('b-msg').textContent = '';
    } catch (error) {
      byId('b-msg').textContent = error.message;
    }
    busy = false;
    render();
  }

  function tick() {
    if (!visible) {
      return;
    }
    if (!state.user) {
      info = null;
      render();
      return;
    }
    if (!info) {
      refresh();
      return;
    }
    if (info.free < info.max_free) {
      info.next_in -= 1;
      if (info.next_in <= 0) {
        refresh();
        return;
      }
    }
    render();
  }

  function showBooster() {
    visible = true;
    byId('browse').hidden = true;
    byId('booster').hidden = false;
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    byId('tab-booster').classList.add('active');
    info = null;
    lastKey = '';
    view = 'shop';
    showingResult = false;
    clearResult();
    render();
    if (state.user) {
      refresh();
    } else {
      byId('auth').showModal();
    }
    clearInterval(timer);
    timer = setInterval(tick, 1000);
  }

  function hideBooster() {
    cancelCardReveal();
    visible = false;
    clearInterval(timer);
    byId('browse').hidden = false;
    byId('booster').hidden = true;
    byId('tab-booster').classList.remove('active');
  }

  const packEl = byId('b-pack');
  const tearLine = byId('b-tear-line');
  packEl.addEventListener('pointerdown', (event) => {
    if (!info || busy) {
      return;
    }
    dragStart = event.clientX;
    packEl.classList.add('tearing');
    packEl.setPointerCapture(event.pointerId);
  });
  packEl.addEventListener('pointermove', (event) => {
    if (dragStart === null) {
      return;
    }
    const width = packEl.getBoundingClientRect().width || 240;
    const progress = Math.min(1, Math.abs(event.clientX - dragStart) / (width * 0.6));
    tearLine.style.width = (progress * 100).toFixed(0) + '%';
    if (progress >= 1) {
      dragStart = null;
      packEl.classList.remove('tearing');
      tearLine.style.width = '0';
      triggerOpen();
    }
  });
  const resetDrag = () => {
    dragStart = null;
    packEl.classList.remove('tearing');
    tearLine.style.width = '0';
  };
  packEl.addEventListener('pointerup', resetDrag);
  packEl.addEventListener('pointercancel', resetDrag);
  packEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      triggerOpen();
    }
  });

  const revealButton = document.createElement('button');
  revealButton.type = 'button';
  revealButton.id = 'b-reveal';
  revealButton.className = 'ghost';
  revealButton.textContent = 'Tout révéler';
  revealButton.hidden = true;
  byId('b-result').before(revealButton);
  revealButton.addEventListener('click', revealAll);

  byId('b-open').addEventListener('click', triggerOpen);

  byId('b-result').addEventListener('pointermove', (event) => {
    const face = event.target.closest('.flip.open .front');
    if (!face) {
      return;
    }
    const rect = face.getBoundingClientRect();
    face.style.setProperty('--mx', ((event.clientX - rect.left) / rect.width * 100).toFixed(1) + '%');
    face.style.setProperty('--my', ((event.clientY - rect.top) / rect.height * 100).toFixed(1) + '%');
  });

  byId('tab-booster').addEventListener('click', showBooster);
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', hideBooster));
})();
