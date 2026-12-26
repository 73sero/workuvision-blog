#!/usr/bin/env python3
"""Kleiner lokaler Server für dist/ mit den Headern und Weiterleitungen aus netlify.toml.

Bildet Netlify nur so weit nach, wie es zum Prüfen nötig ist:
  - Header-Regeln ([[headers]]): "*" passt auf beliebige Zeichen. Setzen mehrere
    passende Regeln denselben Header, werden die Werte mit Komma verbunden
    (der ungünstige Fall; so fällt eine doppelte CSP hier sofort auf).
  - Weiterleitungen aus netlify.toml und dist/_redirects (genaue Pfade, query, force).
  - /seite findet seite.html, unbekannte Pfade liefern 404.html mit Status 404.
  - Die CSP geht unverändert hinaus, nur ohne "upgrade-insecure-requests" (lokal kein https).
Functions laufen hier NICHT (die Newsletter-Anmeldung scheitert lokal).
Nur auf 127.0.0.1 erreichbar, liest nur in dist/. Selbsttest: python3 tools/serve_test.py

Aufruf:  python3 tools/build.py && python3 tools/serve.py [--port 8760]
Solange die Musterkennung eingetragen ist: WORKUVISION_LOKAL=1 python3 tools/build.py
Nur Python-Standardbibliothek (tomllib ab Python 3.11).
"""
import argparse
import errno
import mimetypes
import posixpath
import re
import sys
import tomllib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"

mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("text/yaml", ".yml")


def lade_regeln():
    cfg = tomllib.loads((ROOT / "netlify.toml").read_text(encoding="utf-8"))
    header = [(h["for"], h.get("values", {})) for h in cfg.get("headers", [])]
    weiter = []
    # Netlify wertet _redirects vor netlify.toml aus.
    datei = DIST / "_redirects"
    if datei.is_file():
        for zeile in datei.read_text(encoding="utf-8").splitlines():
            teile = zeile.split()
            if len(teile) < 2 or zeile.lstrip().startswith("#"):
                continue
            status = teile[2] if len(teile) > 2 else "301"
            weiter.append({"from": teile[0], "to": teile[1], "status": int(status.rstrip("!")),
                           "force": status.endswith("!"), "query": {}})
    for r in cfg.get("redirects", []):
        weiter.append({"from": r["from"], "to": r["to"], "status": int(r.get("status", 301)),
                       "force": bool(r.get("force", False)), "query": r.get("query", {})})
    return header, weiter


def passt(muster: str, pfad: str) -> bool:
    regex = "".join(".*" if z == "*" else re.escape(z) for z in muster)
    return re.fullmatch(regex, pfad) is not None


def ohne_https_zwang(csp: str) -> str:
    """Ohne https böge diese Anweisung in manchen Browsern (Safari) alle Unterabrufe auf https um."""
    return csp.replace("; upgrade-insecure-requests", "")


def finde_datei(pfad: str):
    """Wie Netlify: /x → x, x.html, x/index.html. Erwartet den Pfad aus normalisiere()."""
    if "/." in pfad:  # versteckte Dateien
        return None
    rel = pfad.lstrip("/")
    kandidaten = [rel, posixpath.join(rel, "index.html")]
    if rel and not rel.endswith("/"):
        kandidaten.append(rel + ".html")
    for kandidat in kandidaten:
        datei = (DIST / kandidat).resolve()  # folgt Verknüpfungen, deshalb erst danach prüfen
        if DIST.resolve() in datei.parents and datei.is_file():
            return datei
    return None


def normalisiere(ziel: str):
    """Anfrageziel → (Pfad, Abfrageteil) oder None. Alles Weitere sieht nur den aufgelösten Pfad.

    Nicht urlsplit: das läse "//name" als Rechnernamen.
    """
    roh, _, query = ziel.split("#", 1)[0].partition("?")
    pfad = unquote(roh)
    if not roh.startswith("/") or "\0" in pfad:
        return None
    glatt = "/" + posixpath.normpath(pfad).lstrip("/")
    return glatt + ("/" if pfad.endswith("/") and glatt != "/" else ""), query


class Handler(BaseHTTPRequestHandler):
    header_regeln = []
    weiterleitungen = []
    leise = False

    def log_message(self, fmt, *args):
        if not self.leise:
            sys.stderr.write("%s %s\n" % (self.command, fmt % args))

    def header_fuer(self, pfad: str) -> dict:
        werte = {}
        for muster, eintraege in self.header_regeln:
            if passt(muster, pfad):
                for name, wert in eintraege.items():
                    wert = " ".join(str(wert).split())
                    if name == "Content-Security-Policy":
                        wert = ohne_https_zwang(wert)
                    werte[name] = f"{werte[name]}, {wert}" if name in werte else wert
        return werte

    def weiterleitung(self, pfad: str, query: dict, datei):
        norm = pfad.rstrip("/") or "/"
        for r in self.weiterleitungen:
            if (r["from"].rstrip("/") or "/") != norm:
                continue
            if datei is not None and not r["force"]:
                continue  # ohne force gewinnt bei Netlify die vorhandene Datei
            ziel = r["to"]
            ok = True
            for name, platzhalter in r["query"].items():
                if name not in query:
                    ok = False
                    break
                ziel = ziel.replace(platzhalter, query[name][0])
            if ok:
                return r["status"], ziel
        return None

    def do_HEAD(self):
        self.antworte(ohne_inhalt=True)

    def do_GET(self):
        self.antworte()

    def antworte(self, ohne_inhalt=False):
        teile = normalisiere(self.path)
        if teile is None:
            return self.send_error(400)
        pfad, query = teile[0], parse_qs(teile[1])
        datei = finde_datei(pfad)
        ziel = self.weiterleitung(pfad, query, datei)
        if ziel:
            self.send_response(ziel[0])
            self.send_header("Location", ziel[1])
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        status = 200
        if datei is None:
            status, datei = 404, DIST / "404.html"
        inhalt = datei.read_bytes() if datei.is_file() else b"Not found"
        typ = mimetypes.guess_type(datei.name)[0] or "application/octet-stream"
        if typ.startswith("text/") or typ in ("application/json", "application/javascript", "image/svg+xml"):
            typ += "; charset=utf-8"
        self.send_response(status)
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(inhalt)))
        kopf = self.header_fuer(pfad)
        if not any(n.lower() == "cache-control" for n in kopf):
            kopf["Cache-Control"] = "public, max-age=0, must-revalidate"  # Netlify-Standard
        for name, wert in kopf.items():
            self.send_header(name, wert)
        self.end_headers()
        if not ohne_inhalt:
            self.wfile.write(inhalt)


def starte(port=None, leise=False, start=8760):
    """Bindet sofort und gibt (Server, Port) zurück. Ohne `port` der erste freie ab `start`.

    Kein vorheriges Ausprobieren: Zwischen Probe und Start könnte ein anderer Server den Port nehmen.
    """
    if not DIST.is_dir():
        raise SystemExit("dist/ fehlt. Zuerst: python3 tools/build.py")
    Handler.header_regeln, Handler.weiterleitungen = lade_regeln()
    Handler.leise = leise
    for kandidat in [port] if port else range(start, start + 200):
        try:
            return ThreadingHTTPServer(("127.0.0.1", kandidat), Handler), kandidat
        except OSError as e:
            if e.errno != errno.EADDRINUSE:
                raise
    raise SystemExit(f"Port {port} ist belegt." if port else f"Kein freier Port ab {start}.")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=None, help="Standard: erster freier Port ab 8760")
    args = ap.parse_args()
    server, port = starte(args.port)
    print(f"dist/ unter http://127.0.0.1:{port}/  (Strg+C beendet)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
