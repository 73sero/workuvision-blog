// Allgemeine Prüfungen für den Browsertest, in allen Websites gleich:
//   (m) Bannerkante schneidet nichts: jede Seite in sieben Größen, erste Ebene des Banners offen
//   (n) Die Wahl im Banner lässt den Inhalt nicht springen, auch wenn vorher gescrollt wurde
// Google wird hier immer abgefangen. Selektoren, Seitenliste und Ausnahmen stehen im Browsertest der Website.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const GROESSEN = [[320, 568], [360, 800], [375, 667], [390, 844], [430, 932], [768, 1024], [1440, 900]];
const GOOGLE = /(^|\.)(google|googletagmanager|google-analytics|googleadservices|googlesyndication|doubleclick|gstatic)\.[a-z]+$/;

async function kontextFuer(browser, [width, height]) {
  const kontext = await browser.newContext({ locale: 'de-DE', viewport: { width, height },
    ...(width < 1000 && { isMobile: true, hasTouch: true }) });
  await kontext.route((url) => GOOGLE.test(url.hostname), (route) => route.abort());
  return kontext;
}

async function lade(seite, adresse) {
  await seite.goto(adresse, { waitUntil: 'load' });
  await seite.locator('body > .ew').waitFor({ state: 'visible' });
  await seite.locator('.pre').waitFor({ state: 'hidden' }); // Vorhang, nur auf einer der Websites
  await seite.evaluate(() => document.fonts.ready);
  await seite.waitForTimeout(1300); // Einblendungen abwarten
}

// Lage aller sichtbaren Elemente der Auswahl. Bei Text zählen die sichtbaren Zeilen, nicht die Breite ihres Kastens.
const messe = (seite, wahl) => seite.evaluate(([auswahl, breite, hoehe]) => {
  const banner = document.querySelector('body > .ew').getBoundingClientRect();
  const lage = (el) => {
    if (!el.matches('h1, h2, h3, p, h1 *')) return el.getBoundingClientRect();
    const zeilen = [];
    const gang = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let text = gang.nextNode(); text; text = gang.nextNode()) {
      const eltern = text.parentElement; // 1 px große Kästen sind Vorlesetext
      if (!text.data.trim() || eltern.getBoundingClientRect().width <= 2
        || !eltern.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const bereich = document.createRange();
      bereich.selectNodeContents(text);
      zeilen.push(bereich.getBoundingClientRect());
    }
    if (!zeilen.length) return new DOMRect();
    const [oben, links] = ['top', 'left'].map((k) => Math.min(...zeilen.map((z) => z[k])));
    const [unten, rechts] = ['bottom', 'right'].map((k) => Math.max(...zeilen.map((z) => z[k])));
    return new DOMRect(links, oben, rechts - links, unten - oben);
  };
  const sichtbar = [...document.querySelectorAll(auswahl)].filter((el) => !el.closest('.ew')
    && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((el) => ({ el, r: lage(el) }))
    .filter(({ r }) => r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth);
  return {
    kante: Math.round(banner.top),
    zahl: sichtbar.length,
    // Ein zu breites Element zieht auf dem Handy die ganze Seite und mit ihr den Banner über den Bildschirm hinaus.
    ganz: banner.left >= 0 && banner.right <= breite && banner.bottom <= hoehe,
    h1: sichtbar.some(({ el, r }) => el.closest('h1') && r.top >= 0 && (r.bottom <= banner.top + 1 || r.right <= banner.left)),
    // Reicht unter die Bannerkante und liegt nicht ganz dahinter: oben durchgeschnitten, seitlich oder unten hervorschauend.
    geschnitten: sichtbar.filter(({ r }) => r.bottom > banner.top + 1
      && r.right > banner.left + 1 && r.left < banner.right - 1
      && (r.top < banner.top - 1 || r.bottom > banner.bottom + 1 || r.left < banner.left - 1 || r.right > banner.right + 1)).map(({ el, r }) => ({
      name: `${el.tagName.toLowerCase()}${el.classList.length ? '.' + el.classList[0] : ''} „${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 24)}“`,
      ort: `${Math.round(r.top)}–${Math.round(r.bottom)}` })),
  };
}, [wahl, seite.viewportSize().width, seite.viewportSize().height]);

export async function bannerkante({ browser, basis, seiten, wahl, ausnahmen = {}, fotos = [], ordner, pruefe }) {
  mkdirSync(ordner, { recursive: true });
  let gemessen = 0;
  const rot = [];
  for (const mass of GROESSEN) {
    const kontext = await kontextFuer(browser, mass);
    const offen = [...seiten];
    await Promise.all([1, 2, 3, 4].map(async () => {
      const seite = await kontext.newPage();
      for (let pfad = offen.shift(); pfad; pfad = offen.shift()) {
        const ort = `${pfad} ${mass.join('×')}`;
        await lade(seite, basis + pfad);
        const { kante, zahl, h1, ganz, geschnitten } = await messe(seite, wahl);
        gemessen++;
        if (!ganz) rot.push(`${ort}: Banner ragt über den Bildschirm hinaus`);
        if (!zahl) rot.push(`${ort}: kein Element der Auswahl gefunden`);
        if (!h1 && !ausnahmen[ort] && !ausnahmen[pfad]) rot.push(`${ort}: Hauptüberschrift nicht frei (Kante ${kante})`);
        for (const g of geschnitten) rot.push(`${ort}: ${g.name} ${g.ort} (Kante ${kante})`);
        if (fotos.includes(pfad)) {
          const name = pfad.replace(/\.html$/, '').replace(/\W+/g, '') || 'start';
          await seite.screenshot({ path: join(ordner, `bildschirm1-${name}-${mass.join('x')}.png`) });
        }
      }
    }));
    await kontext.close();
  }
  pruefe(gemessen === seiten.length * GROESSEN.length && rot.length === 0,
    `(m) Bannerkante schneidet nichts: ${seiten.length} Seiten × ${GROESSEN.length} Größen`, rot.sort().join('\n         '));
}

// Mit und ohne Scroll-Verankerung: Safari hat keine.
export async function keinSprung({ browser, basis, seiten, pruefe }) {
  for (const mass of [[390, 844], [1440, 900]]) for (const pfad of seiten) for (const anker of [true, false]) {
    const spruenge = [];
    for (const anteil of [0.25, 0.5, 0.75]) {
      const kontext = await kontextFuer(browser, mass);
      const seite = await kontext.newPage();
      await lade(seite, basis + pfad);
      await seite.evaluate(([a, mitAnker]) => {
        if (!mitAnker) {
          const regel = new CSSStyleSheet();
          regel.replaceSync('* { overflow-anchor: none !important }');
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, regel];
        }
        scrollTo({ top: (document.documentElement.scrollHeight - innerHeight) * a, behavior: 'instant' });
      }, [anteil, anker]);
      await seite.waitForTimeout(1500);
      const merke = () => seite.evaluate(() => {
        const fest = (el) => { for (let e = el; e; e = e.parentElement) if (/fixed|sticky/.test(getComputedStyle(e).position)) return true; };
        window.__merk ??= (() => {
          for (const nurFrei of [true, false]) for (let y = 90; y < innerHeight * 0.6; y += 12) for (const x of [0.3, 0.5, 0.15, 0.7]) {
            const el = document.elementFromPoint(innerWidth * x, y);
            if (el && !el.closest('.ew') && el !== document.body && el !== document.documentElement
              && !(nurFrei && (fest(el) || el.getBoundingClientRect().height > innerHeight))) return el;
          }
        })();
        return window.__merk.getBoundingClientRect().top;
      });
      const vorher = await merke();
      await seite.locator('.ew').getByRole('button', { name: 'Nur notwendige' }).click();
      await seite.waitForTimeout(900);
      spruenge.push(Math.round((await merke() - vorher) * 10) / 10);
      await kontext.close();
    }
    pruefe(spruenge.every((s) => Math.abs(s) <= 2),
      `(n) ${pfad} ${mass.join('×')}${anker ? '' : ' ohne Scroll-Verankerung'}: Inhalt bleibt bei der Wahl stehen`, `${spruenge.join(' / ')} px`);
  }
}
