#!/usr/bin/env python3
"""Selbsttest für tools/serve.py: Alles außerhalb von dist/ bleibt unerreichbar.

Startet den Server auf einem freien Port und schickt die Anfragezeilen roh über einen Socket,
damit kein Client den Pfad vorher glättet. Braucht ein gebautes dist/ (tools/build.py).

Aufruf:  python3 tools/serve_test.py      (Rückgabewert 0 = alles in Ordnung)
"""
import socket
import sys
import threading

sys.dont_write_bytecode = True
import serve  # noqa: E402

REPO = serve.ROOT.name

# Anfrageziel -> erlaubte Statuswerte
FAELLE = [
    ("/HANDOFF.md", {404}),
    ("/%2FHANDOFF.md", {404}),
    ("//HANDOFF.md", {404}),
    ("/tools/build.py", {404}),
    ("/scripts/aggregate_news.py", {404}),
    ("/../HANDOFF.md", {404}),
    ("/%2e%2e/HANDOFF.md", {404}),
    ("/css/../../HANDOFF.md", {404}),
    ("/css/..%2f..%2fHANDOFF.md", {404}),
    ("/../../" + REPO + "/HANDOFF.md", {404}),
    ("/../impressum", {301}),  # aufgelöst /impressum, nicht die Quelldatei neben dist/
    ("/../dist-anders", {404}),
    ("/.gitignore", {404}),
    ("/%2F.git/HEAD", {404}),
    ("/../.git/HEAD", {404}),
    ("/index.html%00", {400}),
    ("tools/build.py", {400}),
    ("../" + REPO + "/HANDOFF.md", {400}),
    ("/", {200}),
    ("//", {200}),
    ("/index.html", {200}),
    ("/index.html?v=1", {200}),
    ("/css/recht.css", {200}),
    ("/js/einwilligung.js", {200}),
    ("/js/einwilligung.config.js", {200}),
    ("/admin/", {200}),
    ("/archiv", {301}),
]


def status(port, ziel):
    with socket.create_connection(("127.0.0.1", port), timeout=5) as s:
        s.sendall(f"GET {ziel} HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n".encode())
        antwort = b""
        while teil := s.recv(65536):
            antwort += teil
    zeile = antwort.split(b"\r\n", 1)[0].split()
    return int(zeile[1]) if len(zeile) > 1 else 0


def main():
    server, port = serve.starte(leise=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    fehler = 0
    try:
        adresse = server.server_address[0]
        fehler += adresse != "127.0.0.1"
        print(f"{'OK    ' if adresse == '127.0.0.1' else 'FEHLER'} lauscht nur auf 127.0.0.1: {adresse}")
        for ziel, erlaubt in FAELLE:
            ist = status(port, ziel)
            ok = ist in erlaubt
            fehler += not ok
            print(f"{'OK    ' if ok else 'FEHLER'} {ziel!r}: {ist}")
    finally:
        server.shutdown()
        server.server_close()
    print(f"\n{fehler} FEHLER" if fehler else "\nAlles in Ordnung.")
    return 1 if fehler else 0


if __name__ == "__main__":
    sys.exit(main())
