#!/usr/bin/env python3
"""Baut den Ausgabeordner dist/ für Netlify (netlify.toml: publish = "dist").

Kopiert ausschließlich eine Positivliste. Alles, was hier nicht steht, wird
nicht veröffentlicht: README, HANDOFF, scripts/, tools/, .github/, netlify/
(Quelltext der Functions), posts/ usw. Nur Python-Standardbibliothek.

Aufruf:  python3 tools/build.py
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"

# Einzelne Dateien im Wurzelordner. Fehlt eine Pflichtdatei, bricht der Build ab.
PFLICHT = [
    "index.html", "archiv.html", "artikel.html", "impressum.html", "datenschutz.html",
    "newsletter-bestaetigt.html", "404.html", "content.json", "robots.txt",
    "sitemap.xml", "llms.txt", "favicon.ico",
]
# Werden mitgenommen, wenn vorhanden.
OPTIONAL = ["_redirects", "_headers", "site.webmanifest", "manifest.json"]
# Bestätigungsdateien der Google Search Console (google<kennung>.html), falls je eine angelegt wird.
OPTIONAL_MUSTER = ["google*.html"]

# Ordner: Name -> erlaubte Endungen (klein). Andere Dateien darin werden übersprungen.
ORDNER = {
    "artikel": {".html"},
    "img": {".jpg", ".jpeg", ".png", ".webp", ".svg", ".gif", ".ico", ".avif"},
    "fonts": {".woff2", ".woff"},
    "css": {".css"},
    "js": {".js"},
    # Decap CMS (index.html + config.yml). Bleibt, solange offen ist, ob der Kunde es nutzt.
    "admin": {".html", ".yml"},
}

KOMMENTAR = re.compile(r"<!--(?!\[if).*?-->", re.DOTALL)


def kopiere_datei(quelle: Path, ziel: Path) -> None:
    ziel.parent.mkdir(parents=True, exist_ok=True)
    if quelle.suffix == ".html" and quelle.parent.name != "admin":
        # Interne Vermerke (Vorlagen-Hinweise, AUTO-Marken) nicht ausliefern.
        text = KOMMENTAR.sub("", quelle.read_text(encoding="utf-8"))
        text = re.sub(r"\n[ \t]*\n(?:[ \t]*\n)+", "\n\n", text)
        ziel.write_text(text, encoding="utf-8")
    else:
        shutil.copy2(quelle, ziel)


def main() -> int:
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()

    fehlend = [n for n in PFLICHT if not (ROOT / n).is_file()]
    if fehlend:
        print("FEHLER: Pflichtdateien fehlen: " + ", ".join(fehlend), file=sys.stderr)
        return 1

    anzahl = 0
    dateien = [ROOT / n for n in PFLICHT] + [ROOT / n for n in OPTIONAL if (ROOT / n).is_file()]
    for muster in OPTIONAL_MUSTER:
        dateien += sorted(p for p in ROOT.glob(muster) if p.is_file())
    for quelle in dateien:
        kopiere_datei(quelle, DIST / quelle.name)
        anzahl += 1

    uebersprungen = []
    for name, endungen in ORDNER.items():
        ordner = ROOT / name
        if not ordner.is_dir():
            if name == "admin":
                continue
            print(f"FEHLER: Ordner fehlt: {name}/", file=sys.stderr)
            return 1
        for quelle in sorted(ordner.rglob("*")):
            if not quelle.is_file():
                continue
            rel = quelle.relative_to(ROOT)
            if quelle.name.startswith(".") or quelle.suffix.lower() not in endungen:
                uebersprungen.append(str(rel))
                continue
            kopiere_datei(quelle, DIST / rel)
            anzahl += 1

    groesse = sum(p.stat().st_size for p in DIST.rglob("*") if p.is_file())
    print(f"dist/ gebaut: {anzahl} Dateien, {groesse / 1024 / 1024:.1f} MB")
    for rel in uebersprungen:
        print(f"  übersprungen (Endung nicht auf der Liste): {rel}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
