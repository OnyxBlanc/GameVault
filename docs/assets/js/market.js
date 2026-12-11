'use strict';

(function () {
  const ENDPOINT = 'api/market.php';
  const COLLECTION_ENDPOINT = 'api/index.php';
  const RARETES = {
    commun: 'Commun',
    peu_commun: 'Peu commun',
    rare: 'Rare',
    epique: 'Épique',
    legendaire: 'Légendaire',
    mythique: 'Mythique',
    ethere: 'Éthéré'
  };
  const MSG = {
    unauthenticated: 'Connecte-toi pour utiliser le marché.',
    market_disabled: 'Le marché est temporairement fermé.',
    maintenance: 'Site en maintenance.',
    banned: 'Compte banni.',
    timeout: 'Compte temporairement suspendu.',
    insufficient_credits: 'Crédits insuffisants.',
    insufficient_cards: 'Tu ne possèdes pas assez d’exemplaires de cette carte.',
    insufficient_stock: 'Quantité demandée supérieure au stock.',
    cannot_buy_own: 'Tu ne peux pas acheter ta propre annonce.',
    cannot_bid_own: 'Tu ne peux pas enchérir sur ta propre enchère.',
    bid_too_low: 'Enchère trop basse.',
    auction_closed: 'Cette enchère est terminée.',
    invalid_target: 'Joueur introuvable.',
    not_found: 'Élément introuvable ou déjà clôturé.',
    price_below_min: 'Prix inférieur au minimum autorisé pour cette rareté.',
    invalid_params: 'Paramètres invalides.',
    invalid_id: 'Identifiant invalide.',
    game_not_found: 'Jeu introuvable.',
    method_not_allowed: 'Méthode non autorisée.',
    server_error: 'Erreur serveur. Vérifie que migration_market.sql est exécutée.'
  };

  const byId = (id) => document.getElementById(id);
  let activeSub = 'buy';
  let busy = false;
  let ticker = null;
  const lastLeader = {};

  function meId() {
    try {
      if (typeof state !== 'undefined' && state && state.user) return Number(state.user.id);
    } catch (e) { /* ignore */ }
    return null;
  }

  function rarityBadge(rarete) {
    return `<span class="m-badge rarete-${rarete}">${RARETES[rarete] || rarete}</span>`;
  }

  async function call(action, method, body, query, endpoint = ENDPOINT) {
    const init = { method, credentials: 'same-origin', headers: {} };
    if (method === 'POST') {
      init.headers['Content-Type'] = 'application/json';
      init.headers['X-Requested-With'] = 'GameVault';
      init.body = JSON.stringify(body || {});
    }
    let url = endpoint + '?a=' + encodeURIComponent(action);
    if (query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v !== '' && v !== null && v !== undefined) qs.set(k, String(v));
      }
      const str = qs.toString();
      if (str) url += '&' + str;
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
      const meta = data && data.min !== undefined ? ` (min ${data.min})` : '';
      throw new Error((MSG[data && data.error] || (data && data.error) || 'Erreur serveur.') + meta);
    }
    return data;
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function setMsg(text) {
    byId('m-msg').textContent = text || '';
  }

  function createCardPicker({ label, action, name, required = false, emptyLabel = '— Aucune carte —', sortOptions }) {
    const wrap = el('label', '', label);
    const controls = el('div', 'm-toolbar');
    controls.style.marginBottom = '.25rem';

    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Filtrer par nom…';

    const sortSel = el('select');
    (sortOptions || [
      ['doublons_desc', 'Doublons en premier'],
      ['rarete_desc', 'Rareté : plus rare'],
      ['rarete_asc', 'Rareté : plus commune'],
      ['nom_asc', 'Nom A → Z']
    ]).forEach(([v, t]) => {
      const o = el('option', '', t);
      o.value = v;
      sortSel.append(o);
    });

    const select = el('select');
    select.name = name;
    if (required) select.required = true;

    controls.append(search, sortSel);
    wrap.append(controls, select);

    let timer;
    async function load() {
      const prev = select.value;
      select.replaceChildren();
      const loadingOpt = el('option', '', 'Chargement…');
      loadingOpt.value = '';
      select.append(loadingOpt);
      try {
        const data = await call(action, 'GET', null, {
          page: 1,
          q: search.value.trim(),
          sort: sortSel.value
        }, COLLECTION_ENDPOINT);
        select.replaceChildren();
        if (!required) {
          const empty = el('option', '', emptyLabel);
          empty.value = '';
          select.append(empty);
        } else if (!data.items.length) {
          const none = el('option', '', 'Aucune carte trouvée');
          none.value = '';
          select.append(none);
        }
        data.items.forEach((it) => {
          const o = el('option');
          o.value = String(it.id);
          const qty = it.quantite ? ` · ×${it.quantite}${it.quantite > 1 ? ' (Doublon)' : ''}` : '';
          o.textContent = `${it.titre} (${RARETES[it.rarete] || it.rarete})${qty}`;
          select.append(o);
        });
        if (prev && [...select.options].some((o) => o.value === prev)) {
          select.value = prev;
        }
      } catch (err) {
        select.replaceChildren();
        const errOpt = el('option', '', err.message);
        errOpt.value = '';
        select.append(errOpt);
      }
    }

    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(load, 250);
    });
    sortSel.addEventListener('change', load);
    load();

    return { wrap, reload: load, select };
  }

  function createMultiPicker({ label, action, emptyLabel, max = 3 }) {
    const wrap = el('fieldset', 'm-multi');
    wrap.append(el('legend', '', label));
    const rows = el('div', 'm-multi-rows');
    rows.style.display = 'grid';
    rows.style.gap = '.5rem';
    const picks = [];
    const addBtn = el('button', 'ghost', '+ Ajouter une carte');
    addBtn.type = 'button';

    function addRow() {
      if (picks.length >= max) return;
      const row = el('div', 'm-multi-row');
      const picker = createCardPicker({ label: '', action, name: '', required: false, emptyLabel });
      const rm = el('button', 'ghost', 'Retirer');
      rm.type = 'button';
      rm.addEventListener('click', () => {
        const i = picks.indexOf(picker);
        if (i > -1) picks.splice(i, 1);
        row.remove();
        addBtn.disabled = picks.length >= max;
      });
      row.append(picker.wrap, rm);
      rows.append(row);
      picks.push(picker);
      addBtn.disabled = picks.length >= max;
    }

    addBtn.addEventListener('click', addRow);
    wrap.append(rows, addBtn);
    addRow();

    return {
      wrap,
      values: () => {
        const ids = picks.map((p) => Number(p.select.value || 0)).filter((v) => v > 0);
        return [...new Set(ids)];
      },
      reload: () => picks.forEach((p) => p.reload())
    };
  }

  async function renderBuy(body) {
    const bar = el('div', 'm-toolbar');
    const qInput = el('input');
    qInput.type = 'search';
    qInput.placeholder = 'Rechercher un jeu…';
    const rarSel = el('select');
    [['', 'Toutes raretés'], ['ethere', 'Éthéré'], ['mythique', 'Mythique'], ['legendaire', 'Légendaire'], ['epique', 'Épique'], ['rare', 'Rare'], ['peu_commun', 'Peu commun'], ['commun', 'Commun']]
      .forEach(([v, t]) => {
        const o = el('option', '', t);
        o.value = v;
        rarSel.append(o);
      });
    const sortSel = el('select');
    [
      ['recent', 'Plus récentes'],
      ['price_asc', 'Prix croissant'],
      ['price_desc', 'Prix décroissant'],
      ['stock_desc', 'Stock le plus élevé'],
      ['rarete_desc', 'Rareté : plus rare'],
      ['rarete_asc', 'Rareté : plus commune']
    ].forEach(([v, t]) => {
      const o = el('option', '', t);
      o.value = v;
      sortSel.append(o);
    });
    const grid = el('div', 'm-grid');
    bar.append(qInput, rarSel, sortSel);
    body.replaceChildren(bar, grid);

    async function refresh() {
      setMsg('Chargement…');
      try {
        const data = await call('listings', 'GET', null, { q: qInput.value.trim(), rarete: rarSel.value, sort: sortSel.value });
        setMsg(data.items.length ? `Taxe du marché : ${data.fee_pct}%` : 'Aucune annonce active.');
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
          cb.append(
            el('h3', '', it.titre),
            el('div', 'm-meta', `${RARETES[it.rarete] || it.rarete} · Stock ${it.quantite} · par ${it.vendeur}`),
            el('div', 'm-price', `${Number(it.prix_unitaire).toLocaleString('fr-FR')} crédits`)
          );

          const act = el('div', 'm-actions');
          const qtyInp = el('input');
          qtyInp.type = 'number';
          qtyInp.min = '1';
          qtyInp.max = String(it.quantite);
          qtyInp.value = '1';
          qtyInp.title = 'Quantité à acheter';
          qtyInp.style.width = '64px';

          const total = el('div', 'm-meta');
          const unit = Number(it.prix_unitaire);
          const updateTotal = () => {
            const q = Math.max(1, Math.min(Number(qtyInp.value) || 1, Number(it.quantite)));
            total.textContent = `Total : ${(q * unit).toLocaleString('fr-FR')} cr.`;
          };
          qtyInp.addEventListener('input', updateTotal);
          updateTotal();

          const btn = el('button', 'primary', 'Acheter');
          btn.type = 'button';
          btn.addEventListener('click', async () => {
            const qty = Math.max(1, Math.min(Number(qtyInp.value) || 1, Number(it.quantite)));
            if (busy) return;
            busy = true;
            btn.disabled = true;
            try {
              const res = await call('buy', 'POST', { id: Number(it.id), quantite: qty });
              setMsg(`Acheté : ${it.titre} ×${qty} — ${Number(res.paid).toLocaleString('fr-FR')} cr.`);
              await refresh();
            } catch (err) {
              setMsg(err.message);
              btn.disabled = false;
            }
            busy = false;
          });

          act.append(qtyInp, btn);
          cb.append(act, total);
          card.append(cb);
          return card;
        }));
      } catch (err) {
        setMsg(err.message);
      }
    }

    qInput.addEventListener('input', refresh);
    rarSel.addEventListener('change', refresh);
    sortSel.addEventListener('change', refresh);
    await refresh();
  }

  async function renderSell(body) {
    let page = 1;
    let pages = 1;
    let timer;
    let minPrices = {};

    const bar = el('div', 'm-toolbar');
    const qInput = el('input');
    qInput.type = 'search';
    qInput.placeholder = 'Rechercher dans ma collection…';
    const sortSel = el('select');
    [
      ['doublons_desc', 'Doublons en premier'],
      ['rarete_desc', 'Rareté : plus rare d’abord'],
      ['rarete_asc', 'Rareté : plus commune d’abord'],
      ['nom_asc', 'Nom A → Z']
    ].forEach(([v, t]) => {
      const o = el('option', '', t);
      o.value = v;
      sortSel.append(o);
    });
    bar.append(qInput, sortSel);

    const grid = el('div', 'm-grid');
    const pager = el('nav', 'pager');
    const prevBtn = el('button', '', 'Précédent');
    prevBtn.type = 'button';
    const pageInfo = el('span', '', '');
    const nextBtn = el('button', '', 'Suivant');
    nextBtn.type = 'button';
    pager.append(prevBtn, pageInfo, nextBtn);

    body.replaceChildren(bar, grid, pager);

    async function refresh() {
      setMsg('Chargement de ta collection…');
      try {
        if (!Object.keys(minPrices).length) {
          const cfg = await call('listings', 'GET', null, {});
          minPrices = cfg.min_prices || {};
        }
        const data = await call('collection', 'GET', null, {
          page,
          q: qInput.value.trim(),
          sort: sortSel.value
        }, COLLECTION_ENDPOINT);
        pages = data.pages || 1;
        setMsg(data.items.length ? 'Choisis une carte ci-dessous pour la mettre en vente.' : 'Aucune carte à vendre dans ta collection.');
        pageInfo.textContent = `Page ${data.page} / ${pages}`;
        prevBtn.disabled = data.page <= 1;
        nextBtn.disabled = data.page >= pages;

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
          const dupTag = it.quantite > 1 ? ' · Doublon' : '';
          const minP = Number(minPrices[it.rarete] || 1);
          cb.append(
            el('h3', '', it.titre),
            el('div', 'm-meta', `${RARETES[it.rarete] || it.rarete} · Possédé ×${it.quantite}${dupTag}`),
            el('div', 'm-meta', `Prix minimum : ${minP} cr.`)
          );
          const act = el('div', 'm-actions');
          const qtyInp = el('input');
          qtyInp.type = 'number';
          qtyInp.min = '1';
          qtyInp.max = String(it.quantite);
          qtyInp.value = '1';
          qtyInp.title = 'Quantité à vendre';
          qtyInp.style.width = '64px';

          const priceInp = el('input');
          priceInp.type = 'number';
          priceInp.min = String(minP);
          priceInp.max = '10000000';
          priceInp.placeholder = 'Prix (cr.)';
          priceInp.title = 'Prix unitaire en crédits';
          priceInp.style.width = '96px';

          const btn = el('button', 'primary', 'Vendre');
          btn.type = 'button';
          btn.addEventListener('click', async () => {
            const qty = Number(qtyInp.value);
            const price = Number(priceInp.value);
            if (!qty || qty < 1 || qty > it.quantite) {
              setMsg('Quantité invalide.');
              return;
            }
            if (!price || price < minP) {
              setMsg(`Prix trop bas : minimum ${minP} cr. pour cette rareté.`);
              priceInp.focus();
              return;
            }
            if (busy) return;
            busy = true;
            try {
              await call('sell', 'POST', {
                jeu_id: Number(it.id),
                quantite: qty,
                prix_unitaire: price
              });
              setMsg(`Annonce publiée : ${it.titre} (×${qty} à ${price} cr.) !`);
              await refresh();
            } catch (err) {
              setMsg(err.message);
            }
            busy = false;
          });

          act.append(qtyInp, priceInp, btn);
          cb.append(act);
          card.append(cb);
          return card;
        }));
      } catch (err) {
        grid.replaceChildren();
        setMsg(err.message);
      }
    }

    qInput.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        page = 1;
        refresh();
      }, 300);
    });
    sortSel.addEventListener('change', () => {
      page = 1;
      refresh();
    });
    prevBtn.addEventListener('click', () => {
      if (page > 1) {
        page -= 1;
        refresh();
      }
    });
    nextBtn.addEventListener('click', () => {
      if (page < pages) {
        page += 1;
        refresh();
      }
    });

    await refresh();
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
    if (d > 0) return `Fin dans ${d} j ${h} h`;
    if (h > 0) return `Fin dans ${h} h ${m} min`;
    const s = Math.floor((ms % 60000) / 1000);
    return `Fin dans ${m} min ${s} s`;
  }

  async function renderAuctions(body) {
    const form = el('form', 'm-form');
    form.style.marginBottom = '1.25rem';
    const picker = createCardPicker({
      label: 'Carte à mettre aux enchères (ta collection)',
      action: 'collection',
      name: 'jeu_id',
      required: true
    });
    const priceLbl = el('label', '', 'Prix de départ (crédits)');
    const priceInp = el('input');
    priceInp.name = 'prix_depart';
    priceInp.type = 'number';
    priceInp.min = '1';
    priceInp.required = true;
    priceLbl.append(priceInp);

    const hoursLbl = el('label', '', 'Durée (heures, 1 à 168)');
    const hoursInp = el('input');
    hoursInp.name = 'heures';
    hoursInp.type = 'number';
    hoursInp.min = '1';
    hoursInp.max = '168';
    hoursInp.value = '24';
    hoursInp.required = true;
    hoursLbl.append(hoursInp);

    const submitBtn = el('button', 'primary', 'Créer une enchère');
    submitBtn.type = 'submit';

    form.append(picker.wrap, priceLbl, hoursLbl, submitBtn);

    const grid = el('div', 'm-grid');
    body.replaceChildren(form, grid);

    if (ticker) clearInterval(ticker);
    const clocks = [];
    ticker = setInterval(() => {
      clocks.forEach((c) => {
        c.node.textContent = remainingText(c.end);
        c.node.classList.toggle('soon', c.end.getTime() - Date.now() < 600000);
      });
    }, 1000);

    async function refresh() {
      setMsg('Chargement…');
      try {
        const data = await call('auctions', 'GET');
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
            el('div', 'm-meta', `${RARETES[a.rarete] || a.rarete} · par ${a.vendeur}`),
            el('div', 'm-price', `Actuel : ${Number(a.prix_actuel).toLocaleString('fr-FR')} crédits`),
            clock,
            el('div', 'm-meta', (a.meilleur_encherisseur ? `Mené par ${a.meilleur_encherisseur}` : 'Aucune enchère')),
            el('div', 'm-meta', `Enchère minimale : ${minBid.toLocaleString('fr-FR')} cr.`)
          );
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
              setMsg(`Enchère trop basse : minimum ${minBid} cr.`);
              return;
            }
            if (busy) return;
            busy = true;
            try {
              await call('auction_bid', 'POST', { id: Number(a.id), montant });
              setMsg('Enchère enregistrée !');
              lastLeader[String(a.id)] = meId();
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

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const fd = new FormData(form);
      try {
        await call('auction_create', 'POST', {
          jeu_id: Number(fd.get('jeu_id')),
          prix_depart: Number(fd.get('prix_depart')),
          heures: Number(fd.get('heures'))
        });
        priceInp.value = '';
        setMsg('Enchère créée !');
        await Promise.all([refresh(), picker.reload()]);
      } catch (err) {
        setMsg(err.message);
      }
      busy = false;
    });

    await refresh();
  }

  async function renderTrades(body) {
    const form = el('form', 'm-form');
    form.style.marginBottom = '1.25rem';
    form.style.maxWidth = '100%';

    const destLbl = el('label', '', 'Pseudo du joueur');
    const destInp = el('input');
    destInp.name = 'destinataire';
    destInp.type = 'text';
    destInp.required = true;
    destInp.maxLength = 32;
    destLbl.append(destInp);

    const offerPicker = createMultiPicker({
      label: 'Cartes offertes (ta collection, 3 max.)',
      action: 'collection',
      emptyLabel: '— Aucune carte —'
    });

    const credOffLbl = el('label', '', 'Crédits offerts');
    const credOffInp = el('input');
    credOffInp.name = 'credits_offerts';
    credOffInp.type = 'number';
    credOffInp.min = '0';
    credOffInp.value = '0';
    credOffLbl.append(credOffInp);

    const reqPicker = createMultiPicker({
      label: 'Cartes demandées (catalogue, 3 max.)',
      action: 'catalogue',
      emptyLabel: '— Aucune carte —'
    });

    const credReqLbl = el('label', '', 'Crédits demandés');
    const credReqInp = el('input');
    credReqInp.name = 'credits_demandes';
    credReqInp.type = 'number';
    credReqInp.min = '0';
    credReqInp.value = '0';
    credReqLbl.append(credReqInp);

    const submitBtn = el('button', 'primary', 'Proposer l’échange');
    submitBtn.type = 'submit';

    form.append(destLbl, offerPicker.wrap, credOffLbl, reqPicker.wrap, credReqLbl, submitBtn);

    const list = el('div', 'm-list');
    body.replaceChildren(form, list);

    async function refresh() {
      setMsg('Chargement…');
      try {
        const data = await call('trades', 'GET');
        setMsg(data.items.length ? '' : 'Aucun échange en attente.');
        list.replaceChildren(...data.items.map((t) => {
          const row = el('div', 'm-row');
          const info = el('div');
          const offTxt = (t.offer || []).map((i) => `${i.titre} ×${i.quantite}`).join(', ') || 'aucune carte';
          const reqTxt = (t.request || []).map((i) => `${i.titre} ×${i.quantite}`).join(', ') || 'aucune carte';
          info.append(
            el('strong', '', `${t.proposeur} → ${t.destinataire}`),
            el('div', 'm-meta', `Offre : ${offTxt} (+${t.credits_offerts} cr.)`),
            el('div', 'm-meta', `Demande : ${reqTxt} (+${t.credits_demandes} cr.)`)
          );
          const acts = el('div', 'm-actions');
          const acc = el('button', 'primary', 'Accepter');
          acc.type = 'button';
          acc.addEventListener('click', async () => {
            try {
              await call('trade_accept', 'POST', { id: Number(t.id) });
              setMsg('Échange accepté !');
              await refresh();
            } catch (err) {
              setMsg(err.message);
            }
          });
          const can = el('button', 'ghost', 'Annuler / Refuser');
          can.type = 'button';
          can.addEventListener('click', async () => {
            try {
              await call('trade_cancel', 'POST', { id: Number(t.id) });
              setMsg('Échange annulé.');
              await refresh();
            } catch (err) {
              setMsg(err.message);
            }
          });
          acts.append(acc, can);
          row.append(info, acts);
          return row;
        }));
      } catch (err) {
        setMsg(err.message);
      }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const offerIds = offerPicker.values();
      const reqIds = reqPicker.values();
      const cOff = Number(fd.get('credits_offerts') || 0);
      const cReq = Number(fd.get('credits_demandes') || 0);
      if (!offerIds.length && cOff < 1) {
        setMsg('Propose au moins une carte ou des crédits.');
        return;
      }
      if (!reqIds.length && cReq < 1) {
        setMsg('Demande au moins une carte ou des crédits.');
        return;
      }
      try {
        await call('trade_create', 'POST', {
          destinataire: String(fd.get('destinataire') || '').trim(),
          offer: offerIds.map((id) => ({ jeu_id: id, quantite: 1 })),
          request: reqIds.map((id) => ({ jeu_id: id, quantite: 1 })),
          credits_offerts: cOff,
          credits_demandes: cReq
        });
        destInp.value = '';
        credOffInp.value = '0';
        credReqInp.value = '0';
        setMsg('Proposition envoyée !');
        await Promise.all([refresh(), offerPicker.reload()]);
      } catch (err) {
        setMsg(err.message);
      }
    });

    await refresh();
  }

  async function renderActivity(body) {
    setMsg('Chargement…');
    let data;
    try {
      data = await call('activity', 'GET');
    } catch (err) {
      setMsg(err.message);
      body.replaceChildren();
      return;
    }
    setMsg('');
    const me = meId();
    const history = data.history || [];

    const sales = history.filter((h) => h.vendeur_id === me && (h.type === 'sale' || h.type === 'auction'));
    const buys = history.filter((h) => h.acheteur_id === me && h.type === 'sale');
    const taxes = sales.reduce((s, h) => s + Number(h.taxe || 0), 0);
    const netSales = sales.reduce((s, h) => s + Number(h.prix || 0) - Number(h.taxe || 0), 0);
    const spent = buys.reduce((s, h) => s + Number(h.prix || 0), 0);

    const stats = el('div', 'm-stats');
    [
      ['Ventes nettes', `${netSales.toLocaleString('fr-FR')} cr.`],
      ['Achats', `${spent.toLocaleString('fr-FR')} cr.`],
      ['Taxes versées', `${taxes.toLocaleString('fr-FR')} cr.`],
      ['Bénéfice', `${(netSales - spent).toLocaleString('fr-FR')} cr.`]
    ].forEach(([label, val]) => {
      const box = el('div', 'm-stat');
      box.append(el('span', '', label), el('strong', '', val));
      stats.append(box);
    });

    let filter = 'all';
    const bar = el('div', 'm-toolbar');
    const filters = [['all', 'Tout'], ['sale', 'Ventes'], ['buy', 'Achats'], ['auction', 'Enchères'], ['trade', 'Échanges']];
    const buttons = filters.map(([v, t]) => {
      const b = el('button', v === 'all' ? 'primary' : 'ghost', t);
      b.type = 'button';
      b.addEventListener('click', () => {
        filter = v;
        buttons.forEach((x) => x.className = x.dataset.v === v ? 'primary' : 'ghost');
        drawHistory();
      });
      b.dataset.v = v;
      bar.append(b);
      return b;
    });

    const histBox = el('div', 'm-list');
    const activeBox = el('div', 'm-list');

    function matches(h) {
      if (filter === 'all') return true;
      if (filter === 'sale') return h.type === 'sale' && h.vendeur_id === me;
      if (filter === 'buy') return h.type === 'sale' && h.acheteur_id === me;
      if (filter === 'auction') return h.type === 'auction';
      if (filter === 'trade') return h.type === 'trade';
      return true;
    }

    function drawHistory() {
      const rows = history.filter(matches);
      histBox.replaceChildren(el('h3', '', `Historique (${rows.length})`));
      if (!rows.length) {
        histBox.append(el('p', 'm-meta', 'Aucune transaction pour ce filtre.'));
        return;
      }
      rows.forEach((h) => {
        const row = el('div', 'm-row');
        const who = h.acheteur_id === me && h.vendeur_id !== me ? 'Achat' : 'Vente';
        row.append(el('div', '', `[${h.type}] ${h.titre || 'Échange'} ×${h.quantite} — ${Number(h.prix).toLocaleString('fr-FR')} cr. (taxe ${Number(h.taxe).toLocaleString('fr-FR')}) · ${who} · ${h.cree_le}`));
        histBox.append(row);
      });
    }

    activeBox.append(el('h3', '', 'Mes ventes en cours'));
    if (!data.active_listings.length) {
      activeBox.append(el('p', 'm-meta', 'Aucune annonce active.'));
    }
    data.active_listings.forEach((l) => {
      const row = el('div', 'm-row');
      row.append(el('div', '', `${l.titre} ×${l.quantite} — ${Number(l.prix_unitaire).toLocaleString('fr-FR')} cr. (total ${(Number(l.quantite) * Number(l.prix_unitaire)).toLocaleString('fr-FR')} cr.)`));
      const btn = el('button', 'ghost', 'Retirer');
      btn.type = 'button';
      btn.addEventListener('click', async () => {
        try {
          await call('cancel_listing', 'POST', { id: Number(l.id) });
          setMsg('Annonce retirée, carte rendue.');
          await renderActivity(body);
        } catch (err) {
          setMsg(err.message);
        }
      });
      row.append(btn);
      activeBox.append(row);
    });

    drawHistory();
    body.replaceChildren(stats, activeBox, bar, histBox);
  }

  async function loadSub(sub) {
    activeSub = sub;
    if (ticker) {
      clearInterval(ticker);
      ticker = null;
    }
    document.querySelectorAll('#market .m-subtabs button').forEach((b) => {
      b.classList.toggle('active', b.dataset.sub === sub);
    });
    const body = byId('m-body');
    setMsg('');
    if (sub === 'buy') await renderBuy(body);
    else if (sub === 'sell') await renderSell(body);
    else if (sub === 'auctions') await renderAuctions(body);
    else if (sub === 'trades') await renderTrades(body);
    else if (sub === 'activity') await renderActivity(body);
  }

  function showMarket() {
    ['browse', 'booster', 'succes', 'profile', 'admin'].forEach((id) => {
      const node = byId(id);
      if (node) node.hidden = true;
    });
    byId('market').hidden = false;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.remove('active'));
    byId('tab-market').classList.add('active');
    loadSub(activeSub);
  }

  function hideMarket() {
    byId('market').hidden = true;
    byId('tab-market').classList.remove('active');
    if (ticker) {
      clearInterval(ticker);
      ticker = null;
    }
  }

  byId('tab-market').addEventListener('click', showMarket);
  document.querySelectorAll('.tabs button:not(#tab-market)').forEach((b) => b.addEventListener('click', hideMarket));
  document.querySelectorAll('#market .m-subtabs button').forEach((b) => {
    b.addEventListener('click', () => loadSub(b.dataset.sub));
  });
})();
