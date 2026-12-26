#!/usr/bin/env python3
"""Prüft den gebauten Stand (dist/) vor einem Merge. Ändert nichts.

  python3 tools/build.py && python3 tools/pruefe.py
  WORKUVISION_LOKAL=1 python3 tools/build.py     # solange die Musterkennung eingetragen ist

Geprüft wird:
  1. dist/ enthält keine internen Dateien (README, HANDOFF, scripts, tools, …).
  2. Öffentliche HTML-Seiten (alles außer admin/): kein style-Attribut, kein
     <style>, kein Inline-Skript, kein on…-Handler, nichts von fremden Hosts.
  3. JSON-LD ist gültiges JSON.
  4. Interne Links, Bilder, Stile und Skripte aller Seiten zeigen auf Vorhandenes;
     ebenso die Artikel und Bilder aus content.json und url(...) in CSS.
  5. JavaScript (node --check) und Python (py_compile) sind syntaktisch in Ordnung.
  6. netlify.toml: die drei CSP-Regeln der öffentlichen Seiten sind gleich, erlauben von Google nur die Hosts
     für Analytics ohne Werbung, und die Meta-CSP in 404.html passt dazu.
  7. Lokaler Server (tools/serve.py): Seiten, CSS, JS, Schriften mit 200 und den
     richtigen Headern, Weiterleitungen, 404 für interne Pfade.
  8. Einwilligungs-Modul: Einbindung und Link „Cookie-Einstellungen" auf jeder öffentlichen Seite (nicht unter
     /admin/), gleiche Farben in allen Stildateien, Datenschutzerklärung, Konfiguration mit echter Mess-ID,
     keine Werbung.
  9. Frischer Lauf: scripts/generate_seo_pages.py (läuft im Bot) und tools/build.py ergeben genau die
     vorhandenen Dateien, der Einbau geht dabei also nicht verloren.
Exit-Code 0 = alles in Ordnung, 1 = mindestens ein Fehler.
"""
import contextlib
import io
import json
import os
import py_compile
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import tomllib
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
sys.path.insert(0, str(ROOT / "tools"))

# Einbindung im Kopf jeder öffentlichen Seite, in dieser Reihenfolge. Ohne Zähler (?v=), wie alle Stile und
# Skripte dieser Seite: netlify.toml lässt css/ und js/ bei jedem Aufruf neu prüfen.
MODUL = [("link", "/css/einwilligung.css"), ("script", "/js/einwilligung.config.js"), ("script", "/js/einwilligung.js"),
         ("script", "/js/einwilligung.seite.js")]
MODUL_LINK = "/datenschutz.html#einwilligung"
# Aussagen aus der Zeit ohne Statistik, die nicht mehr stimmen.
VERALTET = ["verwendet derzeit keine Cookies", "keine Analyse- oder Tracking-Tools", "Es findet keine Verbindung zu Google-Servern statt"]
GOOGLE_TAG = "https://www.googletagmanager.com"
GOOGLE_ANALYTICS = "https://*.google-analytics.com"
# js/einwilligung.config.js wird öffentlich ausgeliefert: keine Personennamen in den Kommentaren.
GESPERRTE_NAMEN = ("Serdar",)
WERBE_HOSTS = ("doubleclick", "googleadservices", "googlesyndication")

fehler = []
def pruef(ok: bool, text: str):
    if not ok:
        fehler.append(text)
        print("  FEHLER:", text)
def abschnitt(titel: str):
    print(f"\n== {titel}")


class Seite(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.verweise, self.probleme, self.jsonld = [], [], []
        self._script = None
        self.tags, self.text = [], []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.tags.append((tag, a))
        if "style" in a:
            self.probleme.append(f"style-Attribut an <{tag}>")
        for name in a:
            if name.startswith("on"):
                self.probleme.append(f"Inline-Handler {name} an <{tag}>")
        if tag == "style":
            self.probleme.append("<style>-Block")
        if tag == "script":
            typ = (a.get("type") or "").lower()
            if "src" in a:
                self.verweise.append(("script", a["src"]))
            elif typ == "application/ld+json":
                self._script = []
            else:
                self.probleme.append("Inline-Skript")
        if tag in ("a", "link") and a.get("href"):
            self.verweise.append((tag, a["href"]))
        if tag in ("img", "source", "iframe") and a.get("src"):
            self.verweise.append((tag, a["src"]))
    def handle_data(self, data):
        self.text.append(data)
        if self._script is not None:
            self._script.append(data)
    def handle_endtag(self, tag):
        if tag == "script" and self._script is not None:
            self.jsonld.append("".join(self._script))
            self._script = None


def ziel_vorhanden(basis: Path, ref: str) -> bool:
    teile = urlsplit(ref)
    pfad = teile.path
    if not pfad:  # reiner Anker
        return True
    ziel = (DIST / pfad.lstrip("/")) if pfad.startswith("/") else (basis.parent / pfad)
    if pfad.endswith("/"):
        ziel = ziel / "index.html"
    return ziel.is_file()


def direktiven(csp: str) -> dict:
    return {teile[0].lower(): teile[1:] for teile in (d.split() for d in csp.split(";")) if teile}


def pruefe_csp(csp: str, seite_404: Seite):
    d = direktiven(csp)
    soll = {
        "script-src": ["'self'", GOOGLE_TAG],
        "script-src-attr": ["'none'"],
        "style-src": ["'self'"],
        "img-src": ["'self'", GOOGLE_TAG, GOOGLE_ANALYTICS],
        "connect-src": ["'self'", "https://api.openligadb.de", GOOGLE_TAG, GOOGLE_ANALYTICS, "https://*.google.com"],
    }
    for name, quellen in soll.items():
        pruef(d.get(name) == quellen, f"CSP: {name} ist {d.get(name)}, erwartet {quellen}")
    pruef(not any(h in csp for h in WERBE_HOSTS), "CSP erlaubt Werbe-Hosts")
    # 404.html: gleiche Regel als <meta>, nur ohne das, was dort nicht wirkt oder nicht gebraucht wird.
    metas = [a.get("content") or "" for tag, a in seite_404.tags
             if tag == "meta" and (a.get("http-equiv") or "").lower() == "content-security-policy"]
    pruef(len(metas) == 1, "404.html: nicht genau eine Meta-CSP")
    if metas:
        erwartet = {n: [q for q in w if q != "https://api.openligadb.de"] for n, w in d.items()
                    if n not in ("frame-ancestors", "manifest-src", "upgrade-insecure-requests")}
        ist = direktiven(metas[0])
        for name in sorted(set(erwartet) | set(ist)):
            pruef(ist.get(name) == erwartet.get(name), f"404.html: Meta-CSP {name} ist {ist.get(name)}, erwartet {erwartet.get(name)}")


def lies_konfiguration():
    """Mit node auswerten: erkennt auch Syntaxfehler, die den Banner still abschalten würden."""
    code = ("global.window={};require(process.argv[1]);"
            "process.stdout.write(JSON.stringify(window.EINWILLIGUNG||null))")
    try:
        lauf = subprocess.run(["node", "-e", code, str(ROOT / "js" / "einwilligung.config.js")], capture_output=True, text=True)
    except FileNotFoundError:
        pruef(False, "node ist nicht installiert: js/einwilligung.config.js nicht geprüft")
        return None
    if lauf.returncode:
        ursache = next((z for z in lauf.stderr.splitlines() if re.match(r"\w*Error\b", z)), f"Rückgabewert {lauf.returncode}")
        pruef(False, f"js/einwilligung.config.js fehlt oder ist fehlerhaft: {ursache}")
        return None
    return json.loads(lauf.stdout) or {}


def pruefe_modul(seiten: dict):
    for rel, s in seiten.items():
        ist = []
        for tag, a in s.tags:
            ziel = a.get("href") if tag == "link" else a.get("src") if tag == "script" else None
            if ziel and "einwilligung" in ziel:
                ist.append((tag, ziel))
                pruef(tag != "script" or "defer" in a, f"{rel}: {ziel} ohne defer")
                pruef(tag != "link" or a.get("rel") == "stylesheet", f"{rel}: {ziel} ist kein Stylesheet-Link")
        pruef(ist == MODUL, f"{rel}: Einbindung des Moduls ist {[z for _, z in ist]}")
        links = [(tag, a.get("href")) for tag, a in s.tags if "data-einwilligung-oeffnen" in a]
        pruef(links == [("a", MODUL_LINK)], f"{rel}: erwartet genau einen Link auf {MODUL_LINK}, gefunden {links}")
    for p in (DIST / "admin").glob("*"):
        pruef("einwilligung" not in p.read_text(encoding="utf-8"), f"admin/{p.name}: Modul gehört nicht in den Adminbereich")

    bloecke = {}
    for css in sorted((DIST / "css").glob("*.css")):
        if css.name != "einwilligung.css":
            treffer = re.findall(r"^\.ew,\.ew-sprung\{[^}]*\}", css.read_text(encoding="utf-8"), re.MULTILINE)
            pruef(len(treffer) == 1, f"css/{css.name}: Farben des Banners (.ew,.ew-sprung) nicht genau einmal gesetzt")
            bloecke[css.name] = "".join(treffer)
    pruef(len(set(bloecke.values())) == 1, "die Farben des Banners sind nicht in allen Stildateien gleich")
    for css in bloecke:
        text = (DIST / "css" / css).read_text(encoding="utf-8")
        for name in set(re.findall(r"var\((--[\w-]+)\)", bloecke[css])):
            pruef(re.search(re.escape(name) + r"\s*:", text) is not None, f"css/{css}: {name} für den Banner fehlt")

    datenschutz = seiten["datenschutz.html"]
    pruef(sum(a.get("id") == "einwilligung" for _, a in datenschutz.tags) == 1, 'datenschutz.html: id="einwilligung" nicht genau einmal')
    text = " ".join("".join(datenschutz.text).split())
    for wortfolge in VERALTET:
        pruef(wortfolge not in text, f"datenschutz.html: behauptet noch „{wortfolge}“")
    pruef("Google Analytics 4" in text, "datenschutz.html: Google Analytics 4 fehlt")

    config_datei = DIST / "js" / "einwilligung.config.js"
    config_text = config_datei.read_text(encoding="utf-8").casefold() if config_datei.is_file() else ""
    for name in GESPERRTE_NAMEN:
        pruef(name.casefold() not in config_text, f"js/einwilligung.config.js nennt den Namen „{name}“")
    config = lies_konfiguration()
    if config is None:
        return
    for name in ("datenschutz", "impressum"):
        ziel = (config.get("links") or {}).get(name) or ""
        pruef(ziel.startswith("/") and (DIST / ziel.lstrip("/")).is_file(), f"js/einwilligung.config.js: links.{name} zeigt auf {ziel!r}")
    ga4 = config.get("ga4") or ""
    if ga4 == "G-MUSTER0000":
        pruef(False, "Musterkennung: vor Veröffentlichung durch die echte Mess-ID ersetzen")
    else:
        pruef(re.fullmatch(r"G-[A-Z0-9]{6,}", ga4) is not None, f"js/einwilligung.config.js: ga4 ist keine Mess-ID: {ga4!r}")
    pruef(not config.get("ads") and not any((config.get("conversions") or {}).values()),
          "js/einwilligung.config.js: Werbung ist für diese Seite nicht vorgesehen (Rechtstext, CSP)")
    pruef(not config.get("danke"), "js/einwilligung.config.js: danke muss leer sein, die Seite hat kein Formular mit Danke-Seite")


def vergleiche(neu: Path, alt: Path, pfade: set, was: str):
    for rel in sorted(pfade):
        a, b = neu / rel, alt / rel
        pruef(a.is_file() and b.is_file() and a.read_bytes() == b.read_bytes(), f"{rel}: weicht von einem frischen Lauf von {was} ab")


def pruefe_frischer_lauf():
    def dateien(wurzel: Path) -> set:
        return {str(p.relative_to(wurzel)) for p in wurzel.rglob("*") if p.is_file()}
    with tempfile.TemporaryDirectory() as tmp:
        kopie = Path(tmp) / "repo"
        (kopie / "scripts").mkdir(parents=True)
        shutil.copytree(ROOT / "artikel", kopie / "artikel")
        for name in ("scripts/generate_seo_pages.py", "scripts/sitemap_state.json", "content.json", "artikel.html", "index.html",
                     "archiv.html", "impressum.html", "datenschutz.html", "sitemap.xml", "_redirects"):
            shutil.copy2(ROOT / name, kopie / name)
        lauf = subprocess.run([sys.executable, str(kopie / "scripts" / "generate_seo_pages.py")], capture_output=True, text=True)
        pruef(lauf.returncode == 0, f"generate_seo_pages.py bricht ab: {lauf.stderr.strip()[-200:]}")
        artikel = {f"artikel/{n}" for n in dateien(kopie / "artikel") | dateien(ROOT / "artikel")}
        vergleiche(kopie, ROOT, artikel | {"index.html", "archiv.html", "sitemap.xml", "_redirects", "scripts/sitemap_state.json"},
                   "scripts/generate_seo_pages.py")

        import build
        dist, lokal = build.DIST, os.environ.get("WORKUVISION_LOKAL")
        build.DIST = Path(tmp) / "dist"
        os.environ["WORKUVISION_LOKAL"] = "1"  # die Musterkennung meldet schon Abschnitt 8
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                pruef(build.main() == 0, "tools/build.py bricht ab")
        finally:
            build.DIST = dist
            os.environ.pop("WORKUVISION_LOKAL")
            if lokal is not None:
                os.environ["WORKUVISION_LOKAL"] = lokal
        vergleiche(Path(tmp) / "dist", DIST, dateien(Path(tmp) / "dist") | dateien(DIST), "tools/build.py")


def main() -> int:
    if not DIST.is_dir():
        print("dist/ fehlt. Zuerst: python3 tools/build.py")
        return 1

    abschnitt("1. Keine internen Dateien in dist/")
    verboten = ["README.md", "HANDOFF.md", "scripts", "tools", "posts", "netlify", ".github", ".git",
                "netlify.toml", ".gitignore", "lineup-override.json", "DELETE_THESE_FILES.txt"]
    for name in verboten:
        pruef(not (DIST / name).exists(), f"dist/{name} darf nicht existieren")
    for p in DIST.rglob("*"):
        if p.is_file() and p.suffix.lower() in (".md", ".py", ".toml", ".sh") :
            pruef(False, f"interne Datei in dist/: {p.relative_to(DIST)}")
    pruef(not list(DIST.rglob("subscribe.js")) and not list(DIST.rglob("confirm.js")), "Function-Quelltext in dist/")
    print(f"  {sum(1 for p in DIST.rglob('*') if p.is_file())} Dateien in dist/")

    abschnitt("2.–4. HTML: Stile, Skripte, JSON-LD, Verweise")
    seiten = sorted(p for p in DIST.rglob("*.html") if "admin" not in p.relative_to(DIST).parts)
    anzahl_links = 0
    geparst = {}
    for p in seiten:
        rel = p.relative_to(DIST)
        text = p.read_text(encoding="utf-8")
        s = Seite(); s.feed(text); s.close()
        geparst[str(rel)] = s
        for prob in s.probleme:
            pruef(False, f"{rel}: {prob}")
        # Die Datenschutzerklärung nennt den Host im Fließtext (Abschnitt Adminbereich); geladen werden darf er nirgends.
        pruef(not any("identity.netlify.com" in ref for _, ref in s.verweise), f"{rel}: lädt identity.netlify.com")
        pruef("<!--" not in text, f"{rel}: HTML-Kommentar ausgeliefert")
        for block in s.jsonld:
            try:
                json.loads(block)
            except Exception as e:
                pruef(False, f"{rel}: JSON-LD ungültig ({e})")
        for tag, ref in s.verweise:
            if ref.startswith(("mailto:", "tel:")):
                continue
            if re.match(r"^(https?:)?//", ref):
                extern_erlaubt = tag == "a" or (tag == "link" and ref.startswith("https://workuvision.de"))
                pruef(extern_erlaubt, f"{rel}: lädt von fremdem Host: <{tag}> {ref}")
                if not ref.startswith("https://workuvision.de"):
                    continue
                ref = ref[len("https://workuvision.de"):] or "/"
            anzahl_links += 1
            pruef(ziel_vorhanden(p, ref), f"{rel}: Ziel fehlt: {ref}")
            if tag == "a" and ref.startswith("/") and not ref.endswith("/") and "." not in ref.rsplit("/", 1)[-1].split("#")[0].split("?")[0]:
                pruef(False, f"{rel}: interner Link ohne .html-Endung: {ref}")
        canon = re.search(r'<link rel="canonical" href="([^"]+)"', text)
        if canon and str(rel) != "404.html":
            erwartet = "https://workuvision.de/" + ("" if str(rel) == "index.html" else str(rel))
            pruef(canon.group(1) == erwartet, f"{rel}: Canonical {canon.group(1)} statt {erwartet}")
    print(f"  {len(seiten)} Seiten, {anzahl_links} interne Verweise geprüft")

    inhalt = json.loads((DIST / "content.json").read_text(encoding="utf-8"))
    for a in inhalt.get("articles", []):
        pruef((DIST / "artikel" / f"{a['slug']}.html").is_file(), f"content.json: Artikelseite fehlt: {a['slug']}")
        pruef((DIST / a.get("thumbnail", "")).is_file(), f"content.json: Bild fehlt: {a.get('thumbnail')}")
    vorhanden = {p.stem for p in (DIST / "artikel").glob("*.html")}
    pruef(vorhanden == {a["slug"] for a in inhalt.get("articles", [])}, "artikel/ und content.json nennen verschiedene Artikel")
    sitemap = (DIST / "sitemap.xml").read_text(encoding="utf-8")
    for loc in re.findall(r"<loc>([^<]+)</loc>", sitemap):
        pruef(ziel_vorhanden(DIST / "x", loc[len("https://workuvision.de"):] or "/"), f"sitemap.xml: Ziel fehlt: {loc}")
    for css in sorted((DIST / "css").glob("*.css")):
        for ref in re.findall(r"url\(\s*['\"]?([^'\")]+)['\"]?\s*\)", css.read_text(encoding="utf-8")):
            pruef(not ref.startswith("data:"), f"{css.name}: data:-Adresse (CSP img-src 'self')")
            pruef(ref.startswith("data:") or ziel_vorhanden(css, ref), f"{css.name}: Ziel fehlt: {ref}")
    for js in sorted((DIST / "js").glob("*.js")):
        t = js.read_text(encoding="utf-8")
        pruef(not re.search(r"setAttribute\(\s*['\"]style", t), f"{js.name}: setAttribute('style', …)")
        pruef(not re.search(r"style\s*=\s*\\?[\"']", t), f"{js.name}: style-Attribut in erzeugtem HTML")
        pruef("cssText" not in t, f"{js.name}: cssText")

    abschnitt("5. Syntax: JavaScript und Python")
    node = shutil.which("node")
    js_dateien = sorted((ROOT / "js").glob("*.js")) + sorted((ROOT / "netlify" / "functions").glob("*.js"))
    for js in js_dateien:
        if node:
            r = subprocess.run([node, "--check", str(js)], capture_output=True, text=True)
            pruef(r.returncode == 0, f"node --check {js.relative_to(ROOT)}: {r.stderr.strip()[:200]}")
    print(f"  {len(js_dateien)} JS-Dateien" + ("" if node else " (node nicht gefunden, übersprungen)"))
    py_dateien = sorted((ROOT / "scripts").glob("*.py")) + sorted((ROOT / "tools").glob("*.py"))
    for py in py_dateien:
        try:
            py_compile.compile(str(py), doraise=True, cfile=str(ROOT / "dist" / ".pyc-pruefung"))
        except py_compile.PyCompileError as e:
            pruef(False, f"py_compile {py.relative_to(ROOT)}: {e.msg[:200]}")
    (ROOT / "dist" / ".pyc-pruefung").unlink(missing_ok=True)
    print(f"  {len(py_dateien)} Python-Dateien")

    abschnitt("6. netlify.toml")
    cfg = tomllib.loads((ROOT / "netlify.toml").read_text(encoding="utf-8"))
    pruef(cfg["build"]["publish"] == "dist" and cfg["build"]["command"] == "python3 tools/build.py", "build: publish/command")
    csp = {h["for"]: h["values"].get("Content-Security-Policy") for h in cfg["headers"] if "Content-Security-Policy" in h.get("values", {})}
    oeffentlich = {v for k, v in csp.items() if not k.startswith("/admin")}
    pruef(len(oeffentlich) == 1, "die CSP-Regeln der öffentlichen Seiten sind nicht gleich")
    strenge = next(iter(oeffentlich))
    for teil in ("default-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'self'"):
        pruef(teil in strenge, f"CSP ohne {teil}")
    pruef("unsafe" not in strenge and "data:" not in strenge, "öffentliche CSP enthält unsafe-* oder data:")
    pruefe_csp(strenge, geparst["404.html"])
    # Der Schalter für lokale Prüfungen darf bei Netlify nie gesetzt sein (siehe tools/build.py).
    pruef("WORKUVISION_LOKAL" not in json.dumps(cfg), "netlify.toml setzt WORKUVISION_LOKAL")
    print(f"  CSP-Regeln: {', '.join(csp)}")

    abschnitt("7. Lokaler Server mit den Headern aus netlify.toml")
    import serve
    server, port = serve.starte(leise=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    basis = f"http://127.0.0.1:{port}"

    class KeineWeiterleitung(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    opener = urllib.request.build_opener(KeineWeiterleitung)
    def hole(pfad):
        try:
            with opener.open(basis + pfad, timeout=10) as r:
                return r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()
    try:
        artikel = sorted(vorhanden)[:2]
        html_pfade = ["/", "/archiv.html", "/impressum.html", "/datenschutz.html", "/newsletter-bestaetigt.html",
                      "/artikel.html", "/404.html"] + [f"/artikel/{s}.html" for s in artikel]
        for pfad in html_pfade:
            status, kopf, _ = hole(pfad)
            pruef(status == 200, f"{pfad}: Status {status}")
            werte = {w.strip() for w in (kopf.get("Content-Security-Policy") or "").split(",") if w.strip()}
            pruef(werte == {serve.ohne_https_zwang(strenge)}, f"{pfad}: CSP fehlt oder weicht ab")
            pruef(kopf.get("X-Frame-Options") == "DENY" and kopf.get("X-Content-Type-Options") == "nosniff", f"{pfad}: Sicherheits-Header fehlen")
            pruef("text/html" in kopf.get("Content-Type", ""), f"{pfad}: Content-Type")
        for pfad, typ, cache in (("/css/start.css", "text/css", "max-age=0"), ("/css/artikel.css", "text/css", "max-age=0"),
                                 ("/css/archiv.css", "text/css", "max-age=0"), ("/css/recht.css", "text/css", "max-age=0"),
                                 ("/css/hinweis.css", "text/css", "max-age=0"),
                                 ("/js/start.js", "javascript", "max-age=0"), ("/js/archiv.js", "javascript", "max-age=0"),
                                 ("/js/artikel.js", "javascript", "max-age=0"), ("/js/einladung.js", "javascript", "max-age=0"),
                                 ("/css/einwilligung.css", "text/css", "max-age=0"), ("/js/einwilligung.js", "javascript", "max-age=0"),
                                 ("/js/einwilligung.config.js", "javascript", "max-age=0"),
                                 ("/fonts/Oswald-700.woff2", "font/woff2", "immutable"), ("/fonts/Outfit-400.woff2", "font/woff2", "immutable"),
                                 ("/img/hero-pyro.jpg", "image/jpeg", "max-age=604800"), ("/img/noise.svg", "image/svg+xml", "max-age=604800"),
                                 ("/content.json", "application/json", "max-age=0"), ("/sitemap.xml", "xml", ""),
                                 ("/robots.txt", "text/plain", ""), ("/llms.txt", "text/plain", ""), ("/favicon.ico", "", "")):
            status, kopf, _ = hole(pfad)
            pruef(status == 200, f"{pfad}: Status {status}")
            pruef(typ in kopf.get("Content-Type", ""), f"{pfad}: Content-Type {kopf.get('Content-Type')}")
            pruef(cache in kopf.get("Cache-Control", ""), f"{pfad}: Cache-Control {kopf.get('Cache-Control')}")
            pruef(kopf.get("X-Content-Type-Options") == "nosniff", f"{pfad}: nosniff fehlt")
        for pfad in ("/README.md", "/HANDOFF.md", "/scripts/aggregate_news.py", "/tools/build.py", "/tools/browsertest.mjs", "/netlify/functions/subscribe.js",
                     "/netlify.toml", "/lineup-override.json", "/posts/2026-04-06-real-madrid-vorschau.md",
                     "/.github/workflows/auto-update.yml", "/DELETE_THESE_FILES.txt", "/gibt-es-nicht"):
            status, kopf, _ = hole(pfad)
            pruef(status == 404, f"{pfad}: Status {status} statt 404")
        slug = artikel[0]
        for pfad, ziel in (("/archiv", "/archiv.html"), ("/impressum", "/impressum.html"), ("/datenschutz", "/datenschutz.html"),
                           (f"/artikel/{slug}", f"/artikel/{slug}.html"), (f"/artikel.html?slug={slug}", f"/artikel/{slug}")):
            status, kopf, _ = hole(pfad)
            pruef(status == 301 and kopf.get("Location") == ziel, f"{pfad}: {status} → {kopf.get('Location')} statt 301 → {ziel}")
        status, kopf, _ = hole("/admin/")
        admin_csp = kopf.get("Content-Security-Policy") or ""
        pruef(status == 200, f"/admin/: Status {status}")
        pruef(admin_csp == serve.ohne_https_zwang(" ".join(csp["/admin/*"].split())), "/admin/: nicht genau eine (die lockere) CSP")
        pruef("noindex" in (kopf.get("X-Robots-Tag") or ""), "/admin/: X-Robots-Tag noindex fehlt")
        pruef('content="noindex' in (DIST / "admin" / "index.html").read_text(encoding="utf-8"), "admin/index.html: meta noindex fehlt")
        print(f"  Port {port}: {len(html_pfade)} Seiten, Dateien, 404-Pfade und Weiterleitungen abgefragt")
    finally:
        server.shutdown()
        server.server_close()

    abschnitt("8. Einwilligungs-Modul")
    pruefe_modul(geparst)
    print(f"  {len(geparst)} Seiten")

    abschnitt("9. Frischer Lauf von Generator und Bau")
    pruefe_frischer_lauf()

    print("\n" + ("ALLES IN ORDNUNG" if not fehler else f"{len(fehler)} FEHLER"))
    return 1 if fehler else 0


if __name__ == "__main__":
    sys.exit(main())
