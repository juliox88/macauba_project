(() => {
  "use strict";

  const state = {
    data: null,
    category: "todos",
    catView: null,
    memoCache: new Map(), // estado reativo memoizado por filtro!
    leaderByCode: new Map(),
    evBasis: "chance_all", // chance_all | chance_top8 | chance_played
    sortKey: "chance_all",
    sortDir: "desc",
    overviewSearch: "",
    showS1OnlyOverview: false,
    matrixMetric: "wr",
    matrixSearch: "",
    matrixHideLow: false,
    matrixShowND: false,
    selectedLeader: "ST10-002",
    explorerCardMode: "core_tech",
    explorerSearch: "",
    simShares: {},
    simIncludeMirror: true,
    simOnlyTop8: false,
    currentDeck: null,
    deckSort: "type",
  };

  // ========== FORMATTERS & HELPERS ==========
  const fmtPct = (v, d = 1) =>
    v === null || v === undefined || Number.isNaN(v) ? "N/D" : `${Number(v).toFixed(d).replace(".", ",")}%`;
  const fmtNum = (v) =>
    v === null || v === undefined || Number.isNaN(v) ? "N/D" : Math.round(v).toLocaleString("pt-BR");
  const fmtDelta = (v) => {
    const abs = Math.abs(v).toFixed(1).replace(".", ",");
    if (v > 0.05) return `+${abs}%`;
    if (v < -0.05) return `-${abs}%`;
    return "0,0%";
  };
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const wrClass = (wr) =>
    wr === null || wr === undefined ? "val-nd" : wr >= 55 ? "val-good" : wr <= 45 ? "val-bad" : "val-even";

  const shortLeaderName = (name) => {
    if (!name) return "";
    return name.replace("Monkey.D.", "").replace("Trafalgar ", "").replace("Donquixote ", "").replace("Marshall.D.", "").replace("Rocks.D.", "").replace("Charlotte ", "");
  };

  const heatmapBg = (wr, isMirror) => {
    if (wr === null || wr === undefined) return "rgba(187, 173, 150, 0.05)";
    if (isMirror) return "rgba(187, 173, 150, 0.10)";
    if (wr >= 55) return `rgba(34, 197, 94, ${(0.24 + Math.min(1, (wr - 55) / 25) * 0.44).toFixed(2)})`;
    if (wr <= 45) return `rgba(239, 68, 68, ${(0.24 + Math.min(1, (45 - wr) / 25) * 0.44).toFixed(2)})`;
    const dist = Math.abs(wr - 50) / 5;
    return `rgba(148, 163, 184, ${(0.12 + (1 - dist) * 0.14).toFixed(2)})`;
  };

  function getCardInfo(code) {
    return (state.data?.card_catalog || {})[code] || { n: code, t: "Character", c: null, col: [], img: "" };
  }

  function getCardImgUrl(code) {
    const info = getCardInfo(code);
    if (!info.img) return "";
    return /^https?:\/\//i.test(info.img)
      ? info.img
      : `${state.data.image_base || "https://img.egmanevents.com/optcg/"}${info.img}`;
  }

  function cardFallbackHtml(code, colorLabel, cls) {
    return `<span class="card-fallback ${esc(cls)}"><span>${esc(code)}</span>${colorLabel && colorLabel !== "—" ? `<span class="fb-col">${esc(colorLabel)}</span>` : ""}</span>`;
  }

  window.__macaubaImgFail = function (imgEl) {
    if (!imgEl || imgEl.dataset.fbDone) return;
    imgEl.dataset.fbDone = "1";
    const code = imgEl.dataset.code || "CARD";
    const col = imgEl.dataset.color || "";
    const span = document.createElement("span");
    span.className = `card-fallback ${imgEl.className || ""}`;
    span.innerHTML = `<span>${esc(code)}</span>${col && col !== "—" ? `<span class="fb-col">${esc(col)}</span>` : ""}`;
    imgEl.replaceWith(span);
  };

  function leaderImgTag(code, cls = "ldr-avatar ldr-avatar-sm", zoomable = false) {
    const l = state.leaderByCode.get(code);
    const info = getCardInfo(code);
    const color = l?.color || "";
    const url = getCardImgUrl(code);
    const zoomAttr = zoomable ? ` data-zoom-code="${esc(code)}"` : "";
    if (!url) return cardFallbackHtml(code, color, cls);
    return `<img src="${esc(url)}" alt="${esc(info.n || code)}" class="${esc(cls)}" loading="lazy" referrerpolicy="no-referrer" data-code="${esc(code)}" data-color="${esc(color)}" onerror="window.__macaubaImgFail(this)"${zoomAttr} />`;
  }

  // Tooltip
  const tooltip = document.getElementById("tooltip");
  function showTooltip(html, evt) {
    tooltip.innerHTML = html;
    tooltip.classList.remove("hidden");
    positionTooltip(evt);
  }
  function positionTooltip(evt) {
    if (tooltip.classList.contains("hidden")) return;
    const pad = 14;
    const rect = tooltip.getBoundingClientRect();
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + rect.width > window.innerWidth - 8) x = evt.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 8) y = evt.clientY - rect.height - pad;
    tooltip.style.left = `${Math.max(8, x)}px`;
    tooltip.style.top = `${Math.max(8, y)}px`;
  }
  const hideTooltip = () => tooltip.classList.add("hidden");

  // Zoom Modal
  function openCardZoom(code) {
    const info = getCardInfo(code);
    const url = getCardImgUrl(code);
    const colTxt = (info.col || []).join(" / ") || "—";
    const costTxt = info.c !== null && info.c !== undefined ? ` · Custo ${info.c}` : "";
    document.getElementById("card-zoom-content").innerHTML = `
      ${url ? `<img src="${esc(url)}" alt="${esc(info.n)}" referrerpolicy="no-referrer" data-code="${esc(code)}" data-color="${esc(colTxt)}" onerror="window.__macaubaImgFail(this)" />` : cardFallbackHtml(code, colTxt, "ldr-avatar-lg")}
      <div class="zoom-cap">${esc(info.n)} <span class="code-pill">${esc(code)}</span></div>
      <div class="zoom-sub">${esc(info.t || "Carta")} · ${esc(colTxt)}${esc(costTxt)}</div>`;
    document.getElementById("card-zoom-modal").classList.remove("hidden");
  }

  function attachZoomHandlers(root) {
    root.querySelectorAll("[data-zoom-code]").forEach((el) =>
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        openCardZoom(el.dataset.zoomCode);
      })
    );
  }

  // Navegação
  function switchTab(tabId) {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const active = b.dataset.tab === tabId;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".tab-panel").forEach((p) =>
      p.classList.toggle("active", p.id === `tab-${tabId}`)
    );
    hideTooltip();
  }

  function openLeaderProfile(code) {
    if (!state.leaderByCode.has(code)) return;
    state.selectedLeader = code;
    renderExplorerList();
    renderExplorerDetail();
    switchTab("explorer");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ========== ESTADO REATIVO & MEMOIZADO POR FILTRO ==========
  const CAT_SHORT_LABELS = {
    todos: "Todos",
    comunidade: "Comunidade",
    oficial: "Oficiais",
    regional: "Regional",
    simulador_ranked: "Ranqueada",
  };

  function getFilteredView(catKey) {
    if (state.memoCache.has(catKey)) return state.memoCache.get(catKey);

    const { matrix_codes, matrix } = state.data;
    const wrMap = matrix.win_rate;
    const nMap = matrix.games;
    const isSim = catKey === "simulador_ranked";
    const raw = isSim ? state.data.simulador_ranked : state.data.categories?.[catKey];

    if (!raw || !raw.leaders || raw.leaders.length === 0) {
      const empty = { key: catKey, label: CAT_SHORT_LABELS[catKey] || catKey, isSim, isEmpty: true, leaders: [], tournaments: [], kpis: null };
      state.memoCache.set(catKey, empty);
      return empty;
    }

    // Recalcula 100% do share e da Chance de Vitória no Meta APENAS com os dados deste filtro!
    const rawLeaders = raw.leaders.map((l) => ({ ...l }));
    const totalPresence = rawLeaders.reduce((s, l) => s + (isSim ? (l.s2_meta_share_pct || 0) : (l.top_cut || 0)), 0) || 1;
    const inS2WithPresence = rawLeaders.filter((l) => l.in_s2 && (isSim ? (l.s2_meta_share_pct || 0) > 0 : (l.top_cut || 0) > 0));
    const sumMatched = inS2WithPresence.reduce((s, l) => s + (isSim ? (l.s2_meta_share_pct || 0) : (l.top_cut || 0)), 0) || 1;

    const top8Pool = [...inS2WithPresence].sort((a, b) => (isSim ? (b.s2_meta_share_pct || 0) - (a.s2_meta_share_pct || 0) : b.top_cut - a.top_cut)).slice(0, 8);
    const sumTop8 = top8Pool.reduce((s, l) => s + (isSim ? (l.s2_meta_share_pct || 0) : (l.top_cut || 0)), 0) || 1;
    const top8Set = new Set(top8Pool.map((l) => l.code));

    const playedPool = rawLeaders.filter((l) => l.in_s2 && (l.played || 0) > 0);
    const sumPlayed = playedPool.reduce((s, l) => s + (l.played || 0), 0);

    const leaders = rawLeaders.map((l) => {
      const weight = isSim ? (l.s2_meta_share_pct || 0) : (l.top_cut || 0);
      const share = (weight / totalPresence) * 100;
      let chance_all = null, chance_top8 = null, chance_played = null;
      if (l.in_s2) {
        chance_all = inS2WithPresence.reduce((s, o) => s + (((isSim ? (o.s2_meta_share_pct || 0) : o.top_cut) / sumMatched) * wrMap[l.code][o.code]), 0);
        chance_top8 = top8Pool.reduce((s, o) => s + (((isSim ? (o.s2_meta_share_pct || 0) : o.top_cut) / sumTop8) * wrMap[l.code][o.code]), 0);
        chance_played = sumPlayed > 0
          ? playedPool.reduce((s, o) => s + ((o.played / sumPlayed) * wrMap[l.code][o.code]), 0)
          : null;
      }
      return {
        ...l,
        in_top8: top8Set.has(l.code),
        meta_share_pct: Number(share.toFixed(2)),
        chance_all: chance_all !== null ? Number(chance_all.toFixed(2)) : null,
        chance_top8: chance_top8 !== null ? Number(chance_top8.toFixed(2)) : null,
        chance_played: chance_played !== null ? Number(chance_played.toFixed(2)) : null,
      };
    });

    // KPIs recalculados dinamicamente para este filtro!
    const s2Only = leaders.filter((l) => l.in_s2 && l.chance_all !== null);
    const byShare = [...leaders].sort((a, b) => b.meta_share_pct - a.meta_share_pct);
    const top1 = byShare[0];
    const top2 = byShare[1] || top1;
    const bestOverall = [...s2Only].sort((a, b) => b.chance_all - a.chance_all)[0];
    const bestInTop8 = [...s2Only.filter((l) => l.in_top8)].sort((a, b) => b.chance_all - a.chance_all)[0] || bestOverall;

    const minTC = isSim ? 0 : (raw.events_count >= 10 ? 3 : 1);
    const antiCands = s2Only.filter((l) => {
      if (!isSim && l.top_cut < minTC) return false;
      return wrMap[l.code][top1.code] >= 55 && wrMap[l.code][top2.code] >= 55;
    });
    const antiPick = antiCands.length ? [...antiCands].sort((a, b) => a.meta_share_pct - b.meta_share_pct)[0] : null;
    const antiScore = antiPick
      ? Number(((top1.meta_share_pct * wrMap[antiPick.code][top1.code] + top2.meta_share_pct * wrMap[antiPick.code][top2.code]) / Math.max(0.01, top1.meta_share_pct + top2.meta_share_pct)).toFixed(1))
      : null;

    const riskPool = s2Only.filter((l) => (isSim ? l.meta_share_pct >= 5 : l.top_cut >= Math.max(3, Math.round((raw.top_cut_total || 10) * 0.04))) && l.chance_all < 50);
    const riskPick = (riskPool.length ? riskPool : s2Only).sort((a, b) => a.chance_all - b.chance_all)[0];

    const computed = {
      key: catKey,
      shortLabel: CAT_SHORT_LABELS[catKey] || raw.label,
      label: raw.label,
      isSim,
      isEmpty: false,
      events_count: raw.events_count || 0,
      top_cut_total: raw.top_cut_total || 0,
      decklists_total: raw.decklists_total || 0,
      date_range: raw.date_range || "",
      leaders,
      tournaments: raw.tournaments || [],
      matrix_codes,
      kpis: {
        best: bestOverall,
        bestTop8: bestInTop8,
        top1,
        top2,
        anti: antiPick ? { leader: antiPick, score: antiScore, vs1: wrMap[antiPick.code][top1.code], n1: nMap[antiPick.code][top1.code], vs2: wrMap[antiPick.code][top2.code], n2: nMap[antiPick.code][top2.code] } : null,
        risk: riskPick,
      },
    };

    state.memoCache.set(catKey, computed);
    return computed;
  }

  function applyCategory(catKey) {
    state.category = catKey;
    document.querySelectorAll(".cat-pill").forEach((b) =>
      b.classList.toggle("active", b.dataset.cat === catKey)
    );

    const view = getFilteredView(catKey);
    state.catView = view;

    const emptyBanner = document.getElementById("empty-cat-banner");
    emptyBanner.classList.toggle("hidden", !view.isEmpty);
    document.querySelectorAll(".tab-panel").forEach((p) => p.style.display = view.isEmpty ? "none" : "");
    if (view.isEmpty) return;

    state.leaderByCode = new Map(view.leaders.map((l) => [l.code, l]));
    if (!state.leaderByCode.has(state.selectedLeader)) {
      state.selectedLeader = view.kpis.top1.code;
    }

    const badgeTxt = view.isSim
      ? `Ranqueada · ${view.leaders.length} líderes`
      : `${view.shortLabel} · ${view.events_count} torneios`;
    document.getElementById("sources-subtitle").textContent = view.isSim
      ? `Partidas ranqueadas do simulador (${state.data.sources.matchups.dataset})`
      : `${view.events_count} torneios · ${view.decklists_total} listas reais (${view.date_range})`;
    document.getElementById("active-filter-pill").textContent = `Filtro: ${badgeTxt}`;
    document.getElementById("ranking-filter-pill").textContent = badgeTxt;
    document.getElementById("sim-filter-pill").textContent = `Base: ${view.shortLabel}`;
    document.getElementById("th-tops-label").textContent = view.isSim ? "Jogos" : "Tops";
    document.getElementById("tournaments-card").classList.toggle("hidden", view.isSim);

    resetSimShares("official");
    renderKPIs();
    renderScatter();
    renderEVTable();
    renderTournamentsTable();
    renderHeatmap();
    renderExplorerList();
    renderExplorerDetail();
    renderSimulator();
  }

  // ========== INIT ==========
  async function init() {
    try {
      const resp = await fetch("./data/meta_data.json", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.data = await resp.json();

      document.getElementById("format-badge").textContent = state.data.format || "OP18";
      document.getElementById("last-updated-badge").innerHTML =
        `<span class="sync-dot" aria-hidden="true"></span>Atualizado: ${esc(state.data.last_updated_brt)}`;
      document.getElementById("footer-updated").textContent =
        `Última atualização: ${state.data.last_updated_brt}`;

      const egmanLink = document.getElementById("egman-all-link");
      if (egmanLink && state.data.sources?.tournaments?.url) egmanLink.href = state.data.sources.tournaments.url;

      bindEvents();
      applyCategory("todos");
    } catch (err) {
      const banner = document.getElementById("error-banner");
      banner.classList.remove("hidden");
      banner.innerHTML = `<strong>Ops! Não foi possível carregar os dados (${esc(err.message)}).</strong>`;
    }
  }

  // ========== ABA 1: VISÃO GERAL ==========
  function renderKPIs() {
    const k = state.catView.kpis;
    const isSim = state.catView.isSim;
    const cards = [
      {
        color: "#C98F3F",
        code: k.best.code,
        label: isSim ? "Mais Forte (Ranqueada)" : "Maior Força no Meta",
        value: fmtPct(k.best.chance_all, 1),
        leader: k.best.name,
        meta: k.best.code === k.bestTop8.code
          ? `${fmtPct(k.best.meta_share_pct, 1)} dos jogos`
          : `No Top 8: ${shortLeaderName(k.bestTop8.name)} (${fmtPct(k.bestTop8.chance_all, 1)})`,
      },
      {
        color: "#369EDA",
        code: k.top1.code,
        label: "Mais Jogado",
        value: fmtPct(k.top1.meta_share_pct, 1),
        leader: k.top1.name,
        meta: isSim ? `${fmtNum(k.top1.top_cut)} partidas` : `${k.top1.top_cut} tops neste filtro`,
      },
      k.anti
        ? {
            color: "#22C55E",
            code: k.anti.leader.code,
            label: "Counter do Meta",
            value: fmtPct(k.anti.score, 1),
            leader: k.anti.leader.name,
            meta: `Vence ${shortLeaderName(k.top1.name)} (${fmtPct(k.anti.vs1, 0)}) e ${shortLeaderName(k.top2.name)} (${fmtPct(k.anti.vs2, 0)})`,
          }
        : {
            color: "#22C55E",
            code: k.bestTop8.code,
            label: "Melhor Escolha do Top 8",
            value: fmtPct(k.bestTop8.chance_all, 1),
            leader: k.bestTop8.name,
            meta: `${fmtPct(k.bestTop8.meta_share_pct, 1)} dos decks`,
          },
      {
        color: "#EF4444",
        code: k.risk.code,
        label: "Escolha Arriscada",
        value: fmtPct(k.risk.chance_all, 1),
        leader: k.risk.name,
        meta: `${fmtPct(k.risk.meta_share_pct, 1)} aparece, mas sofre na média`,
      },
    ];

    const grid = document.getElementById("kpi-grid");
    grid.innerHTML = cards
      .map(
        (c) => `
        <div class="kpi-card" style="--kpi-color:${c.color}" data-open-leader="${esc(c.code)}">
          ${leaderImgTag(c.code, "ldr-avatar ldr-avatar-kpi")}
          <div class="kpi-body">
            <span class="kpi-label">${esc(c.label)}</span>
            <span class="kpi-value" style="color:${c.color}">${esc(c.value)}</span>
            <span class="kpi-leader">${esc(c.leader)}</span>
            <span class="kpi-meta">${esc(c.meta)}</span>
          </div>
        </div>`
      )
      .join("");
    grid.querySelectorAll("[data-open-leader]").forEach((el) =>
      el.addEventListener("click", () => openLeaderProfile(el.dataset.openLeader))
    );
  }

  function renderScatter() {
    const svg = document.getElementById("scatter-svg");
    const basis = state.evBasis;
    const pts = state.catView.leaders.filter((l) => l.in_s2 && l[basis] !== null);
    if (!pts.length) { svg.innerHTML = ""; return; }

    const W = 920, H = 380;
    const m = { top: 26, right: 32, bottom: 48, left: 56 };
    const iw = W - m.left - m.right, ih = H - m.top - m.bottom;

    const maxShare = Math.max(18, ...pts.map((p) => p.meta_share_pct)) * 1.12;
    const evVals = pts.map((p) => p[basis]);
    const minEV = Math.floor((Math.min(...evVals) - 2) / 2) * 2;
    const maxEV = Math.ceil((Math.max(...evVals) + 2) / 2) * 2;
    const x = (s) => m.left + (s / maxShare) * iw;
    const y = (e) => m.top + ih - ((e - minEV) / Math.max(2, maxEV - minEV)) * ih;
    const isSim = state.catView.isSim;
    const rScale = (tc) => isSim ? Math.max(12, Math.min(23, 9 + Math.sqrt(tc) * 0.09)) : Math.max(10, Math.min(24, 8 + Math.sqrt(tc) * 1.7));

    let grid = "";
    for (let e = minEV; e <= maxEV; e += 2) {
      const yy = y(e), is50 = e === 50;
      grid += `<line x1="${m.left}" y1="${yy}" x2="${W - m.right}" y2="${yy}" stroke="${is50 ? "#369EDA" : "#3A2E23"}" stroke-width="${is50 ? 1.5 : 0.75}" stroke-dasharray="${is50 ? "5 4" : "none"}" opacity="${is50 ? 0.9 : 0.65}" />`;
      grid += `<text x="${m.left - 10}" y="${yy + 4}" text-anchor="end" font-size="11" fill="${is50 ? "#7CC4EC" : "#A69885"}">${e}%</text>`;
    }
    const stepX = maxShare > 30 ? 10 : 5;
    for (let s = 0; s <= Math.ceil(maxShare); s += stepX) {
      const xx = x(s);
      grid += `<line x1="${xx}" y1="${m.top}" x2="${xx}" y2="${H - m.bottom}" stroke="#3A2E23" stroke-width="0.75" opacity="0.5" />`;
      grid += `<text x="${xx}" y="${H - m.bottom + 18}" text-anchor="middle" font-size="11" fill="#A69885">${s}%</text>`;
    }

    const defs = pts
      .map((p) => {
        const cx = x(p.meta_share_pct), cy = y(p[basis]), r = rScale(p.top_cut);
        return `<clipPath id="clip-${esc(p.code)}"><circle cx="${cx}" cy="${cy}" r="${(r - 2).toFixed(1)}" /></clipPath>`;
      })
      .join("");

    const circles = pts
      .sort((a, b) => b.top_cut - a.top_cut)
      .map((p) => {
        const cx = x(p.meta_share_pct), cy = y(p[basis]), r = rScale(p.top_cut);
        const ev = p[basis];
        const stroke = ev >= 52 ? "#22C55E" : ev >= 48 ? "#C98F3F" : "#EF4444";
        const url = getCardImgUrl(p.code);
        return `
          <g class="scatter-pt" data-code="${esc(p.code)}" style="cursor:pointer">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="#1D1712" stroke="${stroke}" stroke-width="2.5" />
            ${url ? `<image href="${esc(url)}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMin slice" clip-path="url(#clip-${esc(p.code)})" />` : `<text x="${cx}" y="${cy + 3}" text-anchor="middle" font-size="8" fill="#F7E387">${esc(p.code.slice(-3))}</text>`}
          </g>`;
      })
      .join("");

    const yLabel = basis === "chance_top8" ? "Chance vs Top 8 (%)" : basis === "chance_played" ? "Chance por inscrições (%)" : "Chance de Vitória no Meta (%)";
    svg.innerHTML = `
      <defs>${defs}</defs>
      <rect x="${m.left}" y="${m.top}" width="${iw}" height="${ih}" fill="#0B0806" rx="6" />
      ${grid}
      <text x="${m.left + iw / 2}" y="${H - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="#DFD5C7">Quanto aparece — ${esc(state.catView.shortLabel)} (%)</text>
      <text x="16" y="${m.top + ih / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="#DFD5C7" transform="rotate(-90 16 ${m.top + ih / 2})">${yLabel}</text>
      <text x="${W - m.right - 8}" y="${y(50) - 6}" text-anchor="end" font-size="10.5" fill="#7CC4EC">50% (meio a meio)</text>
      ${circles}`;

    svg.querySelectorAll(".scatter-pt").forEach((g) => {
      const l = state.leaderByCode.get(g.dataset.code);
      g.addEventListener("mouseenter", (evt) => {
        showTooltip(
          `<div class="tt-title">${leaderImgTag(l.code, "ldr-avatar ldr-avatar-sm")} <div>${esc(l.name)}<br/><span style="color:#a69885;font-size:10.5px">${esc(l.code)}</span></div></div>
           <div class="tt-row"><span class="tt-label">Quanto aparece</span><strong>${fmtPct(l.meta_share_pct, 1)}</strong></div>
           <div class="tt-row"><span class="tt-label">${yLabel}</span><strong class="${l[basis] >= 50 ? "val-good" : "val-bad"}">${fmtPct(l[basis], 1)}</strong></div>
           <div class="tt-row"><span class="tt-label">Vitórias no geral</span><strong>${fmtPct(l.s2_overall_wr, 1)}</strong></div>
           <div class="tt-row"><span class="tt-label">${isSim ? "Partidas" : "Tops"}</span><strong>${fmtNum(l.top_cut)}</strong></div>
           <div class="tt-status" style="color:#a69885">Clique para abrir o guia completo</div>`,
          evt
        );
      });
      g.addEventListener("mousemove", positionTooltip);
      g.addEventListener("mouseleave", hideTooltip);
      g.addEventListener("click", () => openLeaderProfile(l.code));
    });
  }

  function renderEVTable() {
    const q = state.overviewSearch.trim().toLowerCase();
    let rows = state.catView.leaders.filter((l) => {
      if (!state.showS1OnlyOverview && !l.in_s2) return false;
      if (q && !`${l.name} ${l.code}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const key = state.sortKey;
    const dir = state.sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (key === "name") return dir * a.name.localeCompare(b.name, "pt-BR");
      const va = a[key] === null || a[key] === undefined ? -9999 : Number(a[key]);
      const vb = b[key] === null || b[key] === undefined ? -9999 : Number(b[key]);
      return dir * (va - vb);
    });

    document.querySelectorAll("#ev-table thead th").forEach((th) => th.classList.toggle("sort-active", th.dataset.sort === key));
    const maxShare = Math.max(...state.catView.leaders.map((l) => l.meta_share_pct || 0), 1);
    const barEV = (val) => {
      if (val === null || val === undefined) return `<span class="val-nd">N/D</span>`;
      const pct = Math.max(0, Math.min(100, ((val - 38) / 22) * 100));
      const color = val >= 52 ? "#22C55E" : val >= 48 ? "#C98F3F" : "#EF4444";
      return `<div class="bar-wrap"><div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div></div><span class="${val >= 50 ? "val-good" : "val-bad"}">${fmtPct(val, 1)}</span></div>`;
    };

    const antiCode = state.catView.kpis?.anti?.leader?.code;
    const riskCode = state.catView.kpis?.risk?.code;
    const tbody = document.getElementById("ev-table-body");
    tbody.innerHTML = rows
      .map((l, idx) => {
        const badges = [];
        if (l.in_top8) badges.push(`<span class="tag tag-t8">Top 8</span>`);
        if (antiCode && l.code === antiCode) badges.push(`<span class="tag tag-anti">Counter do meta</span>`);
        else if (riskCode && l.code === riskCode && l.chance_all < 50) badges.push(`<span class="tag tag-risk">Arriscado</span>`);
        else if (!state.catView.isSim && l.top_cut > 0 && l.top_cut < 3) badges.push(`<span class="tag tag-warn">Poucos jogos</span>`);
        if (!l.in_s2) badges.push(`<span class="tag tag-muted">Sem confrontos</span>`);
        const shareW = ((l.meta_share_pct || 0) / maxShare) * 100;
        return `
          <tr data-code="${esc(l.code)}">
            <td style="color:var(--text-muted)">${idx + 1}</td>
            <td>
              <div class="leader-cell">
                ${leaderImgTag(l.code, "ldr-avatar ldr-avatar-sm")}
                <div><strong>${esc(l.name)}</strong><br/><span class="code-pill">${esc(l.code)}</span></div>
              </div>
            </td>
            <td class="num"><div class="bar-wrap"><div class="bar-track"><div class="bar-fill" style="width:${shareW.toFixed(1)}%;background:#369EDA"></div></div><span>${fmtPct(l.meta_share_pct, 1)}</span></div></td>
            <td class="num">${fmtNum(l.top_cut)}</td>
            <td class="num ${wrClass(l.s2_overall_wr)}">${fmtPct(l.s2_overall_wr, 1)}</td>
            <td class="num">${barEV(l.chance_all)}</td>
            <td class="num">${barEV(l.chance_top8)}</td>
            <td>${badges.join(" ") || `<span class="tag tag-muted">—</span>`}</td>
          </tr>`;
      })
      .join("");
    tbody.querySelectorAll("tr").forEach((tr) => tr.addEventListener("click", () => openLeaderProfile(tr.dataset.code)));
  }

  function renderTournamentsTable() {
    const tbody = document.getElementById("tournaments-table-body");
    if (!tbody) return;
    const list = state.catView.tournaments || [];
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="val-nd">Sem torneios para este filtro no momento.</td></tr>`;
      return;
    }
    const catTag = (c) =>
      c === "comunidade" ? `<span class="tag tag-com">Comunidade</span>`
        : c === "oficial" ? `<span class="tag tag-ofi">Oficial</span>`
        : `<span class="tag tag-reg">Regional</span>`;

    tbody.innerHTML = list
      .map((t) => {
        const winHtml = t.winner_code
          ? `<div class="leader-cell">${leaderImgTag(t.winner_code, "ldr-avatar ldr-avatar-sm")}<span>${esc(t.winner_name || t.winner_code)}</span></div>`
          : `<span class="val-nd">N/D</span>`;
        return `
          <tr style="cursor:default">
            <td style="color:var(--text-muted);font-variant-numeric:tabular-nums">${esc(t.date || "N/D")}</td>
            <td><a href="${esc(t.url)}" target="_blank" rel="noopener"><strong>${esc(t.name)}</strong> ↗</a></td>
            <td>${catTag(t.category)}</td>
            <td>${winHtml}</td>
            <td class="num">${t.players ? fmtNum(t.players) : `<span class="val-nd">—</span>`}</td>
            <td class="num">${t.decklists}/${t.top_cut}</td>
            <td><button type="button" class="btn btn-sm btn-primary" data-open-tourney="${esc(t.id)}">Ver Listas</button></td>
          </tr>`;
      })
      .join("");
    tbody.querySelectorAll("[data-open-tourney]").forEach((btn) =>
      btn.addEventListener("click", () => openTournamentModal(btn.dataset.openTourney))
    );
  }

  // ========== MODAIS DE TORNEIO & DECKLIST ==========
  function openTournamentModal(tid) {
    const t = (state.data.categories.todos.tournaments || []).find((x) => x.id === tid);
    const lists = state.data.decklists?.[tid] || [];
    if (!t) return;
    document.getElementById("t-modal-title").textContent = t.name;
    document.getElementById("t-modal-sub").textContent = `${t.date}${t.players ? ` · ${fmtNum(t.players)} jogadores` : ""} · ${lists.length} decklists`;
    document.getElementById("t-modal-link").href = t.url;

    const body = document.getElementById("t-modal-body");
    body.innerHTML = lists.length
      ? `<div class="topcut-list">${lists
          .map((r, i) => {
            const lInfo = getCardInfo(r.l);
            const count = Object.values(r.d || {}).reduce((s, q) => s + q, 0);
            return `
              <div class="topcut-row">
                <div class="topcut-left">
                  <span class="place-badge ${r.p === 1 ? "place-1" : r.p === 2 ? "place-2" : ""}">${r.p}º</span>
                  ${leaderImgTag(r.l, "ldr-avatar ldr-avatar-md", true)}
                  <div>
                    <strong>${esc(lInfo.n || r.l)}</strong> <span class="code-pill">${esc(r.l)}</span>
                    <div class="mu-sub">${esc(r.pl || "Jogador")} · ${count ? `${count} cartas` : "Sem lista"}</div>
                  </div>
                </div>
                ${count ? `<button type="button" class="btn btn-sm btn-primary" data-open-deck="${esc(tid)}:${i}">Abrir Lista</button>` : `<span class="val-nd">N/D</span>`}
              </div>`;
          })
          .join("")}</div>`
      : `<p class="val-nd">Nenhuma lista registrada para este torneio.</p>`;
    attachZoomHandlers(body);
    body.querySelectorAll("[data-open-deck]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const [id, idx] = btn.dataset.openDeck.split(":");
        openDeckModal(state.data.decklists[id][Number(idx)], t);
      })
    );
    document.getElementById("tournament-modal").classList.remove("hidden");
  }

  function openDeckModal(rec, tourney) {
    state.currentDeck = { rec, tourney };
    document.getElementById("deck-modal").classList.remove("hidden");
    renderDeckModalBody();
  }

  function renderDeckModalBody() {
    if (!state.currentDeck) return;
    const { rec, tourney } = state.currentDeck;
    const lInfo = getCardInfo(rec.l);
    const totalCards = Object.values(rec.d || {}).reduce((s, q) => s + q, 0);
    document.getElementById("d-modal-title").textContent = `${lInfo.n || rec.l} — ${rec.p}º lugar`;
    document.getElementById("d-modal-sub").textContent = `${rec.pl || "Jogador"} · ${tourney?.name || "Egman Events"} · ${totalCards} cartas + Líder`;
    document.getElementById("d-modal-egman").href = rec.u || tourney?.url || state.data.sources.tournaments.url;

    const entries = Object.entries(rec.d || {}).map(([code, qty]) => {
      const info = getCardInfo(code);
      return { code, qty, name: info.n || code, type: info.t || "Character", cost: info.c, col: (info.col || []).join("/"), img: getCardImgUrl(code) };
    });

    const renderGroup = (title, items) => {
      if (!items.length) return "";
      const sum = items.reduce((s, x) => s + x.qty, 0);
      return `
        <div class="deck-group">
          <div class="deck-group-head"><span>${esc(title)}</span><span>${sum} cartas</span></div>
          <div class="deck-grid">
            ${items.map((c) => `
              <div class="deck-tile" data-zoom-code="${esc(c.code)}" title="Clique para ampliar">
                <span class="qty-badge">${c.qty}x</span>
                ${c.cost !== null && c.cost !== undefined ? `<span class="cost-badge">${c.cost}</span>` : ""}
                ${c.img ? `<img src="${esc(c.img)}" alt="${esc(c.name)}" loading="lazy" referrerpolicy="no-referrer" data-code="${esc(c.code)}" data-color="${esc(c.col)}" onerror="window.__macaubaImgFail(this)" />` : cardFallbackHtml(c.code, c.col, "")}
                <div class="deck-tile-cap">${esc(c.name)}</div>
              </div>`).join("")}
          </div>
        </div>`;
    };

    let groupsHtml = "";
    if (state.deckSort === "type") {
      groupsHtml =
        renderGroup("Characters", entries.filter((e) => e.type === "Character").sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99) || a.code.localeCompare(b.code))) +
        renderGroup("Events", entries.filter((e) => e.type === "Event").sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99) || a.code.localeCompare(b.code))) +
        renderGroup("Stages", entries.filter((e) => e.type === "Stage").sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99) || a.code.localeCompare(b.code))) +
        renderGroup("Outros", entries.filter((e) => !["Character", "Event", "Stage"].includes(e.type)));
    } else {
      groupsHtml = renderGroup("Todas as cartas (do menor ao maior custo)", [...entries].sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99) || a.type.localeCompare(b.type)));
    }

    const body = document.getElementById("d-modal-body");
    body.innerHTML = `
      <div class="deck-hero">
        ${leaderImgTag(rec.l, "deck-leader-img", true)}
        <div class="deck-hero-info">
          <h3>${esc(lInfo.n || rec.l)} <span class="code-pill">${esc(rec.l)}</span></h3>
          <p>Clique em qualquer carta para ampliar e ler o efeito com calma.</p>
        </div>
      </div>${groupsHtml}`;
    attachZoomHandlers(body);
  }

  function copyCurrentDeckOPTCGSim() {
    if (!state.currentDeck) return;
    const { rec } = state.currentDeck;
    const txt = [`1x${rec.l}`, ...Object.entries(rec.d || {}).sort(([a], [b]) => a.localeCompare(b)).map(([c, q]) => `${q}x${c}`)].join("\n");
    const btn = document.getElementById("copy-optcgsim-btn");
    const done = () => { const old = btn.textContent; btn.textContent = "✓ Copiado!"; setTimeout(() => (btn.textContent = old), 1800); };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(done).catch(() => prompt("Copie a lista:", txt));
    else prompt("Copie a lista:", txt);
  }

  // ========== ABA 2: CONFRONTOS ==========
  function renderHeatmap() {
    const table = document.getElementById("heatmap-table");
    const { matrix_codes, matrix } = state.data;
    const q = state.matrixSearch.trim().toLowerCase();
    const allCodes = [...matrix_codes];
    if (state.matrixShowND) {
      state.catView.leaders.forEach((l) => { if (!l.in_s2 && l.top_cut > 0 && !allCodes.includes(l.code)) allCodes.push(l.code); });
    }
    const rowCodes = allCodes.filter((c) => {
      if (!q) return true;
      const l = state.leaderByCode.get(c) || getCardInfo(c);
      return `${l.name || l.n || c} ${c}`.toLowerCase().includes(q);
    });
    const matchSet = new Set(rowCodes);

    let html = `<thead><tr><th class="corner">Seu líder ↓ vs Oponente →</th>`;
    allCodes.forEach((c, ci) => {
      const l = state.leaderByCode.get(c) || { name: getCardInfo(c).n, meta_share_pct: 0 };
      html += `<th data-col="${ci}"${q && !matchSet.has(c) ? ' style="opacity:0.4"' : ""} title="${esc(l.name)} (${esc(c)})">
        <div class="col-head-wrap">${leaderImgTag(c, "ldr-avatar-hm")}<span class="col-head-code">${esc(c)}</span><span class="col-head-share">${fmtPct(l.meta_share_pct, 1)}</span></div>
      </th>`;
    });
    html += `</tr></thead><tbody>`;

    rowCodes.forEach((r, ri) => {
      const rl = state.leaderByCode.get(r) || { name: getCardInfo(r).n, meta_share_pct: 0 };
      html += `<tr><th class="row-head" data-row="${ri}" data-open="${esc(r)}">
        <div class="row-head-flex">${leaderImgTag(r, "ldr-avatar-hm")}<div class="row-head-inner"><span class="row-head-name">${esc(rl.name)}</span><span class="row-head-code">${esc(r)} · ${fmtPct(rl.meta_share_pct, 1)}</span></div></div>
      </th>`;
      allCodes.forEach((c, ci) => {
        const has = matrix.win_rate[r] && matrix.win_rate[r][c] !== undefined;
        const isMirror = r === c;
        const dimCls = q && !matchSet.has(c) ? " dimmed" : "";
        if (!has) { html += `<td class="hm-cell nd${dimCls}" data-row="${ri}" data-col="${ci}" data-r="${esc(r)}" data-c="${esc(c)}">—</td>`; return; }
        const wr = matrix.win_rate[r][c], n = matrix.games[r][c], sp = matrix.split_1st_2nd[r][c];
        const hideLow = state.matrixHideLow && n < 100;
        const label = hideLow ? "—" : state.matrixMetric === "wr" ? fmtPct(wr, 0) : state.matrixMetric === "split" ? sp : fmtNum(n);
        const textColor = isMirror ? "#A69885" : wr >= 55 ? "#DCFCE7" : wr <= 45 ? "#FEE2E2" : "#FAF5EE";
        html += `<td class="hm-cell${isMirror ? " mirror" : ""}${dimCls}" style="background:${heatmapBg(wr, isMirror)};color:${textColor}" data-row="${ri}" data-col="${ci}" data-r="${esc(r)}" data-c="${esc(c)}">${esc(label)}</td>`;
      });
      html += `</tr>`;
    });
    table.innerHTML = html + `</tbody>`;

    const clearHL = () => table.querySelectorAll(".row-hl,.col-hl,.cell-active").forEach((el) => el.classList.remove("row-hl", "col-hl", "cell-active"));
    table.querySelectorAll("tbody th.row-head").forEach((th) => th.addEventListener("click", () => openLeaderProfile(th.dataset.open)));
    table.querySelectorAll("td.hm-cell").forEach((td) => {
      td.addEventListener("mouseenter", (evt) => {
        clearHL();
        td.classList.add("cell-active");
        table.querySelectorAll(`[data-row="${td.dataset.row}"]`).forEach((el) => el.classList.add("row-hl"));
        table.querySelectorAll(`[data-col="${td.dataset.col}"]`).forEach((el) => el.classList.add("col-hl"));
        const rc = td.dataset.r, cc = td.dataset.c;
        const rl = state.leaderByCode.get(rc) || { name: rc }, cl = state.leaderByCode.get(cc) || { name: cc };
        if (!matrix.win_rate[rc] || matrix.win_rate[rc][cc] === undefined) {
          showTooltip(`<div class="tt-title">${esc(rl.name)} vs ${esc(cl.name)}</div><div class="tt-row"><span class="tt-label">Sem dados ainda</span></div>`, evt);
          return;
        }
        const wr = matrix.win_rate[rc][cc], n = matrix.games[rc][cc], sp = matrix.split_1st_2nd[rc][cc];
        const status = wr >= 55 ? "Bom confronto" : wr <= 45 ? "Confronto difícil" : "Confronto parecido";
        const stCol = wr >= 55 ? "#4ade80" : wr <= 45 ? "#f87171" : "#dfd5c7";
        showTooltip(
          `<div class="tt-title">${leaderImgTag(rc, "ldr-avatar-hm")} <span>${esc(shortLeaderName(rl.name))} vs ${esc(shortLeaderName(cl.name))}</span></div>
           <div class="tt-row"><span class="tt-label">Chance de vitória</span><strong class="${wrClass(wr)}">${fmtPct(wr, 1)}</strong></div>
           <div class="tt-row"><span class="tt-label">1º / 2º Turno</span><strong>${esc(sp)}</strong></div>
           <div class="tt-row"><span class="tt-label">Partidas registradas</span><strong>${fmtNum(n)}</strong></div>
           <div class="tt-status" style="color:${stCol}">${status}</div>`,
          evt
        );
      });
      td.addEventListener("mousemove", positionTooltip);
      td.addEventListener("mouseleave", () => { clearHL(); hideTooltip(); });
      td.addEventListener("click", () => openLeaderProfile(td.dataset.r));
    });
  }

  // ========== ABA 3: GUIAS DE LÍDERES ==========
  function renderExplorerList() {
    const q = state.explorerSearch.trim().toLowerCase();
    const list = state.catView.leaders
      .filter((l) => !q || `${l.name} ${l.code}`.toLowerCase().includes(q))
      .sort((a, b) => (b.meta_share_pct - a.meta_share_pct) || ((b.chance_all ?? -1) - (a.chance_all ?? -1)));

    const container = document.getElementById("explorer-leader-list");
    container.innerHTML = list
      .map((l) => {
        const active = l.code === state.selectedLeader ? "active" : "";
        const evColor = l.chance_all === null ? "var(--text-muted)" : l.chance_all >= 50 ? "#4ade80" : "#f87171";
        return `
          <button type="button" class="leader-item ${active}" data-code="${esc(l.code)}">
            <div class="leader-item-left">
              ${leaderImgTag(l.code, "ldr-avatar ldr-avatar-sm")}
              <div style="min-width:0">
                <span class="leader-item-name">${esc(l.name)} ${l.in_top8 ? "★" : ""}</span>
                <span class="leader-item-sub">${fmtPct(l.meta_share_pct, 1)} aparece</span>
              </div>
            </div>
            <span class="leader-item-ev" style="color:${evColor}">${l.chance_all !== null ? fmtPct(l.chance_all, 1) : "N/D"}</span>
          </button>`;
      })
      .join("");
    container.querySelectorAll(".leader-item").forEach((btn) =>
      btn.addEventListener("click", () => { state.selectedLeader = btn.dataset.code; renderExplorerList(); renderExplorerDetail(); })
    );
  }

  function renderCardRow(c, totalLists) {
    const d = c.dist || {};
    const seg = (k, cls) => d[k] ? `<div class="${cls}" style="width:${((d[k] / totalLists) * 100).toFixed(1)}%"></div>` : "";
    const distTxt = Object.entries(d).map(([k, v]) => `${k}x:${v}`).join(" · ");
    const imgUrl = getCardImgUrl(c.code);
    const col = (getCardInfo(c.code).col || []).join("/");
    return `
      <div class="deck-card-row">
        ${imgUrl ? `<img src="${esc(imgUrl)}" alt="${esc(c.name)}" class="card-thumb-xs" loading="lazy" referrerpolicy="no-referrer" data-code="${esc(c.code)}" data-color="${esc(col)}" data-zoom-code="${esc(c.code)}" onerror="window.__macaubaImgFail(this)" />` : cardFallbackHtml(c.code, col, "card-thumb-xs")}
        <div class="deck-card-body">
          <div class="deck-card-top">
            <span class="deck-card-name">${esc(c.name)}</span>
            <span class="deck-card-pct">${fmtPct(c.pct, 0)} das listas</span>
          </div>
          <div class="dist-bar">${seg("6","seg-56")}${seg("5","seg-56")}${seg("4","seg-4")}${seg("3","seg-3")}${seg("2","seg-2")}${seg("1","seg-1")}</div>
          <div class="deck-card-meta"><span>${esc(distTxt)}</span><span>Média ${String(c.avg_inc).replace(".", ",")}x</span></div>
        </div>
      </div>`;
  }

  function getLeaderDecklistsInCategory(leaderCode) {
    const tourneyMap = new Map((state.catView.tournaments || []).map((t) => [t.id, t]));
    const out = [];
    tourneyMap.forEach((tourney, tid) => {
      (state.data.decklists?.[tid] || []).forEach((rec) => {
        if (rec.l === leaderCode && rec.d && Object.keys(rec.d).length > 0) out.push({ rec, tourney });
      });
    });
    return out.sort((a, b) => a.rec.p - b.rec.p || (b.tourney.date || "").localeCompare(a.tourney.date || ""));
  }

  function renderExplorerDetail() {
    const l = state.leaderByCode.get(state.selectedLeader);
    const panel = document.getElementById("explorer-detail");
    if (!l) return;

    const badges = [];
    if (l.in_top8) badges.push(`<span class="tag tag-t8">Top 8</span>`);
    if (state.catView.kpis?.anti?.leader?.code === l.code) badges.push(`<span class="tag tag-anti">Counter do meta</span>`);
    if (l.color && l.color !== "—") badges.push(`<span class="tag tag-muted">${esc(l.color)}</span>`);

    let muHtml = "";
    if (l.in_s2) {
      const oppList = state.data.matrix_codes
        .filter((o) => o !== l.code)
        .map((o) => {
          const ol = state.leaderByCode.get(o) || { name: getCardInfo(o).n };
          return { code: o, name: ol.name, wr: state.data.matrix.win_rate[l.code][o], n: state.data.matrix.games[l.code][o], sp: state.data.matrix.split_1st_2nd[l.code][o] };
        });
      const best3 = [...oppList].sort((a, b) => b.wr - a.wr).slice(0, 3);
      const worst3 = [...oppList].sort((a, b) => a.wr - b.wr).slice(0, 3);
      const muRow = (m, cls) => `
        <div class="mu-row ${cls}" data-jump="${esc(m.code)}">
          <div class="mu-left">${leaderImgTag(m.code, "ldr-avatar ldr-avatar-sm")}<div><div class="mu-name">${esc(m.name)}</div><div class="mu-sub">1º/2º: ${esc(m.sp)} · ${fmtNum(m.n)} jogos</div></div></div>
          <span class="mu-wr ${cls === "fav" ? "val-good" : "val-bad"}">${fmtPct(m.wr, 0)}</span>
        </div>`;
      muHtml = `
        <div class="mu-pair-grid">
          <div class="card"><h3 class="card-group-title" style="color:#4ade80">Ganha bem de</h3><div class="mu-list">${best3.map((m) => muRow(m, "fav")).join("")}</div></div>
          <div class="card"><h3 class="card-group-title" style="color:#f87171">Sofre contra</h3><div class="mu-list">${worst3.map((m) => muRow(m, "unfav")).join("")}</div></div>
        </div>`;
    } else {
      muHtml = `<div class="card"><p class="val-nd" style="margin:0">Ainda sem confrontos registrados para este líder.</p></div>`;
    }

    const decklists = state.catView.isSim ? [] : getLeaderDecklistsInCategory(l.code);
    let cardsHtml = "";
    if (state.catView.isSim) {
      cardsHtml = `<div class="card"><p class="val-nd" style="margin:0">Troque o filtro no topo para <strong>Todos</strong>, <strong>Comunidade</strong>, <strong>Oficiais</strong> ou <strong>Regional</strong> para ver as listas e cartas.</p></div>`;
    } else {
      const coreTechActive = state.explorerCardMode === "core_tech";
      let bodyHtml = "";
      if (coreTechActive) {
        if (l.cards && l.cards.length > 0) {
          const core = l.cards.filter((c) => c.category === "core");
          const tech = l.cards.filter((c) => c.category === "tech");
          const flex = l.cards.filter((c) => c.category === "flex");
          bodyHtml = `
            <div class="dist-legend"><span><i class="seg-56"></i>5–6x</span><span><i class="seg-4"></i>4x</span><span><i class="seg-3"></i>3x</span><span><i class="seg-2"></i>2x</span><span><i class="seg-1"></i>1x</span></div>
            <div class="cards-section-grid">
              <div><h3 class="card-group-title">Base do deck <span class="tag tag-t8">${core.length}</span></h3>${core.map((c) => renderCardRow(c, l.decklists)).join("") || `<p class="val-nd">—</p>`}</div>
              <div><h3 class="card-group-title">Variações e techs <span class="tag tag-warn">${tech.length}</span></h3>${tech.map((c) => renderCardRow(c, l.decklists)).join("") || `<p class="val-nd">—</p>`}</div>
            </div>
            ${flex.length ? `<details class="flex-collapse"><summary>Outras cartas que aparecem (${flex.length})</summary>${flex.map((c) => renderCardRow(c, l.decklists)).join("")}</details>` : ""}`;
        } else {
          bodyHtml = `<p class="val-nd">${decklists.length ? `Clique em <strong>Listas de Top Cut (${decklists.length})</strong> para ver as listas reais deste líder.` : "Sem listas publicadas neste filtro."}</p>`;
        }
      } else {
        bodyHtml = decklists.length
          ? `<div class="topcut-list">${decklists.slice(0, 30).map((item, idx) => `
              <div class="topcut-row">
                <div class="topcut-left">
                  <span class="place-badge ${item.rec.p === 1 ? "place-1" : item.rec.p === 2 ? "place-2" : ""}">${item.rec.p}º</span>
                  <div><strong>${esc(item.tourney.name)}</strong><div class="mu-sub">${esc(item.tourney.date)} · ${esc(item.rec.pl || "Jogador")}</div></div>
                </div>
                <button type="button" class="btn btn-sm btn-primary" data-open-ldr-deck="${idx}">Abrir Lista</button>
              </div>`).join("")}</div>`
          : `<p class="val-nd">Sem listas publicadas neste filtro.</p>`;
      }

      cardsHtml = `
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Cartas e Listas (${esc(state.catView.shortLabel)})</h2>
              <p class="card-desc">Clique em qualquer carta para ampliar e ler o efeito.</p>
            </div>
            <div class="segmented" id="explorer-mode-toggle">
              <button type="button" data-mode="core_tech" class="${coreTechActive ? "active" : ""}">Base vs. Techs</button>
              <button type="button" data-mode="decklists" class="${!coreTechActive ? "active" : ""}">Listas de Top Cut (${decklists.length})</button>
            </div>
          </div>
          ${bodyHtml}
        </div>`;
    }

    panel.innerHTML = `
      <div class="card">
        <div class="profile-header">
          <div class="profile-hero">
            ${leaderImgTag(l.code, "ldr-avatar-lg", true)}
            <div>
              <h2 class="profile-title">${esc(l.name)} <span class="code-pill">${esc(l.code)}</span></h2>
              <div class="profile-badges">${badges.join("")}</div>
            </div>
          </div>
          <button type="button" class="btn" id="jump-to-matrix-btn">Ver confrontos →</button>
        </div>
        <div class="profile-stats">
          <div class="stat-mini"><div class="stat-mini-label">Quanto aparece</div><div class="stat-mini-value">${fmtPct(l.meta_share_pct, 1)}</div><div class="stat-mini-sub">${fmtNum(l.top_cut)} ${state.catView.isSim ? "jogos" : `tops · ${l.titles} título(s)`}</div></div>
          <div class="stat-mini"><div class="stat-mini-label">Chance no Meta</div><div class="stat-mini-value ${l.chance_all === null ? "val-nd" : l.chance_all >= 50 ? "val-good" : "val-bad"}">${fmtPct(l.chance_all, 1)}</div><div class="stat-mini-sub">vs Top 8: ${fmtPct(l.chance_top8, 1)}</div></div>
          <div class="stat-mini"><div class="stat-mini-label">Vitórias no geral</div><div class="stat-mini-value ${wrClass(l.s2_overall_wr)}">${fmtPct(l.s2_overall_wr, 1)}</div><div class="stat-mini-sub">1º: ${fmtPct(l.s2_first_wr, 0)} · 2º: ${fmtPct(l.s2_second_wr, 0)}</div></div>
        </div>
      </div>
      ${muHtml}
      ${cardsHtml}`;

    attachZoomHandlers(panel);
    panel.querySelectorAll("[data-jump]").forEach((el) => el.addEventListener("click", () => { state.selectedLeader = el.dataset.jump; renderExplorerList(); renderExplorerDetail(); }));
    panel.querySelectorAll("#explorer-mode-toggle button").forEach((btn) =>
      btn.addEventListener("click", () => { state.explorerCardMode = btn.dataset.mode; renderExplorerDetail(); })
    );
    panel.querySelectorAll("[data-open-ldr-deck]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const item = decklists[Number(btn.dataset.openLdrDeck)];
        openDeckModal(item.rec, item.tourney);
      })
    );
    document.getElementById("jump-to-matrix-btn").addEventListener("click", () => {
      state.matrixSearch = l.code;
      document.getElementById("matrix-search").value = l.code;
      renderHeatmap();
      switchTab("matrix");
    });
  }

  // ========== ABA 4: SIMULADOR DE META LOCAL ==========
  function getSimCodes() {
    const isSim = state.catView.isSim;
    const matched = state.catView.leaders
      .filter((l) => l.in_s2 && (isSim ? l.meta_share_pct > 0 : l.top_cut > 0))
      .sort((a, b) => b.meta_share_pct - a.meta_share_pct);
    return state.simOnlyTop8 ? matched.slice(0, 8).map((l) => l.code) : matched.map((l) => l.code);
  }

  function resetSimShares(mode) {
    const isSim = state.catView.isSim;
    const matched = state.catView.leaders.filter((l) => l.in_s2 && (isSim ? l.meta_share_pct > 0 : l.top_cut > 0));
    const shares = {};
    if (mode === "official") {
      const sum = matched.reduce((s, l) => s + l.meta_share_pct, 0) || 1;
      matched.forEach((l) => (shares[l.code] = Number(((l.meta_share_pct / sum) * 100).toFixed(1))));
    } else if (mode === "top2") {
      const top2 = [...matched].sort((a, b) => b.meta_share_pct - a.meta_share_pct).slice(0, 2);
      matched.forEach((l) => (shares[l.code] = 0));
      if (top2[0]) shares[top2[0].code] = 50;
      if (top2[1]) shares[top2[1].code] = 50;
    }
    state.simShares = shares;
  }

  function renderSimulator() {
    const codes = getSimCodes();
    const wrap = document.getElementById("sim-sliders");
    const total = codes.reduce((s, c) => s + (Number(state.simShares[c]) || 0), 0);

    wrap.innerHTML = codes
      .map((c) => {
        const l = state.leaderByCode.get(c);
        const val = Number(state.simShares[c]) || 0;
        const eff = total > 0 ? (val / total) * 100 : 0;
        return `
          <div class="sim-row">
            <div class="sim-leader-flex">
              ${leaderImgTag(c, "ldr-avatar ldr-avatar-sm")}
              <div style="min-width:0"><span class="sim-leader-name">${esc(l.name)}</span><span class="sim-leader-code">Atual: ${fmtPct(l.meta_share_pct, 1)}</span></div>
            </div>
            <input type="range" min="0" max="60" step="1" value="${Math.round(val)}" data-sim-range="${esc(c)}" />
            <input type="number" class="input sim-num-input" min="0" max="100" step="1" value="${val}" data-sim-num="${esc(c)}" />
            <span class="sim-eff-pct" data-sim-eff="${esc(c)}">${fmtPct(eff, 0)}</span>
          </div>`;
      })
      .join("");

    wrap.querySelectorAll("[data-sim-range]").forEach((rng) =>
      rng.addEventListener("input", () => {
        state.simShares[rng.dataset.simRange] = Number(rng.value);
        wrap.querySelector(`[data-sim-num="${rng.dataset.simRange}"]`).value = rng.value;
        updateSimResults();
      })
    );
    wrap.querySelectorAll("[data-sim-num]").forEach((num) =>
      num.addEventListener("input", () => {
        const v = Math.max(0, Math.min(100, Number(num.value) || 0));
        state.simShares[num.dataset.simNum] = v;
        wrap.querySelector(`[data-sim-range="${num.dataset.simNum}"]`).value = Math.min(60, v);
        updateSimResults();
      })
    );
    updateSimResults();
  }

  function updateSimResults() {
    const codes = getSimCodes();
    const total = codes.reduce((s, c) => s + (Number(state.simShares[c]) || 0), 0);
    const badge = document.getElementById("sim-sum-badge");
    badge.textContent = `Total: ${fmtPct(total, 0)}`;
    badge.classList.toggle("off", Math.abs(total - 100) > 1.5);
    codes.forEach((c) => {
      const el = document.querySelector(`[data-sim-eff="${c}"]`);
      if (el) el.textContent = total > 0 ? fmtPct(((Number(state.simShares[c]) || 0) / total) * 100, 0) : "0%";
    });

    const activeOpps = codes.filter((c) => (Number(state.simShares[c]) || 0) > 0).sort((a, b) => (Number(state.simShares[b]) || 0) - (Number(state.simShares[a]) || 0));
    const results = state.catView.leaders
      .filter((l) => l.in_s2)
      .map((l) => {
        let num = 0, den = 0;
        codes.forEach((opp) => {
          if (!state.simIncludeMirror && opp === l.code) return;
          const w = Number(state.simShares[opp]) || 0;
          if (w <= 0) return;
          num += w * state.data.matrix.win_rate[l.code][opp];
          den += w;
        });
        const evSim = den > 0 ? num / den : null;
        return { leader: l, evSim, delta: evSim !== null && l.chance_all !== null ? evSim - l.chance_all : null };
      })
      .sort((a, b) => (b.evSim ?? -1) - (a.evSim ?? -1));

    // Top 3 Melhores Escolhas para esse cenário!
    const top2Sim = activeOpps.slice(0, 2);
    const getTip = (code) => {
      if (!activeOpps.length) return "Ajuste as barrinhas ao lado.";
      const good = activeOpps
        .filter((o) => o !== code && state.data.matrix.win_rate[code][o] >= 55)
        .slice(0, 2)
        .map((o) => `${shortLeaderName((state.leaderByCode.get(o) || {}).name || o)} (${fmtPct(state.data.matrix.win_rate[code][o], 0)})`);
      return good.length ? `Forte vs ${good.join(" e ")}` : "Bom equilíbrio geral.";
    };

    const picks = [];
    if (results[0]) picks.push({ r: results[0], cls: "pick-gold", badge: "🏆 Melhor escolha" });
    if (results[1]) picks.push({ r: results[1], cls: "pick-blue", badge: "⚡ Ótima opção" });
    // Terceiro card: destaca o melhor "Counter do meta" contra o Top 2 simulado (se diferente de #1/#2), senão #3
    const counter = top2Sim.length === 2
      ? results.find((x) => !picks.some((p) => p.r.leader.code === x.leader.code) && state.data.matrix.win_rate[x.leader.code][top2Sim[0]] >= 55 && state.data.matrix.win_rate[x.leader.code][top2Sim[1]] >= 55)
      : null;
    if (counter) picks.push({ r: counter, cls: "pick-green", badge: "🎯 Counter do meta" });
    else if (results[2]) picks.push({ r: results[2], cls: "pick-green", badge: "🔥 Top 3 do dia" });

    const top3El = document.getElementById("sim-top3-grid");
    top3El.innerHTML = picks.map((p) => {
      const d = p.r.delta;
      const dTxt = d === null ? "" : `<span class="top3-delta ${d > 0.05 ? "delta-pos" : d < -0.05 ? "delta-neg" : "delta-zero"}">${fmtDelta(d)} vs atual</span>`;
      return `
        <div class="top3-card ${p.cls}" data-code="${esc(p.r.leader.code)}">
          <span class="top3-badge">${p.badge}</span>
          ${leaderImgTag(p.r.leader.code, "top3-avatar")}
          <span class="top3-name">${esc(p.r.leader.name)}</span>
          <span class="top3-val">${fmtPct(p.r.evSim, 1)}</span>
          ${dTxt}
          <span class="top3-tip">${esc(getTip(p.r.leader.code))}</span>
        </div>`;
    }).join("");
    top3El.querySelectorAll("[data-code]").forEach((el) => el.addEventListener("click", () => openLeaderProfile(el.dataset.code)));

    const tbody = document.getElementById("sim-table-body");
    tbody.innerHTML = results
      .map((r, i) => {
        const dCls = r.delta === null ? "delta-zero" : r.delta > 0.05 ? "delta-pos" : r.delta < -0.05 ? "delta-neg" : "delta-zero";
        return `
          <tr data-code="${esc(r.leader.code)}">
            <td style="color:var(--text-muted)">${i + 1}</td>
            <td><div class="leader-cell">${leaderImgTag(r.leader.code, "ldr-avatar ldr-avatar-sm")}<strong>${esc(r.leader.name)}</strong></div></td>
            <td class="num ${r.evSim === null ? "val-nd" : r.evSim >= 50 ? "val-good" : "val-bad"}">${fmtPct(r.evSim, 1)}</td>
            <td class="num ${dCls}">${r.delta !== null ? fmtDelta(r.delta) : "—"}</td>
            <td class="num" style="color:var(--text-muted)">${fmtPct(r.leader.chance_all, 1)}</td>
          </tr>`;
      })
      .join("");
    tbody.querySelectorAll("tr").forEach((tr) => tr.addEventListener("click", () => openLeaderProfile(tr.dataset.code)));
  }

  // ========== EVENTS ==========
  function bindEvents() {
    document.querySelectorAll(".tab-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
    document.querySelectorAll(".cat-pill").forEach((b) => b.addEventListener("click", () => applyCategory(b.dataset.cat)));

    const bindModal = (id, closeId) => {
      const m = document.getElementById(id);
      document.getElementById(closeId).addEventListener("click", () => m.classList.add("hidden"));
      m.addEventListener("click", (e) => { if (e.target === m) m.classList.add("hidden"); });
    };
    bindModal("help-modal", "help-close");
    bindModal("tournament-modal", "t-modal-close");
    bindModal("deck-modal", "d-modal-close");
    bindModal("card-zoom-modal", "card-zoom-close");

    document.getElementById("help-btn").addEventListener("click", () => document.getElementById("help-modal").classList.remove("hidden"));
    document.getElementById("copy-optcgsim-btn").addEventListener("click", copyCurrentDeckOPTCGSim);
    document.querySelectorAll("#deck-sort-toggle button").forEach((b) =>
      b.addEventListener("click", () => {
        document.querySelectorAll("#deck-sort-toggle button").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.deckSort = b.dataset.sort;
        renderDeckModalBody();
      })
    );
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        ["card-zoom-modal", "deck-modal", "tournament-modal", "help-modal"].forEach((id) => {
          const el = document.getElementById(id);
          if (!el.classList.contains("hidden")) { el.classList.add("hidden"); e.stopImmediatePropagation(); }
        });
      }
    });

    document.querySelectorAll("#ev-basis-toggle button").forEach((b) =>
      b.addEventListener("click", () => {
        document.querySelectorAll("#ev-basis-toggle button").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.evBasis = b.dataset.basis;
        state.sortKey = b.dataset.basis;
        state.sortDir = "desc";
        renderScatter();
        renderEVTable();
      })
    );
    document.getElementById("overview-search").addEventListener("input", (e) => { state.overviewSearch = e.target.value; renderEVTable(); });
    document.getElementById("show-s1-only-overview").addEventListener("change", (e) => { state.showS1OnlyOverview = e.target.checked; renderEVTable(); });
    document.querySelectorAll("#ev-table thead th[data-sort]").forEach((th) =>
      th.addEventListener("click", () => {
        const k = th.dataset.sort === "rank" ? "chance_all" : th.dataset.sort;
        if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        else { state.sortKey = k; state.sortDir = k === "name" ? "asc" : "desc"; }
        renderEVTable();
      })
    );

    document.querySelectorAll("#matrix-metric-toggle button").forEach((b) =>
      b.addEventListener("click", () => {
        document.querySelectorAll("#matrix-metric-toggle button").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.matrixMetric = b.dataset.metric;
        renderHeatmap();
      })
    );
    document.getElementById("matrix-search").addEventListener("input", (e) => { state.matrixSearch = e.target.value; renderHeatmap(); });
    document.getElementById("matrix-hide-low").addEventListener("change", (e) => { state.matrixHideLow = e.target.checked; renderHeatmap(); });
    document.getElementById("matrix-show-nd").addEventListener("change", (e) => { state.matrixShowND = e.target.checked; renderHeatmap(); });

    document.getElementById("explorer-search").addEventListener("input", (e) => { state.explorerSearch = e.target.value; renderExplorerList(); });

    document.getElementById("sim-reset-official").addEventListener("click", () => { resetSimShares("official"); renderSimulator(); });
    document.getElementById("sim-preset-top2").addEventListener("click", () => { resetSimShares("top2"); renderSimulator(); });
    document.getElementById("sim-normalize").addEventListener("click", () => {
      const codes = getSimCodes();
      const total = codes.reduce((s, c) => s + (Number(state.simShares[c]) || 0), 0);
      if (total <= 0) return;
      codes.forEach((c) => (state.simShares[c] = Number((((Number(state.simShares[c]) || 0) / total) * 100).toFixed(1))));
      renderSimulator();
    });
    document.getElementById("sim-include-mirror").addEventListener("change", (e) => { state.simIncludeMirror = e.target.checked; updateSimResults(); });
    document.getElementById("sim-only-top8").addEventListener("change", (e) => { state.simOnlyTop8 = e.target.checked; renderSimulator(); });
  }

  init();
})();
