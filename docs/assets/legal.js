'use strict';

(function () {
  function bindDialog(btnId, dlgId) {
    const btn = document.getElementById(btnId);
    const dlg = document.getElementById(dlgId);
    if (!btn || !dlg) return;
    btn.addEventListener('click', () => dlg.showModal());
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    const closeBtn = dlg.querySelector('[data-close-legal]');
    if (closeBtn) closeBtn.addEventListener('click', () => dlg.close());
  }

  bindDialog('footer-cookies', 'dlg-cookies');
  bindDialog('footer-cgu', 'dlg-cgu');
})();
