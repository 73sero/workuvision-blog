#!/usr/bin/env python3
"""Kleiner lokaler Server für dist/ mit den Headern und Weiterleitungen aus netlify.toml.

Bildet Netlify nur so weit nach, wie es zum Prüfen nötig ist:
  - Header-Regeln ([[headers]]): "*" passt auf beliebige Zeichen. Setzen mehrere
    passende Regeln denselben Header, werden die Werte mit Komma verbunden
    (der ungünstige Fall; so fällt eine doppelte CSP hier sofort auf).
  - Weiterleitungen aus netlify.toml und dist/_redirects (genaue Pfade, query, force).
  - /seite findet seite.html, unbekannte Pfade liefern 404.html mit Status 404.
Functions laufen hier NICHT (die Newsletter-Anmeldung antwortet lokal mit 404).

Aufruf:  python3 tools/build.py && python3 tools/serve.py [--port 8760]
Nur Python-Standardbibliothek (tomllib ab Python 3.11).
"""
import argparse
import mimetypes
import re
import socket
import sys
import tomllib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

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


def finde_datei(pfad: str):
    """Wie Netlify: /x → x, x.html, x/index.html."""
    rel = unquote(pfad).lstrip("/")
    ziel = (DIST / rel).resolve()
    if DIST.resolve() not in ziel.parents and ziel != DIST.resolve():
        return None
    for kandidat in (ziel, ziel / "index.html", ziel.with_name(ziel.name + ".html") if rel and not rel.endswith("/") else None):
        if kandidat and kandidat.is_file():
            return kandidat
    return None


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
        teile = urlsplit(self.path)
        pfad, query = teile.path, parse_qs(teile.query)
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


def freier_port(start: int = 8760) -> int:
    for port in range(start, start + 200):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise RuntimeError("kein freier Port ab %d" % start)


def starte(port=None, leise=False):
    if not DIST.is_dir():
        raise SystemExit("dist/ fehlt. Zuerst: python3 tools/build.py")
    Handler.header_regeln, Handler.weiterleitungen = lade_regeln()
    Handler.leise = leise
    port = port or freier_port()
    return ThreadingHTTPServer(("127.0.0.1", port), Handler), port


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=None, help="Standard: erster freier Port ab 8760")
    args = ap.parse_args()
    server, port = starte(args.port)
    print(f"dist/ unter http://localhost:{port}/  (Strg+C beendet)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
