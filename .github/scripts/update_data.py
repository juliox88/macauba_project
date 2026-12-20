#!/usr/bin/env python3
"""
Atualiza data/meta_data.json 2x ao dia combinando 3 fontes oficiais/comunitárias:
  1. Egman Events (APIs públicas):
     - https://deckbuilder.egmanevents.com/api/tournaments/optcg
     - https://deckbuilder.egmanevents.com/api/cards/optcg
  2. OPlayTCG (APIs e páginas SSR públicas — zero login):
     - https://oplaytcg.com/api/meta/slice/en/fmt/ranked  (2,6M+ jogos OP18)
     - https://oplaytcg.com/en/events                    (torneios novos deduplicados)
  3. TCG Matchmaking (opcional via secret TCGMATCHMAKING_STORAGE_STATE):
     - https://stats.tcgmatchmaking.com/matchups         (LW - Standard)

Regras de segurança:
  - Só grava data/meta_data.json se Egman Events E OPlayTCG forem coletados com sucesso.
  - Se TCGMATCHMAKING_STORAGE_STATE não estiver configurado ou expirar, preserva
    a última matriz TCG Matchmaking válida existente em data/meta_data.json.
  - Gravação atômica via arquivo temporário + os.replace().
"""

from __future__ import annotations

import html as html_lib
import json
import os
import re
import sys
import tempfile
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import requests

ROOT = Path(__file__).resolve().parents[2]
DATA_PATH = ROOT / "data" / "meta_data.json"
FORMAT_CODE = os.environ.get("OPTCG_FORMAT", "OP18")

EGMAN_BASE = "https://deckbuilder.egmanevents.com"
EGMAN_IMAGE_BASE = "https://img.egmanevents.com/optcg/"
EGMAN_API_TOURNAMENTS = f"{EGMAN_BASE}/api/tournaments/optcg"
EGMAN_API_CARDS = f"{EGMAN_BASE}/api/cards/optcg"

OPLAY_BASE = "https://oplaytcg.com"
OPLAY_API_FMT_RANKED = f"{OPLAY_BASE}/api/meta/slice/en/fmt/ranked"
OPLAY_EVENTS_URL = f"{OPLAY_BASE}/en/events"
TCGM_MATCHUPS_URL = "https://stats.tcgmatchmaking.com/matchups"

BRT = timezone(timedelta(hours=-3))
HEADERS = {"User-Agent": "MacaubaTCG-MetaAnalytics-Updater/4.0 (+https://github.com/juliox88/macauba_project)"}
COLOR_SHORT = {"Red": "R", "Blue": "U", "Green": "G", "Yellow": "Y", "Purple": "P", "Black": "B"}
REGIONAL_RE = re.compile(r"regional|treasure\s*cup|championship|チャンピオンシップ|osaka\s*cs|エリア大会", re.IGNORECASE)
DEDUP_STOPWORDS = re.compile(r"\b(one|piece|bandai|card|games|fest|championship|championships|season|26-27|december|november|2026|the|in|at|of|and|offline|online|1on1|presents|events|event|regional|regionals|flagship|battle|ex)\b")


def now_brt() -> datetime:
    return datetime.now(BRT)


def fmt_brt(dt: datetime) -> str:
    return dt.strftime("%d/%m/%Y às %H:%M")


def short_colors(cols: Any) -> str:
    if isinstance(cols, list) and cols:
        return "".join(COLOR_SHORT.get(str(x), str(x)[:1]) for x in cols)
    return "—"


def classify_event(event_type: str, tournament_name: str) -> str:
    et = (event_type or "").strip().lower()
    if et == "unofficial event":
        return "comunidade"
    if et == "small official event":
        return "oficial"
    if et == "large official event":
        return "regional" if REGIONAL_RE.search(tournament_name or "") else "oficial"
    return "comunidade"


def parse_egman_deck_url(url: str, leader_code: str) -> dict[str, int]:
    if not url or not isinstance(url, str):
        return {}
    deck_param = parse_qs(urlparse(url).query).get("deck", [""])[0]
    if not deck_param:
        return {}
    cards: dict[str, int] = {}
    for token in deck_param.split(","):
        if ":" not in token:
            continue
        cid, raw_qty = token.split(":", 1)
        cid = cid.strip()
        try:
            qty = int(raw_qty.strip())
        except ValueError:
            continue
        if cid and cid != leader_code and qty > 0:
            cards[cid] = cards.get(cid, 0) + qty
    return cards


def norm_tokens(name: str) -> set[str]:
    clean = re.sub(r"[^a-z0-9\u3040-\u9fff]+", " ", (name or "").lower())
    clean = DEDUP_STOPWORDS.sub(" ", clean)
    return {tok for tok in clean.split() if len(tok) >= 2}


def is_same_event(ev_a: dict[str, Any], ev_b: dict[str, Any]) -> bool:
    try:
        da = date.fromisoformat(str(ev_a["date"])[:10])
        db = date.fromisoformat(str(ev_b["date"])[:10])
        if abs((da - db).days) > 2:
            return False
    except Exception:
        return False
    ta, tb = norm_tokens(ev_a["name"]), norm_tokens(ev_b["name"])
    if not ta or not tb:
        return False
    overlap = ta & tb
    return len(overlap) >= 2 or (len(overlap) >= 1 and min(len(ta), len(tb)) == 1)


def fetch_source1_egman(fmt: str = FORMAT_CODE) -> dict[str, Any]:
    r_t = requests.get(EGMAN_API_TOURNAMENTS, headers=HEADERS, timeout=60)
    r_t.raise_for_status()
    r_c = requests.get(EGMAN_API_CARDS, headers=HEADERS, timeout=45)
    r_c.raise_for_status()
    t_raw, c_raw = r_t.json(), r_c.json()
    if not isinstance(t_raw, list) or not isinstance(c_raw, list):
        raise RuntimeError("Schema inesperado nas APIs do Egman Events.")
    cards_db = {str(c["card_code"]).strip(): c for c in c_raw if isinstance(c, dict) and c.get("card_code")}
    filtered = [
        t for t in t_raw
        if isinstance(t, dict)
        and str(t.get("set_group") or "").strip().upper() == fmt.upper()
        and str(t.get("event_type") or "").strip() in ("Large Official Event", "Small Official Event", "Unofficial Event")
    ]
    if not filtered:
        raise RuntimeError(f"Nenhum torneio encontrado no Egman Events para {fmt}.")
    return {"tournaments_raw": filtered, "cards_db": cards_db}


def fetch_oplay_meta() -> dict[str, Any]:
    r = requests.get(OPLAY_API_FMT_RANKED, headers=HEADERS, timeout=45)
    r.raise_for_status()
    raw = r.json()
    if not isinstance(raw, dict) or not raw.get("slice", {}).get("leaders"):
        raise RuntimeError("Schema inesperado em OPlayTCG /api/meta/slice/en/fmt/ranked.")
    return raw


def parse_oplay_event_page(event_id: str, name: str, event_date: str, players: int | None) -> dict[str, Any]:
    url = f"{OPLAY_BASE}/en/events/{event_id}"
    r = requests.get(url, headers=HEADERS, timeout=30)
    r.raise_for_status()
    h = r.text
    is_team = "3on3" in name.lower() or "does not publish decklists for team" in h.lower()
    results = []
    if not is_team:
        parts = re.split(r'<a[^>]*href="(/en/deck-builder\?d=[^"]+)"[^>]*>', h)
        p = 1
        for i in range(0, len(parts) - 2, 2):
            if p > 8:
                break
            before, db_path, after = parts[i], parts[i + 1], parts[i + 2]
            m_head = re.findall(
                r'font-semibold leading-tight text-\[var\(--text\)\]">([^<]+)</span>.*?<span class="shrink-0">([A-Z0-9]+-\d{3})</span>',
                before,
                re.DOTALL,
            )
            if not m_head:
                continue
            player_name = html_lib.unescape(m_head[-1][0].strip())
            leader_code = m_head[-1][1].strip()
            deck: dict[str, int] = {}
            ul_s = after.find("<ul")
            ul_e = after.find("</ul>", ul_s) if ul_s >= 0 else -1
            if ul_s >= 0 and ul_e > ul_s:
                ul_html = after[ul_s:ul_e]
                for cid, qty_s in re.findall(r'alt="[^"]*\(([A-Z0-9]+-\d{3})\)"[^>]*/>.*?×(?:<!--\s*-->)?(\d+)</span>', ul_html, re.DOTALL):
                    qty = int(qty_s)
                    if cid != leader_code and qty > 0:
                        deck[cid] = deck.get(cid, 0) + qty
            results.append({"placement": p, "player": player_name, "leader": leader_code, "url": f"{OPLAY_BASE}{db_path}", "deck": deck})
            p += 1
    return {
        "id": f"oplay-{event_id}", "name": name, "date": event_date, "format": FORMAT_CODE,
        "event_type": "Large Official Event", "category": classify_event("Large Official Event", name),
        "players": players, "bd_sum": 0, "bd_list": [], "results": results,
        "source_name": "OPlayTCG", "url": url,
    }


def fetch_oplay_new_events(existing_events: list[dict[str, Any]], cutoff_iso: str = "2026-11-13") -> list[dict[str, Any]]:
    r = requests.get(f"{OPLAY_EVENTS_URL}?format=Standard&days=90", headers=HEADERS, timeout=30)
    r.raise_for_status()
    h = r.text
    # Encontrar links /en/events/<id> com nome, data e contagem de jogadores
    cards = re.findall(
        r'href="/en/events/([A-Z0-9]{20,30})"[^>]*>(.*?)</a>',
        h,
        re.DOTALL,
    )
    seen: set[str] = set()
    added: list[dict[str, Any]] = []
    for eid, inner in cards:
        if eid in seen:
            continue
        seen.add(eid)
        text = html_lib.unescape(re.sub(r"<[^>]+>", " ", inner))
        text = re.sub(r"\s+", " ", text).strip()
        m_date = re.search(r"([A-Z][a-z]{2}\s+\d{1,2},\s+\d{4})", text)
        if not m_date:
            continue
        try:
            dt = datetime.strptime(m_date.group(1), "%b %d, %Y").date()
        except ValueError:
            continue
        iso = dt.isoformat()
        if iso < cutoff_iso:
            continue
        m_pl = re.search(r"([\d,]+)\s+players", text, re.IGNORECASE)
        players = int(m_pl.group(1).replace(",", "")) if m_pl else None
        name = text[:m_date.start()].strip()
        if not name or len(name) < 4:
            continue
        candidate = {"date": iso, "name": name}
        dup = next((e for e in existing_events if is_same_event(e, candidate)), None)
        if dup:
            if not dup.get("players") and players:
                dup["players"] = players
            continue
        try:
            added.append(parse_oplay_event_page(eid, name, iso, players))
        except Exception as exc:
            print(f"      Aviso: falha ao ler evento OPlayTCG {eid}: {exc}")
    return added


def fetch_tcgm_optional(existing: dict[str, Any] | None) -> dict[str, Any] | None:
    storage_env = os.environ.get("TCGMATCHMAKING_STORAGE_STATE", "").strip()
    if not storage_env:
        print("      Aviso: TCGMATCHMAKING_STORAGE_STATE não configurado; preservando snapshot TCGM existente.")
        return (existing or {}).get("matrices", {}).get("tcgm")

    from playwright.sync_api import sync_playwright

    fd, tmp_path = tempfile.mkstemp(suffix=".json")
    os.close(fd)
    tmp_file = Path(tmp_path)
    tmp_file.write_text(storage_env, encoding="utf-8")
    captured = None
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            ctx = browser.new_context(storage_state=str(tmp_file))
            page = ctx.new_page()

            def on_resp(resp: Any) -> None:
                nonlocal captured
                if "Stats_lw.json" in resp.url and resp.status == 200:
                    try:
                        captured = resp.json()
                    except Exception:
                        pass

            page.on("response", on_resp)
            page.goto(TCGM_MATCHUPS_URL, wait_until="networkidle", timeout=45000)
            if "/upgrade" in page.url:
                raise PermissionError("Sessão TCG Matchmaking expirada.")
            if captured is None:
                page.wait_for_timeout(3000)
            browser.close()
    except Exception as exc:
        print(f"      Aviso: falha ao atualizar TCG Matchmaking ({exc}); preservando snapshot existente.")
        return (existing or {}).get("matrices", {}).get("tcgm")
    finally:
        tmp_file.unlink(missing_ok=True)

    if not captured:
        return (existing or {}).get("matrices", {}).get("tcgm")
    leaders_dict = captured.get("leaders") or captured.get("data") or {}
    codes = list(leaders_dict.keys())[:20]
    wr_map, n_map, sp_map = {}, {}, {}
    for r in codes:
        mu = leaders_dict[r].get("matchups") or {}
        wr_map[r], n_map[r], sp_map[r] = {}, {}, {}
        for c in codes:
            cell = mu.get(c) or {}
            wr_map[r][c] = 50.0 if r == c else round(float(cell.get("winRate", 50.0)), 1)
            n_map[r][c] = int(cell.get("games", cell.get("total", 0)))
            fw, sw = cell.get("firstWR"), cell.get("secondWR")
            sp_map[r][c] = f"{round(float(fw)) if fw is not None else '–'}% / {round(float(sw)) if sw is not None else '–'}%"
    return {"label": "TCG Matchmaking", "codes": codes, "win_rate": wr_map, "games": n_map, "split_1st_2nd": sp_map}


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=".meta_tmp_", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp_name, path)
    except Exception:
        Path(tmp_name).unlink(missing_ok=True)
        raise


def main() -> int:
    existing = json.loads(DATA_PATH.read_text(encoding="utf-8")) if DATA_PATH.exists() else None

    print("[1/4] Coletando Egman Events (OP18 + catálogo de cartas)...")
    egman = fetch_source1_egman(FORMAT_CODE)
    cards_db = egman["cards_db"]
    print(f"      OK: {len(egman['tournaments_raw'])} torneios Egman, {len(cards_db)} cartas.")

    print("[2/4] Coletando OPlayTCG Meta Stats (2,6M+ jogos OP18)...")
    oplay = fetch_oplay_meta()
    print(f"      OK: {oplay['slice']['n']:,} partidas analisadas.")

    # Parsear Egman
    used_codes: set[str] = set()
    decklists_map: dict[str, list[dict[str, Any]]] = {}
    parsed_events: list[dict[str, Any]] = []

    for t in egman["tournaments_raw"]:
        tid = str(t.get("id") or "").strip()
        tname = str(t.get("tournament_name") or "").strip()
        tdate = str(t.get("start_date") or "")[:10]
        et = str(t.get("event_type") or "").strip()
        players = int(t["player_count"]) if isinstance(t.get("player_count"), (int, float)) and t["player_count"] > 0 else None
        bd_sum, bd_list = 0, []
        for entry in t.get("leader_breakdown") or []:
            if isinstance(entry, dict) and int(entry.get("count") or 0) > 0:
                code = entry.get("deck_type") or entry.get("leader")
                bd_list.append({"code": str(code).strip() if code else None, "count": int(entry["count"])})
                bd_sum += int(entry["count"])
        results, dl_arr = [], []
        for r in t.get("tournament_results") or []:
            lc = str(r.get("deck_type") or "").strip()
            if not lc:
                continue
            used_codes.add(lc)
            deck, used_url = {}, ""
            urls = r.get("deck_list_url") or []
            for u in ([urls] if isinstance(urls, str) else urls):
                cand = parse_egman_deck_url(u, lc)
                if cand:
                    deck, used_url = cand, u
                    break
            used_codes.update(deck.keys())
            results.append({"placement": int(r.get("placement") or 999), "player": str(r.get("player_name") or "").strip(), "leader": lc, "url": used_url, "deck": deck})
            dl_arr.append({"p": int(r.get("placement") or 999), "pl": str(r.get("player_name") or "").strip(), "l": lc, "u": used_url, "d": deck})
        decklists_map[tid] = dl_arr
        parsed_events.append({
            "id": tid, "name": tname, "date": tdate, "format": str(t.get("format") or FORMAT_CODE),
            "event_type": et, "category": classify_event(et, tname), "players": players,
            "bd_sum": bd_sum, "bd_list": bd_list, "results": results,
            "source_name": "Egman Events", "url": f"{EGMAN_BASE}/optcg/tournaments?format={FORMAT_CODE}&t={tid}",
        })

    print("[3/4] Deduplicando e importando torneios novos do OPlayTCG...")
    try:
        new_op = fetch_oplay_new_events(parsed_events)
        for ev in new_op:
            dl_arr = []
            for r in ev["results"]:
                used_codes.add(r["leader"])
                used_codes.update(r["deck"].keys())
                dl_arr.append({"p": r["placement"], "pl": r["player"], "l": r["leader"], "u": r["url"], "d": r["deck"]})
            decklists_map[ev["id"]] = dl_arr
            parsed_events.append(ev)
        print(f"      OK: +{len(new_op)} torneios novos do OPlayTCG (total: {len(parsed_events)}).")
    except Exception as exc:
        print(f"      Aviso: falha na aba de torneios OPlayTCG ({exc}); seguindo com {len(parsed_events)} torneios.")

    parsed_events.sort(key=lambda e: e["date"], reverse=True)

    print("[4/4] Atualizando TCG Matchmaking (opcional) e reconstruindo matrizes...")
    tcgm = fetch_tcgm_optional(existing)
    tcgm_codes = (tcgm or {}).get("codes", [])
    all_l_codes = list(tcgm_codes)
    for ev in parsed_events:
        for r in ev["results"]:
            if r["leader"] not in all_l_codes:
                all_l_codes.append(r["leader"])

    op_idx = {l["l"]: l for l in oplay["slice"]["leaders"] if l.get("l")}
    op_seats = {s[0]: int(s[1]) for s in oplay["slice"]["seats"]}
    op_total_seats = float(oplay["slice"]["n"] * 2)
    op_codes = [c for c in all_l_codes if c in op_idx]

    op_wr, op_n, op_sp, op_ov = {}, {}, {}, {}
    for r in op_codes:
        rl = op_idx[r]
        op_wr[r], op_n[r], op_sp[r] = {}, {}, {}
        m_by_o = {m["o"]: m for m in rl.get("m", [])}
        tg, tw, tgf, twf = int(rl["g"]), int(rl["w"]), int(rl["gf"]), int(rl["wf"])
        tgs, tws = tg - tgf, tw - twf
        op_ov[r] = {
            "wr": round((tw / tg) * 100, 1) if tg else 50.0,
            "first_wr": round((twf / tgf) * 100, 1) if tgf else None,
            "second_wr": round((tws / tgs) * 100, 1) if tgs else None,
            "games": tg,
            "meta_share_pct": round((op_seats.get(r, 0) / op_total_seats) * 100, 1),
        }
        for c in op_codes:
            mm = m_by_o.get(c)
            if not mm or int(mm["g"]) <= 0:
                continue
            mg, mw, mgf, mwf = int(mm["g"]), int(mm["w"]), int(mm["gf"]), int(mm["wf"])
            mgs, mws = mg - mgf, mw - mwf
            op_wr[r][c] = 50.0 if r == c else round((mw / mg) * 100, 1)
            op_n[r][c] = mg
            f_s = f"{round((mwf/mgf)*100)}%" if mgf else "–"
            s_s = f"{round((mws/mgs)*100)}%" if mgs else "–"
            op_sp[r][c] = f"{f_s} / {s_s}"

    comb_wr, comb_n, comb_sp, comb_ov = {}, {}, {}, {}
    twr = (tcgm or {}).get("win_rate", {})
    tn = (tcgm or {}).get("games", {})
    tsp = (tcgm or {}).get("split_1st_2nd", {})
    for r in op_codes:
        comb_wr[r], comb_n[r], comb_sp[r] = {}, {}, {}
        comb_ov[r] = op_ov[r]
        for c in op_codes:
            ho, ht = c in op_wr[r], r in twr and c in twr[r]
            if ho and ht:
                comb_wr[r][c] = round((op_wr[r][c] + twr[r][c]) / 2.0, 1)
                comb_n[r][c] = op_n[r][c] + int(tn[r][c])
                comb_sp[r][c] = op_sp[r][c]
            elif ho:
                comb_wr[r][c], comb_n[r][c], comb_sp[r][c] = op_wr[r][c], op_n[r][c], op_sp[r][c]
            elif ht:
                comb_wr[r][c], comb_n[r][c], comb_sp[r][c] = twr[r][c], int(tn[r][c]), tsp[r][c]

    def build_cat(label: str, subset: list[dict[str, Any]]) -> dict[str, Any]:
        stats: dict[str, dict[str, Any]] = defaultdict(lambda: {"tc": 0, "dl": 0, "titles": 0, "played": 0, "lists": []})
        t_out, tc_tot, dl_tot, pl_tot, bd_ev = [], 0, 0, 0, 0
        dates = sorted([e["date"] for e in subset if e["date"]])
        for ev in subset:
            if ev["bd_sum"] > 0:
                bd_ev += 1
                for b in ev["bd_list"]:
                    pl_tot += b["count"]
                    if b["code"]:
                        stats[b["code"]]["played"] += b["count"]
            ev_tc = ev_dl = 0
            w_code = w_name = None
            for r in ev["results"]:
                lc = r["leader"]
                s = stats[lc]
                ev_tc += 1; tc_tot += 1; s["tc"] += 1
                if r["placement"] == 1:
                    s["titles"] += 1; w_code = lc; w_name = (cards_db.get(lc) or {}).get("name") or lc
                if r["deck"]:
                    ev_dl += 1; dl_tot += 1; s["dl"] += 1; s["lists"].append(r["deck"])
            t_out.append({
                "id": ev["id"], "name": ev["name"], "date": ev["date"], "format": ev["format"],
                "event_type": ev["event_type"], "category": ev["category"], "players": ev["players"],
                "top_cut": ev_tc, "decklists": ev_dl, "winner_code": w_code, "winner_name": w_name,
                "source_name": ev["source_name"], "url": ev["url"],
            })
        top8 = sorted(stats.keys(), key=lambda c: -stats[c]["tc"])[:8]
        cards_by_l = {}
        for lc in top8:
            lists = stats[lc]["lists"]
            if not lists:
                continue
            tot = len(lists)
            dm: dict[str, Counter[int]] = defaultdict(Counter)
            for dl in lists:
                for cid, q in dl.items():
                    dm[cid][q] += 1
            ents = []
            for cid, ctr in dm.items():
                pres = sum(ctr.values())
                scp = sum(q * n for q, n in ctr.items())
                ge3 = sum(n for q, n in ctr.items() if q >= 3)
                pct, ge3_pct = round((pres / tot) * 100, 2), round((ge3 / tot) * 100, 2)
                d12 = ctr.get(1, 0) + ctr.get(2, 0)
                cat_c = "core" if ge3_pct > 75.0 else ("tech" if (25.0 <= pct <= 60.0 or d12 / tot >= 0.25) else "flex")
                ents.append({"code": cid, "name": (cards_db.get(cid) or {}).get("name") or cid, "lists": pres, "pct": pct, "avg_inc": round(scp / pres, 2), "dist": {str(k): v for k, v in sorted(ctr.items(), reverse=True)}, "category": cat_c})
            ents.sort(key=lambda x: (-x["pct"], x["code"]))
            cards_by_l[lc] = ents[:25]

        leaders_out = []
        l_keys = list(op_codes) + [c for c in sorted(stats.keys(), key=lambda x: -stats[x]["tc"]) if c not in op_codes]
        for c in l_keys:
            st = stats.get(c, {"tc": 0, "dl": 0, "titles": 0, "played": 0})
            ci = cards_db.get(c) or {}
            ov = comb_ov.get(c)
            leaders_out.append({
                "code": c, "name": ci.get("name") or c, "color": short_colors(ci.get("color")),
                "in_s1": c in stats, "in_s2": c in comb_wr, "in_top8": c in top8,
                "top_cut": st["tc"], "decklists": st["dl"], "titles": st["titles"], "played": st["played"],
                "meta_share_pct": round((st["tc"] / max(tc_tot, 1)) * 100, 2),
                "s2_overall_wr": ov["wr"] if ov else None,
                "s2_first_wr": ov["first_wr"] if ov else None,
                "s2_second_wr": ov["second_wr"] if ov else None,
                "s2_meta_share_pct": ov["meta_share_pct"] if ov else None,
                "cards": cards_by_l.get(c, []),
            })
        return {"label": label, "events_count": len(t_out), "top_cut_total": tc_tot, "decklists_total": dl_tot, "played_entries_total": pl_tot, "breakdown_events_count": bd_ev, "date_range": f"{dates[0]} a {dates[-1]}" if dates else "N/D", "leaders": leaders_out, "tournaments": t_out}

    cats = {
        "todos": build_cat("Todos os Torneios OP18", parsed_events),
        "comunidade": build_cat("Torneios de Comunidade (Não Oficiais)", [e for e in parsed_events if e["category"] == "comunidade"]),
        "oficial": build_cat("Torneios Oficiais", [e for e in parsed_events if e["category"] == "oficial"]),
        "regional": build_cat("Regional / Grandes Oficiais", [e for e in parsed_events if e["category"] == "regional"]),
    }

    sim_leaders = []
    for c in op_codes:
        ov, ci = op_ov[c], cards_db.get(c) or {}
        sim_leaders.append({
            "code": c, "name": ci.get("name") or c, "color": short_colors(ci.get("color")),
            "in_s1": False, "in_s2": True, "in_top8": op_codes.index(c) < 8,
            "top_cut": ov["games"], "decklists": 0, "titles": 0, "played": ov["games"],
            "meta_share_pct": ov["meta_share_pct"], "s2_overall_wr": ov["wr"],
            "s2_first_wr": ov["first_wr"], "s2_second_wr": ov["second_wr"],
            "s2_meta_share_pct": ov["meta_share_pct"],
            "op_meta_share_pct": ov["meta_share_pct"], "op_overall_wr": ov["wr"],
            "tcgm_meta_share_pct": None, "tcgm_overall_wr": None, "cards": [],
        })

    # Preservar tcgm_meta_share_pct existente se tcgm foi preservado
    old_sim = {l["code"]: l for l in (existing or {}).get("simulador_ranked", {}).get("leaders", [])}
    for l in sim_leaders:
        if l["code"] in old_sim:
            l["tcgm_meta_share_pct"] = old_sim[l["code"]].get("tcgm_meta_share_pct")
            l["tcgm_overall_wr"] = old_sim[l["code"]].get("tcgm_overall_wr")

    card_catalog = {}
    for cid in sorted(used_codes | set(op_codes)):
        ci = cards_db.get(cid)
        card_catalog[cid] = {
            "n": ci.get("name") if ci else cid, "t": (ci.get("category") if ci else None) or "Character",
            "c": ci.get("cost") if ci else None, "col": (ci.get("color") if ci else None) or [],
            "img": (ci.get("_defaultImagePath") if ci else None) or "",
        }

    dt = now_brt()
    payload = {
        "last_updated": dt.isoformat(timespec="seconds"), "last_updated_brt": fmt_brt(dt),
        "format": FORMAT_CODE, "image_base": EGMAN_IMAGE_BASE,
        "sources": {
            "tournaments": {"name": "Egman Events + OPlayTCG", "url": f"{EGMAN_BASE}/optcg/tournaments?format={FORMAT_CODE}", "oplay_url": OPLAY_EVENTS_URL, "events_count": len(parsed_events)},
            "matchups": {"name": "OPlayTCG + TCG Matchmaking", "url": f"{OPLAY_BASE}/en/meta-stats", "tcgm_url": TCGM_MATCHUPS_URL, "oplay_games": int(oplay["slice"]["n"]), "oplay_gen": oplay.get("gen"), "dataset": "OP18 Combinado"},
        },
        "categories": cats,
        "simulador_ranked": {"label": "Ranqueada do Simulador (OPlayTCG + TCG Matchmaking)", "dataset": "OP18 Ranked", "events_count": 0, "top_cut_total": sum(l["played"] for l in sim_leaders), "decklists_total": 0, "date_range": "OP18", "leaders": sim_leaders, "tournaments": []},
        "matrix_codes": op_codes,
        "matrix": {"win_rate": comb_wr, "games": comb_n, "split_1st_2nd": comb_sp},
        "matrices": {
            "combined": {"label": "Combinado", "codes": op_codes, "win_rate": comb_wr, "games": comb_n, "split_1st_2nd": comb_sp},
            "oplay": {"label": "OPlayTCG", "codes": op_codes, "win_rate": op_wr, "games": op_n, "split_1st_2nd": op_sp, "total_games": int(oplay["slice"]["n"])},
            **({"tcgm": tcgm} if tcgm else {}),
        },
        "card_catalog": card_catalog,
        "decklists": decklists_map,
        "leaders": cats["todos"]["leaders"],
        "tournaments": cats["todos"]["tournaments"],
    }
    atomic_write_json(DATA_PATH, payload)
    print(f"Sucesso! {len(parsed_events)} torneios, {oplay['slice']['n']:,} jogos OPlayTCG ({fmt_brt(dt)}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
