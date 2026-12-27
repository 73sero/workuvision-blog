"""Generiert die Ticker-Items in content.json aus aktuellen Inhalten:
- die letzten 5 Artikel-Titel (gekürzt)
- Bayerns nächster BL-Gegner aus OpenLigaDB (wenn binnen 7 Tagen)
- 1-2 fixe Brand-Items
"""
import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT_FILE = ROOT / "content.json"

UA = "Mozilla/5.0 (Workuvision-Bot)"


def fetch_json(url, timeout=15):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read())
    except Exception as e:
        print(f"  ⚠️  {url} nicht ladbar: {e}")
        return None


def shorten(title, limit=85):
    if len(title) <= limit:
        return title
    return title[:limit - 1].rstrip(" ,;:.-—") + "…"


def saison_startjahr(now=None):
    """Startjahr der laufenden Saison (OpenLigaDB benennt Saisons danach).

    Die Saison beginnt im Juli: ab Juli gilt das laufende Jahr, davor das Vorjahr.
    Vorher stand hier fest 2025; damit lief der Bot nach dem Saisonwechsel ins Leere.
    """
    now = now or datetime.now(timezone.utc)
    return now.year if now.month >= 7 else now.year - 1


def wettbewerbe(saison=None):
    """OpenLigaDB-Adressen der Wettbewerbe, in denen Bayern spielt."""
    s = saison or saison_startjahr()
    base = "https://api.openligadb.de/getmatchdata"
    return [
        (f"{base}/bl1/{s}", "Bundesliga"),
        (f"{base}/ucl/{s}", "Champions League"),
        (f"{base}/ucl{s}/{s}", "Champions League"),
        (f"{base}/dfb/{s}", "DFB-Pokal"),
    ]


def get_next_match_blurb():
    """Wenn ein Bayern-Spiel in den nächsten 7 Tagen ist: Ticker-Text bauen.
    Fragt mehrere Wettbewerbe ab (Bundesliga, CL, DFB-Pokal) damit auch
    CL-Halbfinale & Co. erkannt werden, nicht nur Liga-Spiele.
    """
    competitions = wettbewerbe()
    all_matches = []
    for url, comp_label in competitions:
        data = fetch_json(url)
        if data and isinstance(data, list):
            for m in data:
                m["_competition"] = comp_label
                all_matches.append(m)

    if not all_matches:
        return None

    now = datetime.now(timezone.utc)
    next_match = None
    for m in all_matches:
        if m.get("matchIsFinished"):
            continue
        t1 = (m.get("team1") or {}).get("teamName", "").lower()
        t2 = (m.get("team2") or {}).get("teamName", "").lower()
        if "bayern" not in t1 and "bayern" not in t2:
            continue
        dt_str = m.get("matchDateTime") or m.get("matchDateTimeUTC")
        if not dt_str:
            continue
        try:
            match_dt = datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
            if match_dt.tzinfo is None:
                match_dt = match_dt.replace(tzinfo=timezone.utc)
        except Exception:
            continue
        delta = (match_dt - now).total_seconds()
        if delta < 0 or delta > 7 * 86400:
            continue
        if not next_match or match_dt < next_match[1]:
            next_match = (m, match_dt)
    if not next_match:
        return None
    m, match_dt = next_match
    is_home = "bayern" in (m.get("team1") or {}).get("teamName", "").lower()
    opp = (m.get("team2") if is_home else m.get("team1")) or {}
    opp_name = opp.get("shortName") or opp.get("teamName") or "TBD"
    delta = (match_dt - now).total_seconds()
    days = int(delta // 86400)
    hours = int((delta - days*86400) // 3600)
    if days == 0:
        when = "heute" if hours <= 12 else "heute Abend"
    elif days == 1:
        when = "morgen"
    else:
        when = f"in {days} Tagen"
    prefix = "Heim gegen" if is_home else "Auswärts bei"
    # Wettbewerb dazu wenn nicht Bundesliga
    comp = m.get("_competition", "")
    comp_suffix = f" ({comp})" if comp and comp != "Bundesliga" else ""
    return f"{prefix} {opp_name} {when}{comp_suffix} — alle Augen auf den FCB"


def main():
    if not CONTENT_FILE.exists():
        print("Keine content.json — Skip.")
        return
    with CONTENT_FILE.open("r", encoding="utf-8") as f:
        content = json.load(f)

    items = []

    blurb = get_next_match_blurb()
    if blurb:
        items.append(blurb)
        print(f"  + Spiel-Blurb: {blurb}")

    articles = content.get("articles", [])
    sorted_articles = sorted(articles, key=lambda a: a.get("date", ""), reverse=True)
    for a in sorted_articles[:5]:
        title = a.get("title")
        if not title:
            continue
        items.append(shorten(title))

    items.append("Mia san Mia · Workuvision — Bayern-Content ohne Filter")
    items.append("Folge @workuvision auf TikTok, Instagram & YouTube")

    if len(items) < 6:
        items.extend([
            f"FC Bayern München · Saison {saison_startjahr()}/{(saison_startjahr() + 1) % 100:02d}",
            "Workuvision · Taktik · Reaktionen · Transfer-News",
        ])

    content["ticker"] = items
    content["lastUpdated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")

    with CONTENT_FILE.open("w", encoding="utf-8") as f:
        json.dump(content, f, ensure_ascii=False, indent=2)

    print(f"✓ Ticker mit {len(items)} Items aktualisiert.")


if __name__ == "__main__":
    main()
