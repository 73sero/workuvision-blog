#!/usr/bin/env python3
"""Findet Bilder unter img/, auf die nichts mehr verweist.

Als Verweis zählt jeder Pfad "img/…" in content.json, in allen HTML-Seiten
(auch artikel/), in css/, js/, admin/, llms.txt, robots.txt sowie in den
Bot-Skripten unter scripts/ (dort stehen feste Pfade für Ersatzbilder).

Aufruf:
  python3 tools/verwaiste_bilder.py            # nur auflisten
  python3 tools/verwaiste_bilder.py --loeschen # auflisten und löschen

Für img/articles/ räumt scripts/generate_seo_pages.py bei jedem Bot-Lauf
selbst auf; dieses Werkzeug ist für die Prüfung von Hand.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "img"
BILD = {".jpg", ".jpeg", ".png", ".webp", ".svg", ".gif", ".avif", ".ico"}
# Bleiben immer liegen, auch ohne Verweis (App-Icon-Familie neben icon-192/apple-touch-icon).
GESCHUETZT = {"img/icon-512.png"}
VERWEIS = re.compile(r"img/[A-Za-z0-9_\-./%]+")


def quellen():
    yield ROOT / "content.json"
    for name in ("llms.txt", "robots.txt", "sitemap.xml"):
        yield ROOT / name
    yield from ROOT.glob("*.html")
    for ordner, muster in (("artikel", "*.html"), ("css", "*.css"), ("js", "*.js"),
                           ("admin", "*"), ("scripts", "*.py"), ("netlify", "**/*.js")):
        yield from (ROOT / ordner).glob(muster)


def main() -> int:
    loeschen = "--loeschen" in sys.argv[1:]
    verwendet = set()
    for q in quellen():
        if not q.is_file():
            continue
        for treffer in VERWEIS.findall(q.read_text(encoding="utf-8", errors="replace")):
            verwendet.add(treffer.rstrip(".").split("?")[0])
    alle = sorted(p for p in IMG.rglob("*") if p.is_file() and p.suffix.lower() in BILD)
    verwaist = [p for p in alle
                if str(p.relative_to(ROOT)) not in verwendet and str(p.relative_to(ROOT)) not in GESCHUETZT]
    groesse = sum(p.stat().st_size for p in verwaist)
    print(f"{len(alle)} Bilder unter img/, davon {len(verwaist)} ohne Verweis ({groesse / 1024 / 1024:.1f} MB):")
    for p in verwaist:
        print(f"  {p.relative_to(ROOT)}")
    if loeschen:
        for p in verwaist:
            p.unlink()
        print(f"{len(verwaist)} Dateien gelöscht.")
    elif verwaist:
        print("Nichts gelöscht. Mit --loeschen entfernen.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
