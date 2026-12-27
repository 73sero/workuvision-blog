// Prüft Einwilligungs-Banner und CSP im Browser und schreibt Bildschirmfotos zur Abnahme.
// Startet tools/serve.py selbst; vorher bauen (mit Musterkennung: WORKUVISION_LOKAL=1 python3 tools/build.py).
// Playwright kommt aus dem Modul-Repo ~/Developer/_gemeinsam/einwilligung.
// Google wird nur mit der Musterkennung wirklich aufgerufen (Prüfung b). Steht in js/einwilligung.config.js
// eine echte Kennung, beantwortet der Test alle Google-Anfragen selbst.
//
// Aufruf:  node tools/browsertest.mjs        (Rückgabewert 0 = alles in Ordnung)
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { bannerkante, keinSprung } from './erster-bildschirm.mjs';

const require = createRequire(join(homedir(), 'Developer/_gemeinsam/einwilligung/package.json'));
const { chromium } = require('@playwright/test');

const TOOLS = dirname(fileURLToPath(import.meta.url));
const DIST = join(TOOLS, '..', 'dist');
const FOTOS = join(TOOLS, 'mockup', 'einwilligung');
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const MOBIL = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const KLEIN = { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true };
const groesse = ({ viewport }) => `${viewport.width}×${viewport.height}`;
const GOOGLE = /(^|\.)(google|googletagmanager|google-analytics|googleadservices|googlesyndication|doubleclick|gstatic)\.[a-z]+$/;
const LIGA = 'api.openligadb.de'; // Tabelle und Spielplan der Startseite, in der Datenschutzerklärung genannt

const ARTIKEL = `/artikel/${readdirSync(join(DIST, 'artikel')).filter((n) => n.endsWith('.html')).sort().at(-1)}`;
const SEITEN = ['/', '/archiv.html', ARTIKEL, '/artikel.html', '/impressum.html', '/datenschutz.html',
  '/newsletter-bestaetigt.html', '/gibt/es/nicht'];

const fenster = {};
runInNewContext(readFileSync(join(DIST, 'js', 'einwilligung.config.js'), 'utf8'), { window: fenster });
const { ga4 } = fenster.EINWILLIGUNG;
const MUSTER = ga4 === 'G-MUSTER0000';

// (m) Diese Elemente darf die Bannerkante auf dem ersten Bildschirm keiner Seite durchschneiden.
const SCHNITT = 'h1, h2, h3, h1 + p, input:not([type="hidden"]), textarea, select, button, .btn, .htag, .hsub, .sc2';
const ALLE_SEITEN = ['/', '/archiv.html', ARTIKEL, '/newsletter-bestaetigt.html', '/404.html', '/impressum.html', '/datenschutz.html'];
const ERSTER_BILDSCHIRM = { seiten: ALLE_SEITEN, wahl: SCHNITT, fotos: ['/', '/archiv.html'] };
const SPRUNG = ['/', '/archiv.html']; // (n)

let fehler = 0;
function pruefe(ok, text, detail = '') {
  if (!ok) fehler++;
  console.log(`${ok ? 'OK    ' : 'FEHLER'} ${text}${detail ? ` — ${detail}` : ''}`);
}

function starteServer() {
  const prozess = spawn('python3', [join(TOOLS, 'serve.py')], { stdio: ['ignore', 'pipe', 'ignore'] });
  return new Promise((ja, nein) => {
    prozess.on('error', nein);
    prozess.on('exit', (code) => nein(new Error(`serve.py beendet (${code}); dist/ gebaut?`)));
    prozess.stdout.on('data', (daten) => {
      const treffer = String(daten).match(/http:\/\/127\.0\.0\.1:\d+/);
      if (treffer) ja({ prozess, basis: treffer[0] });
    });
  });
}

// Neuer Kontext ohne gespeicherte Wahl; protokolliert fremde Anfragen und CSP-Meldungen.
// `wahl`: gespeicherte Entscheidung zur Statistik. OpenLigaDB wird leer beantwortet (feste Seitenhöhe),
// außer für die Fotos (`liga`). Google wird abgefangen, wenn die Kennung echt ist oder `ohneGoogle` steht.
async function oeffne(browser, { wahl, liga = false, ohneGoogle = !MUSTER, ...optionen }) {
  const kontext = await browser.newContext({ locale: 'de-DE', ...optionen });
  const protokoll = { fremd: [], csp: [], js: [] };
  if (ohneGoogle) {
    // Das Ersatzskript meldet wie Analytics die Adresse der Seite.
    await kontext.route((url) => GOOGLE.test(url.hostname), (route) => (
      route.request().resourceType() === 'script'
        ? route.fulfill({ status: 200, contentType: 'application/javascript',
          body: "new Image().src='https://region1.google-analytics.com/g/collect?dl='+encodeURIComponent(location.href)" })
        : route.fulfill({ status: 204 })));
  }
  if (!liga) {
    await kontext.route((url) => url.hostname === LIGA, (route) => (
      route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '[]' })));
  }
  if (wahl !== undefined) {
    await kontext.addInitScript((statistik) => localStorage.setItem('einwilligung',
      JSON.stringify({ v: 1, t: Date.now(), statistik, marketing: false })), wahl);
  }
  kontext.on('request', (anfrage) => {
    const url = new URL(anfrage.url());
    if (url.protocol.startsWith('http') && url.hostname !== '127.0.0.1') protokoll.fremd.push({ url, anfrage });
  });
  await kontext.exposeBinding('meldeCsp', (_, text) => protokoll.csp.push(text));
  await kontext.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      window.meldeCsp(`${e.violatedDirective}: ${e.blockedURI}`);
    });
  });
  const seite = await kontext.newPage();
  seite.on('console', (m) => {
    if (m.text().includes('Content Security Policy')) protokoll.csp.push(m.text());
  });
  seite.on('pageerror', (e) => protokoll.js.push(e.message));
  return { kontext, seite, protokoll };
}

async function lade(seite, adresse) {
  const antwort = await seite.goto(adresse, { waitUntil: 'networkidle' });
  // Der Vorhang der Startseite liegt etwa zwei Sekunden über allem.
  await seite.locator('.pre').waitFor({ state: 'hidden' });
  await seite.waitForTimeout(800); // Einblendungen abwarten
  return antwort;
}

const knopf = (seite, name) => seite.locator('.ew').getByRole('button', { name, exact: true });
const hosts = (protokoll) => [...new Set(protokoll.fremd.map((f) => f.url.hostname))];
const unerlaubt = (protokoll) => hosts(protokoll).filter((h) => h !== LIGA);

// (a) Vor der Wahl, auf jeder Seitenart: Banner sichtbar und wirklich obenauf, nichts Fremdes geladen
async function vorDerWahl(browser, basis) {
  for (const pfad of SEITEN) {
    const { kontext, seite, protokoll } = await oeffne(browser, DESKTOP);
    const antwort = await lade(seite, basis + pfad);
    const status = pfad === '/gibt/es/nicht' ? 404 : 200;
    pruefe(antwort.status() === status, `(a) ${pfad}: Status ${status}`, `war ${antwort.status()}`);
    pruefe(await seite.locator('.ew').isVisible(), `(a) ${pfad}: Banner sichtbar`);
    const oben = await seite.evaluate(() => {
      const banner = document.querySelector('.ew');
      const ebene = (el, teil) => Number(getComputedStyle(el, teil).zIndex) || 0;
      return {
        treffbar: [...banner.querySelectorAll('button, a')].every((el) => {
          const r = el.getClientRects()[0];
          return banner.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }),
        // Ebenen ohne Mausereignisse findet elementFromPoint nicht (Bildrauschen der Startseite).
        schicht: Math.max(ebene(document.body, '::before'), ebene(document.body, '::after')) < ebene(banner),
      };
    });
    pruefe(oben.treffbar && oben.schicht, `(a) ${pfad}: Banner liegt über allem und ist bedienbar`);
    pruefe(unerlaubt(protokoll).length === 0, `(a) ${pfad}: keine Anfrage an fremde Hosts außer OpenLigaDB`, hosts(protokoll).join(', '));
    pruefe(protokoll.csp.length === 0, `(a) ${pfad}: keine CSP-Meldung`, protokoll.csp.join(' | '));
    pruefe(protokoll.js.length === 0, `(a) ${pfad}: kein Skriptfehler`, protokoll.js.join(' | '));
    await kontext.close();
  }
}

// Der Banner duzt wie die ganze Seite; die Texte kommen aus js/einwilligung.config.js.
async function duForm(browser, basis) {
  const { kontext, seite } = await oeffne(browser, DESKTOP);
  await lade(seite, basis + '/');
  const texte = () => seite.locator('.ew .ew-text').allTextContents();
  const erste = await texte();
  pruefe(erste.length === 1 && erste[0] === 'Wir setzen Google Analytics nur mit deiner Zustimmung ein. ' +
    'Du kannst deine Wahl jederzeit unter „Cookie-Einstellungen“ ändern.', '(a) erste Ebene in Du-Form', erste.join(' | '));
  await knopf(seite, 'Auswählen').click();
  const zweite = await texte();
  pruefe(zweite[0] === 'Speichert deine Wahl auf diesem Gerät.', '(a) zweite Ebene in Du-Form', zweite.join(' | '));
  const alles = await seite.locator('.ew').innerText();
  pruefe(!/\b(Sie|Ihre|Ihrer|Ihnen)\b/.test(erste.join(' ') + alles), '(a) keine Sie-Anrede im Banner');
  await kontext.close();
}

// Gegenprobe: Ein absichtlich verbotener Abruf muss als CSP-Meldung auffallen (geht nicht hinaus).
async function gegenprobe(browser, basis) {
  for (const pfad of ['/impressum.html', '/gibt/es/nicht']) {
    const { kontext, seite, protokoll } = await oeffne(browser, DESKTOP);
    await lade(seite, basis + pfad);
    await seite.evaluate(() => { new Image().src = 'https://gegenprobe.invalid/x.png'; });
    await seite.waitForTimeout(500);
    pruefe(protokoll.csp.length > 0, `Gegenprobe ${pfad}: CSP-Verstöße werden erkannt`);
    await kontext.close();
  }
}

// (b) Alle akzeptieren: einmal unter der CSP aus dem Header, einmal unter der Meta-CSP der 404-Seite
async function alleAkzeptieren(browser, basis, pfad) {
  const { kontext, seite, protokoll } = await oeffne(browser, DESKTOP);
  await lade(seite, basis + pfad);
  const gtag = seite.waitForResponse((a) => a.url().startsWith('https://www.googletagmanager.com/gtag/js'),
    { timeout: 40000 }).catch(() => null);
  // Analytics sammelt Ereignisse einige Sekunden, bevor es sendet.
  const sammelpunkt = MUSTER ? seite.waitForResponse((a) => {
    const url = new URL(a.url());
    return url.hostname.endsWith('.google-analytics.com') && url.pathname.endsWith('/collect') &&
      url.searchParams.get('tid') === ga4;
  }, { timeout: 45000 }).catch(() => null) : null;
  await knopf(seite, 'Alle akzeptieren').click();
  const antwort = await gtag;
  pruefe(antwort?.url() === `https://www.googletagmanager.com/gtag/js?id=${ga4}`,
    `(b) ${pfad}: gtag.js mit Kennung ${ga4} angefragt`, antwort ? antwort.url() : 'keine Antwort');
  pruefe(antwort?.status() === 200, `(b) ${pfad}: gtag.js Status 200`, `war ${antwort?.status()}`);
  if (sammelpunkt) {
    const treffer = await sammelpunkt;
    pruefe(treffer?.ok() === true, `(b) ${pfad}: Aufruf an den Analytics-Sammelpunkt angenommen`,
      treffer ? `${new URL(treffer.url()).hostname}: ${treffer.status()}` : 'kein Aufruf in 45 s');
  } else {
    await seite.waitForTimeout(2000);
  }
  console.log(`       Hosts: ${hosts(protokoll).join(', ') || 'keine'}`);
  pruefe(protokoll.csp.length === 0, `(b) ${pfad}: keine CSP-Meldung`, protokoll.csp.join(' | '));
  await kontext.close();
}

// (c) Nur notwendige
async function nurNotwendige(browser, basis) {
  const { kontext, seite, protokoll } = await oeffne(browser, DESKTOP);
  await lade(seite, basis + '/');
  await knopf(seite, 'Nur notwendige').click();
  for (const pfad of ['/archiv.html', ARTIKEL]) {
    await lade(seite, basis + pfad);
    pruefe(await seite.locator('.ew').count() === 0, `(c) ${pfad}: Banner bleibt nach der Wahl weg`);
  }
  await seite.waitForTimeout(2000);
  pruefe(unerlaubt(protokoll).length === 0, '(c) keine Anfrage an Google', hosts(protokoll).join(', '));
  pruefe(protokoll.csp.length === 0, '(c) keine CSP-Meldung', protokoll.csp.join(' | '));
  await kontext.close();
}

// (d) Schmale Bildschirme: erste Ebene messen, Fußzeile und Menü bei offenem Banner, Platz zurückgeben
// Den Platz am Seitenende schafft das Modul mit einem leeren Element, gemessen wird die Seitenhöhe.
const seitenHoehe = (seite) => seite.evaluate(() => document.documentElement.scrollHeight);
const amEnde = async (seite) => {
  for (let i = 0; i < 2; i++) { // Nachladende Inhalte verlängern die Seite noch
    await seite.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    await seite.waitForTimeout(800);
  }
};

// Seitenhöhe ohne Banner: mit gespeicherter Ablehnung erscheint er nicht.
async function hoeheOhneBanner(browser, basis, pfad, optionen) {
  const { kontext, seite } = await oeffne(browser, { ...optionen, wahl: false });
  await lade(seite, basis + pfad);
  pruefe(await seite.locator('.ew').count() === 0, `(d) ${groesse(optionen)} ${pfad}: Vergleichsseite ohne Banner`);
  await amEnde(seite);
  const wert = await seitenHoehe(seite);
  await kontext.close();
  return wert;
}

async function schmal(browser, basis, pfad, optionen) {
  const g = `${groesse(optionen)} ${pfad}`;
  const vorher = await hoeheOhneBanner(browser, basis, pfad, optionen);
  const { kontext, seite, protokoll } = await oeffne(browser, optionen);
  await lade(seite, basis + pfad);

  const erste = await seite.evaluate(() => {
    const banner = document.querySelector('.ew').getBoundingClientRect();
    const h1 = document.querySelector('h1').getBoundingClientRect();
    return { hoehe: banner.height, oben: banner.top, h1Oben: h1.top, h1Unten: h1.bottom, fenster: innerHeight };
  });
  console.log(`       ${g}: erste Ebene ${Math.round(erste.hoehe)} px = ` +
    `${(erste.hoehe / erste.fenster * 100).toFixed(1)} % der Fensterhöhe; ` +
    `H1 y=${Math.round(erste.h1Oben)}–${Math.round(erste.h1Unten)}, Banner ab y=${Math.round(erste.oben)}`);

  if (pfad === '/') {
    const menue = seite.locator('#ham');
    const geklickt = await menue.click({ timeout: 3000 }).then(() => true, () => false);
    pruefe(geklickt && await seite.locator('.mm').isVisible(), `(d) ${g}: Menüknopf bedienbar (Banner offen)`);
    await seite.waitForTimeout(600); // Einblendung
    const verdeckt = await seite.locator('.mm a:visible').evaluateAll((links) => links.filter((el) => {
      const r = el.getBoundingClientRect();
      return el !== document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    }).map((el) => el.textContent));
    pruefe(verdeckt.length === 0, `(d) ${g}: alle Menüpunkte treffbar (Banner offen)`, verdeckt.join(', '));
    await seite.screenshot({ path: join(FOTOS, `menue-${groesse(optionen).replace('×', 'x')}.png`) });
    if (geklickt) await menue.click();
  }

  await amEnde(seite);
  const datei = pfad === '/' ? 'index' : pfad.startsWith('/artikel/') ? 'artikel' : pfad.slice(1, -5);
  await seite.screenshot({ path: join(FOTOS, `seitenende-${datei}-${groesse(optionen).replace('×', 'x')}.png`) });
  const farben = await seite.evaluate(() => {
    const farbe = (el) => getComputedStyle(el).backgroundColor;
    let grund = document.querySelector('footer'); // ohne eigene Farbe scheint der Grund darunter durch
    while (farbe(grund) === 'rgba(0, 0, 0, 0)' && grund.parentElement) grund = grund.parentElement;
    return [farbe(document.querySelector('.ew-platz')), farbe(grund)];
  });
  pruefe(farben[0] === farben[1], `(d) ${g}: Platz am Seitenende in der Farbe der Fußzeile`, farben.join(' / '));
  for (const name of ['Impressum', 'Datenschutz', 'Cookie-Einstellungen']) {
    const link = seite.locator('footer').getByRole('link', { name, exact: true });
    // Die Fußzeile der Startseite ist höher als ein kleines Handy: zurückscrollen, bis der Link frei liegt.
    await link.evaluate((el) => {
      const { top } = el.getBoundingClientRect();
      if (top < 120) window.scrollBy({ top: top - 160, behavior: 'instant' });
    });
    const lage = await link.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const treffer = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const banner = document.querySelector('.ew').getBoundingClientRect();
      return {
        ueber: r.top >= 0 && r.bottom <= banner.top, treffbar: el === treffer,
        unten: Math.round(r.bottom), banner: Math.round(banner.top),
      };
    });
    pruefe(lage.ueber && lage.treffbar, `(d) ${g}: ${name} am Seitenende frei über dem Banner`,
      `Link bis y=${lage.unten}, Banner ab y=${lage.banner}, treffbar: ${lage.treffbar ? 'ja' : 'nein'}`);
  }

  const mit = await seitenHoehe(seite);
  pruefe(mit > vorher, `(d) ${g}: Platz am Seitenende reserviert`, `${vorher} -> ${mit} px`);
  await knopf(seite, 'Nur notwendige').click();
  const nachher = await seitenHoehe(seite);
  pruefe(nachher === vorher, `(d) ${g}: Seitenhöhe nach der Wahl wie ohne Banner`, `${nachher} / ${vorher} px`);
  pruefe(protokoll.csp.length === 0, `(d) ${g}: keine CSP-Meldung`, protokoll.csp.join(' | '));
  await kontext.close();
}

// (e) „Cookie-Einstellungen" in der Fußzeile öffnet auf jeder Seitenart die zweite Ebene.
// Ohne JavaScript: kein Banner, der Link führt auf den Abschnitt der Datenschutzerklärung.
async function fusslink(browser, basis) {
  for (const pfad of SEITEN) {
    const { kontext, seite } = await oeffne(browser, { ...DESKTOP, wahl: false });
    await lade(seite, basis + pfad);
    await seite.locator('footer').getByRole('link', { name: 'Cookie-Einstellungen' }).click();
    pruefe(await knopf(seite, 'Schließen').isVisible() && await seite.locator('.ew-schalter').count() === 1,
      `(e) ${pfad}: Link öffnet die Einstellungen, nur Kategorie Statistik`);
    await kontext.close();
  }
  for (const pfad of ['/', ARTIKEL, '/newsletter-bestaetigt.html']) {
    const { kontext, seite, protokoll } = await oeffne(browser, { ...DESKTOP, javaScriptEnabled: false });
    await lade(seite, basis + pfad);
    const banner = await seite.locator('.ew').count();
    await seite.locator('footer').getByRole('link', { name: 'Cookie-Einstellungen' }).click();
    await seite.waitForURL('**/datenschutz.html#einwilligung', { timeout: 5000 }).catch(() => {});
    pruefe(banner === 0 && seite.url() === `${basis}/datenschutz.html#einwilligung` && protokoll.fremd.length === 0,
      `(e) ${pfad} ohne JavaScript: kein Banner, Link führt zur Datenschutzerklärung`, seite.url());
    await kontext.close();
  }
}

// (f) Das Sprungziel des Fußzeilen-Links liegt frei unter der klebenden Kopfzeile, auch ohne JavaScript.
async function sprungziel(browser, basis, optionen) {
  for (const javaScriptEnabled of [true, false]) {
    const { kontext, seite } = await oeffne(browser, { ...optionen, javaScriptEnabled, reducedMotion: 'reduce' });
    await lade(seite, basis + '/datenschutz.html#einwilligung');
    const titel = await seite.locator('#einwilligung').boundingBox();
    const kopf = await seite.locator('.topbar').boundingBox();
    const unten = kopf.y + kopf.height;
    pruefe(kopf.y === 0 && titel.y >= unten && titel.y + titel.height <= optionen.viewport.height,
      `(f) ${groesse(optionen)}${javaScriptEnabled ? '' : ' ohne JavaScript'}: Überschrift frei unter der Kopfzeile`,
      `Kopfzeile bis y=${Math.round(unten)}, Überschrift y=${Math.round(titel.y)}–${Math.round(titel.y + titel.height)}`);
    await kontext.close();
  }
}

// (g) Kein waagerechter Überlauf, weder der Seite noch des Banners in beiden Ebenen. Verglichen wird mit der
// eingestellten Breite: Die mobile Ansicht vergrößert innerWidth mit, wenn etwas übersteht.
async function ohneUeberlauf(browser, basis, optionen) {
  for (const pfad of SEITEN) {
    const { kontext, seite } = await oeffne(browser, optionen);
    await lade(seite, basis + pfad);
    const miss = () => seite.evaluate(() => {
      const b = document.querySelector('.ew');
      const r = b.getBoundingClientRect();
      return { seite: document.documentElement.scrollWidth, links: r.left, rechts: r.right, oben: r.top, unten: r.bottom,
        innen: b.scrollWidth - b.clientWidth };
    });
    if (await seite.locator('.topbar nav').count()) { // Archiv und Artikel
      const kopf = await seite.evaluate(() => {
        const teile = [...document.querySelectorAll('.topbar > a > *, .topbar nav a')].map((el) => el.getBoundingClientRect());
        const nav = document.querySelector('.topbar nav').getBoundingClientRect();
        const logo = document.querySelector('.topbar > a').lastElementChild.getBoundingClientRect();
        return { rechts: Math.max(...teile.map((r) => r.right)), abstand: nav.left - logo.right };
      });
      pruefe(kopf.rechts <= optionen.viewport.width && kopf.abstand >= 8,
        `(g) ${groesse(optionen)} ${pfad}: Kopfzeile passt nebeneinander`,
        `Abstand Logo zu Navigation ${Math.round(kopf.abstand)} px, rechts bis ${Math.round(kopf.rechts)} px`);
    }
    const eins = await miss();
    await knopf(seite, 'Auswählen').click();
    await seite.waitForTimeout(300);
    const zwei = await miss();
    const { width, height } = optionen.viewport;
    pruefe([eins, zwei].every((m) => m.seite <= width && m.links >= 0 && m.rechts <= width && m.oben >= 0 &&
      m.unten <= height && m.innen <= 0), `(g) ${groesse(optionen)} ${pfad}: Seite und Banner ohne Überlauf`,
    `scrollWidth ${eins.seite}/${zwei.seite} px`);
    await kontext.close();
  }
}

// (h) Kontrast der Knopfbeschriftung, in Ruhe und mit dem Zeiger darauf
async function kontrast(browser, basis) {
  const { kontext, seite } = await oeffne(browser, DESKTOP);
  await lade(seite, basis + '/');
  const messe = () => knopf(seite, 'Alle akzeptieren').evaluate((el) => {
    // Über eine Zeichenfläche: color-mix liefert keine rgb()-Schreibweise.
    const flaeche = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const helligkeit = (farbe) => {
      flaeche.fillStyle = farbe;
      flaeche.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...flaeche.getImageData(0, 0, 1, 1).data].map((w) => w / 255)
        .map((w) => (w <= 0.04045 ? w / 12.92 : ((w + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const { color, backgroundColor } = getComputedStyle(el);
    const [hell, dunkel] = [helligkeit(color), helligkeit(backgroundColor)].sort((a, b) => b - a);
    return (hell + 0.05) / (dunkel + 0.05);
  });
  const ruhe = await messe();
  await knopf(seite, 'Alle akzeptieren').hover();
  await seite.waitForTimeout(400);
  const zeiger = await messe();
  pruefe(ruhe >= 4.5 && zeiger >= 4.5, '(h) Kontrast der Knopfbeschriftung mindestens 4,5:1',
    `${ruhe.toFixed(2)}:1, mit Zeiger ${zeiger.toFixed(2)}:1`);
  await kontext.close();
}

// (i) Newsletter bestätigt: zählt mit Zustimmung als normaler Seitenaufruf, ohne eigenes Ereignis.
async function newsletter(browser, basis) {
  const { kontext, seite, protokoll } = await oeffne(browser, { ...DESKTOP, wahl: true, ohneGoogle: true });
  await lade(seite, basis + '/newsletter-bestaetigt.html');
  const befehle = await seite.evaluate(() => (window.dataLayer || []).map((b) => `${b[0]} ${typeof b[1] === 'string' ? b[1] : ''}`.trim()));
  pruefe(befehle.includes(`config ${ga4}`) && !befehle.some((b) => b.startsWith('event')),
    '(i) newsletter-bestaetigt.html: Seitenaufruf, kein Ereignis', befehle.join(', '));
  pruefe(protokoll.csp.length === 0, '(i) keine CSP-Meldung', protokoll.csp.join(' | '));
  await kontext.close();
}

// (j) Links aus Identity-Mails tragen einen Token in der Adresse. Google darf ihn auch dann nicht sehen,
// wenn zugestimmt ist und der Wechsel nach /admin/ dauert. Chromium lädt in dieser Zeit ohnehin nichts mehr;
// für andere Browser zählt, dass das Skript den Token vor dem Wechsel aus der Adresse nimmt.
async function einladung(browser, basis) {
  const schritte = [];
  runInNewContext(readFileSync(join(DIST, 'js', 'einladung.js'), 'utf8'), {
    location: { hash: '#invite_token=geheim', pathname: '/', search: '', replace: (ziel) => schritte.push(`Wechsel ${ziel}`) },
    history: { replaceState: (zustand, titel, ziel) => schritte.push(`Adresse ${ziel}`) },
  });
  pruefe(schritte.join(', ') === 'Adresse /, Wechsel /admin/#invite_token=geheim',
    '(j) Token verlässt die Adresse vor dem Wechsel', schritte.join(', '));
  const { kontext, seite, protokoll } = await oeffne(browser, { ...DESKTOP, wahl: true, ohneGoogle: true });
  await kontext.route(/identity\.netlify\.com|unpkg\.com/, (route) => route.abort());
  await kontext.route('**/admin/', async (route) => {
    await new Promise((weiter) => { setTimeout(weiter, 2000); });
    await route.continue();
  });
  await seite.goto(`${basis}/#invite_token=geheim`, { waitUntil: 'commit' });
  await seite.waitForURL('**/admin/#invite_token=geheim', { timeout: 10000 }).catch(() => {});
  pruefe(seite.url() === `${basis}/admin/#invite_token=geheim`, '(j) Einladungslink führt nach /admin/', seite.url());
  const google = protokoll.fremd.filter((f) => GOOGLE.test(f.url.hostname)).map((f) => decodeURIComponent(f.url.href));
  pruefe(!google.some((u) => u.includes('geheim')), '(j) Token geht nicht an Google', google.join(' | '));
  await kontext.close();
}

async function fotos(browser, basis) {
  mkdirSync(FOTOS, { recursive: true });
  for (const optionen of [DESKTOP, MOBIL, KLEIN]) {
    const name = groesse(optionen).replace('×', 'x');
    const { kontext, seite } = await oeffne(browser, { ...optionen, liga: true });
    await lade(seite, basis + '/');
    const foto = async (ebene) => {
      await seite.mouse.move(0, 0); // kein Hover-Zustand im Foto
      await seite.waitForTimeout(500);
      const { height } = await seite.locator('.ew').boundingBox();
      console.log(`       ${groesse(optionen)}: ${ebene} ${Math.round(height)} px hoch = ` +
        `${(height / optionen.viewport.height * 100).toFixed(1)} %`);
      await seite.screenshot({ path: join(FOTOS, `${ebene}-index-${name}.png`) });
    };
    await foto('ebene1');
    await knopf(seite, 'Auswählen').click();
    await foto('ebene2');
    await knopf(seite, 'Auswahl speichern').click(); // alles aus: Ablehnung
    await seite.evaluate(() => window.Einwilligung.oeffne());
    pruefe(await knopf(seite, 'Schließen').isVisible(), `${groesse(optionen)}: „Schließen“ bei vorhandener Wahl`);
    await foto('ebene2-mit-wahl');
    await kontext.close();
  }
  for (const [pfad, datei] of [[ARTIKEL, 'artikel'], ['/newsletter-bestaetigt.html', 'newsletter'], ['/datenschutz.html', 'datenschutz']]) {
    for (const optionen of [DESKTOP, MOBIL, KLEIN]) {
      const { kontext, seite } = await oeffne(browser, optionen);
      await lade(seite, basis + pfad);
      await seite.screenshot({ path: join(FOTOS, `ebene1-${datei}-${groesse(optionen).replace('×', 'x')}.png`) });
      await kontext.close();
    }
  }
}

// Steht hinter der Adresse wirklich dieser Stand? Auf dem Rechner können weitere Server laufen.
async function pruefeServer(basis) {
  const antwort = await fetch(basis + '/').catch(() => null);
  const text = antwort ? await antwort.text() : '';
  if (text !== readFileSync(join(DIST, 'index.html'), 'utf8') || !/<title>[^<]*Workuvision<\/title>/.test(text)) {
    throw new Error(`Abbruch: Unter ${basis} antwortet nicht die Startseite aus dist/ (fremder Server auf dem Port?)`);
  }
}

const { prozess, basis } = await starteServer();
let browser;
try {
  await pruefeServer(basis);
  console.log(`Server: ${basis}, Startseite aus dist/ erkannt.`);
  console.log(MUSTER ? `Kennung ${ga4}: Muster, Google wird wirklich aufgerufen.`
    : `Kennung ${ga4}: echt, Google-Anfragen werden abgefangen.`);
  // Zweite Sicherung neben page.route: Mit echter Kennung löst der Browser keinen fremden Namen auf.
  browser = await chromium.launch({
    args: MUSTER ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  await bannerkante({ browser, basis, pruefe, ordner: FOTOS, ...ERSTER_BILDSCHIRM });
  await keinSprung({ browser, basis, pruefe, seiten: SPRUNG });
  if (process.env.NUR === 'bildschirm') { // nur (m) und (n)
    await browser.close();
    prozess.kill();
    console.log(fehler ? `\n${fehler} FEHLER` : '\nAlles in Ordnung.');
    process.exit(fehler ? 1 : 0);
  }
  await fotos(browser, basis);
  await vorDerWahl(browser, basis);
  await duForm(browser, basis);
  await gegenprobe(browser, basis);
  await alleAkzeptieren(browser, basis, '/');
  await alleAkzeptieren(browser, basis, '/gibt/es/nicht');
  await nurNotwendige(browser, basis);
  for (const pfad of ['/', ARTIKEL, '/datenschutz.html', '/newsletter-bestaetigt.html']) {
    await schmal(browser, basis, pfad, MOBIL);
    await schmal(browser, basis, pfad, KLEIN);
  }
  await fusslink(browser, basis);
  await sprungziel(browser, basis, KLEIN);
  await sprungziel(browser, basis, MOBIL);
  await sprungziel(browser, basis, DESKTOP);
  for (const optionen of [KLEIN, MOBIL, DESKTOP]) await ohneUeberlauf(browser, basis, optionen);
  await kontrast(browser, basis);
  await newsletter(browser, basis);
  await einladung(browser, basis);
} finally {
  await browser?.close();
  prozess.kill();
}
console.log(fehler ? `\n${fehler} FEHLER` : '\nAlles in Ordnung.');
process.exit(fehler ? 1 : 0);
