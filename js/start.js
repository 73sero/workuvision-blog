/* Workuvision — Startseite.
   Ausgelagert aus index.html, damit die CSP ohne 'unsafe-inline' auskommt.
   Keine Inline-Handler (onclick/onsubmit) mehr: alles wird hier angebunden. */
(function () {
  'use strict';

  var nav = document.getElementById('nav');
  var btt = document.getElementById('btt');
  var ham = document.getElementById('ham');
  var mm = document.getElementById('mm');

  window.addEventListener('scroll', function () {
    var y = window.scrollY;
    nav.classList.toggle('sc', y > 50);
    btt.classList.toggle('v', y > 600);
  });

  /* ===== Mobiles Menü ===== */
  function toggleNav() {
    ham.classList.toggle('x');
    mm.classList.toggle('open');
    document.body.style.overflow = mm.classList.contains('open') ? 'hidden' : '';
  }
  function closeNav() {
    ham.classList.remove('x');
    mm.classList.remove('open');
    document.body.style.overflow = '';
  }
  ham.addEventListener('click', toggleNav);
  mm.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', closeNav); });
  btt.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });

  /* ===== Helfer ===== */
  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtDate(iso) {
    try {
      var d = new Date(iso);
      var months = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
      return d.getDate() + '. ' + months[d.getMonth()] + ' ' + d.getFullYear();
    } catch (e) { return iso; }
  }
  function setText(id, val) { var el = document.getElementById(id); if (el) el.textContent = val; }
  /* Nur Bilder von der eigenen Seite: Die CSP (img-src 'self') blockiert fremde Hosts,
     und die Datenschutzerklärung sagt zu, dass beim Aufruf nichts von Dritten geladen wird. */
  function isLocalImage(src) { return !!src && !/^(https?:)?\/\//i.test(src) && !/^data:/i.test(src); }
  function localSrc(src) { return src.charAt(0) === '/' ? src : '/' + src; }

  /* ===== Reveal-Observer (vor renderArticles definieren) ===== */
  var obs = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) e.target.classList.add('v'); });
  }, { threshold: 0.06, rootMargin: '0px 0px -30px 0px' });
  document.querySelectorAll('.rv').forEach(function (el) { obs.observe(el); });

  /* ===== Inhalte aus content.json: Artikel, Videos, Ticker ===== */
  async function loadContent() {
    try {
      var res = await fetch('/content.json?v=' + Date.now(), { cache: 'no-cache' });
      if (!res.ok) throw new Error('content.json nicht ladbar');
      var content = await res.json();
      renderTicker(content.ticker || []);
      renderArticles(content.articles || []);
      renderTiktokVideos(content.tiktokVideos || []);
      renderTiktokStats(content.tiktokStats || {});
    } catch (e) {
      console.warn('content.json konnte nicht geladen werden:', e);
    }
  }

  function renderTicker(items) {
    if (!items.length) return;
    var track = document.getElementById('ticker-track');
    // Doppelt ausgeben für die Endlosschleife
    track.innerHTML = items.concat(items).map(function (t) {
      return '<span class="tick-i">' + escHtml(t) + '</span>';
    }).join('');
  }

  function renderArticles(articles) {
    var grid = document.getElementById('article-grid');
    if (!grid) return;
    // Neueste zuerst, höchstens 6 auf der Startseite
    var sorted = articles.slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); }).slice(0, 6);
    grid.innerHTML = sorted.map(function (a, i) {
      var featCls = a.featured ? ' ft' : '';
      var delay = i === 1 ? ' rd1' : i === 2 ? ' rd2' : '';
      return '\n        <a class="pc rv' + featCls + delay + '" data-category="' + escHtml(a.category) + '" href="/artikel/' + encodeURIComponent(a.slug) + '.html">' +
        '\n          <div class="pt"><img class="pti" src="' + escHtml(localSrc(a.thumbnail || 'img/og-image.jpg')) + '" alt="' + escHtml(a.thumbnailAlt || '') + '" loading="lazy"><div class="pto"></div><div class="pcb ' + escHtml(a.badgeColor) + '">' + escHtml(a.badge) + '</div></div>' +
        '\n          <div class="pb"><div class="pd">' + fmtDate(a.date) + '</div><h3 class="ptt">' + escHtml(a.title) + '</h3><p class="pe">' + escHtml(a.excerpt) + '</p><div class="pm"><span class="prt">' + escHtml(a.readtime) + '</span><div class="pa">→</div></div></div>' +
        '\n        </a>';
    }).join('');
    grid.querySelectorAll('.rv').forEach(function (el) { obs.observe(el); });
  }

  function renderTiktokVideos(videos) {
    var grid = document.getElementById('tiktok-grid');
    var section = document.getElementById('tiktok');
    var divider = section ? section.previousElementSibling : null;
    var navLi = document.getElementById('nav-tiktok-li');
    var mmLink = document.getElementById('mm-tiktok');
    if (!grid) return;
    var hasDivider = divider && divider.classList && divider.classList.contains('dvd');
    // Vorschaubilder fremder Hosts werden nicht geladen (siehe isLocalImage).
    var list = (videos || []).filter(function (v) { return isLocalImage(v.thumbnail); });
    var show = list.length ? '' : 'none';
    if (section) section.style.display = show;
    if (hasDivider) divider.style.display = show;
    if (navLi) navLi.style.display = show;
    if (mmLink) mmLink.style.display = show;
    if (!list.length) return;
    grid.innerHTML = list.map(function (v) {
      return '\n        <a class="ttc" href="' + escHtml(v.url || 'https://www.tiktok.com/@workuvision') + '" target="_blank" rel="noopener">' +
        '\n          <img class="ttc-img" src="' + escHtml(localSrc(v.thumbnail)) + '" alt="' + escHtml(v.title) + '" loading="lazy">' +
        '\n          <div class="ttc-p"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>' +
        '\n          <div class="ttc-in"><div class="ttc-t">' + escHtml(v.title) + '</div><div class="ttc-v">' + escHtml(v.views) + ' Aufrufe</div></div>' +
        '\n        </a>';
    }).join('');
  }

  function renderTiktokStats(stats) {
    var f = document.getElementById('tt-followers');
    var l = document.getElementById('tt-likes');
    var v = document.getElementById('tt-videos');
    if (f && stats.followers != null) f.textContent = typeof stats.followers === 'string' ? stats.followers : stats.followers.toLocaleString('de-DE');
    if (l && stats.likes != null) l.textContent = stats.likes;
    if (v && stats.videos != null) v.textContent = stats.videos;
  }

  /* ===== Live-Daten: OpenLigaDB =====
     OpenLigaDB benennt eine Saison nach ihrem Startjahr (2026 = Saison 2026/27).
     Die Saison wird aus dem Datum bestimmt: ab Juli gilt das laufende Jahr,
     davor das Vorjahr. In der Sommerpause (neue Saison noch ohne Daten) fällt
     die Abfrage auf die Vorsaison zurück. */
  var API = 'https://api.openligadb.de';
  var BAYERN_ID = 40;
  var LEAGUE = 'bl1';
  var NEUTRAL = '–';

  function seasonStartYear(d) {
    d = d || new Date();
    return d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1;
  }
  function seasonLabel(startYear) {
    return 'Saison ' + startYear + '/' + String((startYear + 1) % 100).padStart(2, '0');
  }
  function competitions(season) {
    return [
      { code: 'bl1', season: season, label: 'Bundesliga' },
      { code: 'ucl', season: season, label: 'Champions League' },
      { code: 'ucl' + season, season: season, label: 'Champions League' },
      { code: 'dfb', season: season, label: 'DFB-Pokal' }
    ];
  }
  function isBayern(team) {
    return !!team && (team.teamId === BAYERN_ID || (team.teamName || '').toLowerCase().indexOf('bayern') !== -1);
  }

  async function fetchTable(season) {
    var res = await fetch(API + '/getbltable/' + LEAGUE + '/' + season);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var table = await res.json();
    return Array.isArray(table) ? table : [];
  }

  async function fetchLiveStats() {
    var season = seasonStartYear();
    setText('st-season', seasonLabel(season));
    // Keine erfundenen Zahlen: bis echte Werte da sind, steht ein neutraler Strich.
    ['st-pos', 'st-pts', 'st-goals', 'st-md'].forEach(function (id) { setText(id, NEUTRAL); });
    try {
      var table = await fetchTable(season);
      var bayern = table.find(function (t) { return t.teamInfoId === BAYERN_ID || (t.teamName && t.teamName.toLowerCase().indexOf('bayern') !== -1); });
      var played = bayern && bayern.matches > 0;
      if (!played) {
        // Neue Saison noch ohne Spiele: Abschlusstabelle der Vorsaison zeigen.
        var prev = await fetchTable(season - 1);
        var prevBayern = prev.find(function (t) { return t.teamInfoId === BAYERN_ID; });
        if (prevBayern) { table = prev; bayern = prevBayern; season = season - 1; played = prevBayern.matches > 0; }
      }
      if (!bayern) throw new Error('Bayern nicht in der Tabelle');
      setText('st-season', seasonLabel(season));
      setText('st-pos', (table.indexOf(bayern) + 1) + '.');
      setText('st-pts', bayern.points);
      setText('st-goals', (bayern.goals || 0) + '+');
      setText('st-md', bayern.matches != null ? bayern.matches : NEUTRAL);
      // Laufende Saison: aktuellen Spieltag der Liga anzeigen (wie bisher).
      if (season === seasonStartYear()) {
        var mdRes = await fetch(API + '/getcurrentgroup/' + LEAGUE);
        if (mdRes.ok) {
          var md = await mdRes.json();
          if (md && md.groupOrderID) setText('st-md', md.groupOrderID);
        }
      }
    } catch (e) {
      console.warn('OpenLigaDB-Tabelle nicht erreichbar:', e.message);
    }
  }

  async function fetchMatches(season) {
    var responses = await Promise.allSettled(competitions(season).map(function (c) {
      return fetch(API + '/getmatchdata/' + c.code + '/' + c.season)
        .then(function (r) { return r.ok ? r.json() : []; })
        .then(function (arr) {
          return Array.isArray(arr) ? arr.map(function (m) { return Object.assign({}, m, { _competition: c.label }); }) : [];
        })
        .catch(function () { return []; });
    }));
    var seen = {};
    return responses
      .filter(function (r) { return r.status === 'fulfilled'; })
      .flatMap(function (r) { return r.value; })
      .filter(function (m) { return isBayern(m.team1) || isBayern(m.team2); })
      // "ucl" und "ucl<Jahr>" liefern dieselben Spiele doppelt
      .filter(function (m) { if (m.matchID == null) return true; if (seen[m.matchID]) return false; seen[m.matchID] = true; return true; });
  }

  var countdownTimer = null;

  /**
   * Lädt die Spielpläne (Bundesliga, Champions League, DFB-Pokal) und zeigt
   * - das nächste offene Bayern-Spiel,
   * - bei laufendem Spiel den Live-Stand,
   * - kurz nach Abpfiff den Endstand.
   */
  async function fetchNextMatch() {
    setText('next-match-opponent', 'Wird geladen…');
    setText('next-match-date', '');

    try {
      var season = seasonStartYear();
      var bayernMatches = await fetchMatches(season);
      var hasLeague = bayernMatches.some(function (m) { return m._competition === 'Bundesliga'; });
      // Sommerpause: Bundesliga-Spielplan der neuen Saison fehlt noch, dann Vorsaison dazunehmen.
      if (!hasLeague) bayernMatches = bayernMatches.concat(await fetchMatches(season - 1));
      if (!bayernMatches.length) throw new Error('Keine Bayern-Spiele gefunden');
      bayernMatches.sort(function (a, b) { return new Date(a.matchDateTime) - new Date(b.matchDateTime); });

      var now = new Date();
      var TWO_HOURS = 2 * 3600 * 1000;
      var NINETY_MIN = 90 * 60 * 1000;

      // 1) Läuft gerade ein Spiel? (Anpfiff vor höchstens 2,5 h, nicht beendet)
      var liveMatch = bayernMatches.find(function (m) {
        var elapsed = now - new Date(m.matchDateTime);
        return !m.matchIsFinished && elapsed >= 0 && elapsed < TWO_HOURS + 30 * 60 * 1000;
      });
      // 2) Kürzlich beendet
      var justFinished = bayernMatches.find(function (m) {
        var elapsed = now - new Date(m.matchDateTime);
        return m.matchIsFinished && elapsed > 0 && elapsed < TWO_HOURS + NINETY_MIN;
      });
      // 3) Nächstes offenes Spiel
      var nextOpen = bayernMatches.find(function (m) {
        return !m.matchIsFinished && new Date(m.matchDateTime) > now;
      });
      var lastFinished = bayernMatches.slice().reverse().find(function (m) { return m.matchIsFinished; }) || bayernMatches[bayernMatches.length - 1];

      var displayMatch = liveMatch || nextOpen || lastFinished;
      var mode = liveMatch ? 'live' : (nextOpen ? 'upcoming' : 'finished');

      if (!liveMatch && justFinished && (!nextOpen || (new Date(nextOpen.matchDateTime) - now) > 12 * 3600 * 1000)) {
        displayMatch = justFinished;
        mode = 'just_finished';
      }

      // Sommerpause: Solange kein Bundesliga-Termin der neuen Saison feststeht, kein
      // Monats-Countdown auf ein einzelnes fernes Pokalspiel, sondern "Saison beendet".
      var hasUpcomingBundesliga = bayernMatches.some(function (m) {
        return m._competition === 'Bundesliga' && !m.matchIsFinished && new Date(m.matchDateTime) > now;
      });
      var DAYS_30 = 30 * 24 * 3600 * 1000;
      var nextIsFarAway = nextOpen && (new Date(nextOpen.matchDateTime) - now) > DAYS_30;
      if (mode === 'upcoming' && !hasUpcomingBundesliga && nextIsFarAway) {
        displayMatch = lastFinished;
        mode = 'finished';
      }

      renderNextMatch(displayMatch, mode);

      if (liveMatch) setTimeout(fetchNextMatch, 60 * 1000);
      if (mode === 'just_finished') setTimeout(fetchNextMatch, 30 * 60 * 1000);
    } catch (e) {
      // Keine erfundene Paarung anzeigen, wenn die Abfrage scheitert.
      console.warn('Spielplan nicht erreichbar:', e.message);
      setText('next-match-opponent', 'Derzeit nicht abrufbar');
      setText('next-match-date', NEUTRAL);
    }
  }

  function setMatchLabel(text) {
    var label = document.querySelector('.nm');
    var node = label && label.firstChild;
    if (node && node.nodeType === 3) node.nodeValue = text;
  }
  function finalScore(match) {
    var results = match.matchResults || [];
    var r = results.find(function (x) { return x.resultName === 'Endergebnis'; }) || results[0];
    return r ? r.pointsTeam1 + ':' + r.pointsTeam2 : NEUTRAL;
  }

  function renderNextMatch(match, mode) {
    var isHome = isBayern(match.team1);
    var opp = (isHome ? match.team2 : match.team1) || {};
    var opName = opp.shortName || opp.teamName || 'TBD';
    var prefix = isHome ? 'vs' : 'bei';
    var cdWrap = document.getElementById('countdown-wrap');

    if (mode === 'live') {
      var goals = match.goals || [];
      var last = goals.length ? goals[goals.length - 1] : null;
      var minute = Math.min(120, Math.floor((Date.now() - new Date(match.matchDateTime)) / 60000));
      setText('next-match-opponent', (last ? last.scoreTeam1 : 0) + ':' + (last ? last.scoreTeam2 : 0) + ' ' + prefix + ' ' + opName);
      setText('next-match-date', 'LIVE · ' + (minute > 90 ? '90+' : minute + "'"));
      setMatchLabel('Live ');
    } else if (mode === 'just_finished') {
      setText('next-match-opponent', finalScore(match) + ' ' + prefix + ' ' + opName);
      setText('next-match-date', 'Beendet · Endstand');
      setMatchLabel('Letztes Spiel ');
    } else if (mode === 'finished') {
      // Kein kommendes Spiel im Spielplan: letztes Ergebnis als Rückblick, ohne Countdown.
      setText('next-match-opponent', finalScore(match) + ' ' + prefix + ' ' + opName);
      setText('next-match-date', 'Saison beendet');
      if (cdWrap) cdWrap.style.display = 'none';
      setMatchLabel('Saisonfinale ');
    } else {
      setText('next-match-opponent', prefix + ' ' + opName);
      var matchDate = new Date(match.matchDateTime);
      var opt = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
      var compLabel = match._competition && match._competition !== 'Bundesliga' ? ' · ' + match._competition : '';
      setText('next-match-date', matchDate.toLocaleDateString('de-DE', opt) + ' Uhr' + compLabel);
      setMatchLabel('Nächstes Spiel ');
      startCountdown(matchDate);
    }
  }

  function startCountdown(matchDate) {
    var wrap = document.getElementById('countdown-wrap');
    if (!wrap) return;
    if (countdownTimer) clearInterval(countdownTimer);
    function update() {
      var diff = matchDate - new Date();
      if (diff <= 0) { wrap.style.display = 'none'; return; }
      wrap.style.display = 'block';
      setText('cd-d', Math.floor(diff / 86400000));
      setText('cd-h', String(Math.floor((diff % 86400000) / 3600000)).padStart(2, '0'));
      setText('cd-m', String(Math.floor((diff % 3600000) / 60000)).padStart(2, '0'));
      setText('cd-s', String(Math.floor((diff % 60000) / 1000)).padStart(2, '0'));
    }
    update();
    countdownTimer = setInterval(update, 1000);
  }

  /* ===== Filter-Pills ===== */
  function filterPosts(cat, btn) {
    document.querySelectorAll('.pill').forEach(function (p) { p.classList.remove('on'); });
    btn.classList.add('on');
    document.querySelectorAll('.pc').forEach(function (d) {
      var show = cat === 'all' || d.dataset.category === cat;
      d.style.display = show ? '' : 'none';
      if (show) {
        d.style.opacity = '0';
        d.style.transform = 'translateY(20px)';
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            d.style.transition = 'opacity .5s,transform .5s';
            d.style.opacity = '1';
            d.style.transform = 'translateY(0)';
          });
        });
      }
    });
  }
  document.querySelectorAll('.pill[data-cat]').forEach(function (btn) {
    btn.addEventListener('click', function () { filterPosts(btn.dataset.cat, btn); });
  });

  /* ===== Newsletter ===== */
  var form = document.getElementById('nlF');
  if (form) form.addEventListener('submit', function (e) {
    e.preventDefault();
    var i = document.getElementById('nlI'), o = document.getElementById('nlO'), c = document.getElementById('nlC'),
      hp = document.getElementById('nlHP'), btn = form.querySelector('.nlb');
    if (!c.checked) {
      c.parentElement.style.color = '#ff6b7a';
      setTimeout(function () { c.parentElement.style.color = ''; }, 2500);
      return;
    }
    if (!(i.value && i.value.indexOf('@') !== -1 && i.value.indexOf('.') !== -1)) {
      i.style.borderColor = '#DC052D';
      i.placeholder = 'Bitte gültige E-Mail eingeben';
      i.focus();
      setTimeout(function () { i.style.borderColor = ''; i.placeholder = 'deine@email.de'; }, 2500);
      return;
    }
    var SUCCESS = '✓ Fast geschafft! Wir haben dir eine Bestätigungsmail geschickt. Klicke den Link darin, um deine Anmeldung zu aktivieren.';
    if (btn) { btn.disabled = true; btn.dataset.t = btn.textContent; btn.textContent = '…'; }
    fetch('/.netlify/functions/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: i.value.trim(), company: hp ? hp.value : '', consent: c.checked })
    })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function () { o.textContent = SUCCESS; form.style.display = 'none'; o.style.display = 'block'; i.value = ''; c.checked = false; })
      .catch(function () {
        o.textContent = 'Das hat leider nicht geklappt. Bitte versuch es später erneut oder schreib uns an workuvision@gmx.de.';
        form.style.display = 'none'; o.style.display = 'block';
      })
      .finally(function () { if (btn) { btn.disabled = false; if (btn.dataset.t) btn.textContent = btn.dataset.t; } });
  });

  /* ===== Sanftes Scrollen zu Ankern ===== */
  document.querySelectorAll('a[href^="#"]').forEach(function (l) {
    l.addEventListener('click', function (e) {
      var h = l.getAttribute('href');
      if (h === '#') return;
      e.preventDefault();
      var t = document.querySelector(h);
      if (t) window.scrollTo({ top: t.getBoundingClientRect().top + window.pageYOffset - 80, behavior: 'smooth' });
    });
  });

  /* ===== Start ===== */
  loadContent();
  fetchLiveStats();
  fetchNextMatch();
})();
