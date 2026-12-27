# Workuvision — Übergabe (Stand 27.12.2026)

FC-Bayern-Fanblog von Abdel Worku, live unter https://workuvision.de. Fremdprojekt (Kunde), gebaut und betreut von Serdar.
Diese Datei liegt im ÖFFENTLICHEN Repo: keine Zugangsdaten, keine privaten Adressen, keine internen Rechtsvermerke hineinschreiben.
Ausgeliefert wird sie nicht (siehe „Bauen").

## Wo was liegt

- Arbeitskopie: `~/Developer/workuvision`, Remote `github.com/73sero/workuvision-blog` (öffentlich).
- `main` = live. **Jeder Push auf `main` geht sofort live** (Netlify Auto-Deploy, kein Zwischenschritt).
- Der Workflow `.github/workflows/auto-update.yml` committet mehrmals täglich als „Workuvision Bot" auf `main`:
  `content.json`, `sitemap.xml`, `_redirects`, `artikel/`, `img/articles/`, `index.html`, `archiv.html`, `scripts/sitemap_state.json`.
- Seiten: `index.html`, `archiv.html`, `impressum.html`, `datenschutz.html`, `newsletter-bestaetigt.html`, `404.html`.
  `artikel.html` ist nur die Vorlage (`noindex`); die Artikelseiten unter `artikel/` erzeugt `scripts/generate_seo_pages.py` daraus.
- Stile in `css/` (je Seitentyp eine Datei), Skripte in `js/`, Schriften lokal in `fonts/`.
- Newsletter: `netlify/functions/subscribe.js` (Bestätigungsmail über Brevo) und `confirm.js` (Eintrag in die Liste).
- Admin: `admin/` (Decap CMS, Netlify Identity, git-gateway).
- Werkzeuge: `tools/build.py`, `tools/pruefe.py`, `tools/serve.py`, `tools/serve_test.py`, `tools/browsertest.mjs`,
  `tools/verwaiste_bilder.py`.

## Bauen, prüfen, veröffentlichen

```sh
python3 tools/build.py     # Positivliste nach dist/ (nur dist/ wird veröffentlicht)
python3 tools/pruefe.py    # muss mit „ALLES IN ORDNUNG" enden
python3 tools/serve.py     # http://127.0.0.1:8760 mit Headern und Weiterleitungen aus netlify.toml
```

- Netlify baut selbst (`command = "python3 tools/build.py"`, `publish = "dist"`). Was nicht auf der Positivliste in
  `tools/build.py` steht, ist nicht abrufbar. Neue Dateitypen oder Ordner dort eintragen.
- Veröffentlicht wird durch Merge nach `main`. Vorher: Zweig auf den aktuellen `main` rebasen (der Bot war inzwischen da),
  bei Konflikten in `sitemap.xml`, `_redirects`, `artikel/`, `index.html`, `archiv.html` die Version von `main` nehmen und
  `python3 scripts/generate_seo_pages.py` laufen lassen, dann bauen und prüfen. `content.json` nie von Hand ändern.
- Am besten zuerst als Pull Request: Netlify baut dann eine Vorschau, auf der sich Weiterleitungen, CSP und `/admin/` prüfen
  lassen, ohne dass `main` berührt wird.
- Nur den Zweig pushen (`git push origin <zweig>`), keine Marken.
- CSP-Regel: keine `style`-Attribute, keine `<style>`-Blöcke, keine Inline-Skripte, keine `onclick`-Handler, nichts von
  fremden Hosts (Ausnahmen: OpenLigaDB und, nur nach Zustimmung, Google Analytics). Gilt auch für alles, was `scripts/generate_seo_pages.py` erzeugt. `el.style.x = …` im JS ist erlaubt.

## Statistik und Einwilligung (live)

**Live seit 27.12.2026** zusammen mit der Sofortkorrektur (Pull Request 1 nach `main`), mit echter Mess-ID.

> **In `js/einwilligung.config.js` muss die echte Mess-ID stehen bleiben.** Stünde dort die Musterkennung,
> bricht `tools/build.py` ab. Netlify baut bei jedem Push auf `main`, also auch nach jedem Lauf des Bots: Dann
> scheitert jeder dieser Bauten, und die Live-Seite bleibt auf dem alten Stand stehen.
> Der Workflow des Bots merkt davon nichts und committet weiter: Ein grüner Lauf bei GitHub heißt nicht, dass die Seite
> aktualisiert wurde. Das zeigt nur Netlify (Deploys).

Eingebaut:
- Einwilligungs-Modul (`js/einwilligung.js`, `css/einwilligung.css`): Banner, Google Analytics 4 erst nach Zustimmung.
  Nur die Kategorie „Statistik", keine Werbung. Einstellungen in `js/einwilligung.config.js`.
- `js/einwilligung.seite.js` (gehört zur Website, keine Modulkopie): Bei offenem Banner schneidet dessen Oberkante am
  Seitenanfang nichts durch (Kopftext rückt hoch, Rest bleibt bis zum Scrollen oder zur Wahl unsichtbar), und die Wahl
  lässt den Inhalt nicht springen. Neue Knopf- oder Kopfklassen dort in `AUSWAHL` und in `SCHNITT` in
  `tools/browsertest.mjs` ergänzen. Nur diese Prüfungen, alle Seiten in sieben Größen:
  `NUR=bildschirm node tools/browsertest.mjs`.
- Einbindung und Fußzeilen-Link „Cookie-Einstellungen" auf allen öffentlichen Seiten, nicht unter `/admin/`. Die
  Artikelseiten bekommen beides aus der Vorlage `artikel.html`; ein Lauf des Bots erhält den Einbau.
- Texte des Banners in Du-Form über `texte` in `js/einwilligung.config.js`.
- `--ew-platz` in jeder Stildatei: Farbe des Platzes unter der Fußzeile bei offenem Banner (Startseite dunkler als der Rest).
- Farben des Banners: Block `.ew,.ew-sprung` am Ende jeder Stildatei in `css/`, überall gleich halten.
- CSP: Google-Hosts in den drei Regeln der `netlify.toml` und in der Meta-CSP von `404.html`, immer alle vier zusammen
  ändern. Die Regel für `/admin/*` ist unverändert.
- Datenschutzerklärung: neue Ziff. 8 (Einwilligungsverwaltung) und 9 (Google Analytics 4), folgende neu nummeriert.
- `js/einladung.js` nimmt den Token aus der Adresse, bevor die Skripte des Moduls laufen, und leitet dann nach `/admin/`
  weiter. Das ist Vorsorge, damit Google Analytics ihn nicht als Teil der Adresse erfasst; geprüft nur in Chromium.
- `newsletter-bestaetigt.html` zählt als normaler Seitenaufruf, es gibt kein eigenes Ereignis.

**Die Kopie des Moduls nie hier ändern.** Quelle ist `~/Developer/_gemeinsam/einwilligung`, verteilt wird mit
`python3 ~/Developer/_gemeinsam/einwilligung/verteile.py workuvision`. Einen Zähler `?v=` gibt es hier nicht, weil Stile
und Skripte bei jedem Aufruf neu geprüft werden (`netlify.toml`, Caching).

Prüfen (der Schalter `WORKUVISION_LOKAL=1` ist nur nötig, wenn die Musterkennung eingetragen ist):

```sh
WORKUVISION_LOKAL=1 python3 tools/build.py   # Schalter nur für den eigenen Rechner, nie bei Netlify setzen
python3 tools/pruefe.py                      # „ALLES IN ORDNUNG“; mit Musterkennung genau ein Fehler
python3 tools/serve_test.py                  # Selbsttest des lokalen Servers
node tools/browsertest.mjs                   # Banner und CSP im Browser, Fotos in tools/mockup/einwilligung/
```

Der Browsertest braucht Playwright aus `~/Developer/_gemeinsam/einwilligung`. `tools/pruefe.py` prüft auch, ob ein
frischer Lauf von `scripts/generate_seo_pages.py` und `tools/build.py` genau die vorhandenen Dateien ergibt.

Die Checkliste zu Google Analytics liegt nicht in diesem öffentlichen Repo, sondern beim Betreuer.

Bekannte Grenzen: Auf sehr kleinen Handys (320 px breit) nimmt der Banner etwa die halbe Höhe ein, bis gewählt ist.
Geprüft nur in Chromium.

## Sofortkorrektur vom 21.12.2026 (Zweig `sofortkorrektur`)

Technik, keine Änderung an Gestaltung und Artikeltexten.

- Auslieferung: nur noch `dist/`. Vorher war das ganze Repo abrufbar (README, Bot-Skripte samt Prompt, Function-Quelltext).
- Sicherheits-Header und strenge CSP in `netlify.toml`; dafür alle Stile nach `css/`, alle Skripte nach `js/`,
  alle `style`-Attribute durch Klassen ersetzt, Vorlage und alle 30 Artikelseiten neu erzeugt. Eigene, lockerere CSP für `/admin/`.
- Netlify-Identity-Widget von der Startseite entfernt (lädt nur noch unter `/admin/`). Links aus Identity-Mails
  (`#invite_token=…` usw.) reicht `js/einladung.js` an `/admin/` weiter.
- Workflow: `concurrency` (Läufe nacheinander), `git pull --rebase` vor dem Push, Lauf wird rot, wenn ein Artikel-Schritt an
  der Anthropic-API scheitert (Skripte enden dann mit Exit-Code 2). `git add` nennt nur noch vorhandene Pfade.
- Saison wird aus dem Datum bestimmt (ab Juli das laufende Jahr), im Browser (`js/start.js`) und im Bot
  (`match_reporter.py`, `update_ticker.py`). Scheitert der Abruf bei OpenLigaDB, steht „–" statt erfundener Zahlen.
- Sitemap: `lastmod` der festen Seiten ändert sich nur noch bei geänderter Datei (`scripts/sitemap_state.json`).
- Adressen: eine Form je Seite (`.html`, wie im Canonical), `pretty_urls = false`, 301 von den Formen ohne Endung,
  `artikel.html?slug=…` per 301 auf die Artikelseite. Startseite: Canonical mit Schrägstrich.
- Bilder: 189 unbenutzte Dateien gelöscht (183 unter `img/articles/`, dazu `img/thumb1–6.jpg`). Der Generator löscht
  künftig Artikelbilder, die kein Artikel mehr nutzt.
- Entfernt: `lineup-override.json` samt CMS-Sammlung, `scripts/update_lineups.py` (No-Op), `DELETE_THESE_FILES.txt`
  (verlangte genau das), der tote Aufstellungs-Code in `artikel.html`. `posts/` bleibt (siehe unten).
- Newsletter-Function: kein fest eingetragener Absender mehr, Bestätigungsmail ohne Google Fonts, strengere Prüfung
  (Herkunft, JSON, Größe, Adressformat, Einwilligung als Pflichtfeld).
- `llms.txt`, `README.md`, `datenschutz.html` (Newsletter-Absatz, Stand) berichtigt; `404.html` neu.

## Offene Punkte

Weitere offene Punkte führt der Betreuer außerhalb dieses Repos.

Erledigt am 27.12.2026:

1. `NEWSLETTER_SENDER_EMAIL` ist in Netlify gesetzt (Project configuration → Environment variables).
   Ohne die Variable lehnt die Anmeldung mit Fehler ab. Die Anmeldung nimmt nur Anfragen mit passender Herkunft an
   (die Seite selbst und die Vorschau-Adressen dieses Netlify-Projekts); Anfragen ohne Herkunftsangabe werden abgelehnt.
   Eine echte Anmeldung ist live noch nicht getestet.

Nach dem ersten Deploy im Browser prüfen (am 27.12.2026 live geprüft: `/archiv` leitet um, Startseite ohne
Konsolenfehler, Banner und Google Analytics; der Rest ist offen):

2. `/admin/`: Anmeldung, Liste, Speichern. Die Admin-CSP ist nach Dokumentation geschrieben, nicht erprobt; fehlt ein Host,
   steht er in der Konsole und gehört in `netlify.toml` (Regel `/admin/*`).
3. Weiterleitungen: `/archiv`, `/artikel/<slug>` (ohne Endung), `artikel.html?slug=<slug>`. Kein Kreislauf, Ziel mit `.html`.
4. Konsole auf allen Seitentypen ohne CSP-Meldungen; Startseite mit Tabelle, nächstem Spiel, Countdown, Newsletter-Formular.

Inhalt:

5. Der Bot hält nur die 30 neuesten Artikel. Ältere Seiten verschwinden (404), ihre Adressen gehen bei Google verloren.
6. Kaderliste und „Saison 2025/26" stehen fest im Prompt (`scripts/aggregate_news.py`, `scripts/match_reporter.py`):
   vor dem Wiederanlauf auf den aktuellen Kader bringen.
7. Datenschutzerklärung: Abschnitt Newsletter beschreibt, was der Code tut (Zeitpunkt der Bestätigung bei Brevo,
   Link drei Tage gültig).

Technik:

8. TikTok: Zahlen kommen noch, die Videoliste liest der Scraper nicht mehr (Sektion ist ausgeblendet). Käme sie wieder,
    lägen die Vorschaubilder bei TikTok; die Seite zeigt nur lokale Bilder (CSP, Datenschutz). Dann Bilder herunterladen.
9. YouTube: `YT_API_KEY` fehlt, der Schritt wird übersprungen; `youtubeVideos` zeigt die Seite ohnehin nicht an.
10. Decap CMS: Die Sammlungen „Artikel" (`posts/`) und „Ticker" (`ticker/`) schreiben in Ordner, die die Seite nicht liest.
    Wird das CMS nicht gebraucht: `admin/`, `posts/` und Netlify Identity entfernen. Decap wird ungepinnt von unpkg.com geladen.
11. `/index.html` bleibt neben `/` erreichbar (Canonical zeigt auf `/`); eine Weiterleitung wurde wegen Schleifengefahr nicht gesetzt.
12. Unbekannte Pfade (404) bekommen die CSP nur als `<meta>` in `404.html`, weil die Header-Regeln `/admin/` aussparen müssen.
