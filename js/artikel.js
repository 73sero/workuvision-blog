/* Workuvision — alte Artikeladressen.
   Früher hat artikel.html?slug=… den Text per JavaScript aus content.json geladen.
   Jeder Artikel hat inzwischen eine eigene Seite unter /artikel/<slug>.html.
   Netlify leitet die alte Form per 301 dorthin (netlify.toml); dieses Skript ist
   nur das Netz darunter, falls die Regel einmal nicht greift. */
(function () {
  'use strict';
  var slug = new URLSearchParams(location.search).get('slug');
  if (slug && /^[A-Za-z0-9_-]+$/.test(slug)) {
    location.replace('/artikel/' + slug + '.html');
  }
})();
