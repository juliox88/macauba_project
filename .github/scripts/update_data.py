#!/usr/bin/env python3
"""
Atualiza data/meta_data.json automaticamente 2x ao dia usando exclusivamente:
  1. Egman Events (Torneios, Top Cuts, Decklists e Imagens):
     - https://deckbuilder.egmanevents.com/api/tournaments/optcg
     - https://deckbuilder.egmanevents.com/api/cards/optcg
     - Imagens: https://img.egmanevents.com/optcg/<_defaultImagePath>
  2. TCG Matchmaking (Matriz de Matchups / Ranqueada do Simulador):
     - https://stats.tcgmatchmaking.com/matchups (via Playwright + secret
       TCGMATCHMAKING_STORAGE_STATE para sessão autenticada CrewMate/Yonko).

Regra estrita de segurança:
  - data/meta_data.json é sobrescrito APENAS se AMBAS as coletas (Fonte 1 e
    Fonte 2) forem bem-sucedidas e passarem na validação mínima.
  - Gravação atômica via arquivo temporário + os.replace().
"""

from __future__ import annotations

import json
import os
import re
import sys
import tempfile
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import requests

ROOT = Path(__file__).resolve().parents[2]
DATA_PATH = ROOT / "data" / "meta_data.json"
FORMAT_CODE = os.environ.get("OPTCG_FORMAT", "OP18")

EGMAN_BASE = "https://deckbuilder.egmanevents.com"
EGMAN_IMAGE_BASE = "https://img.egmanevents.com/optcg/"
EGMAN_TOURNAMENTS_URL = f"{EGMAN_BASE}/optcg/tournaments?format={FORMAT_CODE}"
EGMAN_API_TOURNAMENTS = f"{EGMAN_BASE}/api/tournaments/optcg"
EGMAN_API_CARDS = f"{EGMAN_BASE}/api/cards/optcg"
TCGM_MATCHUPS_URL = "https://stats.tcgmatchmaking.com/matchups"

BRT = timezone(timedelta(hours=-3))
HEADERS = {"User-Agent": "MacaubaTCG-MetaAnalytics-Updater/3.0 (+https://github.com/juliox88/macauba_project)"}

COLOR_SHORT = {"Red": "R", "Blue": "U", "Green": "G", "Yellow": "Y", "Purple": "P", "Black": "B"}
REGIONAL_RE = re.compile(r"regional|treasure\s*cup|championship|チャンピオンシップ|osaka\s*cs|エリア大会", re.IGNORECASE)


def now_brt() -> datetime:
    return datetime.now(BRT)


def fmt_brt(dt: datetime) -> str:
    return dt.strftime("%d/%m/%Y às %H:%M")


def classify_event(event_type: str, tournament_name: str) -> str:
    et = (event_type or "").strip().lower()
    if et == "unofficial event":
        return "comunidade"
    if et == "small official event":
        return "oficial"
    if et == "large official event":
        if REGIONAL_RE.search(tournament_name or ""):
            return "regional"
        return "oficial"
    return "comunidade"


def parse_egman_deck_url(url: str, leader_code: str) -> dict[str, int]:
    if not url or not isinstance(url, str):
        return {}
    deck_param = parse_qs(urlparse(url).query).get("deck", [""])[0]
    if not deck_param:
        return {}
    cards: dict[str, int] = {}
    for token in deck_param.split(","):
        token = token.strip()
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


def fetch_json_with_fallback(url: str, timeout: int = 60) -> Any:
    try:
        r = requests.get(url, headers=HEADERS, timeout=timeout)
        r.raise_for_status()
        return r.json()
    except Exception as req_err:
        print(f"      Aviso: GET direto em {url} falhou ({req_err}); tentando via Playwright...")
        from playwright.sync_api import sync_playwright

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page()
            resp = page.goto(url, wait_until="networkidle", timeout=60000)
            if not resp or resp.status != 200:
                status = resp.status if resp else "sem resposta"
                browser.close()
                raise RuntimeError(f"Playwright falhou em {url}: HTTP {status}")
            text = page.evaluate("() => document.body.innerText")
            browser.close()
        return json.loads(text)


def short_colors(cols: Any) -> str:
    if isinstance(cols, list) and cols:
        return "".join(COLOR_SHORT.get(str(x), str(x)[:1]) for x in cols)
    return "—"


def fetch_source1_egman(fmt: str = FORMAT_CODE) -> dict[str, Any]:
    tournaments_raw = fetch_json_with_fallback(EGMAN_API_TOURNAMENTS, timeout=60)
    cards_raw = fetch_json_with_fallback(EGMAN_API_CARDS, timeout=45)
    if not isinstance(tournaments_raw, list) or not isinstance(cards_raw, list):
        raise RuntimeError("Schema inesperado nas APIs do Egman Events.")

    cards_db: dict[str, dict[str, Any]] = {}
    for c in cards_raw:
        if isinstance(c, dict) and c.get("card_code"):
            cards_db[str(c["card_code"]).strip()] = c

    filtered = [
        t for t in tournaments_raw
        if isinstance(t, dict)
        and str(t.get("set_group") or "").strip().upper() == fmt.upper()
        and str(t.get("event_type") or "").strip() in ("Large Official Event", "Small Official Event", "Unofficial Event")
    ]
    if not filtered:
        raise RuntimeError(f"Nenhum torneio encontrado no Egman Events para {fmt}.")

    filtered.sort(key=lambda t: str(t.get("start_date") or ""), reverse=True)
    return {"tournaments_raw": filtered, "cards_db": cards_db}


def fetch_source2_playwright() -> dict[str, Any]:
    from playwright.sync_api import sync_playwright

    storage_env = os.environ.get("TCGMATCHMAKING_STORAGE_STATE", "").strip()
    storage_file: str | None = None
    tmp_storage: Path | None = None
    if storage_env:
        if Path(storage_env).exists():
            storage_file = storage_env
        else:
            fd, tmp_path = tempfile.mkstemp(suffix=".json")
            os.close(fd)
            tmp_storage = Path(tmp_path)
            tmp_storage.write_text(storage_env, encoding="utf-8")
            storage_file = str(tmp_storage)

    captured_stats: dict[str, Any] | None = None
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            ctx_kwargs: dict[str, Any] = {"storage_state": storage_file} if storage_file else {}
            context = browser.new_context(**ctx_kwargs)
            page = context.new_page()

            def on_response(resp: Any) -> None:
                nonlocal captured_stats
                if "Stats_lw.json" in resp.url and resp.status == 200:
                    try:
                        captured_stats = resp.json()
                    except Exception:
                        pass

            page.on("response", on_response)
            page.goto(TCGM_MATCHUPS_URL, wait_until="networkidle", timeout=45000)
            if "/upgrade" in page.url:
                raise PermissionError(
                    "stats.tcgmatchmaking.com/matchups redirecionou para /upgrade. "
                    "Configure o secret TCGMATCHMAKING_STORAGE_STATE."
                )
            if captured_stats is None:
                page.wait_for_timeout(3000)
            browser.close()
    finally:
        if tmp_storage and tmp_storage.exists():
            tmp_storage.unlink(missing_ok=True)

    if not captured_stats:
        raise RuntimeError("Não foi possível capturar Stats_lw.json via Playwright.")
    return normalize_s2_payload(captured_stats)


def normalize_s2_payload(raw_stats: dict[str, Any]) -> dict[str, Any]:
    leaders_dict = raw_stats.get("leaders") or raw_stats.get("data") or {}
    if not isinstance(leaders_dict, dict) or len(leaders_dict) < 10:
        raise RuntimeError("Schema inesperado em Stats_lw.json.")

    codes = list(leaders_dict.keys())[:20]
    wr_map: dict[str, dict[str, float]] = {}
    n_map: dict[str, dict[str, int]] = {}
    sp_map: dict[str, dict[str, str]] = {}
    overall: dict[str, dict[str, Any]] = {}

    for r in codes:
        info = leaders_dict[r]
        overall[r] = {
            "wr": round(float(info.get("winRate", info.get("overallWR", 50.0))), 1),
            "first_wr": round(float(info["firstWR"]), 1) if "firstWR" in info else None,
            "second_wr": round(float(info["secondWR"]), 1) if "secondWR" in info else None,
            "sidebar_games": int(info.get("totalGames", info.get("games", 0))),
            "meta_share_pct": round(float(info.get("metaShare", 0.0)), 1),
        }
        mu = info.get("matchups") or {}
        wr_map[r], n_map[r], sp_map[r] = {}, {}, {}
        for c in codes:
            cell = mu.get(c) or {}
            if r == c:
                wr_map[r][c] = 50.0
            elif "winRate" in cell:
                wr_map[r][c] = round(float(cell["winRate"]), 1)
            n_map[r][c] = int(cell.get("games", cell.get("total", 0)))
            f_wr, s_wr = cell.get("firstWR"), cell.get("secondWR")
            sp_map[r][c] = f"{round(float(f_wr)) if f_wr is not None else '–'}% / {round(float(s_wr)) if s_wr is not None else '–'}%"

    return {
        "matrix_codes": codes,
        "matrix": {"win_rate": wr_map, "games": n_map, "split_1st_2nd": sp_map},
        "overall": overall,
        "dataset": "LW - Standard",
        "updated_on_unix": raw_stats.get("updatedOn"),
    }


def compute_category(
    label: str,
    tournaments_subset: list[dict[str, Any]],
    cards_db: dict[str, dict[str, Any]],
    s2: dict[str, Any],
    used_codes: set[str],
    decklists_map: dict[str, list[dict[str, Any]]],
) -> dict[str, Any]:
    codes_s2 = s2["matrix_codes"]
    wr_map = s2["matrix"]["win_rate"]
    n_map = s2["matrix"]["games"]
    overall_s2 = s2.get("overall") or {}

    if not tournaments_subset:
        return {
            "label": label,
            "events_count": 0,
            "top_cut_total": 0,
            "decklists_total": 0,
            "played_entries_total": 0,
            "breakdown_events_count": 0,
            "date_range": "N/D",
            "matched_top_cut_total": 0,
            "matched_top_cut_pct": 0.0,
            "missing_from_s2": [],
            "kpis": None,
            "leaders": [],
            "tournaments": [],
        }

    stats: dict[str, dict[str, Any]] = defaultdict(lambda: {
        "top_cut": 0, "decklists": 0, "titles": 0,
        "t32": 0, "t16": 0, "t8": 0, "t4": 0,
        "played": 0, "conv_num": 0, "conv_den": 0,
        "card_lists": [],
    })
    tournaments_out: list[dict[str, Any]] = []
    dates = sorted([str(t.get("start_date") or "")[:10] for t in tournaments_subset if t.get("start_date")])
    date_range = f"{dates[0]} a {dates[-1]}" if dates else "N/D"
    top_cut_total = decklists_total = played_total = breakdown_events = conv_events = conv_entries = 0

    for t in tournaments_subset:
        tid = str(t.get("id") or "").strip()
        tname = str(t.get("tournament_name") or "").strip()
        tdate = str(t.get("start_date") or "")[:10]
        et = str(t.get("event_type") or "").strip()
        cat = classify_event(et, tname)
        pcount = t.get("player_count")
        players_int = int(pcount) if isinstance(pcount, (int, float)) and pcount > 0 else None
        results = t.get("tournament_results") or []
        breakdown = t.get("leader_breakdown") or []
        published_depth = max(
            (int(r["placement"]) for r in results if isinstance(r.get("placement"), (int, float))),
            default=0,
        )

        bd_sum = 0
        parsed_bd: list[tuple[str | None, int]] = []
        if isinstance(breakdown, list) and breakdown:
            for entry in breakdown:
                if not isinstance(entry, dict):
                    continue
                cnt = int(entry.get("count") or 0)
                if cnt <= 0:
                    continue
                code = entry.get("deck_type") or entry.get("leader")
                parsed_bd.append((str(code).strip() if code else None, cnt))
                bd_sum += cnt
        coverage = (bd_sum / players_int) if (players_int and bd_sum > 0) else 0.0
        if bd_sum > 0:
            breakdown_events += 1
            for code_str, cnt in parsed_bd:
                played_total += cnt
                if code_str:
                    stats[code_str]["played"] += cnt
                    if coverage >= 0.9:
                        stats[code_str]["conv_den"] += cnt
                if coverage >= 0.9:
                    conv_entries += cnt
            if coverage >= 0.9:
                conv_events += 1

        ev_decks = ev_tc = 0
        winner_code = winner_name = None
        if tid not in decklists_map:
            decklists_map[tid] = []
        store_dl = len(decklists_map[tid]) == 0

        for r in results:
            if not isinstance(r, dict):
                continue
            code = str(r.get("deck_type") or "").strip()
            if not code:
                continue
            used_codes.add(code)
            ev_tc += 1
            top_cut_total += 1
            s = stats[code]
            s["top_cut"] += 1
            pl = int(r.get("placement") or 999)
            if pl == 1:
                s["titles"] += 1
                winner_code = code
                winner_name = (cards_db.get(code) or {}).get("name") or code
            if published_depth >= 32 and pl <= 32:
                s["t32"] += 1
            if published_depth >= 16 and pl <= 16:
                s["t16"] += 1
            if published_depth >= 8 and pl <= 8:
                s["t8"] += 1
            if published_depth >= 4 and pl <= 4:
                s["t4"] += 1
            if coverage >= 0.9:
                s["conv_num"] += 1

            dl_urls = r.get("deck_list_url") or []
            if isinstance(dl_urls, str):
                dl_urls = [dl_urls]
            parsed_deck: dict[str, int] = {}
            used_url = ""
            for u in dl_urls:
                parsed_deck = parse_egman_deck_url(u, code)
                if parsed_deck:
                    used_url = u
                    break
            if parsed_deck:
                ev_decks += 1
                decklists_total += 1
                s["decklists"] += 1
                s["card_lists"].append(parsed_deck)
                for cid in parsed_deck:
                    used_codes.add(cid)
            if store_dl:
                decklists_map[tid].append({
                    "p": pl,
                    "pl": str(r.get("player_name") or "").strip(),
                    "l": code,
                    "u": used_url,
                    "d": parsed_deck,
                })

        tournaments_out.append({
            "id": tid,
            "name": tname,
            "date": tdate,
            "format": str(t.get("format") or FORMAT_CODE),
            "event_type": et,
            "category": cat,
            "players": players_int,
            "top_cut": ev_tc,
            "decklists": ev_decks,
            "breakdown_entries": bd_sum,
            "coverage": round(coverage, 3),
            "winner_code": winner_code,
            "winner_name": winner_name,
            "url": f"{EGMAN_BASE}/optcg/tournaments?format={FORMAT_CODE}&t={tid}" if tid else EGMAN_TOURNAMENTS_URL,
        })

    # Card frequencies (Top 8 in category)
    top8 = sorted(stats.keys(), key=lambda c: -stats[c]["top_cut"])[:8]
    cards_by_leader: dict[str, list[dict[str, Any]]] = {}
    for code in top8:
        lists = stats[code]["card_lists"]
        total = len(lists)
        if total == 0:
            continue
        card_dist: dict[str, Counter[int]] = defaultdict(Counter)
        for dl in lists:
            for cid, qty in dl.items():
                card_dist[cid][qty] += 1
        entries = []
        for cid, ctr in card_dist.items():
            present = sum(ctr.values())
            sum_copies = sum(q * n for q, n in ctr.items())
            ge3 = sum(n for q, n in ctr.items() if q >= 3)
            pct = round((present / total) * 100, 2)
            ge3_pct = round((ge3 / total) * 100, 2)
            d12 = ctr.get(1, 0) + ctr.get(2, 0)
            cat_c = "core" if ge3_pct > 75.0 else ("tech" if ((25.0 <= pct <= 60.0) or (d12 / total >= 0.25)) else "flex")
            entries.append({
                "code": cid,
                "name": (cards_db.get(cid) or {}).get("name") or cid,
                "lists": present,
                "pct": pct,
                "ge3_lists": ge3,
                "ge3_pct": ge3_pct,
                "avg_inc": round(sum_copies / present, 2),
                "avg_all": round(sum_copies / total, 2),
                "dist": {str(k): v for k, v in sorted(ctr.items(), reverse=True)},
                "category": cat_c,
            })
        entries.sort(key=lambda x: (-x["pct"], -x["avg_all"], x["code"]))
        cards_by_leader[code] = entries[:25]

    matched_tc = [c for c in codes_s2 if stats.get(c, {}).get("top_cut", 0) > 0]
    sum_matched_tc = sum(stats[c]["top_cut"] for c in matched_tc) or 1
    sum_top8_tc = sum(stats[c]["top_cut"] for c in top8 if c in codes_s2) or 1
    matched_pl = [c for c in codes_s2 if stats.get(c, {}).get("played", 0) > 0]
    sum_matched_pl = sum(stats[c]["played"] for c in matched_pl)

    all_codes = list(codes_s2)
    for c, st in sorted(stats.items(), key=lambda kv: -kv[1]["top_cut"]):
        if st["top_cut"] > 0 and c not in all_codes:
            all_codes.append(c)

    leaders_out = []
    for c in all_codes:
        used_codes.add(c)
        in_s1 = c in stats
        in_s2 = c in codes_s2
        st = stats.get(c, {})
        ov = overall_s2.get(c, {})
        c_info = cards_db.get(c) or {}
        tc = int(st.get("top_cut", 0))
        dl = int(st.get("decklists", 0))
        pl = int(st.get("played", 0))
        conv_den = int(st.get("conv_den", 0))
        conv_num = int(st.get("conv_num", 0))
        ev16 = ev16_raw = ev16_nm = ev8 = ev_pl = grid_games = None
        if in_s2:
            ev16 = round(sum((stats[o]["top_cut"] / sum_matched_tc) * wr_map[c][o] for o in matched_tc), 2)
            ev16_raw = round(sum((stats[o]["top_cut"] / max(top_cut_total, 1)) * wr_map[c][o] for o in matched_tc), 2)
            nm_den = max(sum_matched_tc - tc, 1)
            ev16_nm = round(sum((stats[o]["top_cut"] / nm_den) * wr_map[c][o] for o in matched_tc if o != c), 2)
            ev8 = round(sum((stats[o]["top_cut"] / sum_top8_tc) * wr_map[c][o] for o in top8 if o in codes_s2), 2)
            ev_pl = round(sum((stats[o]["played"] / sum_matched_pl) * wr_map[c][o] for o in matched_pl), 2) if sum_matched_pl > 0 else None
            grid_games = sum(n_map[c].values())

        leaders_out.append({
            "code": c,
            "name": c_info.get("name") or c,
            "color": short_colors(c_info.get("color")),
            "in_s1": in_s1,
            "in_s2": in_s2,
            "in_top8": c in top8,
            "low_sample_tournament": (0 < tc < 3) or (0 < dl < 3),
            "top_cut": tc,
            "decklists": dl,
            "titles": int(st.get("titles", 0)),
            "t32": int(st.get("t32", 0)),
            "t16": int(st.get("t16", 0)),
            "t8": int(st.get("t8", 0)),
            "t4": int(st.get("t4", 0)),
            "played": pl,
            "meta_share_pct": round((tc / max(top_cut_total, 1)) * 100, 2),
            "played_share_pct": round((pl / played_total) * 100, 2) if played_total > 0 else 0.0,
            "conv_num": conv_num,
            "conv_den": conv_den,
            "conv_pct": round((conv_num / conv_den) * 100, 2) if conv_den > 0 else None,
            "s2_overall_wr": ov.get("wr"),
            "s2_first_wr": ov.get("first_wr"),
            "s2_second_wr": ov.get("second_wr"),
            "s2_sidebar_games": ov.get("sidebar_games"),
            "s2_grid_games": grid_games,
            "s2_meta_share_pct": ov.get("meta_share_pct"),
            "ev_16": ev16,
            "ev_16_raw": ev16_raw,
            "ev_16_no_mirror": ev16_nm,
            "ev_top8": ev8,
            "ev_played": ev_pl,
            "cards": cards_by_leader.get(c, []),
        })

    s2_leaders = [l for l in leaders_out if l["in_s2"] and l["ev_16"] is not None]
    top_sorted = sorted(leaders_out, key=lambda l: -l["top_cut"])
    top1 = top_sorted[0]
    top2 = top_sorted[1] if len(top_sorted) > 1 else top1
    best_ev = max(s2_leaders, key=lambda l: l["ev_16"])
    t8_pool = [l for l in s2_leaders if l["in_top8"]] or s2_leaders
    best_ev_t8 = max(t8_pool, key=lambda l: l["ev_top8"] or 0)
    anti_candidates = [
        l for l in s2_leaders
        if l["top_cut"] >= 3
        and wr_map[l["code"]].get(top1["code"], 0) >= 55.0
        and wr_map[l["code"]].get(top2["code"], 0) >= 55.0
    ]
    anti_pick = min(anti_candidates, key=lambda l: l["meta_share_pct"]) if anti_candidates else None
    t1_tc, t2_tc = max(top1["top_cut"], 1), max(top2["top_cut"], 1)
    anti_w2 = (
        round((t1_tc * wr_map[anti_pick["code"]].get(top1["code"], 0) + t2_tc * wr_map[anti_pick["code"]].get(top2["code"], 0)) / (t1_tc + t2_tc), 1)
        if anti_pick else None
    )
    risk_pool = [l for l in s2_leaders if l["top_cut"] >= 5 and l["ev_16"] < 50.0] or s2_leaders
    risk_pick = min(risk_pool, key=lambda l: l["ev_16"])
    missing = [
        f"{l['code']} ({l['name']}, {l['top_cut']} TCs / {str(l['meta_share_pct']).replace('.', ',')}%)"
        for l in leaders_out if l["top_cut"] > 0 and not l["in_s2"]
    ]

    return {
        "label": label,
        "events_count": len(tournaments_out),
        "top_cut_total": top_cut_total,
        "decklists_total": decklists_total,
        "played_entries_total": played_total,
        "breakdown_events_count": breakdown_events,
        "conv_events_count": conv_events,
        "conv_entries_total": conv_entries,
        "date_range": date_range,
        "matched_top_cut_total": sum(stats[c]["top_cut"] for c in matched_tc),
        "matched_top_cut_pct": round((sum(stats[c]["top_cut"] for c in matched_tc) / max(top_cut_total, 1)) * 100, 2),
        "missing_from_s2": missing,
        "kpis": {
            "best_ev_overall": {
                "code": best_ev["code"], "name": best_ev["name"],
                "ev_16": best_ev["ev_16"], "ev_top8": best_ev["ev_top8"],
                "top_cut": best_ev["top_cut"], "share_pct": best_ev["meta_share_pct"],
            },
            "best_ev_top8": {
                "code": best_ev_t8["code"], "name": best_ev_t8["name"],
                "ev_16": best_ev_t8["ev_16"], "ev_top8": best_ev_t8["ev_top8"],
                "ev_played": best_ev_t8["ev_played"],
                "top_cut": best_ev_t8["top_cut"], "share_pct": best_ev_t8["meta_share_pct"],
            },
            "highest_share": {
                "code": top1["code"], "name": top1["name"],
                "top_cut": top1["top_cut"], "share_pct": top1["meta_share_pct"],
                "ev_16": top1["ev_16"], "s2_overall_wr": top1["s2_overall_wr"],
            },
            "best_anti_meta": (
                {
                    "code": anti_pick["code"], "name": anti_pick["name"],
                    "top_cut": anti_pick["top_cut"], "share_pct": anti_pick["meta_share_pct"],
                    "vs_top1_code": top1["code"], "vs_top1_name": top1["name"],
                    "vs_top1_wr": wr_map[anti_pick["code"]].get(top1["code"]),
                    "vs_top1_n": n_map[anti_pick["code"]].get(top1["code"]),
                    "vs_top2_code": top2["code"], "vs_top2_name": top2["name"],
                    "vs_top2_wr": wr_map[anti_pick["code"]].get(top2["code"]),
                    "vs_top2_n": n_map[anti_pick["code"]].get(top2["code"]),
                    "weighted_vs_top2": anti_w2,
                }
                if anti_pick else None
            ),
            "highest_risk": {
                "code": risk_pick["code"], "name": risk_pick["name"],
                "top_cut": risk_pick["top_cut"], "share_pct": risk_pick["meta_share_pct"],
                "played": risk_pick["played"], "played_share_pct": risk_pick["played_share_pct"],
                "ev_16": risk_pick["ev_16"], "ev_top8": risk_pick["ev_top8"],
                "s2_overall_wr": risk_pick["s2_overall_wr"],
            },
        },
        "leaders": leaders_out,
        "tournaments": tournaments_out,
    }


def rebuild_dataset(s1: dict[str, Any], s2: dict[str, Any]) -> dict[str, Any]:
    dt = now_brt()
    cards_db = s1["cards_db"]
    all_t = s1["tournaments_raw"]

    subsets = {
        "todos": ("Todos os Torneios OP18", all_t),
        "comunidade": ("Torneios de Comunidade (Não Oficiais)", [t for t in all_t if classify_event(t.get("event_type", ""), t.get("tournament_name", "")) == "comunidade"]),
        "oficial": ("Torneios Oficiais", [t for t in all_t if classify_event(t.get("event_type", ""), t.get("tournament_name", "")) == "oficial"]),
        "regional": ("Regional / Grandes Oficiais", [t for t in all_t if classify_event(t.get("event_type", ""), t.get("tournament_name", "")) == "regional"]),
    }

    used_codes: set[str] = set()
    decklists_map: dict[str, list[dict[str, Any]]] = {}
    categories = {}
    for key, (label, subset) in subsets.items():
        categories[key] = compute_category(label, subset, cards_db, s2, used_codes, decklists_map)

    # Catálogo compacto só com cartas usadas
    card_catalog = {}
    for code in sorted(used_codes):
        c = cards_db.get(code)
        if c:
            card_catalog[code] = {
                "n": c.get("name") or code,
                "t": c.get("category") or "Character",
                "c": c.get("cost"),
                "col": c.get("color") or [],
                "img": c.get("_defaultImagePath") or "",
            }
        else:
            card_catalog[code] = {"n": code, "t": "Character", "c": None, "col": [], "img": ""}

    # Ranqueada do Simulador (TCG Matchmaking)
    codes_s2 = s2["matrix_codes"]
    overall_s2 = s2.get("overall") or {}
    wr_map = s2["matrix"]["win_rate"]
    n_map = s2["matrix"]["games"]
    min_cell_n = min(n_map[r][c] for r in codes_s2 for c in codes_s2)

    sim_leaders = []
    for c in codes_s2:
        ov = overall_s2.get(c, {})
        c_info = cards_db.get(c) or {}
        g_sum = sum(n_map[c].values())
        w_sum = sum(n_map[c][o] * wr_map[c][o] for o in codes_s2)
        ev_s2 = round(w_sum / g_sum, 2) if g_sum > 0 else None
        sim_leaders.append({
            "code": c,
            "name": c_info.get("name") or c,
            "color": short_colors(c_info.get("color")),
            "in_s1": False,
            "in_s2": True,
            "in_top8": codes_s2.index(c) < 8,
            "low_sample_tournament": False,
            "top_cut": ov.get("sidebar_games") or g_sum,
            "decklists": 0,
            "titles": 0,
            "played": ov.get("sidebar_games") or g_sum,
            "meta_share_pct": ov.get("meta_share_pct") or 0.0,
            "played_share_pct": ov.get("meta_share_pct") or 0.0,
            "conv_num": 0, "conv_den": 0, "conv_pct": None,
            "s2_overall_wr": ov.get("wr"),
            "s2_first_wr": ov.get("first_wr"),
            "s2_second_wr": ov.get("second_wr"),
            "s2_sidebar_games": ov.get("sidebar_games"),
            "s2_grid_games": g_sum,
            "s2_meta_share_pct": ov.get("meta_share_pct"),
            "ev_16": ev_s2, "ev_16_raw": ev_s2, "ev_16_no_mirror": ev_s2,
            "ev_top8": ev_s2, "ev_played": ev_s2, "cards": [],
        })

    sim_best = max(sim_leaders, key=lambda l: l["s2_overall_wr"] or 0)
    sim_top1 = max(sim_leaders, key=lambda l: l["meta_share_pct"] or 0)
    sim_risk = min(sim_leaders, key=lambda l: l["s2_overall_wr"] or 100)

    todos = categories["todos"]
    return {
        "last_updated": dt.isoformat(timespec="seconds"),
        "last_updated_brt": fmt_brt(dt),
        "format": FORMAT_CODE,
        "image_base": EGMAN_IMAGE_BASE,
        "sources": {
            "tournaments": {
                "name": "Egman Events",
                "url": EGMAN_TOURNAMENTS_URL,
                "api_url": EGMAN_API_TOURNAMENTS,
                "event_type": "Todos (Comunidade / Oficial / Regional)",
                "events_count": todos["events_count"],
                "date_range": todos["date_range"],
                "top_cut_total": todos["top_cut_total"],
                "decklists_total": todos["decklists_total"],
                "played_entries_total": todos["played_entries_total"],
                "breakdown_events_count": todos["breakdown_events_count"],
                "matched_top_cut_total": todos["matched_top_cut_total"],
                "matched_top_cut_pct": todos["matched_top_cut_pct"],
                "missing_from_s2": todos["missing_from_s2"],
            },
            "matchups": {
                "name": "TCG Matchmaking",
                "url": TCGM_MATCHUPS_URL,
                "dataset": s2.get("dataset", "LW - Standard"),
                "dataset_file": "Stats_lw.json",
                "updated_on_unix": s2.get("updated_on_unix"),
                "tracked_leaders": len(codes_s2),
                "min_cell_games": min_cell_n,
                "notes": "Partidas online ranqueadas da última semana (LW - Standard).",
            },
        },
        "categories": categories,
        "simulador_ranked": {
            "label": "Ranqueada do Simulador (LW - Standard)",
            "dataset": s2.get("dataset", "LW - Standard"),
            "events_count": 0,
            "top_cut_total": sum(l["s2_grid_games"] for l in sim_leaders),
            "decklists_total": 0,
            "played_entries_total": sum(l["s2_grid_games"] for l in sim_leaders),
            "breakdown_events_count": 0,
            "date_range": "Última semana (LW - Standard)",
            "matched_top_cut_total": sum(l["s2_grid_games"] for l in sim_leaders),
            "matched_top_cut_pct": 100.0,
            "missing_from_s2": [],
            "leaders": sim_leaders,
            "tournaments": [],
            "kpis": {
                "best_ev_overall": {"code": sim_best["code"], "name": sim_best["name"], "ev_16": sim_best["s2_overall_wr"], "ev_top8": sim_best["ev_top8"], "top_cut": sim_best["played"], "share_pct": sim_best["meta_share_pct"]},
                "best_ev_top8": {"code": sim_best["code"], "name": sim_best["name"], "ev_16": sim_best["s2_overall_wr"], "ev_top8": sim_best["ev_top8"], "ev_played": sim_best["ev_played"], "top_cut": sim_best["played"], "share_pct": sim_best["meta_share_pct"]},
                "highest_share": {"code": sim_top1["code"], "name": sim_top1["name"], "top_cut": sim_top1["played"], "share_pct": sim_top1["meta_share_pct"], "ev_16": sim_top1["s2_overall_wr"], "s2_overall_wr": sim_top1["s2_overall_wr"]},
                "best_anti_meta": None,
                "highest_risk": {"code": sim_risk["code"], "name": sim_risk["name"], "top_cut": sim_risk["played"], "share_pct": sim_risk["meta_share_pct"], "played": sim_risk["played"], "played_share_pct": sim_risk["meta_share_pct"], "ev_16": sim_risk["s2_overall_wr"], "ev_top8": sim_risk["ev_top8"], "s2_overall_wr": sim_risk["s2_overall_wr"]},
            },
        },
        "matrix_codes": codes_s2,
        "matrix": s2["matrix"],
        "card_catalog": card_catalog,
        "decklists": decklists_map,
        # Aliases retrocompatíveis (apontam para "todos")
        "kpis": todos["kpis"],
        "leaders": todos["leaders"],
        "tournaments": todos["tournaments"],
    }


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
    print(f"[1/3] Coletando Fonte 1 (Egman Events · todos os eventos {FORMAT_CODE} + catálogo de cartas)...")
    try:
        s1 = fetch_source1_egman(FORMAT_CODE)
        print(f"      OK: {len(s1['tournaments_raw'])} torneios OP18, {len(s1['cards_db'])} cartas.")
    except Exception as exc:
        print(f"      ERRO na Fonte 1 (Egman Events): {exc}", file=sys.stderr)
        return 1

    print("[2/3] Coletando Fonte 2 (TCG Matchmaking /matchups via Playwright)...")
    try:
        s2 = fetch_source2_playwright()
        print(f"      OK: matriz {len(s2['matrix_codes'])}x{len(s2['matrix_codes'])} atualizada.")
    except Exception as exc:
        print(f"      ERRO na Fonte 2 (TCG Matchmaking): {exc}", file=sys.stderr)
        print("      Sobrescrita cancelada pois AMBAS as fontes precisam ter sucesso.", file=sys.stderr)
        return 1

    print("[3/3] Recalculando categorias, EV Ponderado, decklists e salvando data/meta_data.json...")
    payload = rebuild_dataset(s1, s2)
    atomic_write_json(DATA_PATH, payload)
    print(f"      Sucesso! ({payload['last_updated_brt']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
