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
    server_error: 'Erreur serveur. Vérifie que migration_market.sql est exécutée.'
  };

  const byId = (id) => document.getElementById(id);
  let activeSub = 'buy';
  let busy = false;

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
      throw new Error(MSG[data && data.error] || (data && data.error) || 'Erreur serveur.');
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
    [['recent', 'Plus récentes'], ['price_asc', 'Prix croissant'], ['price_desc', 'Prix décroissant']]
      .forEach(([v, t]) => {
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
            el('div', 'm-price', `${it.prix_unitaire} crédits`)
          );
          const act = el('div', 'm-actions');
          const btn = el('button', 'primary', 'Acheter');
          btn.type = 'button';
          btn.addEventListener('click', async () => {
            if (busy) return;
            busy = true;
            try {
              await call('buy', 'POST', { id: Number(it.id), quantite: 1 });
              setMsg(`Acheté : ${it.titre} !`);
              await refresh();
            } catch (err) {
              setMsg(err.message);
            }
            busy = false;
          });
          act.append(btn);
          cb.append(act);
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
          cb.append(
            el('h3', '', it.titre),
            el('div', 'm-meta', `${RARETES[it.rarete] || it.rarete} · Possédé ×${it.quantite}${dupTag}`)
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
          priceInp.min = '1';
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
            if (!price || price < 1) {
              setMsg('Indique un prix en crédits.');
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

  async function renderAuctions(body) {
    const form = el('form', 'm-form');
    form.style.marginBottom = '1.25rem';
    form.innerHTML =
      "<label>ID du jeu à mettre aux enchères<input name='jeu_id' type='number' min='1' required></label>" +
      "<label>Prix de départ (crédits)<input name='prix_depart' type='number' min='1' required></label>" +
      "<label>Durée (heures, 1 à 168)<input name='heures' type='number' min='1' max='168' value='24' required></label>" +
      "<button type='submit' class='primary'>Créer une enchère</button>";
    const grid = el('div', 'm-grid');
    body.replaceChildren(form, grid);

    async function refresh() {
      setMsg('Chargement…');
      try {
        const data = await call('auctions', 'GET');
        setMsg(data.items.length ? '' : 'Aucune enchère en cours.');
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
          cb.append(
            el('h3', '', a.titre),
            el('div', 'm-meta', `${RARETES[a.rarete] || a.rarete} · par ${a.vendeur}`),
            el('div', 'm-price', `Actuel : ${a.prix_actuel} crédits`),
            el('div', 'm-meta', `Fin : ${a.fin_le}` + (a.meilleur_encherisseur ? ` · Mené par ${a.meilleur_encherisseur}` : ''))
          );
          const act = el('div', 'm-actions');
          const inp = el('input');
          inp.type = 'number';
          inp.min = String(Number(a.prix_actuel) + 1);
          inp.value = String(Number(a.prix_actuel) + 10);
          const btn = el('button', 'primary', 'Enchérir');
          btn.type = 'button';
          btn.addEventListener('click', async () => {
            if (busy) return;
            busy = true;
            try {
              await call('auction_bid', 'POST', { id: Number(a.id), montant: Number(inp.value) });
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
        form.reset();
        setMsg('Enchère créée !');
        await refresh();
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
    form.innerHTML =
      "<label>Pseudo du joueur<input name='destinataire' type='text' required maxlength='32'></label>" +
      "<label>ID jeu offert (optionnel)<input name='offer_id' type='number' min='1'></label>" +
      "<label>Crédits offerts<input name='credits_offerts' type='number' min='0' value='0'></label>" +
      "<label>ID jeu demandé (optionnel)<input name='request_id' type='number' min='1'></label>" +
      "<label>Crédits demandés<input name='credits_demandes' type='number' min='0' value='0'></label>" +
      "<button type='submit' class='primary'>Proposer l’échange</button>";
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
            el('div', 'm-meta', `Offre : ${offTxt} (+${t.credits_offerts} cr.) | Demande : ${reqTxt} (+${t.credits_demandes} cr.)`)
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
      const offerId = Number(fd.get('offer_id') || 0);
      const reqId = Number(fd.get('request_id') || 0);
      try {
        await call('trade_create', 'POST', {
          destinataire: String(fd.get('destinataire') || '').trim(),
          offer: offerId > 0 ? [{ jeu_id: offerId, quantite: 1 }] : [],
          request: reqId > 0 ? [{ jeu_id: reqId, quantite: 1 }] : [],
          credits_offerts: Number(fd.get('credits_offerts') || 0),
          credits_demandes: Number(fd.get('credits_demandes') || 0)
        });
        form.reset();
        setMsg('Proposition envoyée !');
        await refresh();
      } catch (err) {
        setMsg(err.message);
      }
    });

    await refresh();
  }

  async function renderActivity(body) {
    setMsg('Chargement…');
    try {
      const data = await call('activity', 'GET');
      setMsg('');
      const wrap = el('div', 'm-list');
      wrap.append(el('h3', '', 'Mes ventes en cours'));
      if (!data.active_listings.length) {
        wrap.append(el('p', 'm-meta', 'Aucune annonce active.'));
      }
      data.active_listings.forEach((l) => {
        const row = el('div', 'm-row');
        row.append(el('div', '', `${l.titre} ×${l.quantite} — ${l.prix_unitaire} cr.`));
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
        wrap.append(row);
      });

      wrap.append(el('h3', '', 'Historique'));
      if (!data.history.length) {
        wrap.append(el('p', 'm-meta', 'Aucune transaction enregistrée.'));
      }
      data.history.forEach((h) => {
        const row = el('div', 'm-row');
        row.append(el('div', '', `[${h.type}] ${h.titre || 'Échange'} ×${h.quantite} — ${h.prix} cr. (taxe ${h.taxe}) · ${h.cree_le}`));
        wrap.append(row);
      });
      body.replaceChildren(wrap);
    } catch (err) {
      setMsg(err.message);
      body.replaceChildren();
    }
  }

  async function loadSub(sub) {
    activeSub = sub;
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
  }

  byId('tab-market').addEventListener('click', showMarket);
  document.querySelectorAll('.tabs button:not(#tab-market)').forEach((b) => b.addEventListener('click', hideMarket));
  document.querySelectorAll('#market .m-subtabs button').forEach((b) => {
    b.addEventListener('click', () => loadSub(b.dataset.sub));
  });
})();
