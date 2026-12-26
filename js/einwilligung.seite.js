/* Erster Bildschirm bei offenem Einwilligungs-Banner.
   1. Steht die Seite ganz oben, schneidet die Oberkante des Banners keine Überschrift, keinen Knopf und keine Einleitung
      durch, und nichts davon schaut neben oder unter ihm hervor: Der Text im Kopfbereich rückt so weit hoch, wie unter
      der Kopfzeile Platz ist; was dann noch teilweise verdeckt wäre, bleibt unsichtbar, bis gescrollt oder gewählt wird. Die Höhe der Seite ändert sich dadurch nicht.
   2. Die Wahl lässt den Inhalt nicht springen: Der Bildlauf gleicht aus, was sich über der gelesenen Stelle ändert.
   Nach der Wahl ist alles zurückgenommen. Geprüft im Browsertest, (m) und (n).
   In allen Websites gleich bis auf AUSWAHL: was die Kante nicht durchschneiden darf. */
(function () {
  'use strict';
  var AUSWAHL = 'h1, h2, h3, h1 + p, input, textarea, select, button, .btn, .htag, .hsub, .sc2';
  var HAUPTZEILE = '.h1-main, .slogan, h1 > .eyebrow + span:not(.vh)'; // Teil des h1 ohne die Zeile darüber
  var KOPF = '.hero-c'; // Kasten, der hochrückt, sonst das Element um den h1
  var LUFT = 14; // Abstand zur Kopfzeile und zum Banner in px
  var kopf = null, versatz = 0, verdeckt = [], beobachtet = null;

  function banner() { return document.querySelector('body > .ew'); }
  function oben() { return window.scrollY <= 4; }

  // Bei Text zählen die Zeilen selbst, nicht die Breite ihres Kastens; Vorlesetext (1 px große Kästen) zählt nicht.
  function lage(el) {
    if (!el.matches('h1, h2, h3, p, h1 *')) return el.getBoundingClientRect();
    var r = null, text, bereich = document.createRange(), gang = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while ((text = gang.nextNode())) {
      if (!text.data.trim() || text.parentElement.getBoundingClientRect().width <= 2) continue;
      bereich.selectNodeContents(text);
      var t = bereich.getBoundingClientRect();
      r = r ? { top: Math.min(r.top, t.top), bottom: Math.max(r.bottom, t.bottom),
        left: Math.min(r.left, t.left), right: Math.max(r.right, t.right) } : t;
    }
    r = r || el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.right - r.left, height: r.bottom - r.top };
  }

  function zeige(sichtbar) {
    verdeckt.forEach(function (el) {
      if (sichtbar) el.style.removeProperty('visibility');
      else el.style.setProperty('visibility', 'hidden', 'important');
    });
  }

  // Schreibt nur, was sich geändert hat, damit Übergänge der Seite nicht neu anlaufen.
  function setze(neuerVersatz, neu) {
    if (kopf && neuerVersatz !== versatz) {
      if (neuerVersatz) kopf.style.setProperty('translate', '0 ' + -neuerVersatz + 'px');
      else kopf.style.removeProperty('translate');
    }
    versatz = neuerVersatz;
    var alt = verdeckt;
    verdeckt = alt.filter(function (el) { return neu.indexOf(el) < 0; });
    zeige(true);
    verdeckt = neu;
    zeige(false);
  }

  function ordne() {
    var ew = banner();
    if (!ew) return setze(0, []);
    if (!oben() || ew.dataset.ebene === '2') return;
    if (!kopf) {
      var titel = document.querySelector('h1');
      kopf = titel && (titel.closest(KOPF) || titel.parentElement);
    }
    var b = ew.getBoundingClientRect();
    var teile = Array.prototype.map.call(document.querySelectorAll(AUSWAHL), function (el) {
      var r = lage(el), imKopf = !!kopf && kopf.contains(el), hoch = imKopf ? versatz : 0; // Lage ohne Versatz
      return { el: el, imKopf: imKopf, r: { top: r.top + hoch, bottom: r.bottom + hoch, left: r.left, right: r.right,
        width: r.width, height: r.height } };
    }).filter(function (t) {
      return t.r.width > 1 && t.r.height > 1 && t.r.top < window.innerHeight && t.r.bottom > 0 &&
        t.r.right > b.left && t.r.left < b.right && !ew.contains(t.el) &&
        (verdeckt.indexOf(t.el) >= 0 || getComputedStyle(t.el).visibility !== 'hidden');
    });
    function geschnitten(t) {
      var hoch = t.imKopf ? neu : 0;
      return t.r.top - hoch < b.top - 1 && t.r.bottom - hoch > b.top + 1;
    }
    // Teilweise hinter dem Banner: auch wer seitlich oder unten hervorschaut, nicht aber, wer ganz verdeckt ist.
    function angeschnitten(t) {
      var hoch = t.imKopf ? neu : 0, o = t.r.top - hoch, u = t.r.bottom - hoch;
      return u > b.top + 1 && t.r.right > b.left + 1 && t.r.left < b.right - 1 &&
        (o < b.top - 1 || u > b.bottom + 1 || t.r.left < b.left - 1 || t.r.right > b.right + 1);
    }

    var neu = 0, h1 = document.querySelector('h1');
    if (kopf) {
      // Steht die Zeile über der Überschrift mit im h1, zählt jeder Teil für sich.
      var haupt = h1.querySelector(HAUPTZEILE);
      if (haupt) teile = teile.filter(function (t) { return t.el !== h1; });
      var leiste = document.querySelector('header, nav');
      var frei = (leiste ? Math.max(0, leiste.getBoundingClientRect().bottom) : 0) + LUFT;
      var h = lage(haupt || h1), anfang;
      h = { top: h.top + versatz, bottom: h.bottom + versatz, left: h.left, right: h.right };
      anfang = h.top;
      teile.forEach(function (t) { if (t.imKopf) anfang = Math.min(anfang, t.r.top); });
      // Zuerst die Hauptüberschrift, notfalls unter Verzicht auf die Zeile darüber ...
      if (h.right > b.left && h.left < b.right && h.bottom > b.top) {
        [LUFT, 6].forEach(function (luft) { // auf sehr kleinen Bildschirmen mit knapperem Abstand
          var noetig = h.bottom - b.top + luft;
          if (!neu && noetig <= h.top - frei + LUFT - luft) neu = noetig;
        });
      }
      // ... dann, soweit über der ersten Zeile noch Platz ist, was auf der Kante läge, und mit ihm der übrige Kopftext.
      // Lange Texte (Impressum, Artikel) rücken nicht hoch.
      var hoehe = kopf.getBoundingClientRect().height;
      if (hoehe < 1.5 * window.innerHeight && (neu || teile.some(function (t) { return t.imKopf && geschnitten(t); }))) {
        teile.forEach(function (t) {
          var n = t.r.bottom - b.top + LUFT;
          if (t.imKopf && n <= anfang - frei) neu = Math.max(neu, n);
        });
      }
      neu = Math.ceil(neu);
    }
    setze(neu, teile.filter(function (t) {
      return angeschnitten(t) || (neu && t.imKopf && t.r.top - neu < frei - LUFT);
    }).map(function (t) { return t.el; }));
  }

  // Element an der gelesenen Stelle, dessen Lage nur vom Seitenaufbau abhängt (nichts Festes oder Klebendes).
  function lesestelle() {
    for (var y = 0.15; y < 0.65; y += 0.05) {
      var el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight * y);
      for (var e = el; e; e = e.parentElement) {
        if (/fixed|sticky/.test(getComputedStyle(e).position)) el = e.parentElement;
      }
      if (el && el !== document.body && el !== document.documentElement && el.localName !== 'main' &&
        !el.closest('.ew') && !(kopf && kopf.contains(el))) return el;
    }
    return null;
  }
  var stelle = null, stand = 0;
  document.addEventListener('click', function (e) {
    stelle = !oben() && e.target.closest('.ew') ? lesestelle() : null;
    if (stelle) stand = stelle.getBoundingClientRect().top;
  }, true);
  document.addEventListener('einwilligung:geaendert', function () {
    ordne();
    if (!stelle) return;
    var sprung = stelle.getBoundingClientRect().top - stand;
    if (Math.abs(sprung) >= 1) window.scrollBy({ top: sprung, behavior: 'instant' });
    stelle = null;
  });

  // Mit der Tastatur bleibt alles erreichbar.
  document.addEventListener('keydown', function (e) { if (e.key === 'Tab') zeige(true); });
  var warOben = oben();
  window.addEventListener('scroll', function () {
    if (oben() === warOben) return;
    warOben = !warOben;
    if (!warOben) zeige(true);
    else if (banner()) ordne();
  }, { passive: true });

  window.addEventListener('resize', ordne);
  window.addEventListener('load', ordne);
  if (document.fonts) document.fonts.ready.then(ordne);
  new MutationObserver(function () { // Banner kommt oder geht
    if (banner() === beobachtet) return;
    beobachtet = banner();
    ordne();
  }).observe(document.body, { childList: true });
  beobachtet = banner();
  ordne();
  // Einblendungen, Vorhang und nachgeladene Inhalte verschieben in den ersten Sekunden noch Teile.
  var takt = setInterval(ordne, 400);
  setTimeout(function () { clearInterval(takt); }, 6000);
})();
