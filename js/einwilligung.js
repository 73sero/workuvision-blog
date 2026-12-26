/* Kopie aus _gemeinsam/einwilligung@e2d7a5b. Nicht hier ändern. */
// Einwilligungs-Modul für statische Websites, ohne Abhängigkeiten.
// Konfiguration: window.EINWILLIGUNG (siehe beispiel.config.js).
// Reihenfolge: Die Konfiguration muss vor diesem Skript eingebunden sein, beide mit `defer`:
//   <script src="einwilligung.config.js" defer></script>
//   <script src="einwilligung.js" defer></script>
(function () {
  'use strict';

  var MONAT = 30.4375 * 864e5; // durchschnittlicher Monat in Millisekunden

  // Kategorien, für die eine Kennung in der Konfiguration steht.
  function kategorien(config) {
    var liste = [];
    if (config.ga4) liste.push('statistik');
    if (config.ads) liste.push('marketing');
    return liste;
  }

  // Gespeicherten Eintrag prüfen; null heißt: neu fragen.
  function lese(text, jetzt, version) {
    var e;
    try {
      e = JSON.parse(text);
    } catch (fehler) {
      return null;
    }
    if (!e || e.v !== version || typeof e.t !== 'number' ||
        typeof e.statistik !== 'boolean' || typeof e.marketing !== 'boolean') return null;
    var alter = jetzt - e.t;
    var gueltig = (e.statistik || e.marketing ? 12 : 6) * MONAT;
    if (alter < 0 || alter > gueltig) return null;
    return { statistik: e.statistik, marketing: e.marketing };
  }

  // Signale für den Google-Einwilligungsmodus.
  function signale(wahl) {
    var statistik = wahl.statistik ? 'granted' : 'denied';
    var marketing = wahl.marketing ? 'granted' : 'denied';
    return {
      analytics_storage: statistik,
      ad_storage: marketing,
      ad_user_data: marketing,
      ad_personalization: marketing
    };
  }

  // Nur Kennungen zugestimmter Kategorien, GA4 vor Ads.
  function kennungen(config, wahl) {
    var liste = [];
    if (config.ga4 && wahl.statistik) liste.push(config.ga4);
    if (config.ads && wahl.marketing) liste.push(config.ads);
    return liste;
  }

  // Alle Domain-Angaben, unter denen ein Cookie dieser Seite liegen kann.
  function cookieDomains(hostname) {
    var teile = hostname.split('.');
    var liste = [hostname];
    if (teile.length < 2) return liste;
    for (var i = 0; i <= teile.length - 2; i++) liste.push('.' + teile.slice(i).join('.'));
    return liste;
  }

  // `/danke`, `/danke.html` und `/danke/` sind dieselbe Seite: Netlify kürzt Formularziele auf die Form ohne Endung.
  function seitenPfad(pfad) {
    return pfad.replace(/\/$/, '').replace(/\.html$/, '');
  }

  // Eintrag in `danke` für diese Seite oder null.
  function dankeName(danke, pathname) {
    var gesucht = seitenPfad(pathname);
    var treffer = Object.keys(danke || {}).filter(function (pfad) { return seitenPfad(pfad) === gesucht; });
    return treffer.length ? danke[treffer[0]] : null;
  }

  window.Einwilligung = {
    _: {
      kategorien: kategorien,
      lese: lese,
      signale: signale,
      kennungen: kennungen,
      cookieDomains: cookieDomains,
      dankeName: dankeName
    }
  };

  if (typeof document === 'undefined') return; // Logiktests laufen ohne Browser

  // ---- ab hier mit Browser ----

  var SCHLUESSEL = 'einwilligung';
  var NICHTS = { statistik: false, marketing: false };
  var FRAGE = 'Dürfen wir messen, wie diese Seite genutzt wird?';

  var config = {};
  var angebot = [];       // Kategorien, nach denen gefragt wird; leer = Modul untätig
  var aktuell = null;     // geltende Wahl oder null
  var geladen = false;    // gtag.js eingebunden (bleibt nach einem Widerruf in einem anderen Tab wahr)
  var laufend = NICHTS;   // Kategorien, für die Google auf dieser Seite gerade messen darf
  var eingerichtet = [];  // Kennungen, für die `config` gesendet wurde
  var wurzel = null;      // Banner im DOM oder null
  var rueckkehr = null;   // Element, das nach dem Schließen den Fokus bekommt
  var platz = null;       // leeres Element am Seitenende, so hoch wie der Banner
  var sprung = null;      // Sprunglink zum Banner, erstes Element der Seite, nur bei Fokus sichtbar
  var hinweis = null;     // verborgener Hinweis für Vorlesehilfen
  var beobachter = null;  // meldet Größenänderungen des Banners

  // Zustimmung zählt nur für Kategorien, nach denen gefragt wurde.
  function begrenze(wahl) {
    return {
      statistik: wahl.statistik && angebot.indexOf('statistik') >= 0,
      marketing: wahl.marketing && angebot.indexOf('marketing') >= 0
    };
  }

  function leseEintrag() {
    try {
      return localStorage.getItem(SCHLUESSEL);
    } catch (fehler) {
      return null; // Speicher gesperrt: neu fragen
    }
  }

  // Eintrag nach neuerem Text: Diese Seite läuft mit alter Konfiguration (offener Tab, Browser-Cache).
  function istNeuer(text) {
    try {
      return JSON.parse(text).v > config.version;
    } catch (fehler) {
      return false;
    }
  }

  function entferneEintrag() {
    try {
      localStorage.removeItem(SCHLUESSEL);
    } catch (fehler) { /* Speicher gesperrt */ }
  }

  function schreibeWahl(wahl) {
    try {
      localStorage.setItem(SCHLUESSEL, JSON.stringify({
        v: config.version, t: Date.now(), statistik: wahl.statistik, marketing: wahl.marketing
      }));
    } catch (fehler) {
      // Die Wahl gilt nur für diesen Seitenaufruf; eine ältere Zustimmung darf nicht stehen bleiben.
      entferneEintrag();
    }
  }

  // Cookies und Speichereinträge von Google auf dieser Domain löschen, soweit die Wahl ihre Kategorie
  // nicht erlaubt. `_gac_*` gehört trotz des Anfangs `_ga` zu Google Ads.
  function loescheSpuren(wahl) {
    var ende = '=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    document.cookie.split(';').forEach(function (teil) {
      var name = teil.split('=')[0].trim();
      if (!/^_(ga|gcl)/.test(name)) return;
      if (/^_(gac_|gcl)/.test(name) ? wahl.marketing : wahl.statistik) return;
      document.cookie = name + ende; // ohne Domain-Angabe gesetzte Cookies
      cookieDomains(location.hostname).forEach(function (domain) {
        document.cookie = name + ende + '; domain=' + domain;
      });
    });
    if (wahl.marketing) return;
    try {
      Object.keys(localStorage).forEach(function (name) {
        if (name.indexOf('_gcl') === 0) localStorage.removeItem(name);
      });
    } catch (fehler) { /* Speicher gesperrt */ }
  }

  function gtag() {
    window.dataLayer.push(arguments); // gtag.js erwartet das arguments-Objekt, kein Array
  }

  // Einstellungen zu einer Kennung. Ohne Zustimmung zu Marketing schaltet Analytics die Google-Signale und
  // personalisierte Werbung ab, gleich was im Konto eingestellt ist. Kommt Marketing später ohne Neuladen
  // dazu, bleibt es dabei bis zum nächsten Seitenaufruf: Ein zweites `config` zählte die Seite doppelt.
  function einstellungen(id, wahl) {
    var liste = { cookie_expires: 31536000 };
    if (id === config.ga4 && !wahl.marketing) {
      liste.allow_google_signals = false;
      liste.allow_ad_personalization_signals = false;
    }
    return liste;
  }

  // Google an die Wahl anpassen, ohne neu zu laden: laden, erweitern oder einschränken.
  function passeAn(wahl) {
    if (wahl.statistik === laufend.statistik && wahl.marketing === laufend.marketing) return;
    var ids = kennungen(config, wahl);
    var erstmals = !geladen;

    if (erstmals) {
      window.dataLayer = window.dataLayer || [];
      gtag('consent', 'default', signale(NICHTS));
    }
    // Sperre vor dem Signal setzen, damit Analytics auf das Signal nicht mehr sendet.
    if (config.ga4) window['ga-disable-' + config.ga4] = !wahl.statistik;
    gtag('consent', 'update', signale(wahl));
    if (erstmals) gtag('js', new Date());
    ids.forEach(function (id) {
      if (eingerichtet.indexOf(id) >= 0) return;
      gtag('config', id, einstellungen(id, wahl));
      eingerichtet.push(id);
    });

    if (erstmals) {
      var skript = document.createElement('script');
      skript.async = true;
      skript.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(ids[0]);
      skript.onerror = function () { /* blockiert: die Seite funktioniert ohne Messung */ };
      document.head.appendChild(skript);
      geladen = true;
    }
    laufend = wahl;
  }

  function entzieht(wahl) {
    return (laufend.statistik && !wahl.statistik) || (laufend.marketing && !wahl.marketing);
  }

  // Wahl anwenden; bei Widerruf die Seite ohne Google neu laden.
  function wendeAn(wahl) {
    if (!entzieht(wahl)) return passeAn(wahl);
    // Sonst sendet Analytics beim Verlassen der Seite noch ein letztes Ereignis.
    if (config.ga4 && !wahl.statistik) window['ga-disable-' + config.ga4] = true;
    location.reload();
  }

  // Zustand aus dem Speicher übernehmen, ohne dort etwas zu ändern: Eintrag und Cookies können
  // zu einer Wahl gehören, die ein Tab mit neuerem Text gespeichert hat.
  // `anwenden` ist wendeAn oder, ohne Neuladen, passeAn.
  function gleicheAb(anwenden) {
    var text = leseEintrag();
    var wahl = lese(text, Date.now(), config.version);
    aktuell = wahl && begrenze(wahl);
    anwenden(aktuell || NICHTS);
    if (aktuell || istNeuer(text)) schliesse(); // nach neuerem Text entschieden: nicht nach altem fragen
    else if (!wurzel) zeigeErste();
  }

  function entscheide(wahl) {
    aktuell = begrenze(wahl);
    schreibeWahl(aktuell);
    schliesse();
    loescheSpuren(aktuell);
    wendeAn(aktuell);
    meldeDanke(); // Zustimmung erst auf der Danke-Seite
    document.dispatchEvent(new CustomEvent('einwilligung:geaendert', { detail: kopie(aktuell) }));
  }

  function kopie(wahl) {
    return wahl && { statistik: wahl.statistik, marketing: wahl.marketing };
  }

  // ---- Ereignisse ----

  // `laufend` gilt nach einem Widerruf noch bis zum Neuladen, daher zählt auch die geltende Wahl.
  function darfMelden(kategorie) {
    return laufend[kategorie] && !!aktuell && aktuell[kategorie];
  }

  // Meldungen als [Ereignisname, Ziel], nur für erlaubte Kategorien. Ohne Ziel ginge ein Ereignis
  // an alle Kennungen. Keine weiteren Parameter: keine Nummer, keine Adresse an Google.
  function meldungen(name, conversion) {
    var liste = [];
    var label = conversion && (config.conversions || {})[conversion];
    if (darfMelden('statistik')) liste.push([name, config.ga4]);
    if (label && darfMelden('marketing')) liste.push(['conversion', label]);
    return liste;
  }

  function sende(liste) {
    liste.forEach(function (m) { gtag('event', m[0], { send_to: m[1] }); });
  }

  function meldeKlick(e) {
    if (e.target.closest('a[href^="tel:"]')) sende(meldungen('klick_telefon', 'telefon'));
    else if (e.target.closest('a[href^="mailto:"]')) sende(meldungen('klick_email'));
    else if (e.target.closest('a[href*="wa.me/"], a[href*="api.whatsapp.com/"]')) sende(meldungen('klick_whatsapp'));
  }

  // Danke-Seite einmal melden: nur nach Aufruf von einer eigenen Seite, nicht nach Neuladen oder Vor/Zurück.
  function meldeDanke() {
    var wert = dankeName(config.danke, location.pathname);
    if (!wert || document.referrer.indexOf(location.origin + '/') !== 0) return;
    var navigation = performance.getEntriesByType('navigation')[0];
    if (navigation && (navigation.type === 'reload' || navigation.type === 'back_forward')) return;
    var liste = meldungen(wert + '_gesendet', wert === 'anfrage' ? 'anfrage' : '');
    if (!liste.length) return; // ohne Meldung auch kein Merker
    var merker = 'ew-gemeldet:' + seitenPfad(location.pathname);
    try {
      if (sessionStorage.getItem(merker) !== null) return;
      sessionStorage.setItem(merker, '1');
    } catch (fehler) {
      return; // Speicher gesperrt: lieber nicht als doppelt melden
    }
    sende(liste);
  }

  // ---- Banner ----

  function element(name, klasse, inhalt) {
    var el = document.createElement(name);
    if (klasse) el.className = klasse;
    if (typeof inhalt === 'string') el.textContent = inhalt;
    else (inhalt || []).forEach(function (kind) { el.appendChild(kind); });
    return el;
  }

  // Fester Text des Banners oder sein Ersatz aus `texte`; anderes als nicht leere Zeichenketten zählt nicht.
  function wortlaut(schluessel, standard) {
    var eigener = (config.texte || {})[schluessel];
    return typeof eigener === 'string' && eigener ? eigener : standard;
  }

  function knopf(text, beiKlick) {
    var el = element('button', 'ew-knopf', text);
    el.type = 'button';
    el.addEventListener('click', beiKlick);
    return el;
  }

  function titel(text) {
    var el = element('h2', 'ew-titel', text);
    el.id = 'ew-titel';
    return el;
  }

  function alleAkzeptieren() {
    entscheide({ statistik: true, marketing: true });
  }

  // An die Größe des Banners anpassen: Der Platz am Seitenende verhindert, dass er die Fußzeile
  // (Impressum, Datenschutz) verdeckt.
  function vermesse() {
    var abstand = parseFloat(getComputedStyle(wurzel).bottom) || 0; // unter und über dem Banner gleich
    platz.style.height = wurzel.offsetHeight + 2 * abstand + 'px';
    zeigeRest();
  }

  // Scrollt der Banner in sich, zeigt `ew-mehr` das an, solange darunter noch Inhalt folgt:
  // Niemand soll allem zustimmen, ohne zu merken, dass eine Kategorie noch verborgen ist.
  // Nähme die feste Knopfleiste zu viel Höhe ein (niedriges Fenster, große Schrift), scrollt sie mit (`ew-lose`).
  function zeigeRest() {
    var leiste = wurzel.querySelector('.ew-knoepfe').offsetHeight;
    var lose = leiste > 0.45 * wurzel.clientHeight && wurzel.scrollHeight > wurzel.clientHeight;
    wurzel.classList.toggle('ew-lose', lose);
    wurzel.classList.toggle('ew-mehr', wurzel.scrollHeight - wurzel.clientHeight - wurzel.scrollTop > 1);
    // Per Tastatur erreichte Elemente nicht hinter die Leiste oder in den Verlauf scrollen.
    wurzel.style.scrollPaddingBottom = (lose ? 40 : leiste) + 'px';
  }

  // Eine Wahl ist gespeichert, auch nach neuerem Text: Der Banner lässt sich ohne Änderung schließen.
  function wahlSteht() {
    return !!aktuell || istNeuer(leseEintrag());
  }

  // Der Banner steht am Ende von `body`. Damit er ohne Sicht auf den Bildschirm auffällt: ein Sprunglink
  // als erster Tab-Stopp und, wenn er von selbst erscheint, ein höflicher Hinweis.
  function baueZugang(ebene) {
    sprung = element('a', 'ew-sprung', 'Zu den Cookie-Einstellungen');
    sprung.href = '#ew-titel';
    sprung.addEventListener('click', function (e) {
      e.preventDefault();
      wurzel.querySelector('.ew-knopf').focus();
    });
    document.body.prepend(sprung);

    hinweis = element('div', 'ew-hinweis');
    hinweis.setAttribute('role', 'status');
    hinweis.setAttribute('aria-live', 'polite');
    document.body.append(hinweis);
    if (ebene !== '1') return; // von Hand geöffnet: Der Fokus liegt schon im Banner
    var ziel = hinweis;
    // Angesagt wird nur, was sich in einem schon vorhandenen Element ändert.
    setTimeout(function () {
      ziel.textContent = wortlaut('hinweis', wortlaut('titel', FRAGE) +
        ' Zur Auswahl ans Seitenende springen oder die Tab-Taste nutzen.');
    }, 500);
  }

  function zeige(ebene, inhalt) {
    if (!wurzel) {
      wurzel = element('div', 'ew');
      wurzel.setAttribute('role', 'dialog');
      wurzel.setAttribute('aria-modal', 'false');
      wurzel.setAttribute('aria-labelledby', 'ew-titel');
      wurzel.tabIndex = -1;
      wurzel.addEventListener('focusin', function (e) {
        var vorher = e.relatedTarget;
        if (vorher && vorher !== sprung && !wurzel.contains(vorher)) rueckkehr = vorher;
      });
      wurzel.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        if (wahlSteht()) return schliesse();
        if (wurzel.dataset.ebene !== '2') return;
        zeigeErste();
        wurzel.querySelector('.ew-auswaehlen').focus();
      });
      wurzel.addEventListener('scroll', function () { if (wurzel) zeigeRest(); });
      platz = element('div', 'ew-platz');
      platz.setAttribute('aria-hidden', 'true');
      baueZugang(ebene);
      document.body.append(platz, wurzel);
      beobachter = new ResizeObserver(vermesse);
      beobachter.observe(wurzel);
    }
    wurzel.dataset.ebene = ebene;
    wurzel.textContent = '';
    inhalt.forEach(function (kind) { wurzel.appendChild(kind); });
    wurzel.scrollTop = 0;
    vermesse();
  }

  function linkzeile() {
    var ziele = config.links || {};
    return element('p', 'ew-links', [['Datenschutzerklärung', ziele.datenschutz], ['Impressum', ziele.impressum]]
      .filter(function (paar) { return paar[1]; })
      .map(function (paar) {
        var a = element('a', 'ew-link', paar[0]);
        if (paar[0] === 'Datenschutzerklärung') { // Trennstelle für große Schrift auf schmalen Bildschirmen
          a.textContent = 'Datenschutz';
          a.append(document.createElement('wbr'), 'erklärung');
        }
        a.href = paar[1];
        return a;
      }));
  }

  function zeigeErste() {
    var dienste = [];
    if (angebot.indexOf('statistik') >= 0) dienste.push('Google Analytics');
    if (angebot.indexOf('marketing') >= 0) dienste.push('Google Ads');

    var auswaehlen = knopf('Auswählen', zeigeZweite);
    auswaehlen.classList.add('ew-auswaehlen');

    zeige('1', [
      titel(wortlaut('titel', FRAGE)),
      element('p', 'ew-text', wortlaut('text', 'Wir setzen ' + dienste.join(' und ') + ' nur mit Ihrer Zustimmung ein. ' +
        'Sie können Ihre Wahl jederzeit unter „Cookie-Einstellungen“ ändern.')),
      linkzeile(),
      element('div', 'ew-knoepfe', [
        knopf('Nur notwendige', function () { entscheide(NICHTS); }),
        knopf('Alle akzeptieren', alleAkzeptieren),
        auswaehlen
      ])
    ]);
  }

  function schalterZeile(kategorie, name, beschreibung) {
    var feld = element('input', 'ew-schalter');
    feld.type = 'checkbox';
    feld.setAttribute('role', 'switch');
    feld.id = 'ew-' + kategorie;
    feld.checked = !!(aktuell && aktuell[kategorie]);
    feld.setAttribute('aria-describedby', feld.id + '-text');
    var beschriftung = element('label', 'ew-name', name);
    beschriftung.htmlFor = feld.id;
    var text = element('p', 'ew-text', beschreibung);
    text.id = feld.id + '-text';
    return element('div', 'ew-zeile', [element('div', 'ew-spalte', [beschriftung, text]), feld]);
  }

  function zeigeZweite() {
    var zeilen = [element('div', 'ew-zeile', [
      element('div', 'ew-spalte', [
        element('p', 'ew-name', 'Notwendig'),
        element('p', 'ew-text', wortlaut('notwendig', 'Speichert Ihre Wahl auf diesem Gerät.'))
      ]),
      element('span', 'ew-fest', 'Immer aktiv')
    ])];
    if (angebot.indexOf('statistik') >= 0) {
      zeilen.push(schalterZeile('statistik', 'Statistik',
        wortlaut('statistik', 'Google Analytics: zählt Seitenaufrufe und Klicks. Anbieter Google Ireland Limited.')));
    }
    if (angebot.indexOf('marketing') >= 0) {
      zeilen.push(schalterZeile('marketing', 'Marketing',
        wortlaut('marketing', 'Google Ads: misst, ob eine Anzeige zu einer Anfrage geführt hat, und erlaubt Anzeigen ' +
        'für frühere Besucher. Anbieter Google Ireland Limited.')));
    }

    function gewaehlt(kategorie) {
      var feld = wurzel.querySelector('#ew-' + kategorie);
      return !!feld && feld.checked;
    }

    var knoepfe = [
      knopf('Auswahl speichern', function () {
        entscheide({ statistik: gewaehlt('statistik'), marketing: gewaehlt('marketing') });
      }),
      knopf('Alle akzeptieren', alleAkzeptieren)
    ];
    if (wahlSteht()) {
      var schliessen = knopf('Schließen', schliesse); // ohne zu speichern, wie Escape
      schliessen.classList.add('ew-schliessen');
      knoepfe.push(schliessen);
    }

    zeige('2', [
      titel('Cookie-Einstellungen'),
      element('div', 'ew-zeilen', zeilen),
      linkzeile(),
      element('div', 'ew-knoepfe', knoepfe)
    ]);
    wurzel.focus();
  }

  function oeffne(ausloeser) {
    if (!angebot.length) return;
    if (wurzel && wurzel.dataset.ebene === '2') wurzel.focus(); // offene Auswahl nicht verwerfen
    else zeigeZweite();
    // Safari fokussiert Links beim Klick nicht, daher das auslösende Element ausdrücklich merken.
    if (ausloeser && !wurzel.contains(ausloeser)) rueckkehr = ausloeser;
  }

  function schliesse() {
    if (!wurzel) return;
    var fokusImBanner = wurzel.contains(document.activeElement) || document.activeElement === sprung;
    beobachter.disconnect();
    sprung.remove();
    hinweis.remove();
    platz.remove();
    wurzel.remove();
    wurzel = null;
    if (fokusImBanner) gibFokusZurueck();
    rueckkehr = null;
  }

  // Unsichtbare Elemente nehmen keinen Fokus an, daher die Rückmeldung.
  function fokussiere(el) {
    if (!el || el === document.body) return false;
    el.focus({ preventScroll: true });
    return document.activeElement === el;
  }

  // Auslösendes Element, sonst Seiteninhalt, sonst Link zu den Einstellungen.
  function gibFokusZurueck() {
    if (fokussiere(rueckkehr)) return;
    var inhalt = document.querySelector('main');
    if (inhalt && !inhalt.hasAttribute('tabindex')) {
      inhalt.tabIndex = -1;
      inhalt.addEventListener('blur', function () { inhalt.removeAttribute('tabindex'); }, { once: true });
    }
    if (!fokussiere(inhalt)) fokussiere(document.querySelector('[data-einwilligung-oeffnen]'));
  }

  function start() {
    config = window.EINWILLIGUNG || {};
    angebot = kategorien(config);
    if (!angebot.length) return;

    document.addEventListener('click', function (e) {
      var ausloeser = e.target.closest('[data-einwilligung-oeffnen]');
      if (!ausloeser) return;
      e.preventDefault();
      oeffne(ausloeser);
    });
    document.addEventListener('click', meldeKlick);
    // Wahl in einem anderen Tab: hier nicht neu laden, sonst gingen Formulareingaben verloren.
    // Die Cookies löscht der Tab, in dem gewählt wurde.
    window.addEventListener('storage', function (e) {
      if (e.key === SCHLUESSEL || e.key === null) gleicheAb(passeAn); // null: Speicher ganz geleert
    });
    // Aus dem Vor-/Zurück-Speicher geholte Seiten kennen einen Widerruf auf einer anderen Seite nicht.
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) gleicheAb(wendeAn);
    });

    // Nur beim Start aufräumen. Ohne gültigen Eintrag (abgelaufen, veraltet, kaputt oder gar keiner)
    // gibt es keine Einwilligung, also auch keine Google-Spuren.
    var text = leseEintrag();
    if (!lese(text, Date.now(), config.version) && !istNeuer(text)) {
      loescheSpuren(NICHTS);
      entferneEintrag();
    }
    gleicheAb(passeAn);
    meldeDanke();
  }

  window.Einwilligung.oeffne = function () { oeffne(document.activeElement); };
  window.Einwilligung.wahl = function () { return kopie(aktuell); };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
