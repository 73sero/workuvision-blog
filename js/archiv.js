/* Workuvision — Archiv: Suche und Kategoriefilter über content.json.
   Ausgelagert aus archiv.html (CSP ohne Inline-Skripte). */
(function () {
  'use strict';

  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtDate(iso) {
    try {
      var d = new Date(iso);
      var m = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
      return d.getDate() + '. ' + m[d.getMonth()] + ' ' + d.getFullYear();
    } catch (e) { return iso; }
  }
  function localSrc(src) {
    src = src || 'img/og-image.jpg';
    return src.charAt(0) === '/' ? src : '/' + src;
  }

  var ALL = [];
  var activeCat = 'all';
  var activeQuery = '';
  var grid = document.getElementById('grid');
  var search = document.getElementById('search');

  function render() {
    var list = ALL.slice();
    if (activeCat !== 'all') list = list.filter(function (a) { return a.category === activeCat; });
    if (activeQuery) {
      var q = activeQuery.toLowerCase();
      list = list.filter(function (a) {
        return (a.title || '').toLowerCase().indexOf(q) !== -1 ||
          (a.excerpt || '').toLowerCase().indexOf(q) !== -1 ||
          (a.body || '').toLowerCase().indexOf(q) !== -1;
      });
    }
    list.sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
    if (!list.length) {
      grid.innerHTML = '<div class="empty"><h2>Keine Treffer</h2><p>Anderer Suchbegriff oder andere Kategorie?</p></div>';
      return;
    }
    grid.innerHTML = list.map(function (a) {
      return '\n        <a class="pc" href="/artikel/' + encodeURIComponent(a.slug) + '.html">' +
        '\n          <div class="pt"><img class="pti" src="' + escHtml(localSrc(a.thumbnail)) + '" alt="' + escHtml(a.thumbnailAlt || '') + '" loading="lazy"><div class="pcb ' + escHtml(a.badgeColor) + '">' + escHtml(a.badge) + '</div></div>' +
        '\n          <div class="pb"><div class="pd">' + fmtDate(a.date) + '</div><h3 class="ptt">' + escHtml(a.title) + '</h3><p class="pe">' + escHtml(a.excerpt) + '</p></div>' +
        '\n        </a>';
    }).join('');
  }

  document.getElementById('pills').addEventListener('click', function (e) {
    var btn = e.target.closest('.pill');
    if (!btn) return;
    document.querySelectorAll('.pill').forEach(function (p) { p.classList.remove('on'); });
    btn.classList.add('on');
    activeCat = btn.dataset.cat;
    render();
  });

  search.addEventListener('input', function (e) {
    activeQuery = e.target.value.trim();
    render();
  });

  // Die Startseite verspricht im JSON-LD eine Suche unter /archiv.html?q=…
  var initial = new URLSearchParams(location.search).get('q');
  if (initial) { search.value = initial; activeQuery = initial.trim(); }

  fetch('/content.json?v=' + Date.now(), { cache: 'no-cache' })
    .then(function (r) { return r.json(); })
    .then(function (data) { ALL = data.articles || []; render(); })
    .catch(function (e) {
      grid.innerHTML = '<div class="empty"><h2>Fehler beim Laden</h2></div>';
      console.error(e);
    });
})();
