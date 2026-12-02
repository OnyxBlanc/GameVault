'use strict';

(function () {
  const ENDPOINT = 'api/social.php';
  const MARKET = 'api/market.php';
  const INDEX = 'api/index.php';
  const byId = (id) => document.getElementById(id);
  const RAR = {
    commun: 'Commun', peu_commun: 'Peu commun', rare: 'Rare', epique: 'Épique',
    legendaire: 'Légendaire', mythique: 'Mythique', ethere: 'Éthéré'
  };
  const MSG = {
    unauthenticated: 'Connecte-toi pour utiliser cette section.',
    player_not_found: 'Aucun joueur avec ce pseudo.',
    cannot_add_self: 'Tu ne peux pas t’ajouter toi-même.',
    already_friends: 'Vous êtes déjà amis.',
    request_already_sent: 'Demande déjà envoyée.',
    not_found: 'Introuvable.',
    invalid_pseudo: 'Pseudo invalide.',
    not_friends: 'Vous n’êtes pas amis.',
    message_too_long: 'Message trop long (500 caractères max).',
    empty_message: 'Écris un message ou joins une carte.',
    card_not_owned: 'Tu ne possèdes pas cette carte.',
    too_many_messages: 'Doucement, trop de messages d’affilée.',
    market_disabled: 'Le marché est fermé : impossible d’envoyer un échange.',
    insufficient_credits: 'Crédits insuffisants.',
    insufficient_cards: 'Tu ne possèdes pas cette carte.',
    invalid_target: 'Joueur introuvable.',
    server_error: 'Erreur serveur. Vérifie que les migrations amis et messages sont exécutées.'
  };

  let sub = 'rank';
  let ME = null;
  let poll = null;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function btn(label, cls) {
    const b = el('button', cls || '', label);
    b.type = 'button';
    return b;
  }

  function setMsg(text) {
    byId('pl-msg').textContent = text || '';
  }

  function stopPoll() {
    if (poll) {
      clearInterval(poll);
      poll = null;
    }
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
      Object.entries(query).forEach(([k, v]) => {
        if (v !== '' && v !== null && v !== undefined) qs.set(k, String(v));
      });
      const s = qs.toString();
      if (s) url += '&' + s;
    }
    let res;
    try {
      res = await fetch(url, init);
    } catch (e) {
      throw new Error('Serveur injoignable.');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || data === null) {
      throw new Error(MSG[data && data.error] || (data && data.error) || 'Erreur serveur.');
    }
    return data;
  }

  function podium(rank) {
    return rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;
  }

  function cardImg(url, alt) {
    if (!url) return null;
    const img = document.createElement('img');
    img.src = url;
    img.alt = alt;
    img.loading = 'lazy';
    return img;
  }

  function ownPicker(label) {
    const wrap = el('label', '', label);
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Filtrer ma collection…';
    const select = el('select');
    wrap.append(search, select);
    let timer;
    async function load() {
      const prev = select.value;
      select.replaceChildren();
      const none = el('option', '', '— Aucune carte —');
      none.value = '';
      select.append(none);
      try {
        const data = await call('collection', 'GET', null, { page: 1, q: search.value.trim(), sort: 'doublons_desc' }, INDEX);
        data.items.forEach((it) => {
          const o = el('option', '', `${it.titre} (${RAR[it.rarete] || it.rarete}) · ×${it.quantite}`);
          o.value = String(it.id);
          select.append(o);
        });
        if (prev && [...select.options].some((o) => o.value === prev)) select.value = prev;
      } catch (err) {
        none.textContent = err.message;
      }
    }
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(load, 250);
    });
    load();
    return { wrap, select, reload: load };
  }

  function openTrade(container, friend, jeu) {
    const panel = el('div', 'pl-trade-panel');
    panel.append(el('strong', '', `Échange avec ${friend.pseudo} : tu demandes « ${jeu.titre} »`));
    const picker = ownPicker('Carte que tu offres (optionnel)');
    const credLbl = el('label', '', 'Crédits offerts en plus');
    const credInp = el('input');
    credInp.type = 'number';
    credInp.min = '0';
    credInp.value = '0';
    credLbl.append(credInp);
    const acts = el('div', 'pl-actions');
    const send = btn('Envoyer la proposition', 'primary');
    const cancel = btn('Annuler', 'ghost');
    acts.append(send, cancel);
    panel.append(picker.wrap, credLbl, acts);
    container.replaceChildren(panel);
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    cancel.addEventListener('click', () => container.replaceChildren());
    send.addEventListener('click', async () => {
      const offerId = Number(picker.select.value || 0);
      const cOff = Math.max(0, Number(credInp.value) || 0);
      if (offerId < 1 && cOff < 1) {
        setMsg('Offre au moins une carte ou des crédits.');
        return;
      }
      send.disabled = true;
      try {
        await call('trade_create', 'POST', {
          destinataire: friend.pseudo,
          offer: offerId > 0 ? [{ jeu_id: offerId, quantite: 1 }] : [],
          request: [{ jeu_id: jeu.id, quantite: 1 }],
          credits_offerts: cOff,
          credits_demandes: 0
        }, null, MARKET);
        container.replaceChildren();
        setMsg(`Proposition envoyée à ${friend.pseudo}. Elle apparaît dans Marché → Échanges.`);
      } catch (err) {
        setMsg(err.message);
        send.disabled = false;
      }
    });
  }

  async function renderRank() {
    const box = byId('pl-body');
    setMsg('Chargement du classement…');
    box.replaceChildren();
    let data;
    try {
      data = await call('leaderboard', 'GET');
    } catch (err) {
      setMsg(err.message);
      return;
    }
    if (data.me) ME = Number(data.me);
    setMsg('Classement par nombre de jeux uniques dans la collection.');
    const table = el('table', 'pl-table');
    const head = el('tr');
    ['Rang', 'Joueur', 'Jeux uniques', 'Cartes', 'Crédits'].forEach((t) => head.append(el('th', '', t)));
    const thead = el('thead');
    thead.append(head);
    const tbody = el('tbody');
    data.items.forEach((it) => {
      const tr = el('tr');
      if (ME !== null && it.id === ME) tr.className = 'me';
      tr.append(
        el('td', 'pl-rank', podium(it.rank)),
        el('td', '', it.pseudo),
        el('td', '', it.uniques.toLocaleString('fr-FR')),
        el('td', '', it.total_cards.toLocaleString('fr-FR')),
        el('td', '', `${it.credits.toLocaleString('fr-FR')} cr.`)
      );
      tbody.append(tr);
    });
    table.append(thead, tbody);
    box.append(table);
  }

  function backBar(title) {
    const bar = el('div', 'pl-bar');
    const back = btn('← Retour aux amis', 'ghost');
    back.addEventListener('click', () => {
      stopPoll();
      renderFriends();
    });
    bar.append(back, el('strong', '', title));
    return bar;
  }

  async function openCollection(friend) {
    stopPoll();
    setMsg('');
    const box = byId('pl-body');
    let page = 1;
    let pages = 1;
    let timer;

    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Rechercher un jeu…';
    const toolbar = el('div', 'pl-compose');
    toolbar.append(search);
    const tradeBox = el('div', 'pl-trade');
    const grid = el('div', 'm-grid');
    const pager = el('nav', 'pager');
    const prev = btn('Précédent');
    const info = el('span');
    const next = btn('Suivant');
    pager.append(prev, info, next);
    box.replaceChildren(backBar(`Collection de ${friend.pseudo}`), toolbar, tradeBox, grid, pager);

    async function load() {
      setMsg('Chargement…');
      try {
        const data = await call('friend_collection', 'GET', null, { id: friend.id, page, q: search.value.trim() });
        pages = data.pages;
        setMsg(data.items.length ? `${data.total} jeux dans sa collection.` : 'Aucune carte trouvée.');
        info.textContent = `Page ${data.page} / ${pages}`;
        prev.disabled = data.page <= 1;
        next.disabled = data.page >= pages;
        grid.replaceChildren(...data.items.map((it) => {
          const card = el('article', 'm-card');
          const img = cardImg(it.image_url, it.titre);
          if (img) card.append(img);
          const cb = el('div', 'm-card-body');
          cb.append(
            el('h3', '', it.titre),
            el('div', 'm-meta', `${RAR[it.rarete] || it.rarete} · ×${it.quantite}`)
          );
          const act = el('div', 'm-actions');
          const ask = btn('Demander en échange', 'primary');
          ask.addEventListener('click', () => openTrade(tradeBox, friend, it));
          act.append(ask);
          cb.append(act);
          card.append(cb);
          return card;
        }));
      } catch (err) {
        setMsg(err.message);
      }
    }

    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { page = 1; load(); }, 300);
    });
    prev.addEventListener('click', () => { if (page > 1) { page -= 1; load(); } });
    next.addEventListener('click', () => { if (page < pages) { page += 1; load(); } });
    await load();
  }

  async function openChat(friend) {
    stopPoll();
    setMsg('');
    const box = byId('pl-body');
    let lastId = 0;
    let busy = false;

    const log = el('div', 'pl-chat');
    const tradeBox = el('div', 'pl-trade');
    const pickerBox = el('div', 'pl-picker');
    pickerBox.hidden = true;
    const picker = ownPicker('Carte à joindre (ta collection)');
    pickerBox.append(picker.wrap);

    const compose = el('form', 'pl-compose');
    const input = el('input');
    input.type = 'text';
    input.maxLength = 500;
    input.placeholder = `Message à ${friend.pseudo}…`;
    const attach = btn('📎 Carte', 'ghost');
    const send = btn('Envoyer', 'primary');
    send.type = 'submit';
    compose.append(input, attach, send);

    box.replaceChildren(backBar(`Discussion avec ${friend.pseudo}`), log, tradeBox, pickerBox, compose);

    attach.addEventListener('click', () => {
      pickerBox.hidden = !pickerBox.hidden;
    });

    function addMessage(m) {
      const mine = ME !== null && m.de_id === ME;
      const bubble = el('div', `pl-bubble ${mine ? 'mine' : 'theirs'}`);
      if (m.texte) bubble.append(el('div', '', m.texte));
      if (m.jeu_id && m.titre) {
        const shared = el('div', 'pl-shared');
        const img = cardImg(m.image_url, m.titre);
        if (img) shared.append(img);
        const info = el('div');
        info.append(el('strong', '', m.titre), el('div', 'pl-meta', RAR[m.rarete] || m.rarete));
        shared.append(info);
        if (!mine) {
          const ask = btn('Demander en échange', 'primary');
          ask.addEventListener('click', () => openTrade(tradeBox, friend, { id: m.jeu_id, titre: m.titre }));
          shared.append(ask);
        }
        bubble.append(shared);
      }
      bubble.append(el('time', '', m.cree_le));
      log.append(bubble);
    }

    async function load() {
      if (byId('players').hidden) {
        stopPoll();
        return;
      }
      try {
        const data = await call('messages', 'GET', null, { id: friend.id, after: lastId });
        if (data.items.length) {
          data.items.forEach((m) => {
            addMessage(m);
            lastId = Math.max(lastId, m.id);
          });
          log.scrollTop = log.scrollHeight;
        }
      } catch (err) {
        setMsg(err.message);
      }
    }

    compose.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const texte = input.value.trim();
      const jeuId = Number(picker.select.value || 0);
      if (!texte && jeuId < 1) return;
      busy = true;
      try {
        await call('message_send', 'POST', { to: friend.id, texte, jeu_id: jeuId });
        input.value = '';
        picker.select.value = '';
        pickerBox.hidden = true;
        setMsg('');
        await load();
      } catch (err) {
        setMsg(err.message);
      }
      busy = false;
    });

    if (ME === null) {
      try {
        const d = await call('friends', 'GET');
        ME = Number(d.me);
      } catch (e) { /* ignore */ }
    }
    await load();
    if (!log.children.length) log.append(el('p', 'pl-empty', 'Aucun message pour l’instant. Dis bonjour !'));
    poll = setInterval(() => {
      const empty = log.querySelector('.pl-empty');
      if (empty) empty.remove();
      load();
    }, 4000);
  }

  async function renderFriends() {
    stopPoll();
    const box = byId('pl-body');
    setMsg('Chargement…');
    let data;
    try {
      data = await call('friends', 'GET');
    } catch (err) {
      setMsg(err.message);
      box.replaceChildren();
      return;
    }
    ME = Number(data.me);
    setMsg('');

    const form = el('form', 'pl-form');
    const input = el('input');
    input.type = 'text';
    input.placeholder = 'Pseudo du joueur à ajouter…';
    input.maxLength = 32;
    input.required = true;
    const add = el('button', 'primary', 'Ajouter');
    add.type = 'submit';
    form.append(input, add);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pseudo = input.value.trim();
      if (!pseudo) return;
      add.disabled = true;
      try {
        const res = await call('friend_request', 'POST', { pseudo });
        await renderFriends();
        setMsg(res.accepted ? `Vous êtes maintenant amis avec ${pseudo} !` : `Demande envoyée à ${pseudo}.`);
      } catch (err) {
        setMsg(err.message);
        add.disabled = false;
      }
    });

    const parts = [form];

    if (data.incoming.length) {
      parts.push(el('h3', '', `Demandes reçues (${data.incoming.length})`));
      data.incoming.forEach((r) => {
        const card = el('div', 'pl-card');
        card.append(el('strong', '', r.pseudo), el('span', 'pl-meta', r.cree_le));
        const acts = el('div', 'pl-actions');
        const ok = btn('Accepter', 'primary');
        ok.addEventListener('click', async () => {
          try {
            await call('friend_accept', 'POST', { id: r.id });
            await renderFriends();
            setMsg(`${r.pseudo} ajouté à tes amis.`);
          } catch (err) { setMsg(err.message); }
        });
        const no = btn('Refuser', 'ghost');
        no.addEventListener('click', async () => {
          try {
            await call('friend_decline', 'POST', { id: r.id });
            await renderFriends();
            setMsg('Demande refusée.');
          } catch (err) { setMsg(err.message); }
        });
        acts.append(ok, no);
        card.append(acts);
        parts.push(card);
      });
    }

    parts.push(el('h3', '', `Mes amis (${data.friends.length})`));
    if (!data.friends.length) {
      parts.push(el('p', 'pl-empty', 'Aucun ami pour l’instant. Ajoute un joueur avec son pseudo.'));
    }
    data.friends.forEach((f) => {
      const card = el('div', 'pl-card');
      const info = el('div');
      info.append(
        el('strong', '', f.pseudo),
        el('div', 'pl-meta', `${f.uniques} jeux uniques · ${f.credits.toLocaleString('fr-FR')} cr.`)
      );
      const acts = el('div', 'pl-actions');
      const chat = btn('💬 Discuter', 'primary');
      if (f.unread > 0) {
        chat.append(' ', el('span', 'pl-badge', String(f.unread)));
      }
      chat.addEventListener('click', () => openChat(f));
      const col = btn('Collection', '');
      col.addEventListener('click', () => openCollection(f));
      const rm = btn('Retirer', 'a-danger');
      rm.addEventListener('click', async () => {
        if (!window.confirm(`Retirer ${f.pseudo} de tes amis ?`)) return;
        try {
          await call('friend_remove', 'POST', { id: f.id });
          await renderFriends();
          setMsg(`${f.pseudo} retiré de tes amis.`);
        } catch (err) { setMsg(err.message); }
      });
      acts.append(chat, col, rm);
      card.append(info, acts);
      parts.push(card);
    });

    if (data.outgoing.length) {
      parts.push(el('h3', '', 'Demandes envoyées'));
      data.outgoing.forEach((o) => {
        const card = el('div', 'pl-card');
        card.append(el('strong', '', o.pseudo), el('span', 'pl-meta', 'En attente…'));
        parts.push(card);
      });
    }

    box.replaceChildren(...parts);
  }

  function setSub(next) {
    stopPoll();
    sub = next;
    document.querySelectorAll('#players .pl-tabs button').forEach((b) => {
      b.classList.toggle('active', b.dataset.pl === next);
    });
    if (next === 'rank') renderRank();
    else renderFriends();
  }

  function showPlayers() {
    ['browse', 'booster', 'succes', 'profile', 'admin', 'market'].forEach((id) => {
      const node = byId(id);
      if (node) node.hidden = true;
    });
    byId('players').hidden = false;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.remove('active'));
    byId('tab-players').classList.add('active');
    setSub(sub);
  }

  byId('tab-players').addEventListener('click', showPlayers);
  document.querySelectorAll('.tabs button:not(#tab-players)').forEach((b) => {
    b.addEventListener('click', () => {
      stopPoll();
      byId('players').hidden = true;
      byId('tab-players').classList.remove('active');
    });
  });
  document.querySelectorAll('#players .pl-tabs button').forEach((b) => {
    b.addEventListener('click', () => setSub(b.dataset.pl));
  });
})();
