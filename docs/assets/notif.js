'use strict';

(function () {
  const NOTIF = 'api/notifications.php';
  const BOOST = 'api/booster.php';
  const CIRC = 94.25;
  const RETURN_TYPES = ['listing_expired', 'auction_returned', 'auction_won', 'trade_accepted', 'trade_declined'];
  const byId = (id) => document.getElementById(id);
  const top = document.querySelector('.top');
  const account = byId('account');
  if (!top || !account) return;

  let boost = null;
  let unread = 0;
  let lastId = 0;
  let loaded = false;
  let skew = 0;
  let lastNotif = 0;
  let lastBoost = 0;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  const zone = el('div', 'hdr-tools');
  zone.id = 'hdr-tools';
  zone.hidden = true;

  const chip = el('button', 'hdr-boost');
  chip.type = 'button';
  chip.title = 'Boosters gratuits';
  chip.innerHTML = "<svg viewBox='0 0 36 36' aria-hidden='true'><circle class='bg' cx='18' cy='18' r='15'/><circle class='fg' cx='18' cy='18' r='15' stroke-dasharray='0 94.25'/></svg>";
  const count = el('span', 'n', '0');
  chip.append(count);
  const ring = chip.querySelector('.fg');

  const bell = el('button', 'hdr-bell');
  bell.type = 'button';
  bell.setAttribute('aria-label', 'Notifications');
  bell.innerHTML = "<svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' aria-hidden='true'><path d='M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9'/><path d='M10.3 21a1.94 1.94 0 003.4 0'/></svg>";
  const badge = el('span', 'badge', '0');
  badge.hidden = true;
  bell.append(badge);

  const panel = el('div', 'hdr-panel');
  panel.hidden = true;
  const head = el('div', 'hdr-panel-head');
  const markAll = el('button', '', 'Tout marquer comme lu');
  markAll.type = 'button';
  head.append(el('h3', '', 'Notifications'), markAll);
  const list = el('ul', 'hdr-list');
  panel.append(head, list);

  zone.append(chip, bell, panel);
  top.insertBefore(zone, account);

  async function get(url) {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('http ' + res.status);
    return res.json();
  }

  function ago(ts) {
    const diff = Math.max(0, Math.floor(Date.now() / 1000 + skew - ts));
    if (diff < 60) return 'à l’instant';
    if (diff < 3600) return 'il y a ' + Math.floor(diff / 60) + ' min';
    if (diff < 86400) return 'il y a ' + Math.floor(diff / 3600) + ' h';
    return 'il y a ' + Math.floor(diff / 86400) + ' j';
  }

  function renderBoost() {
    if (!boost) return;
    count.textContent = String(boost.free);
    const progress = boost.free >= boost.max_free ? 1 : Math.max(0, Math.min(1, (300 - boost.next_in) / 300));
    ring.setAttribute('stroke-dasharray', (CIRC * progress).toFixed(1) + ' ' + CIRC);
    chip.title = boost.free + ' booster' + (boost.free > 1 ? 's' : '') + ' gratuit' + (boost.free > 1 ? 's' : '') + (boost.free >= boost.max_free ? ' (stock plein)' : '');
  }

  function renderNotifs(items) {
    badge.hidden = unread < 1;
    badge.textContent = unread > 9 ? '9+' : String(unread);
    if (!items.length) {
      list.replaceChildren(el('li', 'hdr-empty', 'Aucune notification.'));
      return;
    }
    list.replaceChildren(...items.map((n) => {
      const li = el('li', 'hdr-n' + (n.lu ? '' : ' unread'));
      li.append(el('strong', '', n.titre), el('p', '', n.message), el('time', '', ago(n.ts)));
      return li;
    }));
  }

  async function refreshNotifs() {
    try {
      const data = await get(NOTIF + '?a=list');
      skew = data.now - Date.now() / 1000;
      unread = data.unread;
      const fresh = data.items.filter((n) => n.id > lastId);
      if (loaded && fresh.some((n) => RETURN_TYPES.includes(n.type)) && typeof state !== 'undefined' && state.view === 'collection' && typeof loadGames === 'function') {
        loadGames();
      }
      if (data.items.length) lastId = Math.max(lastId, data.items[0].id);
      loaded = true;
      renderNotifs(data.items);
    } catch (e) {
      /* silencieux : migration absente ou réseau */
    }
  }

  async function refreshBoost() {
    try {
      boost = await get(BOOST + '?a=status');
      renderBoost();
    } catch (e) {
      /* silencieux */
    }
  }

  function reset() {
    boost = null;
    unread = 0;
    lastId = 0;
    loaded = false;
    lastNotif = 0;
    lastBoost = 0;
    panel.hidden = true;
  }

  bell.addEventListener('click', (event) => {
    event.stopPropagation();
    panel.hidden = !panel.hidden;
  });
  panel.addEventListener('click', (event) => event.stopPropagation());
  document.addEventListener('click', (event) => {
    if (!panel.hidden) panel.hidden = true;
    if (event.target.closest('#booster')) {
      setTimeout(() => { lastBoost = 0; }, 1500);
    }
  });

  markAll.addEventListener('click', async () => {
    try {
      await fetch(NOTIF + '?a=read_all', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GameVault' },
        body: '{}'
      });
      unread = 0;
      lastNotif = 0;
    } catch (e) {
      /* silencieux */
    }
  });

  chip.addEventListener('click', () => {
    const tab = byId('tab-booster');
    if (tab) tab.click();
  });

  setInterval(() => {
    const logged = typeof state !== 'undefined' && state && state.user;
    zone.hidden = !logged;
    if (!logged) {
      if (loaded || boost) reset();
      return;
    }
    const t = Date.now();
    if (t - lastNotif > 60000) {
      lastNotif = t;
      refreshNotifs();
    }
    if (t - lastBoost > 30000) {
      lastBoost = t;
      refreshBoost();
    }
    if (boost && boost.free < boost.max_free) {
      boost.next_in -= 1;
      if (boost.next_in <= 0) {
        lastBoost = 0;
      }
      renderBoost();
    }
  }, 1000);
})();
