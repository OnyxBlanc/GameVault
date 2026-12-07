'use strict';

(function () {
  const API = 'api/market.php';
  const COLL = 'api/index.php';
  const RAR = { commun: 'Commun', peu_commun: 'Peu commun', rare: 'Rare', epique: 'Épique', legendaire: 'Légendaire', mythique: 'Mythique', ethere: 'Éthéré' };
  const ERR = {
    insufficient_credits: 'Crédits insuffisants (frais de dépôt inclus).',
    insufficient_cards: 'Tu ne possèdes pas assez d’exemplaires de cette carte.',
    price_below_min: 'Prix inférieur au minimum autorisé.',
    cannot_bid_own: 'Tu ne peux pas enchérir sur ta propre enchère.',
    bid_too_low: 'Enchère trop basse.',
    auction_closed: 'Cette enchère est terminée.',
    not_found: 'Élément introuvable ou déjà clôturé.',
    invalid_params: 'Paramètres invalides.',
    market_disabled: 'Le marché est temporairement fermé.',
    maintenance: 'Site en maintenance.',
    banned: 'Compte banni.',
    timeout: 'Compte temporairement suspendu.',
    unauthenticated: 'Connecte-toi pour utiliser le marché.',
    server_error: 'Erreur serveur. Vérifie que la migration 2026-12-02_vente.sql est exécutée.'
  };
  const HOURS = [12, 24, 48];
  const byId = (id) => document.getElementById(id);
  let cfg = { fee: 5, deposit: 0, min: {} };
  let page = 1;
  let pages = 1;
  let query = '';
  let sort = 'doublons_desc';
  let timer = null;
  let aucTicker = null;
  let defaultMode = 'fixed';
  let busy = false;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function setMsg(text) {
    const m = byId('m-msg');
    if (m) m.textContent = text || '';
  }

  async function api(url, method, body) {
    const init = { method, credentials: 'same-origin', headers: {} };
    if (method === 'POST') {
      init.headers['Content-Type'] = 'application/json';
      init.headers['X-Requested-With'] = 'GameVault';
      init.body = JSON.stringify(body || {});
    }
    let res;
    try {
      res = await fetch(url, init);
    } catch (e) {
      throw new Error('Serveur injoignable.');
    }
    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }
    if (!res.ok || data === null) {
      const extra = data && data.min !== undefined ? ' (min ' + data.min + ' cr.)' : '';
      throw new Error((ERR[data && data.error] || (data && data.error) || 'Erreur serveur.') + extra);
    }
    return data;
  }

  const nf = (n) => Number(n).toLocaleString('fr-FR');

  function depositFor(total) {
    return cfg.deposit > 0 && total > 0 ? Math.max(1, Math.ceil(total * cfg.deposit / 100)) : 0;
  }

  function parseDate(str) {
    if (!str) return null;
    const d = new Date(String(str).replace(' ', 'T'));
    return isNaN(d.getTime()) ? null : d;
  }

  function remainingText(end) {
    if (!end) return '';
    const ms = end.getTime() - Date.now();
    if (ms <= 0) return 'Terminée';
    const totalMin = Math.floor(ms / 60000);
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return 'Fin dans ' + d + ' j ' + h + ' h';
    if (h > 0) return 'Fin dans ' + h + ' h ' + m + ' min';
    const s = Math.floor((ms % 60000) / 1000);
    return 'Fin dans ' + m + ' min ' + s + ' s';
  }

  function openDialog(item, onDone) {
    const dlg = el('dialog', 'v-dialog');
    const s = { mode: defaultMode, hours: 24 };
    const minP = Number(cfg.min[item.rarete] || 1);

    const head = el('div', 'v-head');
    const close = el('button', 'v-close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', 'Fermer');
    head.append(el('h2', '', 'Mettre en vente'), close);

    const sum = el('div', 'v-sum');
    if (item.image_url) {
      const img = document.createElement('img');
      img.src = item.image_url;
      img.alt = item.titre;
      sum.append(img);
    }
    const info = el('div');
    info.append(
      el('h3', '', item.titre),
      el('div', 'v-rar', RAR[item.rarete] || item.rarete),
      el('p', 'v-meta', item.quantite + ' copie' + (item.quantite > 1 ? 's' : '') + ' vendable' + (item.quantite > 1 ? 's' : ''))
    );
    sum.append(info);

    const modes = el('div', 'v-modes');
    const bFixed = el('button');
    bFixed.type = 'button';
    bFixed.append(el('strong', '', 'Prix fixe'), el('span', '', 'Le premier acheteur l’emporte'));
    const bAuc = el('button');
    bAuc.type = 'button';
    bAuc.append(el('strong', '', 'Enchère'), el('span', '', 'Le plus offrant à la fin'));
    modes.append(bFixed, bAuc);

    const mkInput = (value, min) => {
      const i = document.createElement('input');
      i.type = 'number';
      i.min = String(min);
      i.max = '10000000';
      i.value = value;
      return i;
    };
    const fixedBox = el('div', 'v-fields');
    const priceIn = mkInput(String(minP), minP);
    const priceLab = el('label', '', 'Prix unitaire (cr.)');
    priceLab.append(priceIn, el('small', '', 'Minimum ' + nf(minP) + ' cr. pour cette rareté'));
    const qtyIn = mkInput('1', 1);
    qtyIn.max = String(item.quantite);
    const qtyLab = el('label', '', 'Quantité');
    qtyLab.append(qtyIn, el('small', '', 'Maximum ' + item.quantite));
    fixedBox.append(priceLab);
    if (item.quantite > 1) fixedBox.append(qtyLab);

    const aucBox = el('div', 'v-fields');
    const startIn = mkInput(String(minP), minP);
    const startLab = el('label', '', 'Mise de départ (cr.)');
    startLab.append(startIn, el('small', '', 'Minimum ' + nf(minP) + ' cr. pour cette rareté'));
    const buyIn = mkInput('', 1);
    const buyLab = el('label', '', 'Achat immédiat (optionnel)');
    buyLab.append(buyIn, el('small', '', 'Au-dessus de la mise de départ'));
    aucBox.append(startLab, buyLab);

    const hours = el('div', 'v-hours');
    hours.append(el('span', '', 'Durée'));
    const hBtns = HOURS.map((h) => {
      const b = el('button', '', h + ' h');
      b.type = 'button';
      b.addEventListener('click', () => {
        s.hours = h;
        refresh();
      });
      hours.append(b);
      return { h, b };
    });

    const recap = el('div', 'v-recap');
    const rDep = el('div');
    const rTax = el('div');
    const rNet = el('div', 'v-net');
    recap.append(rDep, rTax, rNet);
    const err = el('p', 'v-err');
    err.setAttribute('role', 'alert');

    const actions = el('div', 'v-actions');
    const cancel = el('button', 'ghost', 'Annuler');
    cancel.type = 'button';
    const go = el('button', 'v-go');
    go.type = 'button';
    actions.append(cancel, go);

    const body = el('div', 'v-body');
    body.append(sum, modes, fixedBox, aucBox, hours, recap, err, actions);
    dlg.append(head, body);
    document.body.append(dlg);

    const num = (i) => Math.max(0, Math.floor(Number(i.value) || 0));
    function figures() {
      const fixed = s.mode === 'fixed';
      const qty = fixed ? Math.min(Math.max(1, num(qtyIn)), item.quantite) : 1;
      const unit = fixed ? num(priceIn) : num(startIn);
      const total = unit * qty;
      const dep = depositFor(total);
      const tax = Math.floor(total * cfg.fee / 100);
      return { fixed, qty, unit, total, dep, tax, net: total - tax - dep };
    }

    function refresh() {
      const f = figures();
      bFixed.classList.toggle('active', f.fixed);
      bAuc.classList.toggle('active', !f.fixed);
      fixedBox.hidden = !f.fixed;
      aucBox.hidden = f.fixed;
      hBtns.forEach((x) => x.b.classList.toggle('active', x.h === s.hours));
      rDep.replaceChildren(el('span', '', 'Frais de dépôt (' + cfg.deposit + ' %, non remboursés)'), el('span', '', '- ' + nf(f.dep) + ' cr.'));
      rTax.replaceChildren(el('span', '', 'Taxe de vente (' + cfg.fee + ' %)'), el('span', '', '- ' + nf(f.tax) + ' cr.'));
      rNet.replaceChildren(el('span', '', f.fixed ? 'Gain net' : 'Gain net au prix de départ'), el('b', '', nf(f.net) + ' cr.'));
      go.textContent = 'Mettre en vente · ' + nf(f.dep) + ' cr. de frais';
    }

    async function submit() {
      if (busy) return;
      const f = figures();
      err.textContent = '';
      if (f.unit < minP) {
        err.textContent = 'Prix trop bas : minimum ' + nf(minP) + ' cr. pour cette rareté.';
        return;
      }
      if (f.fixed && (f.qty < 1 || f.qty > item.quantite)) {
        err.textContent = 'Quantité invalide.';
        return;
      }
      const buy = num(buyIn);
      if (!f.fixed && buy > 0 && buy <= f.unit) {
        err.textContent = 'L’achat immédiat doit dépasser la mise de départ.';
        return;
      }
      busy = true;
      go.disabled = true;
      try {
        const res = f.fixed
          ? await api(API + '?a=sell', 'POST', { jeu_id: Number(item.id), quantite: f.qty, prix_unitaire: f.unit, heures: s.hours })
          : await api(API + '?a=auction_create', 'POST', { jeu_id: Number(item.id), prix_depart: f.unit, achat_immediat: buy > 0 ? buy : 0, heures: s.hours });
        if (typeof res.credits === 'number' && typeof state !== 'undefined' && state && state.user) {
          state.user = Object.assign({}, state.user, { credits: res.credits });
          if (typeof renderAccount === 'function') renderAccount();
        }
        dlg.close();
        setMsg(f.fixed ? 'Annonce publiée : ' + item.titre + ' (×' + f.qty + ' à ' + nf(f.unit) + ' cr.).' : 'Enchère créée : ' + item.titre + ' dès ' + nf(f.unit) + ' cr.');
        onDone();
      } catch (e) {
        err.textContent = e.message;
      }
      busy = false;
      go.disabled = false;
    }

    bFixed.addEventListener('click', () => { s.mode = 'fixed'; refresh(); });
    bAuc.addEventListener('click', () => { s.mode = 'auction'; refresh(); });
    [priceIn, qtyIn, startIn, buyIn].forEach((i) => i.addEventListener('input', refresh));
    go.addEventListener('click', submit);
    close.addEventListener('click', () => dlg.close());
    cancel.addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => dlg.remove());
    refresh();
    dlg.showModal();
  }

  async function render(body) {
    const bar = el('div', 'm-toolbar');
    const qIn = el('input');
    qIn.type = 'search';
    qIn.placeholder = 'Rechercher dans ma collection…';
    qIn.value = query;
    const sortSel = el('select');
    [['doublons_desc', 'Plus d’exemplaires d’abord'], ['rarete_desc', 'Rareté : plus rare d’abord'], ['rarete_asc', 'Rareté : plus commune d’abord'], ['nom_asc', 'Nom A → Z']].forEach(([v, t]) => {
      const o = el('option', '', t);
      o.value = v;
      sortSel.append(o);
    });
    sortSel.value = sort;
    bar.append(qIn, sortSel);
    const grid = el('div', 'm-grid');
    const pager = el('nav', 'pager');
    const prev = el('button', '', 'Précédent');
    prev.type = 'button';
    const info = el('span');
    const next = el('button', '', 'Suivant');
    next.type = 'button';
    pager.append(prev, info, next);
    body.replaceChildren(bar, grid, pager);

    async function load() {
      setMsg('Chargement de ta collection…');
      try {
        const c = await api(API + '?a=listings', 'GET');
        cfg = { fee: Number(c.fee_pct) || 0, deposit: Number(c.deposit_pct) || 0, min: c.min_prices || {} };
        const url = COLL + '?a=collection&page=' + page + '&q=' + encodeURIComponent(query.trim()) + '&sort=' + encodeURIComponent(sort);
        const data = await api(url, 'GET');
        pages = data.pages || 1;
        info.textContent = 'Page ' + data.page + ' / ' + pages;
        prev.disabled = data.page <= 1;
        next.disabled = data.page >= pages;
        setMsg(data.items.length ? (defaultMode === 'auction' ? 'Choisis une carte pour la mettre aux enchères.' : 'Choisis une carte pour la mettre en vente.') : 'Aucune carte à vendre dans ta collection.');
        grid.replaceChildren(...data.items.map((it) => {
          const card = el('article', 'm-card');
          if (it.image_url) {
            const img = document.createElement('img');
            img.src = it.image_url;
            img.alt = it.titre;
            img.loading = 'lazy';
            card.append(img);
          }
          const cb = el('div', 'm-card-body');
          cb.append(el('h3', '', it.titre), el('div', 'm-meta', (RAR[it.rarete] || it.rarete) + ' · Possédé ×' + it.quantite));
          const act = el('div', 'm-actions');
          const btn = el('button', 'primary', 'Vendre');
          btn.type = 'button';
          btn.addEventListener('click', () => openDialog(it, load));
          act.append(btn);
          cb.append(act);
          card.append(cb);
          return card;
        }));
      } catch (e) {
        grid.replaceChildren();
        setMsg(e.message);
      }
    }

    qIn.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { query = qIn.value; page = 1; load(); }, 300);
    });
    sortSel.addEventListener('change', () => { sort = sortSel.value; page = 1; load(); });
    prev.addEventListener('click', () => { if (page > 1) { page -= 1; load(); } });
    next.addEventListener('click', () => { if (page < pages) { page += 1; load(); } });
    await load();
  }

  async function renderAuctions(body) {
    const bar = el('div', 'm-toolbar');
    const goSell = el('button', 'primary', 'Mettre une carte aux enchères');
    goSell.type = 'button';
    goSell.addEventListener('click', () => {
      openSellTab('auction');
    });
    bar.append(goSell);
    const grid = el('div', 'm-grid');
    body.replaceChildren(bar, grid);

    if (aucTicker) clearInterval(aucTicker);
    const clocks = [];
    aucTicker = setInterval(() => {
      clocks.forEach((c) => {
        c.node.textContent = remainingText(c.end);
        c.node.classList.toggle('soon', c.end.getTime() - Date.now() < 600000);
      });
    }, 1000);

    async function refresh() {
      setMsg('Chargement…');
      try {
        const data = await api(API + '?a=auctions', 'GET');
        setMsg(data.items.length ? '' : 'Aucune enchère en cours.');
        clocks.length = 0;
        grid.replaceChildren(...data.items.map((a) => {
          const card = el('article', 'm-card');
          if (a.image_url) {
            const img = document.createElement('img');
            img.src = a.image_url;
            img.alt = a.titre;
            img.loading = 'lazy';
            card.append(img);
          }
          const cb = el('div', 'm-card-body');
          const minBid = Number(a.meilleur_encherisseur_id ? Number(a.prix_actuel) + 1 : a.prix_actuel);
          const end = parseDate(a.fin_le);
          const clock = el('div', 'm-countdown', end ? remainingText(end) : a.fin_le);
          if (end) clocks.push({ node: clock, end });

          cb.append(
            el('h3', '', a.titre),
            el('div', 'm-meta', (RAR[a.rarete] || a.rarete) + ' · par ' + a.vendeur),
            el('div', 'm-price', 'Actuel : ' + nf(a.prix_actuel) + ' crédits'),
            clock,
            el('div', 'm-meta', a.meilleur_encherisseur ? 'Mené par ' + a.meilleur_encherisseur : 'Aucune enchère'),
            el('div', 'm-meta', 'Enchère minimale : ' + nf(minBid) + ' cr.')
          );
          if (Number(a.achat_immediat) > 0) {
            cb.append(el('div', 'm-meta', 'Achat immédiat : ' + nf(a.achat_immediat) + ' cr.'));
          }
          const act = el('div', 'm-actions');
          const inp = el('input');
          inp.type = 'number';
          inp.min = String(minBid);
          inp.value = String(minBid);
          const btn = el('button', 'primary', 'Enchérir');
          btn.type = 'button';
          btn.addEventListener('click', async () => {
            const montant = Number(inp.value);
            if (!montant || montant < minBid) {
              setMsg('Enchère trop basse : minimum ' + nf(minBid) + ' cr.');
              return;
            }
            if (busy) return;
            busy = true;
            try {
              await api(API + '?a=auction_bid', 'POST', { id: Number(a.id), montant });
              setMsg('Enchère enregistrée !');
              await refresh();
            } catch (err) {
              setMsg(err.message);
            }
            busy = false;
          });
          act.append(inp, btn);
          cb.append(act);
          card.append(cb);
          return card;
        }));
      } catch (err) {
        setMsg(err.message);
      }
    }

    await refresh();
  }

  const subs = document.querySelector('#market .m-subtabs');
  function openSellTab(mode) {
    if (!subs) return;
    if (aucTicker) { clearInterval(aucTicker); aucTicker = null; }
    defaultMode = mode || 'fixed';
    const b = subs.querySelector('button[data-sub="sell"]');
    subs.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    setMsg('');
    render(byId('m-body'));
  }

  if (subs) {
    subs.addEventListener('click', (event) => {
      const b = event.target.closest('button');
      if (!b) return;
      if (aucTicker) { clearInterval(aucTicker); aucTicker = null; }
      if (b.dataset.sub === 'sell') {
        event.stopImmediatePropagation();
        openSellTab('fixed');
      } else if (b.dataset.sub === 'auctions') {
        event.stopImmediatePropagation();
        subs.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
        setMsg('');
        renderAuctions(byId('m-body'));
      }
    }, true);
  }
})();
