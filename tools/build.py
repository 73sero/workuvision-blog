#!/usr/bin/env python3
"""Baut den Ausgabeordner dist/ für Netlify (netlify.toml: publish = "dist").

Kopiert ausschließlich eine Positivliste. Alles, was hier nicht steht, wird
nicht veröffentlicht: README, HANDOFF, scripts/, tools/, .github/, netlify/
(Quelltext der Functions), posts/ usw. Nur Python-Standardbibliothek.

Bricht ab, solange in js/einwilligung.config.js keine echte Mess-ID steht (siehe mess_id_fehler).

Aufruf:  python3 tools/build.py
         WORKUVISION_LOKAL=1 python3 tools/build.py   nur zum Prüfen auf dem eigenen Rechner
"""
import os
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

# Einwilligungs-Modul: liegt in css/ und js/ und wird mit den Ordnern kopiert, muss aber vollständig sein.
MODUL = ["css/einwilligung.css", "js/einwilligung.config.js", "js/einwilligung.js", "js/einwilligung.seite.js"]
MUSTERKENNUNG = "G-MUSTER0000"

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


def mess_id_fehler() -> str:
    """Leer, wenn js/einwilligung.config.js eine echte Mess-ID nennt, sonst der Grund.

    Netlify baut bei jedem Push auf main, auch bei denen des Bots, und veröffentlicht das Ergebnis
    sofort. Eine Seite mit Musterkennung darf nicht ausgeliefert werden: Sie fragte Besucher nach
    einer Einwilligung und schickte ihre Daten an eine Kennung, die uns nicht gehört. Bricht der Bau
    ab, bleibt bei Netlify die letzte veröffentlichte Fassung stehen.
    """
    text = (ROOT / "js" / "einwilligung.config.js").read_text(encoding="utf-8")
    treffer = re.search(r"^\s*ga4:\s*(['\"])(.*?)\1", text, re.MULTILINE)
    kennung = treffer.group(2) if treffer else ""
    if kennung == MUSTERKENNUNG:
        return f"js/einwilligung.config.js enthält noch die Musterkennung {MUSTERKENNUNG}"
    if not re.fullmatch(r"G-[A-Z0-9]{6,}", kennung):
        return f"js/einwilligung.config.js: ga4 ist keine Mess-ID: {kennung!r}"
    return ""


def main() -> int:
    fehlend = [n for n in PFLICHT + MODUL if not (ROOT / n).is_file()]
    if fehlend:
        print("FEHLER: Pflichtdateien fehlen: " + ", ".join(fehlend), file=sys.stderr)
        return 1

    grund = mess_id_fehler()
    if grund:
        # Schalter nur für lokale Prüfungen (Server, Browsertest). Er ist in netlify.toml nicht gesetzt und
        # gehört auch nicht in die Umgebungsvariablen bei Netlify; dort (NETLIFY=true) wirkt er ohnehin nicht.
        if os.environ.get("WORKUVISION_LOKAL") != "1" or os.environ.get("NETLIFY"):
            print(f"ABBRUCH: {grund}.\n"
                  "Vor der Veröffentlichung die echte Mess-ID eintragen (HANDOFF.md, „Statistik und Einwilligung“).\n"
                  "Nur zum Prüfen auf dem eigenen Rechner: WORKUVISION_LOKAL=1 python3 tools/build.py", file=sys.stderr)
            return 1
        print(f"NUR LOKAL, nicht veröffentlichen: {grund}.")

    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()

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
