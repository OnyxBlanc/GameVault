'use strict';

(function () {
  const ENDPOINT = 'api/social.php';
  const byId = (id) => document.getElementById(id);
  let sub = 'rank';

  const MSG = {
    unauthenticated: 'Connecte-toi pour gérer tes amis.',
    player_not_found: 'Aucun joueur avec ce pseudo.',
    cannot_add_self: 'Tu ne peux pas t’ajouter toi-même.',
    already_friends: 'Vous êtes déjà amis.',
    request_already_sent: 'Demande déjà envoyée.',
    not_found: 'Demande introuvable.',
    invalid_pseudo: 'Pseudo invalide.',
    server_error: 'Erreur serveur. Vérifie que la migration des amis est exécutée.'
  };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function setMsg(text) {
    byId('pl-msg').textContent = text || '';
  }

  function meId() {
    try {
      if (typeof state !== 'undefined' && state && state.user) return Number(state.user.id);
    } catch (e) { /* ignore */ }
    return null;
  }

  async function call(action, method, body) {
    const init = { method, credentials: 'same-origin', headers: {} };
    if (method === 'POST') {
      init.headers['Content-Type'] = 'application/json';
      init.headers['X-Requested-With'] = 'GameVault';
      init.body = JSON.stringify(body || {});
    }
    let res;
    try {
      res = await fetch(ENDPOINT + '?a=' + encodeURIComponent(action), init);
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
    setMsg('Classement par nombre de jeux uniques dans la collection.');
    const me = meId();
    const table = el('table', 'pl-table');
    const head = el('tr');
    ['Rang', 'Joueur', 'Jeux uniques', 'Cartes', 'Crédits'].forEach((t) => head.append(el('th', '', t)));
    const thead = el('thead');
    thead.append(head);
    const tbody = el('tbody');
    data.items.forEach((it) => {
      const tr = el('tr');
      if (me !== null && it.id === me) tr.className = 'me';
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

  async function renderFriends() {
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
    setMsg('');

    const form = el('form', 'pl-form');
    const input = el('input');
    input.type = 'text';
    input.placeholder = 'Pseudo du joueur à ajouter…';
    input.maxLength = 32;
    input.required = true;
    const btn = el('button', 'primary', 'Ajouter');
    btn.type = 'submit';
    form.append(input, btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pseudo = input.value.trim();
      if (!pseudo) return;
      btn.disabled = true;
      try {
        const res = await call('friend_request', 'POST', { pseudo });
        setMsg(res.accepted ? `Vous êtes maintenant amis avec ${pseudo} !` : `Demande envoyée à ${pseudo}.`);
        input.value = '';
        await renderFriends();
      } catch (err) {
        setMsg(err.message);
        btn.disabled = false;
      }
    });

    const parts = [form];

    if (data.incoming.length) {
      parts.push(el('h3', '', `Demandes reçues (${data.incoming.length})`));
      data.incoming.forEach((r) => {
        const card = el('div', 'pl-card');
        card.append(el('strong', '', r.pseudo), el('span', 'pl-meta', r.cree_le));
        const acts = el('div', 'pl-actions');
        const ok = el('button', 'primary', 'Accepter');
        ok.type = 'button';
        ok.addEventListener('click', async () => {
          try {
            await call('friend_accept', 'POST', { id: r.id });
            setMsg(`${r.pseudo} ajouté à tes amis.`);
            await renderFriends();
          } catch (err) { setMsg(err.message); }
        });
        const no = el('button', 'ghost', 'Refuser');
        no.type = 'button';
        no.addEventListener('click', async () => {
          try {
            await call('friend_decline', 'POST', { id: r.id });
            setMsg('Demande refusée.');
            await renderFriends();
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
      const rm = el('button', 'a-danger', 'Retirer');
      rm.type = 'button';
      rm.addEventListener('click', async () => {
        try {
          await call('friend_remove', 'POST', { id: f.id });
          setMsg(`${f.pseudo} retiré de tes amis.`);
          await renderFriends();
        } catch (err) { setMsg(err.message); }
      });
      card.append(info, rm);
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
      byId('players').hidden = true;
      byId('tab-players').classList.remove('active');
    });
  });
  document.querySelectorAll('#players .pl-tabs button').forEach((b) => {
    b.addEventListener('click', () => setSub(b.dataset.pl));
  });
})();
