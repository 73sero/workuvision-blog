#!/usr/bin/env python3
"""Prüft den gebauten Stand (dist/) vor einem Merge. Ändert nichts.

  python3 tools/build.py && python3 tools/pruefe.py

Geprüft wird:
  1. dist/ enthält keine internen Dateien (README, HANDOFF, scripts, tools, …).
  2. Öffentliche HTML-Seiten (alles außer admin/): kein style-Attribut, kein
     <style>, kein Inline-Skript, kein on…-Handler, nichts von fremden Hosts.
  3. JSON-LD ist gültiges JSON.
  4. Interne Links, Bilder, Stile und Skripte aller Seiten zeigen auf Vorhandenes;
     ebenso die Artikel und Bilder aus content.json und url(...) in CSS.
  5. JavaScript (node --check) und Python (py_compile) sind syntaktisch in Ordnung.
  6. netlify.toml: die drei CSP-Regeln der öffentlichen Seiten sind gleich.
  7. Lokaler Server (tools/serve.py): Seiten, CSS, JS, Schriften mit 200 und den
     richtigen Headern, Weiterleitungen, 404 für interne Pfade.
Exit-Code 0 = alles in Ordnung, 1 = mindestens ein Fehler.
"""
import json
import py_compile
import re
import shutil
import subprocess
import sys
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
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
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
    for p in seiten:
        rel = p.relative_to(DIST)
        text = p.read_text(encoding="utf-8")
        s = Seite(); s.feed(text)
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
    for teil in ("default-src 'self'", "script-src 'self';", "style-src 'self';", "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'self'"):
        pruef(teil in strenge, f"CSP ohne {teil}")
    pruef("unsafe" not in strenge and "data:" not in strenge, "öffentliche CSP enthält unsafe-* oder data:")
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
            pruef(werte == {strenge}, f"{pfad}: CSP fehlt oder weicht ab")
            pruef(kopf.get("X-Frame-Options") == "DENY" and kopf.get("X-Content-Type-Options") == "nosniff", f"{pfad}: Sicherheits-Header fehlen")
            pruef("text/html" in kopf.get("Content-Type", ""), f"{pfad}: Content-Type")
        for pfad, typ, cache in (("/css/start.css", "text/css", "max-age=0"), ("/css/artikel.css", "text/css", "max-age=0"),
                                 ("/css/archiv.css", "text/css", "max-age=0"), ("/css/recht.css", "text/css", "max-age=0"),
                                 ("/css/hinweis.css", "text/css", "max-age=0"),
                                 ("/js/start.js", "javascript", "max-age=0"), ("/js/archiv.js", "javascript", "max-age=0"),
                                 ("/js/artikel.js", "javascript", "max-age=0"), ("/js/einladung.js", "javascript", "max-age=0"),
                                 ("/fonts/Oswald-700.woff2", "font/woff2", "immutable"), ("/fonts/Outfit-400.woff2", "font/woff2", "immutable"),
                                 ("/img/hero-pyro.jpg", "image/jpeg", "max-age=604800"), ("/img/noise.svg", "image/svg+xml", "max-age=604800"),
                                 ("/content.json", "application/json", "max-age=0"), ("/sitemap.xml", "xml", ""),
                                 ("/robots.txt", "text/plain", ""), ("/llms.txt", "text/plain", ""), ("/favicon.ico", "", "")):
            status, kopf, _ = hole(pfad)
            pruef(status == 200, f"{pfad}: Status {status}")
            pruef(typ in kopf.get("Content-Type", ""), f"{pfad}: Content-Type {kopf.get('Content-Type')}")
            pruef(cache in kopf.get("Cache-Control", ""), f"{pfad}: Cache-Control {kopf.get('Cache-Control')}")
            pruef(kopf.get("X-Content-Type-Options") == "nosniff", f"{pfad}: nosniff fehlt")
        for pfad in ("/README.md", "/HANDOFF.md", "/scripts/aggregate_news.py", "/tools/build.py", "/netlify/functions/subscribe.js",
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
        pruef(admin_csp == " ".join(csp["/admin/*"].split()), "/admin/: nicht genau eine (die lockere) CSP")
        pruef("noindex" in (kopf.get("X-Robots-Tag") or ""), "/admin/: X-Robots-Tag noindex fehlt")
        pruef('content="noindex' in (DIST / "admin" / "index.html").read_text(encoding="utf-8"), "admin/index.html: meta noindex fehlt")
        print(f"  Port {port}: {len(html_pfade)} Seiten, Dateien, 404-Pfade und Weiterleitungen abgefragt")
    finally:
        server.shutdown()
        server.server_close()

    print("\n" + ("ALLES IN ORDNUNG" if not fehler else f"{len(fehler)} FEHLER"))
    return 1 if fehler else 0


if __name__ == "__main__":
    sys.exit(main())
