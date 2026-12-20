#!/usr/bin/env python3
"""
Atualiza data/meta_data.json automaticamente 2x ao dia a partir das duas fontes:
  1. Meta OPTCG (OP18 - Large Official Events): JSON estático oficial do site
     https://carloshximenes.github.io/meta-optcg/data/OP18.json (+ cards.json)
  2. TCG Matchmaking (/matchups, dataset LW - Standard): via Playwright usando
     opcionalmente o secret TCGMATCHMAKING_STORAGE_STATE (sessão autenticada Yonko).

Segurança contra corrupção de dados:
  - Nunca sobrescreve data/meta_data.json se a coleta da Fonte 1 falhar ou vier vazia.
  - Se a Fonte 2 exigir login (HTTP 401 / redirect /upgrade) e --preserve-s2-on-auth
    estiver ativo, preserva a matriz existente de data/meta_data.json sem inventar dados.
  - Escrita atômica via arquivo temporário + os.replace().
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests

ROOT = Path(__file__).resolve().parents[2]
DATA_PATH = ROOT / "data" / "meta_data.json"
FORMAT_CODE = os.environ.get("OPTCG_FORMAT", "OP18")
META_OPTCG_BASE = "https://carloshximenes.github.io/meta-optcg"
TCGM_MATCHUPS_URL = "https://stats.tcgmatchmaking.com/matchups"
BRT = timezone(timedelta(hours=-3))


def now_brt() -> datetime:
    return datetime.now(BRT)


def fmt_brt(dt: datetime) -> str:
    return dt.strftime("%d/%m/%Y às %H:%M")


def fetch_source1_meta_optcg(fmt: str = FORMAT_CODE) -> dict[str, Any]:
    """Coleta OP18.json + cards.json filtrando estritamente Large Official Events."""
    headers = {"User-Agent": "OPTCG-Meta-Analytics-Updater/1.0"}
    r_events = requests.get(f"{META_OPTCG_BASE}/data/{fmt}.json", headers=headers, timeout=30)
    r_events.raise_for_status()
    raw = r_events.json()

    r_cards = requests.get(f"{META_OPTCG_BASE}/data/cards.json", headers=headers, timeout=30)
    r_cards.raise_for_status()
    cards_db = r_cards.json()

    tournaments = raw.get("tournaments", raw if isinstance(raw, list) else [])
    large_events = [
        t for t in tournaments
        if str(t.get("eventType") or t.get("type") or "").strip() == "Large Official Event"
    ]
    if not large_events:
        raise RuntimeError(f"Nenhum torneio 'Large Official Event' encontrado em {fmt}.json")

    dates = sorted([str(t.get("date", ""))[:10] for t in large_events if t.get("date")])
    date_range = f"{dates[0]} a {dates[-1]}" if dates else "N/D"

    stats: dict[str, dict[str, Any]] = defaultdict(lambda: {
        "name": "", "top_cut": 0, "decklists": 0, "titles": 0,
        "t32": 0, "t16": 0, "t8": 0, "t4": 0,
        "played": 0, "conv_num": 0, "conv_den": 0,
        "card_lists": [],  # list[dict[code, qty]]
    })

    top_cut_total = 0
    decklists_total = 0
    played_total = 0
    breakdown_events = 0
    conv_events = 0
    conv_entries = 0

    for t in large_events:
        results = t.get("results") or []
        breakdown = t.get("breakdown") or []
        coverage = float(t.get("coverage") or 0.0)
        published_depth = max((int(r.get("placement") or 0) for r in results), default=0)

        if breakdown:
            breakdown_events += 1
            for entry in breakdown:
                cnt = int(entry.get("count") or 0)
                played_total += cnt
                code = entry.get("leader")
                if code:
                    stats[code]["played"] += cnt
                    if coverage >= 0.9:
                        stats[code]["conv_den"] += cnt
                if coverage >= 0.9:
                    conv_entries += cnt
            if coverage >= 0.9:
                conv_events += 1

        for r in results:
            code = r.get("leader")
            if not code:
                continue
            top_cut_total += 1
            s = stats[code]
            s["top_cut"] += 1
            if not s["name"]:
                c_info = cards_db.get(code) if isinstance(cards_db, dict) else None
                s["name"] = (c_info.get("name") if isinstance(c_info, dict) else None) or r.get("leaderName") or code

            pl = int(r.get("placement") or 999)
            if pl == 1:
                s["titles"] += 1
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

            deck = r.get("deck") or r.get("decklist") or r.get("cards")
            if isinstance(deck, dict) and deck:
                decklists_total += 1
                s["decklists"] += 1
                s["card_lists"].append({k: int(v) for k, v in deck.items() if k != code and int(v) > 0})
            elif isinstance(deck, list) and deck:
                decklists_total += 1
                s["decklists"] += 1
                parsed: dict[str, int] = {}
                for item in deck:
                    if isinstance(item, dict):
                        cid = item.get("id") or item.get("code")
                        qty = int(item.get("count") or item.get("qty") or 0)
                        if cid and cid != code and qty > 0:
                            parsed[cid] = parsed.get(cid, 0) + qty
                if parsed:
                    s["card_lists"].append(parsed)

    if top_cut_total < 8:
        raise RuntimeError(f"Amostra insuficiente na Fonte 1: top_cut_total={top_cut_total}")

    # Calcular frequências de cartas para o Top 8
    top8_codes = sorted(stats.keys(), key=lambda c: -stats[c]["top_cut"])[:8]
    cards_by_leader: dict[str, list[dict[str, Any]]] = {}

    for code in top8_codes:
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
            if ge3_pct > 75.0:
                cat = "core"
            elif (25.0 <= pct <= 60.0) or (d12 / total >= 0.25):
                cat = "tech"
            else:
                cat = "flex"
            c_info = cards_db.get(cid) if isinstance(cards_db, dict) else None
            cname = (c_info.get("name") if isinstance(c_info, dict) else None) or cid
            entries.append({
                "code": cid,
                "name": cname,
                "lists": present,
                "pct": pct,
                "ge3_lists": ge3,
                "ge3_pct": ge3_pct,
                "avg_inc": round(sum_copies / present, 2),
                "avg_all": round(sum_copies / total, 2),
                "dist": {str(k): v for k, v in sorted(ctr.items(), reverse=True)},
                "category": cat,
            })
        entries.sort(key=lambda x: (-x["pct"], -x["avg_all"], x["code"]))
        cards_by_leader[code] = entries[:25]

    return {
        "events_count": len(large_events),
        "date_range": date_range,
        "top_cut_total": top_cut_total,
        "decklists_total": decklists_total,
        "played_entries_total": played_total,
        "breakdown_events_count": breakdown_events,
        "conv_events_count": conv_events,
        "conv_entries_total": conv_entries,
        "stats": stats,
        "top8_codes": top8_codes,
        "cards_by_leader": cards_by_leader,
    }


def fetch_source2_playwright() -> dict[str, Any]:
    """
    Usa Playwright para acessar https://stats.tcgmatchmaking.com/matchups e capturar
    o JSON Stats_lw.json da sessão autenticada (secret TCGMATCHMAKING_STORAGE_STATE).
    """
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
            ctx_kwargs: dict[str, Any] = {}
            if storage_file:
                ctx_kwargs["storage_state"] = storage_file
            context = browser.new_context(**ctx_kwargs)
            page = context.new_page()

            def on_response(resp: Any) -> None:
                nonlocal captured_stats
                url = resp.url
                if "Stats_lw.json" in url and resp.status == 200:
                    try:
                        captured_stats = resp.json()
                    except Exception:
                        pass

            page.on("response", on_response)
            page.goto(TCGM_MATCHUPS_URL, wait_until="networkidle", timeout=45000)

            if "/upgrade" in page.url:
                raise PermissionError(
                    "stats.tcgmatchmaking.com/matchups redirecionou para /upgrade. "
                    "Configure o secret TCGMATCHMAKING_STORAGE_STATE com uma sessão CrewMate/Yonko válida."
                )

            # Aguarda brevemente caso o fetch JSON conclua após networkidle
            if captured_stats is None:
                page.wait_for_timeout(3000)

            browser.close()
    finally:
        if tmp_storage and tmp_storage.exists():
            tmp_storage.unlink(missing_ok=True)

    if not captured_stats:
        raise RuntimeError(
            "Não foi possível capturar Stats_lw.json automaticamente via Playwright. "
            "Verifique se o formato da resposta do site mudou ou se a sessão expirou."
        )

    return normalize_s2_payload(captured_stats)


def normalize_s2_payload(raw_stats: dict[str, Any]) -> dict[str, Any]:
    """
    Converte a estrutura retornada por Stats_lw.json para o formato normalizado
    do dashboard. Adapte caso o schema upstream altere nomes de chave.
    """
    if "matrix" in raw_stats and "matrix_codes" in raw_stats:
        return raw_stats

    leaders_dict = raw_stats.get("leaders") or raw_stats.get("data") or {}
    if not isinstance(leaders_dict, dict) or len(leaders_dict) < 10:
        raise RuntimeError("Schema inesperado em Stats_lw.json — abortando para não corromper dados.")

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
            f_wr = cell.get("firstWR")
            s_wr = cell.get("secondWR")
            f_str = f"{round(float(f_wr))}%" if f_wr is not None else "–"
            s_str = f"{round(float(s_wr))}%" if s_wr is not None else "–"
            sp_map[r][c] = f"{f_str} / {s_str}"

    return {
        "matrix_codes": codes,
        "matrix": {"win_rate": wr_map, "games": n_map, "split_1st_2nd": sp_map},
        "overall": overall,
        "dataset": "LW - Standard",
        "updated_on_unix": raw_stats.get("updatedOn"),
    }


def rebuild_dataset(s1: dict[str, Any], s2: dict[str, Any], existing: dict[str, Any] | None) -> dict[str, Any]:
    """Recalcula EV Ponderado, KPIs e unifica Fonte 1 + Fonte 2."""
    dt = now_brt()
    s1_stats = s1["stats"]
    top_cut_total = s1["top_cut_total"]
    played_total = max(s1["played_entries_total"], 1)
    top8 = s1["top8_codes"]

    codes_s2 = s2["matrix_codes"]
    wr_map = s2["matrix"]["win_rate"]
    n_map = s2["matrix"]["games"]
    sp_map = s2["matrix"]["split_1st_2nd"]

    # Se vier preservado do meta_data.json existente, reaproveita overall por líder
    overall_s2 = s2.get("overall")
    if overall_s2 is None and existing:
        overall_s2 = {
            l["code"]: {
                "wr": l.get("s2_overall_wr"),
                "first_wr": l.get("s2_first_wr"),
                "second_wr": l.get("s2_second_wr"),
                "sidebar_games": l.get("s2_sidebar_games"),
                "meta_share_pct": l.get("s2_meta_share_pct"),
            }
            for l in existing.get("leaders", [])
            if l.get("in_s2")
        }
    overall_s2 = overall_s2 or {}
    existing_names = {l["code"]: l["name"] for l in (existing or {}).get("leaders", [])}
    existing_colors = {l["code"]: l.get("color", "—") for l in (existing or {}).get("leaders", [])}

    matched_tc = [c for c in codes_s2 if s1_stats.get(c, {}).get("top_cut", 0) > 0]
    sum_matched_tc = sum(s1_stats[c]["top_cut"] for c in matched_tc) or 1
    sum_top8_tc = sum(s1_stats[c]["top_cut"] for c in top8 if c in codes_s2) or 1
    matched_pl = [c for c in codes_s2 if s1_stats.get(c, {}).get("played", 0) > 0]
    sum_matched_pl = sum(s1_stats[c]["played"] for c in matched_pl) or 1

    all_codes = list(codes_s2)
    for c, st in sorted(s1_stats.items(), key=lambda kv: -kv[1]["top_cut"]):
        if st["top_cut"] > 0 and c not in all_codes:
            all_codes.append(c)

    leaders_out = []
    for c in all_codes:
        in_s1 = c in s1_stats
        in_s2 = c in codes_s2
        st = s1_stats.get(c, {})
        ov = overall_s2.get(c, {})
        tc = int(st.get("top_cut", 0))
        pl = int(st.get("played", 0))
        conv_den = int(st.get("conv_den", 0))
        conv_num = int(st.get("conv_num", 0))
        name = st.get("name") or existing_names.get(c) or c

        ev16 = ev16_raw = ev16_nm = ev8 = ev_pl = grid_games = None
        if in_s2:
            ev16 = round(sum((s1_stats[o]["top_cut"] / sum_matched_tc) * wr_map[c][o] for o in matched_tc if o in wr_map[c]), 2)
            ev16_raw = round(sum((s1_stats[o]["top_cut"] / top_cut_total) * wr_map[c][o] for o in matched_tc if o in wr_map[c]), 2)
            nm_den = max(sum_matched_tc - tc, 1)
            ev16_nm = round(sum((s1_stats[o]["top_cut"] / nm_den) * wr_map[c][o] for o in matched_tc if o != c and o in wr_map[c]), 2)
            ev8 = round(sum((s1_stats[o]["top_cut"] / sum_top8_tc) * wr_map[c][o] for o in top8 if o in codes_s2 and o in wr_map[c]), 2)
            ev_pl = round(sum((s1_stats[o]["played"] / sum_matched_pl) * wr_map[c][o] for o in matched_pl if o in wr_map[c]), 2)
            grid_games = sum(n_map[c].values())

        leaders_out.append({
            "code": c,
            "name": name,
            "color": existing_colors.get(c, "—"),
            "in_s1": in_s1,
            "in_s2": in_s2,
            "in_top8": c in top8,
            "low_sample_tournament": 0 < tc < 3,
            "top_cut": tc,
            "decklists": int(st.get("decklists", 0)),
            "titles": int(st.get("titles", 0)),
            "t32": int(st.get("t32", 0)),
            "t16": int(st.get("t16", 0)),
            "t8": int(st.get("t8", 0)),
            "t4": int(st.get("t4", 0)),
            "played": pl,
            "meta_share_pct": round((tc / top_cut_total) * 100, 2),
            "played_share_pct": round((pl / played_total) * 100, 2),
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
            "cards": s1["cards_by_leader"].get(c, []),
        })

    # Recalcular KPIs
    s2_leaders = [l for l in leaders_out if l["in_s2"] and l["ev_16"] is not None]
    best_ev = max(s2_leaders, key=lambda l: l["ev_16"])
    best_ev_t8 = max([l for l in s2_leaders if l["in_top8"]], key=lambda l: l["ev_top8"] or 0)
    top_sorted = sorted(leaders_out, key=lambda l: -l["top_cut"])
    top1, top2 = top_sorted[0], top_sorted[1]

    anti_candidates = [
        l for l in s2_leaders
        if l["top_cut"] >= 3
        and wr_map[l["code"]].get(top1["code"], 0) >= 55.0
        and wr_map[l["code"]].get(top2["code"], 0) >= 55.0
    ]
    anti_pick = min(anti_candidates, key=lambda l: l["meta_share_pct"]) if anti_candidates else best_ev_t8
    t1_tc, t2_tc = max(top1["top_cut"], 1), max(top2["top_cut"], 1)
    anti_w2 = round(
        (t1_tc * wr_map[anti_pick["code"]].get(top1["code"], 0) + t2_tc * wr_map[anti_pick["code"]].get(top2["code"], 0))
        / (t1_tc + t2_tc),
        1,
    )

    popular_risk = [l for l in s2_leaders if l["top_cut"] >= 10 and l["ev_16"] < 50.0]
    risk_pick = min(popular_risk, key=lambda l: l["ev_16"]) if popular_risk else min(s2_leaders, key=lambda l: l["ev_16"])

    missing = [
        f"{l['code']} ({l['name']}, {l['top_cut']} TCs / {str(l['meta_share_pct']).replace('.', ',')}%)"
        for l in leaders_out if l["top_cut"] > 0 and not l["in_s2"]
    ]
    min_cell_n = min(n_map[r][c] for r in codes_s2 for c in codes_s2)

    return {
        "last_updated": dt.isoformat(timespec="seconds"),
        "last_updated_brt": fmt_brt(dt),
        "format": FORMAT_CODE,
        "sources": {
            "tournaments": {
                "name": "Meta OPTCG (Egman Deck Builder)",
                "url": f"{META_OPTCG_BASE}/#/{FORMAT_CODE}/torneios?tipo=Large+Official+Event",
                "event_type": "Large Official Event",
                "events_count": s1["events_count"],
                "date_range": s1["date_range"],
                "top_cut_total": top_cut_total,
                "decklists_total": s1["decklists_total"],
                "played_entries_total": s1["played_entries_total"],
                "breakdown_events_count": s1["breakdown_events_count"],
                "conv_events_count": s1["conv_events_count"],
                "conv_entries_total": s1["conv_entries_total"],
                "matched_top_cut_total": sum_matched_tc,
                "matched_top_cut_pct": round((sum_matched_tc / top_cut_total) * 100, 2),
                "missing_from_s2": missing,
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
            "best_anti_meta": {
                "code": anti_pick["code"], "name": anti_pick["name"],
                "top_cut": anti_pick["top_cut"], "share_pct": anti_pick["meta_share_pct"],
                "vs_buggy_wr": wr_map[anti_pick["code"]].get(top1["code"]),
                "vs_buggy_n": n_map[anti_pick["code"]].get(top1["code"]),
                "vs_xebec_wr": wr_map[anti_pick["code"]].get(top2["code"]),
                "vs_xebec_n": n_map[anti_pick["code"]].get(top2["code"]),
                "weighted_vs_top2": anti_w2,
            },
            "highest_risk": {
                "code": risk_pick["code"], "name": risk_pick["name"],
                "top_cut": risk_pick["top_cut"], "share_pct": risk_pick["meta_share_pct"],
                "played": risk_pick["played"], "played_share_pct": risk_pick["played_share_pct"],
                "ev_16": risk_pick["ev_16"], "ev_top8": risk_pick["ev_top8"],
                "s2_overall_wr": risk_pick["s2_overall_wr"],
            },
        },
        "matrix_codes": codes_s2,
        "matrix": {"win_rate": wr_map, "games": n_map, "split_1st_2nd": sp_map},
        "leaders": leaders_out,
    }


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=".meta_tmp_", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)
        os.replace(tmp_name, path)
    except Exception:
        Path(tmp_name).unlink(missing_ok=True)
        raise


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--preserve-s2-on-auth", action="store_true", help="Se /matchups exigir login, preserva a matriz existente e atualiza apenas Fonte 1 + EV.")
    args = parser.parse_args()

    existing: dict[str, Any] | None = None
    if DATA_PATH.exists():
        existing = json.loads(DATA_PATH.read_text(encoding="utf-8"))

    print(f"[1/3] Coletando Fonte 1 (Meta OPTCG {FORMAT_CODE} - Large Official Events)...")
    s1 = fetch_source1_meta_optcg(FORMAT_CODE)
    print(f"      OK: {s1['events_count']} eventos, {s1['top_cut_total']} Top Cuts, {s1['decklists_total']} listas.")

    print("[2/3] Coletando Fonte 2 (TCG Matchmaking /matchups via Playwright)...")
    try:
        s2 = fetch_source2_playwright()
        print(f"      OK: matriz {len(s2['matrix_codes'])}x{len(s2['matrix_codes'])} atualizada.")
    except (PermissionError, RuntimeError) as exc:
        if args.preserve_s2_on_auth and existing and existing.get("matrix_codes"):
            print(f"      AVISO: {exc}")
            print("      Preservando matriz da Fonte 2 existente e recalculando EV com a Fonte 1 nova.")
            s2 = {
                "matrix_codes": existing["matrix_codes"],
                "matrix": existing["matrix"],
                "dataset": existing["sources"]["matchups"]["dataset"],
                "updated_on_unix": existing["sources"]["matchups"].get("updated_on_unix"),
            }
        else:
            print(f"      ERRO: {exc}", file=sys.stderr)
            print("      data/meta_data.json NÃO foi modificado.", file=sys.stderr)
            return 1

    print("[3/3] Recalculando EV Ponderado, KPIs e salvando atomicamente...")
    payload = rebuild_dataset(s1, s2, existing)
    if len(payload["leaders"]) < 10 or len(payload["matrix_codes"]) < 10:
        raise RuntimeError("Validação final falhou — abortando gravação.")

    atomic_write_json(DATA_PATH, payload)
    print(f"      Sucesso! data/meta_data.json atualizado ({payload['last_updated_brt']}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
