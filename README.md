# Workuvision

Quelltext von [workuvision.de](https://workuvision.de/), dem FC-Bayern-Fanblog von Abdel Worku.
Statische Seite auf Netlify, dazu zwei Netlify Functions für die Newsletter-Anmeldung
(Brevo, Double-Opt-In) und ein GitHub-Workflow, der Inhalte aktualisiert.

**Zuerst lesen: [HANDOFF.md](HANDOFF.md).** Dort stehen Arbeitsweise, offene Punkte und Fallstricke.

## Achtung

- Jeder Push auf `main` geht sofort live (Netlify Auto-Deploy).
- Der Workflow `Auto-Update Content` committet mehrmals täglich auf `main`
  (`content.json`, `sitemap.xml`, `_redirects`, `artikel/`, `img/articles/`, `index.html`, `archiv.html`,
  `scripts/sitemap_state.json`). Eigene Zweige vor dem Merge darauf rebasen.

## Aufbau

| Pfad | Zweck |
|---|---|
| `index.html`, `archiv.html`, `impressum.html`, `datenschutz.html`, `newsletter-bestaetigt.html`, `404.html` | Seiten |
| `artikel.html` | Vorlage für Artikelseiten (selbst `noindex`) |
| `artikel/` | je Artikel eine fertige Seite, erzeugt von `scripts/generate_seo_pages.py` |
| `content.json` | Artikel, Ticker, TikTok-Zahlen; wird vom Workflow geschrieben |
| `css/`, `js/`, `fonts/`, `img/` | Stile, Skripte, lokale Schriften, Bilder |
| `admin/` | Decap CMS mit Netlify Identity |
| `netlify/functions/` | `subscribe.js` (Bestätigungsmail), `confirm.js` (Eintrag in die Brevo-Liste) |
| `scripts/` | Python-Skripte des Workflows |
| `tools/` | `build.py` (Ausgabeordner), `serve.py` (lokaler Server mit den Headern) mit `serve_test.py`, `pruefe.py` (Prüfungen), `browsertest.mjs` (Einwilligungs-Banner im Browser), `verwaiste_bilder.py` |
| `netlify.toml` | Build, Weiterleitungen, Sicherheits-Header, Caching |

## Bauen und prüfen

```sh
python3 tools/build.py     # kopiert die Positivliste nach dist/ (nur das wird veröffentlicht)
python3 tools/pruefe.py    # Stile/Skripte, JSON-LD, interne Links, Header
python3 tools/serve.py     # http://127.0.0.1:8760 mit den Headern aus netlify.toml
```

Die Seite läuft mit einer strengen Content-Security-Policy: keine `style`-Attribute, keine
`<style>`-Blöcke, keine Inline-Skripte oder `onclick`-Handler. Stile gehören nach `css/`, Skripte nach `js/`.

## Umgebungsvariablen

Netlify: `BREVO_API_KEY`, `BREVO_LIST_ID`, `NEWSLETTER_SECRET`, `NEWSLETTER_SENDER_EMAIL` (alle Pflicht),
optional `NEWSLETTER_SENDER_NAME`, `NEWSLETTER_REPLYTO`.
GitHub Actions: `ANTHROPIC_API_KEY`, optional `YT_API_KEY`.
