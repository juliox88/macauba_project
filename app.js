(() => {
  "use strict";

  const state = {
    data: null,
    category: "todos",
    catView: null,
    leaderByCode: new Map(),
    evBasis: "ev_16",
    sortKey: "ev_16",
    sortDir: "desc",
    overviewSearch: "",
    showS1OnlyOverview: false,
    matrixMetric: "wr",
    matrixSearch: "",
    matrixMinN: 30,
    matrixLowMode: "flag",
    matrixShowND: false,
    selectedLeader: "ST10-002",
    explorerCardMode: "core_tech", // "core_tech" | "decklists"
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
  const fmtSignedPP = (v) => {
    const abs = Math.abs(v).toFixed(2).replace(".", ",");
    if (v > 0.005) return `+${abs} pp`;
    if (v < -0.005) return `-${abs} pp`;
    return "0,00 pp";
  };
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const wrClass = (wr) =>
    wr === null || wr === undefined ? "val-nd" : wr >= 55 ? "val-good" : wr <= 45 ? "val-bad" : "val-even";

  const heatmapBg = (wr, isMirror) => {
    if (wr === null || wr === undefined) return "rgba(187, 173, 150, 0.05)";
    if (isMirror) return "rgba(187, 173, 150, 0.10)";
    if (wr >= 55) return `rgba(34, 197, 94, ${(0.24 + Math.min(1, (wr - 55) / 25) * 0.44).toFixed(2)})`;
    if (wr <= 45) return `rgba(239, 68, 68, ${(0.24 + Math.min(1, (45 - wr) / 25) * 0.44).toFixed(2)})`;
    const dist = Math.abs(wr - 50) / 5;
    return `rgba(148, 163, 184, ${(0.12 + (1 - dist) * 0.14).toFixed(2)})`;
  };

  function getCardInfo(code) {
    const cat = state.data?.card_catalog || {};
    return cat[code] || { n: code, t: "Character", c: null, col: [], img: "" };
  }

  function getCardImgUrl(code) {
    const info = getCardInfo(code);
    if (!info.img) return "";
    if (/^https?:\/\//i.test(info.img)) return info.img;
    return `${state.data.image_base || "https://img.egmanevents.com/optcg/"}${info.img}`;
  }

  function cardFallbackHtml(code, colorLabel, cls) {
    return `<span class="card-fallback ${esc(cls)}"><span>${esc(code)}</span>${colorLabel && colorLabel !== "—" ? `<span class="fb-col">${esc(colorLabel)}</span>` : ""}</span>`;
  }

  // Fallback global para qualquer imagem que falhe (sem ícone quebrado!)
  window.__macaubaImgFail = function (imgEl) {
    if (!imgEl || imgEl.dataset.fbDone) return;
    imgEl.dataset.fbDone = "1";
    const code = imgEl.dataset.code || "CARD";
    const col = imgEl.dataset.color || "";
    const cls = imgEl.className || "";
    const span = document.createElement("span");
    span.className = `card-fallback ${cls}`;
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
    let x = evt.clientX + pad;
    let y = evt.clientY + pad;
    if (x + rect.width > window.innerWidth - 8) x = evt.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 8) y = evt.clientY - rect.height - pad;
    tooltip.style.left = `${Math.max(8, x)}px`;
    tooltip.style.top = `${Math.max(8, y)}px`;
  }
  const hideTooltip = () => tooltip.classList.add("hidden");

  // Zoom modal
  function openCardZoom(code) {
    const info = getCardInfo(code);
    const url = getCardImgUrl(code);
    const body = document.getElementById("card-zoom-content");
    const colTxt = (info.col || []).join(" / ") || "—";
    const costTxt = info.c !== null && info.c !== undefined ? ` · Custo ${info.c}` : "";
    body.innerHTML = `
      ${url ? `<img src="${esc(url)}" alt="${esc(info.n)}" referrerpolicy="no-referrer" data-code="${esc(code)}" data-color="${esc(colTxt)}" onerror="window.__macaubaImgFail(this)" />` : cardFallbackHtml(code, colTxt, "ldr-avatar-lg")}
      <div class="zoom-cap">${esc(info.n)} <span class="code-pill">${esc(code)}</span></div>
      <div class="zoom-sub">${esc(info.t || "Card")} · ${esc(colTxt)}${esc(costTxt)}</div>`;
    document.getElementById("card-zoom-modal").classList.remove("hidden");
  }

  function attachZoomHandlers(root) {
    root.querySelectorAll("[data-zoom-code]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        openCardZoom(el.dataset.zoomCode);
      });
    });
  }

  // Navigation
  function switchTab(tabId) {
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const active = b.dataset.tab === tabId;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tabId}`);
    });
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

  // Category switcher
  function getCategoryView(catKey) {
    if (catKey === "simulador_ranked") return state.data.simulador_ranked;
    return state.data.categories?.[catKey] || null;
  }

  function applyCategory(catKey) {
    state.category = catKey;
    document.querySelectorAll(".cat-pill").forEach((b) =>
      b.classList.toggle("active", b.dataset.cat === catKey)
    );

    const view = getCategoryView(catKey);
    state.catView = view;

    const emptyBanner = document.getElementById("empty-cat-banner");
    const isEmpty = !view || !view.leaders || view.leaders.length === 0;
    emptyBanner.classList.toggle("hidden", !isEmpty);
    if (isEmpty) return;

    state.leaderByCode = new Map(view.leaders.map((l) => [l.code, l]));
    if (!state.leaderByCode.has(state.selectedLeader)) {
      state.selectedLeader = view.leaders[0]?.code || "ST10-002";
    }

    const subtitle =
      catKey === "simulador_ranked"
        ? `Ranqueada do Simulador · TCG Matchmaking (${view.dataset})`
        : `Egman Events · ${view.label} (${view.events_count} eventos, ${view.date_range}) × TCG Matchmaking`;
    document.getElementById("sources-subtitle").textContent = subtitle;

    document.getElementById("th-tops-label").textContent =
      catKey === "simulador_ranked" ? "Jogos (n)" : "Tops (n)";
    document.getElementById("tournaments-card").classList.toggle("hidden", catKey === "simulador_ranked");

    resetSimShares("official");
    renderKPIs();
    renderScopeSummary();
    renderScatter();
    renderEVTable();
    renderTournamentsTable();
    renderHeatmap();
    renderExplorerList();
    renderExplorerDetail();
    renderSimulator();
  }

  // INIT
  async function init() {
    try {
      const resp = await fetch("./data/meta_data.json", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.data = await resp.json();

      document.getElementById("format-badge").textContent = state.data.format || "OP18";
      document.getElementById("last-updated-badge").innerHTML =
        `<span class="sync-dot" aria-hidden="true"></span>Última atualização: ${esc(state.data.last_updated_brt)}`;
      document.getElementById("footer-updated").textContent =
        `Última sincronização: ${state.data.last_updated_brt} (BRT) · Dados: data/meta_data.json`;

      const egmanLink = document.getElementById("egman-all-link");
      if (egmanLink && state.data.sources?.tournaments?.url) {
        egmanLink.href = state.data.sources.tournaments.url;
      }

      bindEvents();
      applyCategory("todos");
    } catch (err) {
      const banner = document.getElementById("error-banner");
      banner.classList.remove("hidden");
      banner.innerHTML = `<strong>Falha ao carregar <code>data/meta_data.json</code> (${esc(err.message)}).</strong><br/>Inicie um servidor local (ex.: <code>python -m http.server 8000</code>) ou acesse pelo GitHub Pages.`;
    }
  }

  // ================== TAB 1: VISÃO GERAL ==================
  function renderKPIs() {
    const view = state.catView;
    const k = view?.kpis;
    const grid = document.getElementById("kpi-grid");
    if (!k) {
      grid.innerHTML = "";
      return;
    }

    const isSim = state.category === "simulador_ranked";
    const anti = k.best_anti_meta;

    const cards = [
      {
        color: "#C98F3F",
        code: k.best_ev_overall.code,
        label: isSim ? "Maior Win Rate (Ranqueada)" : "Melhor EV Ponderado (EV 16)",
        value: fmtPct(k.best_ev_overall.ev_16, 2),
        leader: `${k.best_ev_overall.name} (${k.best_ev_overall.code})`,
        meta: isSim
          ? `${fmtNum(k.best_ev_overall.top_cut)} jogos · Share: ${fmtPct(k.best_ev_overall.share_pct, 1)}`
          : `${k.best_ev_overall.top_cut} TCs (${fmtPct(k.best_ev_overall.share_pct, 2)}) · Top 8: ${k.best_ev_top8.code} (${fmtPct(k.best_ev_top8.ev_top8, 2)})`,
      },
      {
        color: "#369EDA",
        code: k.highest_share.code,
        label: isSim ? "Mais Jogado (Simulador)" : "Maior Meta Share (Egman Events)",
        value: fmtPct(k.highest_share.share_pct, 2),
        leader: `${k.highest_share.name} (${k.highest_share.code})`,
        meta: isSim
          ? `${fmtNum(k.highest_share.top_cut)} jogos · WR Geral: ${fmtPct(k.highest_share.s2_overall_wr, 1)}`
          : `${k.highest_share.top_cut} Top Cuts · WR S2: ${fmtPct(k.highest_share.s2_overall_wr, 1)} · EV: ${fmtPct(k.highest_share.ev_16, 2)}`,
      },
      anti
        ? {
            color: "#22C55E",
            code: anti.code,
            label: "Melhor Anti-Meta (WR ≥ 55% vs Top 2)",
            value: fmtPct(anti.weighted_vs_top2, 1),
            leader: `${anti.name} (${anti.code})`,
            meta: `${fmtPct(anti.share_pct, 2)} share · vs ${anti.vs_top1_code} ${fmtPct(anti.vs_top1_wr, 1)} (n=${fmtNum(anti.vs_top1_n)}) · vs ${anti.vs_top2_code} ${fmtPct(anti.vs_top2_wr, 1)} (n=${fmtNum(anti.vs_top2_n)})`,
          }
        : {
            color: "#22C55E",
            code: k.best_ev_top8.code,
            label: isSim ? "Destaque Top 8" : "Melhor Anti-Meta (vs Top 2)",
            value: isSim ? fmtPct(k.best_ev_top8.ev_16, 1) : "N/D",
            leader: isSim ? `${k.best_ev_top8.name} (${k.best_ev_top8.code})` : "Nenhum líder ≥55% vs Top 2",
            meta: isSim ? `Dataset ${view.dataset}` : "Critério mínimo: ≥ 3 TCs",
          },
      {
        color: "#EF4444",
        code: k.highest_risk.code,
        label: isSim ? "Menor Win Rate (Ranqueada)" : "Maior Risco Estatístico (EV < 50%)",
        value: fmtPct(k.highest_risk.ev_16, 2),
        leader: `${k.highest_risk.name} (${k.highest_risk.code})`,
        meta: isSim
          ? `${fmtNum(k.highest_risk.played)} jogos · Share: ${fmtPct(k.highest_risk.share_pct, 1)}`
          : `${k.highest_risk.top_cut} TCs (${fmtPct(k.highest_risk.share_pct, 2)}) · WR S2: ${fmtPct(k.highest_risk.s2_overall_wr, 1)}`,
      },
    ];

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

  function renderScopeSummary() {
    const v = state.catView;
    const s1 = state.data.sources.tournaments;
    const s2 = state.data.sources.matchups;
    const isSim = state.category === "simulador_ranked";
    document.getElementById("scope-summary").innerHTML = `
      <div class="scope-box">
        <h3>Filtro Ativo: ${esc(v.label)}</h3>
        <p>${isSim
          ? `<strong>${v.leaders.length}</strong> líderes monitorados · <strong>${fmtNum(v.top_cut_total)}</strong> jogos na grade 20×20.`
          : `<strong>${v.events_count}</strong> torneios (${esc(v.date_range)}) · <strong>${v.top_cut_total}</strong> Top Cuts · <strong>${v.decklists_total}</strong> decklists completas · <strong>${v.breakdown_events_count}</strong> evento(s) com breakdown.`}</p>
      </div>
      <div class="scope-box">
        <h3>Fonte 1 · <a href="${esc(s1.url)}" target="_blank" rel="noopener">Egman Events ↗</a></h3>
        <p><strong>${s1.events_count}</strong> eventos OP18 no total (${state.data.categories.comunidade.events_count} Comunidade · ${state.data.categories.oficial.events_count} Oficiais · ${state.data.categories.regional.events_count} Regional).</p>
      </div>
      <div class="scope-box">
        <h3>Fonte 2 · <a href="${esc(s2.url)}" target="_blank" rel="noopener">TCG Matchmaking ↗</a></h3>
        <p>Dataset <code>${esc(s2.dataset)}</code> (<code>${s2.tracked_leaders}×${s2.tracked_leaders}</code>). Menor célula: <strong>n = ${s2.min_cell_games}</strong>.</p>
      </div>
      <div class="scope-box">
        <h3>Cobertura do Cruzamento</h3>
        <p><strong>${fmtPct(v.matched_top_cut_pct, 2)}</strong> (${fmtNum(v.matched_top_cut_total)}/${fmtNum(v.top_cut_total)}) com EV calculado. Ausentes da Fonte 2: ${v.missing_from_s2.length ? v.missing_from_s2.map(esc).join("; ") : "nenhum"}.</p>
      </div>`;
  }

  function renderScatter() {
    const svg = document.getElementById("scatter-svg");
    const basis = state.evBasis;
    const pts = state.catView.leaders.filter((l) => l.in_s2 && l[basis] !== null);
    if (!pts.length) { svg.innerHTML = ""; return; }

    const W = 760, H = 400;
    const m = { top: 28, right: 32, bottom: 48, left: 56 };
    const iw = W - m.left - m.right;
    const ih = H - m.top - m.bottom;

    const maxShare = Math.max(20, ...pts.map((p) => p.meta_share_pct)) * 1.12;
    const evVals = pts.map((p) => p[basis]);
    const minEV = Math.floor((Math.min(...evVals) - 2) / 2) * 2;
    const maxEV = Math.ceil((Math.max(...evVals) + 2) / 2) * 2;
    const x = (s) => m.left + (s / maxShare) * iw;
    const y = (e) => m.top + ih - ((e - minEV) / Math.max(2, maxEV - minEV)) * ih;
    const isSim = state.category === "simulador_ranked";
    const rScale = (tc) => isSim ? Math.max(10, Math.min(20, 8 + Math.sqrt(tc) * 0.08)) : Math.max(9, Math.min(21, 7 + Math.sqrt(tc) * 1.6));

    let grid = "";
    for (let e = minEV; e <= maxEV; e += 2) {
      const yy = y(e);
      const is50 = e === 50;
      grid += `<line x1="${m.left}" y1="${yy}" x2="${W - m.right}" y2="${yy}" stroke="${is50 ? "#369EDA" : "#3A2E23"}" stroke-width="${is50 ? 1.5 : 0.75}" stroke-dasharray="${is50 ? "5 4" : "none"}" opacity="${is50 ? 0.9 : 0.7}" />`;
      grid += `<text x="${m.left - 10}" y="${yy + 4}" text-anchor="end" font-size="11" fill="${is50 ? "#7CC4EC" : "#A69885"}">${e}%</text>`;
    }
    const stepX = maxShare > 30 ? 10 : 5;
    for (let s = 0; s <= Math.ceil(maxShare); s += stepX) {
      const xx = x(s);
      grid += `<line x1="${xx}" y1="${m.top}" x2="${xx}" y2="${H - m.bottom}" stroke="#3A2E23" stroke-width="0.75" opacity="0.55" />`;
      grid += `<text x="${xx}" y="${H - m.bottom + 18}" text-anchor="middle" font-size="11" fill="#A69885">${s}%</text>`;
    }

    const defs = pts
      .map((p) => {
        const cx = x(p.meta_share_pct), cy = y(p[basis]), r = rScale(p.top_cut);
        return `<clipPath id="clip-${esc(p.code)}"><circle cx="${cx}" cy="${cy}" r="${(r - 1.8).toFixed(1)}" /></clipPath>`;
      })
      .join("");

    const circles = pts
      .sort((a, b) => b.top_cut - a.top_cut)
      .map((p) => {
        const cx = x(p.meta_share_pct), cy = y(p[basis]), r = rScale(p.top_cut);
        const ev = p[basis];
        const stroke = p.low_sample_tournament ? "#F7E387" : ev >= 52 ? "#22C55E" : ev >= 48 ? "#C98F3F" : "#EF4444";
        const dash = p.low_sample_tournament ? 'stroke-dasharray="3 2"' : "";
        const url = getCardImgUrl(p.code);
        return `
          <g class="scatter-pt" data-code="${esc(p.code)}" style="cursor:pointer">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="#1D1712" stroke="${stroke}" stroke-width="2.4" ${dash} />
            ${url ? `<image href="${esc(url)}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMin slice" clip-path="url(#clip-${esc(p.code)})" />` : `<text x="${cx}" y="${cy + 3}" text-anchor="middle" font-size="7" fill="#F7E387">${esc(p.code.slice(-3))}</text>`}
          </g>`;
      })
      .join("");

    const basisLabel = isSim ? "Win Rate Ponderado (%)" : basis === "ev_16" ? "EV 16 (%)" : basis === "ev_top8" ? "EV Top 8 (%)" : "EV Participações (%)";
    svg.innerHTML = `
      <defs>${defs}</defs>
      <rect x="${m.left}" y="${m.top}" width="${iw}" height="${ih}" fill="#0B0806" rx="6" />
      ${grid}
      <text x="${m.left + iw / 2}" y="${H - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="#DFD5C7">${isSim ? "Meta Share na Ranqueada (%)" : `Meta Share — ${esc(state.catView.label)} (%)`}</text>
      <text x="16" y="${m.top + ih / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="#DFD5C7" transform="rotate(-90 16 ${m.top + ih / 2})">${basisLabel}</text>
      <text x="${W - m.right - 6}" y="${y(50) - 6}" text-anchor="end" font-size="10" fill="#7CC4EC">Equilíbrio (50%)</text>
      ${circles}`;

    svg.querySelectorAll(".scatter-pt").forEach((g) => {
      const l = state.leaderByCode.get(g.dataset.code);
      g.addEventListener("mouseenter", (evt) => {
        showTooltip(
          `<div class="tt-title">${leaderImgTag(l.code, "ldr-avatar ldr-avatar-sm")} <div>${esc(l.name)}<br/><span style="color:#a69885;font-size:10.5px">${esc(l.code)}</span></div></div>
           <div class="tt-row"><span class="tt-label">Meta Share</span><strong>${fmtPct(l.meta_share_pct, 2)}</strong></div>
           <div class="tt-row"><span class="tt-label">${basisLabel}</span><strong class="${l[basis] >= 50 ? "val-good" : "val-bad"}">${fmtPct(l[basis], 2)}</strong></div>
           <div class="tt-row"><span class="tt-label">WR Geral (S2)</span><strong>${fmtPct(l.s2_overall_wr, 1)}</strong></div>
           <div class="tt-row"><span class="tt-label">${isSim ? "Jogos" : "Top Cuts"}</span><strong>${fmtNum(l.top_cut)}</strong></div>
           ${l.low_sample_tournament ? `<div class="tt-status" style="color:#f7e387">⚠ Amostra baixa (&lt; 3 TCs/listas)</div>` : `<div class="tt-status" style="color:#a69885">Clique para abrir perfil e decklists</div>`}`,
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
      return `<div class="bar-wrap"><div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div></div><span class="${val >= 50 ? "val-good" : "val-bad"}">${fmtPct(val, 2)}</span></div>`;
    };

    const antiCode = state.catView.kpis?.best_anti_meta?.code;
    const tbody = document.getElementById("ev-table-body");
    tbody.innerHTML = rows
      .map((l, idx) => {
        const badges = [];
        if (l.in_top8) badges.push(`<span class="tag tag-t8">Top 8</span>`);
        if (antiCode && l.code === antiCode) badges.push(`<span class="tag tag-anti">Anti-Meta</span>`);
        if (l.low_sample_tournament) badges.push(`<span class="tag tag-warn">Amostra baixa</span>`);
        else if (!l.in_s2) badges.push(`<span class="tag tag-muted">Sem Fonte 2</span>`);
        const shareW = ((l.meta_share_pct || 0) / maxShare) * 100;
        return `
          <tr data-code="${esc(l.code)}">
            <td style="color:var(--text-muted)">${idx + 1}</td>
            <td>
              <div class="leader-cell">
                ${leaderImgTag(l.code, "ldr-avatar ldr-avatar-sm")}
                <div>
                  <strong>${esc(l.name)}</strong><br/>
                  <span class="code-pill">${esc(l.code)}</span>
                </div>
              </div>
            </td>
            <td class="num"><div class="bar-wrap"><div class="bar-track"><div class="bar-fill" style="width:${shareW.toFixed(1)}%;background:#369EDA"></div></div><span>${fmtPct(l.meta_share_pct, 2)}</span></div></td>
            <td class="num">${fmtNum(l.top_cut)}</td>
            <td class="num ${wrClass(l.s2_overall_wr)}">${fmtPct(l.s2_overall_wr, 1)}</td>
            <td class="num">${barEV(l.ev_16)}</td>
            <td class="num">${barEV(l.ev_top8)}</td>
            <td class="num">${barEV(l.ev_played)}</td>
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
      c === "comunidade"
        ? `<span class="tag tag-com">Comunidade</span>`
        : c === "oficial"
        ? `<span class="tag tag-ofi">Oficial</span>`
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
            <td class="num">${t.players ? fmtNum(t.players) : `<span class="val-nd">N/D</span>`}</td>
            <td class="num">${t.decklists}/${t.top_cut}</td>
            <td><button type="button" class="btn btn-sm btn-primary" data-open-tourney="${esc(t.id)}">Ver Listas</button></td>
          </tr>`;
      })
      .join("");

    tbody.querySelectorAll("[data-open-tourney]").forEach((btn) =>
      btn.addEventListener("click", () => openTournamentModal(btn.dataset.openTourney))
    );
  }

  // ================== TOURNAMENT & DECKLIST MODALS ==================
  function openTournamentModal(tid) {
    const t = (state.data.categories.todos.tournaments || []).find((x) => x.id === tid);
    const lists = state.data.decklists?.[tid] || [];
    if (!t) return;
    document.getElementById("t-modal-title").textContent = t.name;
    document.getElementById("t-modal-sub").textContent = `${t.date} · ${t.event_type} · ${t.players ? `${fmtNum(t.players)} jogadores` : "jogadores N/D"} · ${lists.length} resultado(s)`;
    document.getElementById("t-modal-link").href = t.url;

    const body = document.getElementById("t-modal-body");
    if (!lists.length) {
      body.innerHTML = `<p class="val-nd">Nenhuma lista registrada para este torneio.</p>`;
    } else {
      body.innerHTML = `<div class="topcut-list">${lists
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
                  <div class="mu-sub">${esc(r.pl || "Jogador N/D")} · ${count ? `${count} cartas` : "Sem lista publicada"}</div>
                </div>
              </div>
              ${count ? `<button type="button" class="btn btn-sm btn-primary" data-open-deck="${esc(tid)}:${i}">Abrir Decklist</button>` : `<span class="val-nd">N/D</span>`}
            </div>`;
        })
        .join("")}</div>`;
      attachZoomHandlers(body);
      body.querySelectorAll("[data-open-deck]").forEach((btn) =>
        btn.addEventListener("click", () => {
          const [id, idx] = btn.dataset.openDeck.split(":");
          const rec = state.data.decklists[id][Number(idx)];
          openDeckModal(rec, t);
        })
      );
    }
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

    document.getElementById("d-modal-title").textContent = `${lInfo.n || rec.l} (${rec.l}) — ${rec.p}º lugar`;
    document.getElementById("d-modal-sub").textContent = `${rec.pl || "Jogador N/D"} · ${tourney?.name || "Egman Events"} (${tourney?.date || ""}) · ${totalCards} cartas + Líder`;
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
            ${items
              .map(
                (c) => `
                <div class="deck-tile" data-zoom-code="${esc(c.code)}" title="Clique para ampliar ${esc(c.name)}">
                  <span class="qty-badge">${c.qty}x</span>
                  ${c.cost !== null && c.cost !== undefined ? `<span class="cost-badge">${c.cost}</span>` : ""}
                  ${c.img ? `<img src="${esc(c.img)}" alt="${esc(c.name)}" loading="lazy" referrerpolicy="no-referrer" data-code="${esc(c.code)}" data-color="${esc(c.col)}" onerror="window.__macaubaImgFail(this)" />` : cardFallbackHtml(c.code, c.col, "")}
                  <div class="deck-tile-cap">${esc(c.name)}</div>
                </div>`
              )
              .join("")}
          </div>
        </div>`;
    };

    let groupsHtml = "";
    if (state.deckSort === "type") {
      const chars = entries.filter((e) => e.type === "Character").sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99) || a.code.localeCompare(b.code));
      const events = entries.filter((e) => e.type === "Event").sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99) || a.code.localeCompare(b.code));
      const stages = entries.filter((e) => e.type === "Stage").sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99) || a.code.localeCompare(b.code));
      const others = entries.filter((e) => !["Character", "Event", "Stage"].includes(e.type));
      groupsHtml = renderGroup("Characters", chars) + renderGroup("Events", events) + renderGroup("Stages", stages) + renderGroup("Outros", others);
    } else {
      const byCost = [...entries].sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99) || a.type.localeCompare(b.type) || a.code.localeCompare(b.code));
      groupsHtml = renderGroup("Todas as cartas (por custo crescente)", byCost);
    }

    const body = document.getElementById("d-modal-body");
    body.innerHTML = `
      <div class="deck-hero">
        ${leaderImgTag(rec.l, "deck-leader-img", true)}
        <div class="deck-hero-info">
          <h3>${esc(lInfo.n || rec.l)} <span class="code-pill">${esc(rec.l)}</span></h3>
          <p><strong>Líder em destaque</strong> · ${esc((lInfo.col || []).join(" / ") || "—")} · Clique em qualquer carta para ampliar o texto/efeito.</p>
        </div>
      </div>
      ${groupsHtml}`;
    attachZoomHandlers(body);
  }

  function copyCurrentDeckOPTCGSim() {
    if (!state.currentDeck) return;
    const { rec } = state.currentDeck;
    const lines = [`1x${rec.l}`];
    Object.entries(rec.d || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([code, qty]) => lines.push(`${qty}x${code}`));
    const txt = lines.join("\n");
    const btn = document.getElementById("copy-optcgsim-btn");
    const done = () => {
      const old = btn.textContent;
      btn.textContent = "✓ Copiado (OPTCGSim)!";
      setTimeout(() => (btn.textContent = old), 1800);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(() => {
        prompt("Copie a lista abaixo (OPTCGSim):", txt);
      });
    } else {
      prompt("Copie a lista abaixo (OPTCGSim):", txt);
    }
  }

  // ================== TAB 2: MATRIZ DE MATCHUPS ==================
  function renderHeatmap() {
    const table = document.getElementById("heatmap-table");
    const { matrix_codes, matrix } = state.data;
    const q = state.matrixSearch.trim().toLowerCase();
    const minN = Number(state.matrixMinN);

    const allCodes = [...matrix_codes];
    if (state.matrixShowND) {
      state.catView.leaders.forEach((l) => {
        if (!l.in_s2 && l.top_cut > 0 && !allCodes.includes(l.code)) allCodes.push(l.code);
      });
    }
    const rowCodes = allCodes.filter((c) => {
      if (!q) return true;
      const l = state.leaderByCode.get(c) || getCardInfo(c);
      return `${l.name || l.n || c} ${c}`.toLowerCase().includes(q);
    });
    const matchSet = new Set(rowCodes);
    let lowCount = 0;

    let thead = `<thead><tr><th class="corner">Líder ↓ vs Oponente →</th>`;
    allCodes.forEach((c, ci) => {
      const l = state.leaderByCode.get(c) || { name: getCardInfo(c).n, meta_share_pct: 0 };
      const dim = q && !matchSet.has(c) ? ' style="opacity:0.4"' : "";
      thead += `<th data-col="${ci}"${dim} title="${esc(l.name)} (${esc(c)}) — ${fmtPct(l.meta_share_pct, 2)}">
        <div class="col-head-wrap">
          ${leaderImgTag(c, "ldr-avatar-hm")}
          <span class="col-head-code">${esc(c)}</span>
          <span class="col-head-share">${fmtPct(l.meta_share_pct, 1)}</span>
        </div>
      </th>`;
    });
    thead += `</tr></thead><tbody>`;

    rowCodes.forEach((r, ri) => {
      const rl = state.leaderByCode.get(r) || { name: getCardInfo(r).n, meta_share_pct: 0 };
      thead += `<tr><th class="row-head" data-row="${ri}" data-open="${esc(r)}" title="Abrir perfil de ${esc(rl.name)}">
        <div class="row-head-flex">
          ${leaderImgTag(r, "ldr-avatar-hm")}
          <div class="row-head-inner">
            <span class="row-head-name">${esc(rl.name)}</span>
            <span class="row-head-code">${esc(r)} · ${fmtPct(rl.meta_share_pct, 1)}</span>
          </div>
        </div>
      </th>`;
      allCodes.forEach((c, ci) => {
        const hasCell = matrix.win_rate[r] && matrix.win_rate[r][c] !== undefined;
        const isMirror = r === c;
        const dimCls = q && !matchSet.has(c) ? " dimmed" : "";
        if (!hasCell) {
          thead += `<td class="hm-cell nd${dimCls}" data-row="${ri}" data-col="${ci}" data-r="${esc(r)}" data-c="${esc(c)}">N/D</td>`;
          return;
        }
        const wr = matrix.win_rate[r][c], n = matrix.games[r][c], sp = matrix.split_1st_2nd[r][c];
        const isLow = n < minN;
        if (isLow) lowCount++;
        let label = state.matrixMetric === "wr" ? fmtPct(wr, 1) : state.matrixMetric === "split" ? sp : fmtNum(n);
        if (isLow && state.matrixLowMode === "hide") label = "—";
        const cls = ["hm-cell", isMirror ? "mirror" : "", isLow ? "low-sample" : "", dimCls.trim()].filter(Boolean).join(" ");
        const textColor = isMirror ? "#A69885" : wr >= 55 ? "#DCFCE7" : wr <= 45 ? "#FEE2E2" : "#FAF5EE";
        thead += `<td class="${cls}" style="background:${heatmapBg(wr, isMirror)};color:${textColor}" data-row="${ri}" data-col="${ci}" data-r="${esc(r)}" data-c="${esc(c)}">${esc(label)}</td>`;
      });
      thead += `</tr>`;
    });
    table.innerHTML = thead + `</tbody>`;

    document.getElementById("matrix-footnote").textContent =
      `Exibindo ${rowCodes.length}×${allCodes.length} (pesos de share da categoria "${state.catView.label}"). Células com n < ${minN}: ${lowCount}. Vitórias/Derrotas estimadas de WR × n.`;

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
          showTooltip(`<div class="tt-title">${esc(rl.name)} vs ${esc(cl.name)}</div><div class="tt-row"><span class="tt-label">Dados</span><strong class="val-nd">N/D</strong></div>`, evt);
          return;
        }
        const wr = matrix.win_rate[rc][cc], n = matrix.games[rc][cc], sp = matrix.split_1st_2nd[rc][cc];
        const wins = Math.round((wr / 100) * n), losses = n - wins;
        const statusHtml = n < 30
          ? `<div class="tt-status" style="color:#f87171">⚠ Amostra Baixa (n &lt; 30)</div>`
          : n < minN
          ? `<div class="tt-status" style="color:#f7e387">⚠ Abaixo do filtro (n &lt; ${minN})</div>`
          : `<div class="tt-status" style="color:#4ade80">✓ Amostra Confiável (n = ${fmtNum(n)})</div>`;
        showTooltip(
          `<div class="tt-title">${leaderImgTag(rc, "ldr-avatar-hm")} <span>${esc(rl.name)} vs ${esc(cl.name)}</span></div>
           <div class="tt-row"><span class="tt-label">Win Rate Exato</span><strong class="${wrClass(wr)}">${fmtPct(wr, 1)}</strong></div>
           <div class="tt-row"><span class="tt-label">Partidas (n)</span><strong>${fmtNum(n)}</strong></div>
           <div class="tt-row"><span class="tt-label">V / D (est.)</span><strong>${fmtNum(wins)}V / ${fmtNum(losses)}D</strong></div>
           <div class="tt-row"><span class="tt-label">1º / 2º Turno</span><strong>${esc(sp)}</strong></div>${statusHtml}`,
          evt
        );
      });
      td.addEventListener("mousemove", positionTooltip);
      td.addEventListener("mouseleave", () => { clearHL(); hideTooltip(); });
      td.addEventListener("click", () => openLeaderProfile(td.dataset.r));
    });
  }

  // ================== TAB 3: EXPLORADOR DE LÍDERES ==================
  function renderExplorerList() {
    const q = state.explorerSearch.trim().toLowerCase();
    const list = state.catView.leaders
      .filter((l) => !q || `${l.name} ${l.code}`.toLowerCase().includes(q))
      .sort((a, b) => (b.top_cut - a.top_cut) || ((b.ev_16 ?? -1) - (a.ev_16 ?? -1)));

    const container = document.getElementById("explorer-leader-list");
    container.innerHTML = list
      .map((l) => {
        const active = l.code === state.selectedLeader ? "active" : "";
        const evColor = l.ev_16 === null ? "var(--text-muted)" : l.ev_16 >= 50 ? "#4ade80" : "#f87171";
        return `
          <button type="button" class="leader-item ${active}" data-code="${esc(l.code)}">
            <div class="leader-item-left">
              ${leaderImgTag(l.code, "ldr-avatar ldr-avatar-sm")}
              <div style="min-width:0">
                <span class="leader-item-name">${esc(l.name)} ${l.in_top8 ? "★" : ""}</span>
                <span class="leader-item-sub">${esc(l.code)} · ${fmtPct(l.meta_share_pct, 1)}</span>
              </div>
            </div>
            <span class="leader-item-ev" style="color:${evColor}">${l.ev_16 !== null ? fmtPct(l.ev_16, 1) : "N/D"}</span>
          </button>`;
      })
      .join("");
    container.querySelectorAll(".leader-item").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.selectedLeader = btn.dataset.code;
        renderExplorerList();
        renderExplorerDetail();
      })
    );
  }

  function renderCardRow(c, totalLists, worstMuText) {
    const d = c.dist || {};
    const seg = (k, cls) => d[k] ? `<div class="${cls}" style="width:${((d[k] / totalLists) * 100).toFixed(1)}%" title="${k}x em ${d[k]} listas"></div>` : "";
    const distTxt = Object.entries(d).map(([k, v]) => `${k}x:${v}`).join(" · ");
    const imgUrl = getCardImgUrl(c.code);
    const col = (getCardInfo(c.code).col || []).join("/");
    return `
      <div class="deck-card-row">
        ${imgUrl ? `<img src="${esc(imgUrl)}" alt="${esc(c.name)}" class="card-thumb-xs" loading="lazy" referrerpolicy="no-referrer" data-code="${esc(c.code)}" data-color="${esc(col)}" data-zoom-code="${esc(c.code)}" onerror="window.__macaubaImgFail(this)" />` : cardFallbackHtml(c.code, col, "card-thumb-xs")}
        <div class="deck-card-body">
          <div class="deck-card-top">
            <span class="deck-card-name"><span class="code-pill">${esc(c.code)}</span> ${esc(c.name)}</span>
            <span class="deck-card-pct">${fmtPct(c.pct, 1)} (${c.lists}/${totalLists})</span>
          </div>
          <div class="dist-bar">${seg("6","seg-56")}${seg("5","seg-56")}${seg("4","seg-4")}${seg("3","seg-3")}${seg("2","seg-2")}${seg("1","seg-1")}</div>
          <div class="deck-card-meta">
            <span>${esc(distTxt)} · Média: ${String(c.avg_inc).replace(".", ",")}x</span>
            ${worstMuText ? `<span style="color:var(--text-soft)">Risco: ${esc(worstMuText)}</span>` : ""}
          </div>
        </div>
      </div>`;
  }

  function getLeaderDecklistsInCategory(leaderCode) {
    const tIds = new Set((state.catView.tournaments || []).map((t) => t.id));
    const tourneyMap = new Map((state.catView.tournaments || []).map((t) => [t.id, t]));
    const out = [];
    tIds.forEach((tid) => {
      (state.data.decklists?.[tid] || []).forEach((rec) => {
        if (rec.l === leaderCode && rec.d && Object.keys(rec.d).length > 0) {
          out.push({ rec, tourney: tourneyMap.get(tid) });
        }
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
    if (l.color && l.color !== "—") badges.push(`<span class="tag tag-muted">Cor: ${esc(l.color)}</span>`);
    if (state.catView.kpis?.best_anti_meta?.code === l.code) badges.push(`<span class="tag tag-anti">Anti-Meta</span>`);
    if (l.low_sample_tournament) badges.push(`<span class="tag tag-warn">Amostra baixa (&lt;3)</span>`);

    let muHtml = "";
    let worstMetaImpactText = "";
    if (l.in_s2) {
      const oppList = state.data.matrix_codes
        .filter((o) => o !== l.code)
        .map((o) => {
          const ol = state.leaderByCode.get(o) || { name: getCardInfo(o).n, meta_share_pct: 0 };
          const wr = state.data.matrix.win_rate[l.code][o];
          const n = state.data.matrix.games[l.code][o];
          const sp = state.data.matrix.split_1st_2nd[l.code][o];
          return { code: o, name: ol.name, share: ol.meta_share_pct || 0, wr, n, sp, impact: (50 - wr) * ((ol.meta_share_pct || 0) / 100) };
        });
      const best3 = [...oppList].sort((a, b) => b.wr - a.wr).slice(0, 3);
      const worst3 = [...oppList].sort((a, b) => a.wr - b.wr).slice(0, 3);
      worstMetaImpactText = [...oppList].filter((o) => o.wr < 50 && o.share > 0).sort((a, b) => b.impact - a.impact).slice(0, 2)
        .map((x) => `${x.code} (${fmtPct(x.wr, 1)}, -${x.impact.toFixed(2).replace(".", ",")} pp)`).join(" / ");

      const muRow = (m, cls) => `
        <div class="mu-row ${cls}" data-jump="${esc(m.code)}">
          <div class="mu-left">
            ${leaderImgTag(m.code, "ldr-avatar ldr-avatar-sm")}
            <div>
              <div class="mu-name">${esc(m.name)} <span class="code-pill">${esc(m.code)}</span></div>
              <div class="mu-sub">n=${fmtNum(m.n)} · 1º/2º: ${esc(m.sp)}</div>
            </div>
          </div>
          <span class="mu-wr ${cls === "fav" ? "val-good" : "val-bad"}">${fmtPct(m.wr, 1)}</span>
        </div>`;

      muHtml = `
        <div class="mu-pair-grid">
          <div class="card"><h3 class="card-group-title" style="color:#4ade80">3 Melhores Matchups</h3><div class="mu-list">${best3.map((m) => muRow(m, "fav")).join("")}</div></div>
          <div class="card"><h3 class="card-group-title" style="color:#f87171">3 Piores Matchups</h3><div class="mu-list">${worst3.map((m) => muRow(m, "unfav")).join("")}</div></div>
        </div>`;
    } else {
      muHtml = `<div class="card"><p class="val-nd" style="margin:0">N/D — Este líder não está no Top 20 de <code>${esc(state.data.sources.matchups.dataset)}</code>.</p></div>`;
    }

    const decklists = state.category === "simulador_ranked" ? [] : getLeaderDecklistsInCategory(l.code);
    let cardsHtml = "";
    if (state.category === "simulador_ranked") {
      cardsHtml = `<div class="card"><p class="val-nd" style="margin:0">Dados de decklists não disponíveis na categoria <strong>Ranqueada do Simulador</strong>. Troque para <strong>Todos</strong>, <strong>Comunidade</strong>, <strong>Oficiais</strong> ou <strong>Regional</strong> para ver Core vs. Techs e listas reais.</p></div>`;
    } else {
      const coreTechActive = state.explorerCardMode === "core_tech";
      let bodyHtml = "";
      if (coreTechActive) {
        if (l.cards && l.cards.length > 0) {
          const core = l.cards.filter((c) => c.category === "core");
          const tech = l.cards.filter((c) => c.category === "tech");
          const flex = l.cards.filter((c) => c.category === "flex");
          bodyHtml = `
            <div class="dist-legend">
              <span><i class="seg-56"></i>5x–6x</span><span><i class="seg-4"></i>4x</span><span><i class="seg-3"></i>3x</span><span><i class="seg-2"></i>2x</span><span><i class="seg-1"></i>1x</span>
            </div>
            <div class="mu-note-box"><strong>Rigor amostral:</strong> Base de <strong>${l.decklists}</strong> lista(s) em <em>${esc(state.catView.label)}</em>. Clique na miniatura de qualquer carta para ampliar. Os matchups ao lado das techs indicam coincidência estatística (não causalidade).</div>
            <div class="cards-section-grid">
              <div><h3 class="card-group-title">Core Obrigatório (3x–4x em &gt;75%) <span class="tag tag-t8">${core.length}</span></h3>${core.map((c) => renderCardRow(c, l.decklists, "")).join("") || `<p class="val-nd">Nenhuma carta atingiu o critério.</p>`}</div>
              <div><h3 class="card-group-title">Techs / Variações <span class="tag tag-warn">${tech.length}</span></h3>${tech.map((c) => renderCardRow(c, l.decklists, worstMetaImpactText)).join("") || `<p class="val-nd">Nenhuma variação relevante.</p>`}</div>
            </div>
            ${flex.length ? `<details class="flex-collapse"><summary>Outras cartas / flex (${flex.length})</summary>${flex.map((c) => renderCardRow(c, l.decklists, "")).join("")}</details>` : ""}`;
        } else {
          bodyHtml = `<p class="val-nd">N/D — A agregação Core vs. Techs é gerada para o Top 8 desta categoria. ${decklists.length ? `Use a aba <strong>Listas de Top Cut (${decklists.length})</strong> para abrir as decklists reais.` : ""}</p>`;
        }
      } else {
        bodyHtml = decklists.length
          ? `<div class="topcut-list">${decklists.slice(0, 30).map((item, idx) => `
              <div class="topcut-row">
                <div class="topcut-left">
                  <span class="place-badge ${item.rec.p === 1 ? "place-1" : item.rec.p === 2 ? "place-2" : ""}">${item.rec.p}º</span>
                  <div>
                    <strong>${esc(item.tourney.name)}</strong>
                    <div class="mu-sub">${esc(item.tourney.date)} · ${esc(item.rec.pl || "Jogador N/D")}</div>
                  </div>
                </div>
                <button type="button" class="btn btn-sm btn-primary" data-open-ldr-deck="${idx}">Abrir Decklist Visual</button>
              </div>`).join("")}</div>`
          : `<p class="val-nd">Sem decklists publicadas para este líder neste filtro.</p>`;
      }

      cardsHtml = `
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Cartas &amp; Decklists (${esc(state.catView.label)})</h2>
              <p class="card-desc">${decklists.length} decklist(s) reais do Egman Events disponíveis para visualização e cópia OPTCGSim.</p>
            </div>
            <div class="segmented" id="explorer-mode-toggle">
              <button type="button" data-mode="core_tech" class="${coreTechActive ? "active" : ""}">Core vs. Techs</button>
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
          <button type="button" class="btn" id="jump-to-matrix-btn">Ver na Matriz →</button>
        </div>
        <div class="profile-stats">
          <div class="stat-mini"><div class="stat-mini-label">Meta Share</div><div class="stat-mini-value">${fmtPct(l.meta_share_pct, 2)}</div><div class="stat-mini-sub">${fmtNum(l.top_cut)} ${state.category === "simulador_ranked" ? "jogos" : `tops · ${l.titles} título(s)`}</div></div>
          <div class="stat-mini"><div class="stat-mini-label">EV 16</div><div class="stat-mini-value ${l.ev_16 === null ? "val-nd" : l.ev_16 >= 50 ? "val-good" : "val-bad"}">${fmtPct(l.ev_16, 2)}</div><div class="stat-mini-sub">Top 8: ${fmtPct(l.ev_top8, 2)}</div></div>
          <div class="stat-mini"><div class="stat-mini-label">WR Geral (S2)</div><div class="stat-mini-value ${wrClass(l.s2_overall_wr)}">${fmtPct(l.s2_overall_wr, 1)}</div><div class="stat-mini-sub">1º: ${fmtPct(l.s2_first_wr, 1)} · 2º: ${fmtPct(l.s2_second_wr, 1)}</div></div>
          <div class="stat-mini"><div class="stat-mini-label">Participações</div><div class="stat-mini-value">${l.played > 0 ? fmtNum(l.played) : "n/d"}</div><div class="stat-mini-sub">${l.conv_pct !== null ? `Conv.: ${fmtPct(l.conv_pct, 2)}` : "Sem base ≥90%"}</div></div>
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

  // ================== TAB 4: SIMULADOR DE EV ==================
  function getSimCodes() {
    const matched = state.catView.leaders.filter((l) => l.in_s2 && l.top_cut > 0).sort((a, b) => b.top_cut - a.top_cut);
    return state.simOnlyTop8 ? matched.slice(0, 8).map((l) => l.code) : matched.map((l) => l.code);
  }

  function resetSimShares(mode) {
    const matched = state.catView.leaders.filter((l) => l.in_s2 && l.top_cut > 0);
    const shares = {};
    if (mode === "official") {
      const sum = matched.reduce((s, l) => s + l.top_cut, 0) || 1;
      matched.forEach((l) => (shares[l.code] = Number(((l.top_cut / sum) * 100).toFixed(1))));
    } else if (mode === "played") {
      const withPl = matched.filter((l) => l.played > 0);
      const sum = withPl.reduce((s, l) => s + l.played, 0) || 1;
      matched.forEach((l) => (shares[l.code] = l.played > 0 ? Number(((l.played / sum) * 100).toFixed(1)) : 0));
    } else if (mode === "top2") {
      const top2 = [...matched].sort((a, b) => b.top_cut - a.top_cut).slice(0, 2);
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
              <div style="min-width:0">
                <span class="sim-leader-name">${esc(l.name)}</span>
                <span class="sim-leader-code">${esc(c)} · Base: ${fmtPct(l.meta_share_pct, 1)}</span>
              </div>
            </div>
            <input type="range" min="0" max="60" step="0.5" value="${val}" data-sim-range="${esc(c)}" />
            <input type="number" class="input sim-num-input" min="0" max="100" step="0.5" value="${val}" data-sim-num="${esc(c)}" />
            <span class="sim-eff-pct" data-sim-eff="${esc(c)}">${fmtPct(eff, 1)}</span>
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
    badge.textContent = `Soma: ${fmtPct(total, 1)}`;
    badge.classList.toggle("off", Math.abs(total - 100) > 0.25);
    codes.forEach((c) => {
      const el = document.querySelector(`[data-sim-eff="${c}"]`);
      if (el) el.textContent = total > 0 ? fmtPct(((Number(state.simShares[c]) || 0) / total) * 100, 1) : "0,0%";
    });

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
        return { leader: l, evSim, delta: evSim !== null && l.ev_16 !== null ? evSim - l.ev_16 : null };
      })
      .sort((a, b) => (b.evSim ?? -1) - (a.evSim ?? -1));

    const tbody = document.getElementById("sim-table-body");
    tbody.innerHTML = results
      .map((r, i) => {
        const dCls = r.delta === null ? "delta-zero" : r.delta > 0.01 ? "delta-pos" : r.delta < -0.01 ? "delta-neg" : "delta-zero";
        return `
          <tr data-code="${esc(r.leader.code)}">
            <td style="color:var(--text-muted)">${i + 1}</td>
            <td><div class="leader-cell">${leaderImgTag(r.leader.code, "ldr-avatar ldr-avatar-sm")}<strong>${esc(r.leader.name)}</strong></div></td>
            <td class="num ${r.evSim === null ? "val-nd" : r.evSim >= 50 ? "val-good" : "val-bad"}">${fmtPct(r.evSim, 2)}</td>
            <td class="num ${dCls}">${r.delta !== null ? fmtSignedPP(r.delta) : "N/D"}</td>
            <td class="num" style="color:var(--text-muted)">${fmtPct(r.leader.ev_16, 2)}</td>
          </tr>`;
      })
      .join("");
    tbody.querySelectorAll("tr").forEach((tr) => tr.addEventListener("click", () => openLeaderProfile(tr.dataset.code)));
  }

  // ================== EVENTS ==================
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
    document.getElementById("open-help-inline").addEventListener("click", () => document.getElementById("help-modal").classList.remove("hidden"));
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
        renderScatter();
      })
    );
    document.getElementById("overview-search").addEventListener("input", (e) => { state.overviewSearch = e.target.value; renderEVTable(); });
    document.getElementById("show-s1-only-overview").addEventListener("change", (e) => { state.showS1OnlyOverview = e.target.checked; renderEVTable(); });
    document.querySelectorAll("#ev-table thead th[data-sort]").forEach((th) =>
      th.addEventListener("click", () => {
        const k = th.dataset.sort === "rank" ? "ev_16" : th.dataset.sort;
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
    document.getElementById("matrix-min-n").addEventListener("change", (e) => { state.matrixMinN = Number(e.target.value); renderHeatmap(); });
    document.getElementById("matrix-low-mode").addEventListener("change", (e) => { state.matrixLowMode = e.target.value; renderHeatmap(); });
    document.getElementById("matrix-show-nd").addEventListener("change", (e) => { state.matrixShowND = e.target.checked; renderHeatmap(); });

    document.getElementById("explorer-search").addEventListener("input", (e) => { state.explorerSearch = e.target.value; renderExplorerList(); });

    document.getElementById("sim-reset-official").addEventListener("click", () => { resetSimShares("official"); renderSimulator(); });
    document.getElementById("sim-preset-played").addEventListener("click", () => { resetSimShares("played"); renderSimulator(); });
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
