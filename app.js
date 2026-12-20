(() => {
  "use strict";

  const state = {
    data: null,
    category: "todos",
    matchupSource: "combined", // combined | oplay | tcgm
    catView: null,
    memoCache: new Map(),
    leaderByCode: new Map(),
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

  // ========== FORMATTERS ==========
  const fmtIntPct = (v) => (v === null || v === undefined || Number.isNaN(v) ? "N/D" : `${Math.round(v)}%`);
  const fmtPct = (v, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? "N/D" : `${Number(v).toFixed(d).replace(".", ",")}%`);
  const fmtNum = (v) => (v === null || v === undefined || Number.isNaN(v) ? "N/D" : Math.round(v).toLocaleString("pt-BR"));
  const fmtIntDelta = (v) => {
    const r = Math.round(v);
    if (r > 0) return `+${r}%`;
    if (r < 0) return `${r}%`;
    return "0%";
  };
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const wrClass = (wr) => (wr === null || wr === undefined ? "val-nd" : wr >= 55 ? "val-good" : wr <= 45 ? "val-bad" : "val-even");

  const shortLeaderName = (name) =>
    (name || "")
      .replace("Monkey.D.", "")
      .replace("Trafalgar ", "")
      .replace("Donquixote ", "")
      .replace("Marshall.D.", "")
      .replace("Rocks.D.", "")
      .replace("Charlotte ", "")
      .replace("Mr. 0 (Crocodile)", "Crocodile")
      .replace("Saint ", "");

  const heatmapBg = (wr, isMirror) => {
    if (wr === null || wr === undefined) return "rgba(187, 173, 150, 0.05)";
    if (isMirror) return "rgba(187, 173, 150, 0.10)";
    if (wr >= 55) return `rgba(34, 197, 94, ${(0.24 + Math.min(1, (wr - 55) / 25) * 0.44).toFixed(2)})`;
    if (wr <= 45) return `rgba(239, 68, 68, ${(0.24 + Math.min(1, (45 - wr) / 25) * 0.44).toFixed(2)})`;
    const dist = Math.abs(wr - 50) / 5;
    return `rgba(148, 163, 184, ${(0.12 + (1 - dist) * 0.14).toFixed(2)})`;
  };

  function getActiveMatrix() {
    const ms = state.data?.matrices;
    if (ms && ms[state.matchupSource]) return ms[state.matchupSource];
    return { label: "Combinado", codes: state.data.matrix_codes, ...state.data.matrix };
  }

  function getCardInfo(code) {
    return (state.data?.card_catalog || {})[code] || { n: code, t: "Character", c: null, col: [], img: "" };
  }

  function getCardImgUrl(code) {
    const info = getCardInfo(code);
    if (!info.img) return "";
    return /^https?:\/\//i.test(info.img) ? info.img : `${state.data.image_base || "https://img.egmanevents.com/optcg/"}${info.img}`;
  }

  function cardFallbackHtml(code, colorLabel, cls) {
    return `<span class="card-fallback ${esc(cls)}"><span>${esc(code)}</span>${colorLabel && colorLabel !== "—" ? `<span class="fb-col">${esc(colorLabel)}</span>` : ""}</span>`;
  }

  window.__macaubaImgFail = function (imgEl) {
    if (!imgEl || imgEl.dataset.fbDone) return;
    imgEl.dataset.fbDone = "1";
    const span = document.createElement("span");
    span.className = `card-fallback ${imgEl.className || ""}`;
    const col = imgEl.dataset.color || "";
    span.innerHTML = `<span>${esc(imgEl.dataset.code || "CARD")}</span>${col && col !== "—" ? `<span class="fb-col">${esc(col)}</span>` : ""}`;
    imgEl.replaceWith(span);
  };

  function leaderImgTag(code, cls = "ldr-avatar ldr-avatar-sm", zoomable = false) {
    const l = state.leaderByCode.get(code);
    const info = getCardInfo(code);
    const color = l?.color || "";
    const url = getCardImgUrl(code);
    if (!url) return cardFallbackHtml(code, color, cls);
    return `<img src="${esc(url)}" alt="${esc(info.n || code)}" class="${esc(cls)}" loading="lazy" referrerpolicy="no-referrer" data-code="${esc(code)}" data-color="${esc(color)}" onerror="window.__macaubaImgFail(this)"${zoomable ? ` data-zoom-code="${esc(code)}"` : ""} />`;
  }

  // Tooltip
  const tooltip = document.getElementById("tooltip");
  function showTooltip(html, evt) { tooltip.innerHTML = html; tooltip.classList.remove("hidden"); positionTooltip(evt); }
  function positionTooltip(evt) {
    if (tooltip.classList.contains("hidden")) return;
    const pad = 14, rect = tooltip.getBoundingClientRect();
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + rect.width > window.innerWidth - 8) x = evt.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 8) y = evt.clientY - rect.height - pad;
    tooltip.style.left = `${Math.max(8, x)}px`;
    tooltip.style.top = `${Math.max(8, y)}px`;
  }
  const hideTooltip = () => tooltip.classList.add("hidden");

  function openCardZoom(code) {
    const info = getCardInfo(code), url = getCardImgUrl(code);
    const colTxt = (info.col || []).join(" / ") || "—";
    const costTxt = info.c !== null && info.c !== undefined ? ` · Custo ${info.c}` : "";
    document.getElementById("card-zoom-content").innerHTML = `
      ${url ? `<img src="${esc(url)}" alt="${esc(info.n)}" referrerpolicy="no-referrer" data-code="${esc(code)}" data-color="${esc(colTxt)}" onerror="window.__macaubaImgFail(this)" />` : cardFallbackHtml(code, colTxt, "ldr-avatar-lg")}
      <div class="zoom-cap">${esc(info.n)} <span class="code-pill">${esc(code)}</span></div>
      <div class="zoom-sub">${esc(info.t || "Carta")} · ${esc(colTxt)}${esc(costTxt)}</div>`;
    document.getElementById("card-zoom-modal").classList.remove("hidden");
  }
  const attachZoomHandlers = (root) => root.querySelectorAll("[data-zoom-code]").forEach((el) => el.addEventListener("click", (e) => { e.stopPropagation(); openCardZoom(el.dataset.zoomCode); }));

  function switchTab(tabId) {
    document.querySelectorAll(".tab-btn").forEach((b) => { const a = b.dataset.tab === tabId; b.classList.toggle("active", a); b.setAttribute("aria-selected", String(a)); });
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabId}`));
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

  // ========== ESTADO REATIVO & MEMOIZADO (FILTRO × FONTE DE CONFRONTOS) ==========
  const CAT_SHORT = { todos: "Todos", comunidade: "Comunidade", oficial: "Oficiais", regional: "Regional", simulador_ranked: "Ranqueada" };

  function getFilteredView(catKey, mSrc) {
    const memoKey = `${catKey}|${mSrc}`;
    if (state.memoCache.has(memoKey)) return state.memoCache.get(memoKey);

    const mat = state.data.matrices?.[mSrc] || { label: "Combinado", codes: state.data.matrix_codes, ...state.data.matrix };
    const wrMap = mat.win_rate;
    const nMap = mat.games;
    const matCodeSet = new Set(mat.codes);
    const isSim = catKey === "simulador_ranked";
    const raw = isSim ? state.data.simulador_ranked : state.data.categories?.[catKey];

    if (!raw || !raw.leaders || raw.leaders.length === 0) {
      const empty = { key: catKey, mSrc, label: CAT_SHORT[catKey], isSim, isEmpty: true, leaders: [], tournaments: [], kpis: null };
      state.memoCache.set(memoKey, empty);
      return empty;
    }

    const pickSimShare = (l) =>
      mSrc === "oplay" ? (l.op_meta_share_pct ?? l.s2_meta_share_pct ?? 0)
        : mSrc === "tcgm" ? (l.tcgm_meta_share_pct ?? 0)
        : (l.s2_meta_share_pct ?? 0);

    const rawLeaders = raw.leaders.map((l) => ({ ...l, in_mat: matCodeSet.has(l.code) }));
    const totalPresence = rawLeaders.reduce((s, l) => s + (isSim ? pickSimShare(l) : (l.top_cut || 0)), 0) || 1;
    const matched = rawLeaders.filter((l) => l.in_mat && (isSim ? pickSimShare(l) > 0 : (l.top_cut || 0) > 0));
    const sumMatched = matched.reduce((s, l) => s + (isSim ? pickSimShare(l) : (l.top_cut || 0)), 0) || 1;
    const top8Set = new Set([...matched].sort((a, b) => (isSim ? pickSimShare(b) - pickSimShare(a) : b.top_cut - a.top_cut)).slice(0, 8).map((l) => l.code));

    // Lista de oponentes ATIVOS neste filtro (para "Melhor contra" e "Sofre contra"!)
    const activeOpps = matched.map((l) => l.code);

    const leaders = rawLeaders.map((l) => {
      const weight = isSim ? pickSimShare(l) : (l.top_cut || 0);
      const share = (weight / totalPresence) * 100;
      let chance_all = null, bestVs = [], worstVs = [];
      if (l.in_mat && wrMap[l.code]) {
        let num = 0, den = 0;
        matched.forEach((o) => {
          const w = wrMap[l.code][o.code];
          if (w === undefined || w === null) return;
          const ow = isSim ? pickSimShare(o) : o.top_cut;
          num += ow * w;
          den += ow;
        });
        if (den > 0) chance_all = Number((num / den).toFixed(1));

        const opps = activeOpps
          .filter((o) => o !== l.code && wrMap[l.code][o] !== undefined)
          .map((o) => ({ code: o, wr: wrMap[l.code][o], n: nMap[l.code][o] || 0 }));
        bestVs = [...opps].filter((x) => x.wr >= 52).sort((a, b) => b.wr - a.wr).slice(0, 2);
        worstVs = [...opps].filter((x) => x.wr <= 48).sort((a, b) => a.wr - b.wr).slice(0, 2);
      }
      return {
        ...l,
        in_top8: top8Set.has(l.code),
        meta_share_pct: Number(share.toFixed(1)),
        chance_all,
        bestVs,
        worstVs,
      };
    });

    const withChance = leaders.filter((l) => l.in_mat && l.chance_all !== null);
    const byShare = [...leaders].sort((a, b) => b.meta_share_pct - a.meta_share_pct);
    const top1 = byShare[0], top2 = byShare[1] || top1;
    const bestOverall = [...withChance].sort((a, b) => b.chance_all - a.chance_all)[0];
    const bestInTop8 = [...withChance.filter((l) => l.in_top8)].sort((a, b) => b.chance_all - a.chance_all)[0] || bestOverall;

    const minTC = isSim ? 0 : (raw.events_count >= 10 ? 3 : 1);
    const antiCands = withChance.filter((l) => (isSim || l.top_cut >= minTC) && wrMap[l.code]?.[top1.code] >= 55 && wrMap[l.code]?.[top2.code] >= 55);
    const antiPick = antiCands.length ? [...antiCands].sort((a, b) => a.meta_share_pct - b.meta_share_pct)[0] : null;
    const antiScore = antiPick ? Number(((top1.meta_share_pct * wrMap[antiPick.code][top1.code] + top2.meta_share_pct * wrMap[antiPick.code][top2.code]) / Math.max(0.01, top1.meta_share_pct + top2.meta_share_pct)).toFixed(1)) : null;

    const riskPool = withChance.filter((l) => (isSim ? l.meta_share_pct >= 5 : l.top_cut >= Math.max(3, Math.round((raw.top_cut_total || 10) * 0.04))) && l.chance_all < 50);
    const riskPick = (riskPool.length ? riskPool : withChance).sort((a, b) => a.chance_all - b.chance_all)[0];

    const out = {
      key: catKey, mSrc, matLabel: mat.label,
      shortLabel: CAT_SHORT[catKey], label: raw.label,
      isSim, isEmpty: false,
      events_count: raw.events_count || 0,
      top_cut_total: raw.top_cut_total || 0,
      decklists_total: raw.decklists_total || 0,
      date_range: raw.date_range || "",
      leaders, tournaments: raw.tournaments || [],
      kpis: {
        best: bestOverall, bestTop8: bestInTop8, top1, top2,
        anti: antiPick ? { leader: antiPick, score: antiScore, vs1: wrMap[antiPick.code][top1.code], vs2: wrMap[antiPick.code][top2.code] } : null,
        risk: riskPick,
      },
    };
    state.memoCache.set(memoKey, out);
    return out;
  }

  function applyFilters() {
    document.querySelectorAll(".cat-pill").forEach((b) => b.classList.toggle("active", b.dataset.cat === state.category));
    document.querySelectorAll(".src-pill").forEach((b) => b.classList.toggle("active", b.dataset.msrc === state.matchupSource));

    const view = getFilteredView(state.category, state.matchupSource);
    state.catView = view;

    const emptyBanner = document.getElementById("empty-cat-banner");
    emptyBanner.classList.toggle("hidden", !view.isEmpty);
    document.querySelectorAll(".tab-panel").forEach((p) => (p.style.display = view.isEmpty ? "none" : ""));
    if (view.isEmpty) return;

    state.leaderByCode = new Map(view.leaders.map((l) => [l.code, l]));
    if (!state.leaderByCode.has(state.selectedLeader)) state.selectedLeader = view.kpis.top1.code;

    const badgeTxt = view.isSim ? `Ranqueada · ${view.matLabel}` : `${view.shortLabel} · ${view.events_count} torneios · ${view.matLabel}`;
    document.getElementById("sources-subtitle").textContent = view.isSim
      ? `Partidas ranqueadas (${view.matLabel})`
      : `${view.events_count} torneios · ${view.decklists_total} listas reais · ${view.matLabel}`;
    document.getElementById("active-filter-pill").textContent = badgeTxt;
    document.getElementById("ranking-filter-pill").textContent = badgeTxt;
    document.getElementById("sim-filter-pill").textContent = `Base: ${view.shortLabel} (${view.matLabel})`;
    document.getElementById("th-tops-label").textContent = view.isSim ? "Jogos" : "Tops";
    document.getElementById("tournaments-card").classList.toggle("hidden", view.isSim);

    resetSimShares("official");
    renderKPIs();
    renderQuadrants();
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
      document.getElementById("last-updated-badge").innerHTML = `<span class="sync-dot" aria-hidden="true"></span>Atualizado: ${esc(state.data.last_updated_brt)}`;
      document.getElementById("footer-updated").textContent = `Última atualização: ${state.data.last_updated_brt}`;
      const egmanLink = document.getElementById("egman-all-link");
      if (egmanLink && state.data.sources?.tournaments?.url) egmanLink.href = state.data.sources.tournaments.url;

      bindEvents();
      applyFilters();
    } catch (err) {
      const b = document.getElementById("error-banner");
      b.classList.remove("hidden");
      b.innerHTML = `<strong>Não foi possível carregar os dados (${esc(err.message)}).</strong>`;
    }
  }

  // ========== ABA 1: VISÃO GERAL ==========
  function renderKPIs() {
    const k = state.catView.kpis, isSim = state.catView.isSim;
    const cards = [
      { color: "#C98F3F", code: k.best.code, label: "Maior Força no Meta", value: fmtIntPct(k.best.chance_all), leader: k.best.name, meta: k.best.code === k.bestTop8.code ? `${fmtIntPct(k.best.meta_share_pct)} dos jogos` : `No Top 8: ${shortLeaderName(k.bestTop8.name)} (${fmtIntPct(k.bestTop8.chance_all)})` },
      { color: "#369EDA", code: k.top1.code, label: "Mais Jogado", value: fmtIntPct(k.top1.meta_share_pct), leader: k.top1.name, meta: isSim ? `${fmtNum(k.top1.top_cut)} partidas` : `${k.top1.top_cut} tops neste filtro` },
      k.anti
        ? { color: "#22C55E", code: k.anti.leader.code, label: "Counter do Meta", value: fmtIntPct(k.anti.score), leader: k.anti.leader.name, meta: `Vence ${shortLeaderName(k.top1.name)} (${fmtIntPct(k.anti.vs1)}) e ${shortLeaderName(k.top2.name)} (${fmtIntPct(k.anti.vs2)})` }
        : { color: "#22C55E", code: k.bestTop8.code, label: "Melhor do Top 8", value: fmtIntPct(k.bestTop8.chance_all), leader: k.bestTop8.name, meta: `${fmtIntPct(k.bestTop8.meta_share_pct)} dos decks` },
      { color: "#EF4444", code: k.risk.code, label: "Escolha Arriscada", value: fmtIntPct(k.risk.chance_all), leader: k.risk.name, meta: `${fmtIntPct(k.risk.meta_share_pct)} aparece, mas sofre` },
    ];
    const grid = document.getElementById("kpi-grid");
    grid.innerHTML = cards.map((c) => `
      <div class="kpi-card" style="--kpi-color:${c.color}" data-open-leader="${esc(c.code)}">
        ${leaderImgTag(c.code, "ldr-avatar ldr-avatar-kpi")}
        <div class="kpi-body">
          <span class="kpi-label">${esc(c.label)}</span>
          <span class="kpi-value" style="color:${c.color}">${esc(c.value)}</span>
          <span class="kpi-leader">${esc(c.leader)}</span>
          <span class="kpi-meta">${esc(c.meta)}</span>
        </div>
      </div>`).join("");
    grid.querySelectorAll("[data-open-leader]").forEach((el) => el.addEventListener("click", () => openLeaderProfile(el.dataset.openLeader)));
  }

  // Novo gráfico simples de 4 QUADRANTEs apenas com os rostos dos líderes!
  function renderQuadrants() {
    const board = document.getElementById("quadrant-board");
    const pts = state.catView.leaders.filter((l) => l.in_mat && l.chance_all !== null && l.meta_share_pct > 0);
    if (!pts.length) { board.innerHTML = `<div class="q-cell" style="grid-column:1/-1;grid-row:1/-1;align-items:center;justify-content:center;color:var(--text-muted)">Sem dados para este filtro.</div>`; return; }

    // Ponto médio X dinâmico (mediana de presença dos decks relevantes para dividir bem os 4 lados)
    const shares = pts.map((p) => p.meta_share_pct).sort((a, b) => a - b);
    const maxS = Math.max(12, ...shares);
    const midX = Math.max(3, shares.length >= 6 ? shares[Math.floor(shares.length * 0.55)] : shares[0] + (maxS - shares[0]) * 0.4);
    const evs = pts.map((p) => p.chance_all);
    const minY = Math.min(41, Math.floor(Math.min(...evs) - 1));
    const maxY = Math.max(57, Math.ceil(Math.max(...evs) + 1));

    const toXPct = (s) => s <= midX ? 7 + (s / midX) * 40 : 53 + Math.min(1, (s - midX) / Math.max(1, maxS - midX)) * 41;
    const toYPct = (e) => e >= 50 ? 45 - Math.min(1, (e - 50) / Math.max(2, maxY - 50)) * 34 : 55 + Math.min(1, (50 - e) / Math.max(2, 50 - minY)) * 34;

    // Anti-sobreposição simples para manter cada rosto bem visível
    const nodes = pts.map((p) => ({ p, x: toXPct(p.meta_share_pct), y: toYPct(p.chance_all) }));
    for (let iter = 0; iter < 6; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[j].x - nodes[i].x, dy = nodes[j].y - nodes[i].y;
          const dist = Math.hypot(dx, dy);
          if (dist < 7.2) {
            const push = (7.2 - dist) * 0.35;
            const ang = dist === 0 ? (i + j) * 1.1 : Math.atan2(dy, dx);
            nodes[i].x = Math.max(5, Math.min(95, nodes[i].x - Math.cos(ang) * push));
            nodes[i].y = Math.max(13, Math.min(89, nodes[i].y - Math.sin(ang) * push));
            nodes[j].x = Math.max(5, Math.min(95, nodes[j].x + Math.cos(ang) * push));
            nodes[j].y = Math.max(13, Math.min(89, nodes[j].y + Math.sin(ang) * push));
          }
        }
      }
    }

    board.innerHTML = `
      <div class="q-cell q-tl"><span class="q-title">Joias escondidas / Anti-Meta</span><span class="q-sub">Aparece pouco, mas ganha muito</span></div>
      <div class="q-cell q-tr"><span class="q-title">Melhores escolhas</span><span class="q-sub">Aparece bastante e ganha muito</span></div>
      <div class="q-cell q-bl"><span class="q-title">Em baixa</span><span class="q-sub">Aparece pouco e ganha pouco</span></div>
      <div class="q-cell q-br"><span class="q-title">Populares, mas arriscados</span><span class="q-sub">Aparece muito, mas ganha pouco</span></div>
      <span class="q-axis-y">50% vitórias</span>
      <span class="q-axis-x">Mais jogados →</span>
      ${nodes.map(({ p, x, y }, idx) => {
        const qCls = p.chance_all >= 50 ? (p.meta_share_pct >= midX ? "qn-good" : "qn-blue") : (p.meta_share_pct >= midX ? "qn-warn" : "qn-low");
        const url = getCardImgUrl(p.code);
        return `<button type="button" class="q-node ${qCls}" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;z-index:${2 + idx}" data-qcode="${esc(p.code)}" aria-label="${esc(p.name)}">
          ${url ? `<img src="${esc(url)}" alt="${esc(p.name)}" loading="lazy" referrerpolicy="no-referrer" data-code="${esc(p.code)}" data-color="${esc(p.color)}" onerror="window.__macaubaImgFail(this)" />` : `<span style="font-size:9px;color:#f7e387;font-weight:800">${esc(p.code.slice(-3))}</span>`}
        </button>`;
      }).join("")}`;

    board.querySelectorAll("[data-qcode]").forEach((btn) => {
      const l = state.leaderByCode.get(btn.dataset.qcode);
      btn.addEventListener("mouseenter", (evt) => {
        showTooltip(
          `<div class="tt-title">${esc(l.name)}</div>
           <div class="tt-row"><span class="tt-label">Quanto aparece</span><strong>${fmtIntPct(l.meta_share_pct)}</strong></div>
           <div class="tt-row"><span class="tt-label">Chance de Vitória</span><strong class="${l.chance_all >= 50 ? "val-good" : "val-bad"}">${fmtIntPct(l.chance_all)}</strong></div>`,
          evt
        );
      });
      btn.addEventListener("mousemove", positionTooltip);
      btn.addEventListener("mouseleave", hideTooltip);
      btn.addEventListener("click", () => openLeaderProfile(l.code));
    });
  }

  function muChipHtml(items, cls) {
    if (!items || !items.length) return `<span class="val-nd">—</span>`;
    return `<div class="mu-chips">${items.map((x) => {
      const info = getCardInfo(x.code);
      const url = getCardImgUrl(x.code);
      return `<span class="mu-chip ${cls}" title="${esc(info.n)} (${fmtIntPct(x.wr)})">
        ${url ? `<img src="${esc(url)}" alt="${esc(info.n)}" loading="lazy" referrerpolicy="no-referrer" />` : ""}
        <span>${esc(shortLeaderName(info.n))} ${fmtIntPct(x.wr)}</span>
      </span>`;
    }).join("")}</div>`;
  }

  function renderEVTable() {
    const q = state.overviewSearch.trim().toLowerCase();
    let rows = state.catView.leaders.filter((l) => {
      if (!state.showS1OnlyOverview && !l.in_mat) return false;
      if (q && !`${l.name} ${l.code}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const key = state.sortKey, dir = state.sortDir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      if (key === "name") return dir * a.name.localeCompare(b.name, "pt-BR");
      const va = a[key] === null || a[key] === undefined ? -9999 : Number(a[key]);
      const vb = b[key] === null || b[key] === undefined ? -9999 : Number(b[key]);
      return dir * (va - vb);
    });
    document.querySelectorAll("#ev-table thead th").forEach((th) => th.classList.toggle("sort-active", th.dataset.sort === key));

    const maxShare = Math.max(...state.catView.leaders.map((l) => l.meta_share_pct || 0), 1);
    const antiCode = state.catView.kpis?.anti?.leader?.code;
    const riskCode = state.catView.kpis?.risk?.code;
    const tbody = document.getElementById("ev-table-body");
    tbody.innerHTML = rows.map((l, idx) => {
      const badges = [];
      if (l.in_top8) badges.push(`<span class="tag tag-t8">Top 8</span>`);
      if (antiCode && l.code === antiCode) badges.push(`<span class="tag tag-anti">Counter</span>`);
      else if (riskCode && l.code === riskCode && l.chance_all < 50) badges.push(`<span class="tag tag-risk">Arriscado</span>`);
      if (!l.in_mat) badges.push(`<span class="tag tag-muted">Sem confrontos</span>`);
      const shareW = ((l.meta_share_pct || 0) / maxShare) * 100;
      const evPctBar = l.chance_all !== null ? Math.max(0, Math.min(100, ((l.chance_all - 38) / 22) * 100)) : 0;
      const evColor = l.chance_all >= 52 ? "#22C55E" : l.chance_all >= 48 ? "#C98F3F" : "#EF4444";
      return `
        <tr data-code="${esc(l.code)}">
          <td style="color:var(--text-muted)">${idx + 1}</td>
          <td><div class="leader-cell">${leaderImgTag(l.code, "ldr-avatar ldr-avatar-sm")}<div><strong>${esc(l.name)}</strong><br/><span class="code-pill">${esc(l.code)}</span></div></div></td>
          <td class="num"><div class="bar-wrap"><div class="bar-track"><div class="bar-fill" style="width:${shareW.toFixed(1)}%;background:#369EDA"></div></div><span>${fmtPct(l.meta_share_pct, 1)}</span></div></td>
          <td class="num">${fmtNum(l.top_cut)}</td>
          <td class="num">${l.chance_all === null ? `<span class="val-nd">N/D</span>` : `<div class="bar-wrap"><div class="bar-track"><div class="bar-fill" style="width:${evPctBar.toFixed(1)}%;background:${evColor}"></div></div><span class="${l.chance_all >= 50 ? "val-good" : "val-bad"}">${fmtPct(l.chance_all, 1)}</span></div>`}</td>
          <td>${muChipHtml(l.bestVs, "good")}</td>
          <td>${muChipHtml(l.worstVs, "bad")}</td>
          <td>${badges.join(" ") || `<span class="tag tag-muted">—</span>`}</td>
        </tr>`;
    }).join("");
    tbody.querySelectorAll("tr").forEach((tr) => tr.addEventListener("click", () => openLeaderProfile(tr.dataset.code)));
  }

  function renderTournamentsTable() {
    const tbody = document.getElementById("tournaments-table-body");
    if (!tbody) return;
    const list = state.catView.tournaments || [];
    if (!list.length) { tbody.innerHTML = `<tr><td colspan="7" class="val-nd">Sem torneios para este filtro no momento.</td></tr>`; return; }
    const catTag = (c) => c === "comunidade" ? `<span class="tag tag-com">Comunidade</span>` : c === "oficial" ? `<span class="tag tag-ofi">Oficial</span>` : `<span class="tag tag-reg">Regional</span>`;
    tbody.innerHTML = list.map((t) => {
      const winHtml = t.winner_code ? `<div class="leader-cell">${leaderImgTag(t.winner_code, "ldr-avatar ldr-avatar-sm")}<span>${esc(t.winner_name || t.winner_code)}</span></div>` : `<span class="val-nd">—</span>`;
      const srcTag = t.source_name === "OPlayTCG" ? ` <span class="tag tag-oplay">OPlay</span>` : "";
      return `
        <tr style="cursor:default">
          <td style="color:var(--text-muted);font-variant-numeric:tabular-nums">${esc(t.date || "N/D")}</td>
          <td><a href="${esc(t.url)}" target="_blank" rel="noopener"><strong>${esc(t.name)}</strong> ↗</a>${srcTag}</td>
          <td>${catTag(t.category)}</td>
          <td>${winHtml}</td>
          <td class="num">${t.players ? fmtNum(t.players) : `<span class="val-nd">—</span>`}</td>
          <td class="num">${t.decklists}/${t.top_cut}</td>
          <td>${t.decklists > 0 ? `<button type="button" class="btn btn-sm btn-primary" data-open-tourney="${esc(t.id)}">Ver Listas</button>` : `<span class="val-nd">Sem listas</span>`}</td>
        </tr>`;
    }).join("");
    tbody.querySelectorAll("[data-open-tourney]").forEach((btn) => btn.addEventListener("click", () => openTournamentModal(btn.dataset.openTourney)));
  }

  // ========== MODAIS DE TORNEIO & DECKLIST ==========
  function openTournamentModal(tid) {
    const t = (state.data.categories.todos.tournaments || []).find((x) => x.id === tid);
    const lists = state.data.decklists?.[tid] || [];
    if (!t) return;
    document.getElementById("t-modal-title").textContent = t.name;
    document.getElementById("t-modal-sub").textContent = `${t.date}${t.players ? ` · ${fmtNum(t.players)} jogadores` : ""} · ${t.source_name || "Egman Events"}`;
    document.getElementById("t-modal-link").href = t.url;
    const body = document.getElementById("t-modal-body");
    body.innerHTML = lists.length
      ? `<div class="topcut-list">${lists.map((r, i) => {
          const lInfo = getCardInfo(r.l), count = Object.values(r.d || {}).reduce((s, q) => s + q, 0);
          return `<div class="topcut-row"><div class="topcut-left"><span class="place-badge ${r.p === 1 ? "place-1" : r.p === 2 ? "place-2" : ""}">${r.p}º</span>${leaderImgTag(r.l, "ldr-avatar ldr-avatar-md", true)}<div><strong>${esc(lInfo.n || r.l)}</strong> <span class="code-pill">${esc(r.l)}</span><div class="mu-sub">${esc(r.pl || "Jogador")} · ${count ? `${count} cartas` : "Sem lista"}</div></div></div>${count ? `<button type="button" class="btn btn-sm btn-primary" data-open-deck="${esc(tid)}:${i}">Abrir Lista</button>` : `<span class="val-nd">N/D</span>`}</div>`;
        }).join("")}</div>`
      : `<p class="val-nd">Nenhuma lista registrada para este torneio.</p>`;
    attachZoomHandlers(body);
    body.querySelectorAll("[data-open-deck]").forEach((btn) => btn.addEventListener("click", () => { const [id, idx] = btn.dataset.openDeck.split(":"); openDeckModal(state.data.decklists[id][Number(idx)], t); }));
    document.getElementById("tournament-modal").classList.remove("hidden");
  }

  function openDeckModal(rec, tourney) { state.currentDeck = { rec, tourney }; document.getElementById("deck-modal").classList.remove("hidden"); renderDeckModalBody(); }
  function renderDeckModalBody() {
    if (!state.currentDeck) return;
    const { rec, tourney } = state.currentDeck, lInfo = getCardInfo(rec.l);
    const totalCards = Object.values(rec.d || {}).reduce((s, q) => s + q, 0);
    document.getElementById("d-modal-title").textContent = `${lInfo.n || rec.l} — ${rec.p}º lugar`;
    document.getElementById("d-modal-sub").textContent = `${rec.pl || "Jogador"} · ${tourney?.name || ""} · ${totalCards} cartas + Líder`;
    document.getElementById("d-modal-egman").href = rec.u || tourney?.url || state.data.sources.tournaments.url;
    const entries = Object.entries(rec.d || {}).map(([code, qty]) => { const info = getCardInfo(code); return { code, qty, name: info.n || code, type: info.t || "Character", cost: info.c, col: (info.col || []).join("/"), img: getCardImgUrl(code) }; });
    const renderGroup = (title, items) => items.length ? `<div class="deck-group"><div class="deck-group-head"><span>${esc(title)}</span><span>${items.reduce((s, x) => s + x.qty, 0)} cartas</span></div><div class="deck-grid">${items.map((c) => `<div class="deck-tile" data-zoom-code="${esc(c.code)}"><span class="qty-badge">${c.qty}x</span>${c.cost !== null && c.cost !== undefined ? `<span class="cost-badge">${c.cost}</span>` : ""}${c.img ? `<img src="${esc(c.img)}" alt="${esc(c.name)}" loading="lazy" referrerpolicy="no-referrer" data-code="${esc(c.code)}" data-color="${esc(c.col)}" onerror="window.__macaubaImgFail(this)" />` : cardFallbackHtml(c.code, c.col, "")}<div class="deck-tile-cap">${esc(c.name)}</div></div>`).join("")}</div></div>` : "";
    const groupsHtml = state.deckSort === "type"
      ? renderGroup("Characters", entries.filter((e) => e.type === "Character").sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99))) + renderGroup("Events", entries.filter((e) => e.type === "Event").sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99))) + renderGroup("Stages", entries.filter((e) => e.type === "Stage").sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99))) + renderGroup("Outros", entries.filter((e) => !["Character", "Event", "Stage"].includes(e.type)))
      : renderGroup("Todas as cartas (por custo)", [...entries].sort((a, b) => (a.cost ?? 99) - (b.cost ?? 99)));
    const body = document.getElementById("d-modal-body");
    body.innerHTML = `<div class="deck-hero">${leaderImgTag(rec.l, "deck-leader-img", true)}<div class="deck-hero-info"><h3>${esc(lInfo.n || rec.l)} <span class="code-pill">${esc(rec.l)}</span></h3><p>Clique em qualquer carta para ampliar e ler o efeito.</p></div></div>${groupsHtml}`;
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
    const mat = getActiveMatrix();
    const q = state.matrixSearch.trim().toLowerCase();
    const allCodes = [...mat.codes];
    if (state.matrixShowND) state.catView.leaders.forEach((l) => { if (!l.in_mat && l.top_cut > 0 && !allCodes.includes(l.code)) allCodes.push(l.code); });
    const rowCodes = allCodes.filter((c) => !q || `${(state.leaderByCode.get(c) || getCardInfo(c)).name || getCardInfo(c).n} ${c}`.toLowerCase().includes(q));
    const matchSet = new Set(rowCodes);

    let html = `<thead><tr><th class="corner">Seu líder ↓ vs Oponente →</th>`;
    allCodes.forEach((c, ci) => {
      const l = state.leaderByCode.get(c) || { name: getCardInfo(c).n, meta_share_pct: 0 };
      html += `<th data-col="${ci}"${q && !matchSet.has(c) ? ' style="opacity:0.4"' : ""} title="${esc(l.name)}"><div class="col-head-wrap">${leaderImgTag(c, "ldr-avatar-hm")}<span class="col-head-code">${esc(c)}</span><span class="col-head-share">${fmtIntPct(l.meta_share_pct)}</span></div></th>`;
    });
    html += `</tr></thead><tbody>`;
    rowCodes.forEach((r, ri) => {
      const rl = state.leaderByCode.get(r) || { name: getCardInfo(r).n, meta_share_pct: 0 };
      html += `<tr><th class="row-head" data-row="${ri}" data-open="${esc(r)}"><div class="row-head-flex">${leaderImgTag(r, "ldr-avatar-hm")}<div class="row-head-inner"><span class="row-head-name">${esc(rl.name)}</span><span class="row-head-code">${esc(r)} · ${fmtIntPct(rl.meta_share_pct)}</span></div></div></th>`;
      allCodes.forEach((c, ci) => {
        const has = mat.win_rate[r] && mat.win_rate[r][c] !== undefined;
        const isMirror = r === c, dimCls = q && !matchSet.has(c) ? " dimmed" : "";
        if (!has) { html += `<td class="hm-cell nd${dimCls}" data-row="${ri}" data-col="${ci}" data-r="${esc(r)}" data-c="${esc(c)}">—</td>`; return; }
        const wr = mat.win_rate[r][c], n = mat.games[r][c], sp = mat.split_1st_2nd[r][c];
        const label = state.matrixHideLow && n < 100 ? "—" : state.matrixMetric === "wr" ? fmtIntPct(wr) : state.matrixMetric === "split" ? sp : fmtNum(n);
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
        clearHL(); td.classList.add("cell-active");
        table.querySelectorAll(`[data-row="${td.dataset.row}"]`).forEach((el) => el.classList.add("row-hl"));
        table.querySelectorAll(`[data-col="${td.dataset.col}"]`).forEach((el) => el.classList.add("col-hl"));
        const rc = td.dataset.r, cc = td.dataset.c, rl = state.leaderByCode.get(rc) || { name: rc }, cl = state.leaderByCode.get(cc) || { name: cc };
        if (!mat.win_rate[rc] || mat.win_rate[rc][cc] === undefined) { showTooltip(`<div class="tt-title">${esc(rl.name)} vs ${esc(cl.name)}</div><div class="tt-row"><span class="tt-label">Sem dados</span></div>`, evt); return; }
        const wr = mat.win_rate[rc][cc], n = mat.games[rc][cc], sp = mat.split_1st_2nd[rc][cc];
        showTooltip(`<div class="tt-title">${leaderImgTag(rc, "ldr-avatar-hm")} <span>${esc(shortLeaderName(rl.name))} vs ${esc(shortLeaderName(cl.name))}</span></div><div class="tt-row"><span class="tt-label">Chance de vitória</span><strong class="${wrClass(wr)}">${fmtIntPct(wr)}</strong></div><div class="tt-row"><span class="tt-label">1º / 2º Turno</span><strong>${esc(sp)}</strong></div><div class="tt-row"><span class="tt-label">Partidas (${esc(mat.label)})</span><strong>${fmtNum(n)}</strong></div>`, evt);
      });
      td.addEventListener("mousemove", positionTooltip);
      td.addEventListener("mouseleave", () => { clearHL(); hideTooltip(); });
      td.addEventListener("click", () => openLeaderProfile(td.dataset.r));
    });
  }

  // ========== ABA 3: GUIAS DE LÍDERES ==========
  function renderExplorerList() {
    const q = state.explorerSearch.trim().toLowerCase();
    const list = state.catView.leaders.filter((l) => !q || `${l.name} ${l.code}`.toLowerCase().includes(q)).sort((a, b) => (b.meta_share_pct - a.meta_share_pct) || ((b.chance_all ?? -1) - (a.chance_all ?? -1)));
    const container = document.getElementById("explorer-leader-list");
    container.innerHTML = list.map((l) => `<button type="button" class="leader-item ${l.code === state.selectedLeader ? "active" : ""}" data-code="${esc(l.code)}"><div class="leader-item-left">${leaderImgTag(l.code, "ldr-avatar ldr-avatar-sm")}<div style="min-width:0"><span class="leader-item-name">${esc(l.name)} ${l.in_top8 ? "★" : ""}</span><span class="leader-item-sub">${fmtIntPct(l.meta_share_pct)} aparece</span></div></div><span class="leader-item-ev" style="color:${l.chance_all === null ? "var(--text-muted)" : l.chance_all >= 50 ? "#4ade80" : "#f87171"}">${l.chance_all !== null ? fmtIntPct(l.chance_all) : "N/D"}</span></button>`).join("");
    container.querySelectorAll(".leader-item").forEach((btn) => btn.addEventListener("click", () => { state.selectedLeader = btn.dataset.code; renderExplorerList(); renderExplorerDetail(); }));
  }

  function renderCardRow(c, totalLists) {
    const d = c.dist || {}, seg = (k, cls) => d[k] ? `<div class="${cls}" style="width:${((d[k] / totalLists) * 100).toFixed(1)}%"></div>` : "";
    const imgUrl = getCardImgUrl(c.code), col = (getCardInfo(c.code).col || []).join("/");
    return `<div class="deck-card-row">${imgUrl ? `<img src="${esc(imgUrl)}" alt="${esc(c.name)}" class="card-thumb-xs" loading="lazy" referrerpolicy="no-referrer" data-code="${esc(c.code)}" data-color="${esc(col)}" data-zoom-code="${esc(c.code)}" onerror="window.__macaubaImgFail(this)" />` : cardFallbackHtml(c.code, col, "card-thumb-xs")}<div class="deck-card-body"><div class="deck-card-top"><span class="deck-card-name">${esc(c.name)}</span><span class="deck-card-pct">${fmtIntPct(c.pct)} das listas</span></div><div class="dist-bar">${seg("6","seg-56")}${seg("5","seg-56")}${seg("4","seg-4")}${seg("3","seg-3")}${seg("2","seg-2")}${seg("1","seg-1")}</div><div class="deck-card-meta"><span>${esc(Object.entries(d).map(([k, v]) => `${k}x:${v}`).join(" · "))}</span><span>Média ${Math.round(c.avg_inc)}x</span></div></div></div>`;
  }

  function getLeaderDecklistsInCategory(leaderCode) {
    const tourneyMap = new Map((state.catView.tournaments || []).map((t) => [t.id, t]));
    const out = [];
    tourneyMap.forEach((tourney, tid) => (state.data.decklists?.[tid] || []).forEach((rec) => { if (rec.l === leaderCode && rec.d && Object.keys(rec.d).length > 0) out.push({ rec, tourney }); }));
    return out.sort((a, b) => a.rec.p - b.rec.p || (b.tourney.date || "").localeCompare(a.tourney.date || ""));
  }

  function renderExplorerDetail() {
    const l = state.leaderByCode.get(state.selectedLeader), panel = document.getElementById("explorer-detail");
    if (!l) return;
    const mat = getActiveMatrix();
    const badges = [];
    if (l.in_top8) badges.push(`<span class="tag tag-t8">Top 8</span>`);
    if (state.catView.kpis?.anti?.leader?.code === l.code) badges.push(`<span class="tag tag-anti">Counter do meta</span>`);
    if (l.color && l.color !== "—") badges.push(`<span class="tag tag-muted">${esc(l.color)}</span>`);

    let muHtml = "";
    if (l.in_mat && mat.win_rate[l.code]) {
      const opps = mat.codes.filter((o) => o !== l.code && mat.win_rate[l.code][o] !== undefined).map((o) => ({ code: o, name: (state.leaderByCode.get(o) || { name: getCardInfo(o).n }).name, wr: mat.win_rate[l.code][o], n: mat.games[l.code][o] || 0, sp: mat.split_1st_2nd[l.code][o] || "—" }));
      const muRow = (m, cls) => `<div class="mu-row ${cls}" data-jump="${esc(m.code)}"><div class="mu-left">${leaderImgTag(m.code, "ldr-avatar ldr-avatar-sm")}<div><div class="mu-name">${esc(m.name)}</div><div class="mu-sub">1º/2º: ${esc(m.sp)} · ${fmtNum(m.n)} jogos</div></div></div><span class="mu-wr ${cls === "fav" ? "val-good" : "val-bad"}">${fmtIntPct(m.wr)}</span></div>`;
      muHtml = `<div class="mu-pair-grid"><div class="card"><h3 class="card-group-title" style="color:#4ade80">Ganha bem de</h3><div class="mu-list">${[...opps].sort((a, b) => b.wr - a.wr).slice(0, 3).map((m) => muRow(m, "fav")).join("")}</div></div><div class="card"><h3 class="card-group-title" style="color:#f87171">Sofre contra</h3><div class="mu-list">${[...opps].sort((a, b) => a.wr - b.wr).slice(0, 3).map((m) => muRow(m, "unfav")).join("")}</div></div></div>`;
    } else muHtml = `<div class="card"><p class="val-nd" style="margin:0">Ainda sem confrontos registrados para este líder.</p></div>`;

    const decklists = state.catView.isSim ? [] : getLeaderDecklistsInCategory(l.code);
    let cardsHtml = "";
    if (state.catView.isSim) {
      cardsHtml = `<div class="card"><p class="val-nd" style="margin:0">Troque o filtro no topo para <strong>Todos</strong>, <strong>Comunidade</strong>, <strong>Oficiais</strong> ou <strong>Regional</strong> para ver as listas.</p></div>`;
    } else {
      const ct = state.explorerCardMode === "core_tech";
      const bodyHtml = ct
        ? (l.cards?.length ? `<div class="dist-legend"><span><i class="seg-56"></i>5–6x</span><span><i class="seg-4"></i>4x</span><span><i class="seg-3"></i>3x</span><span><i class="seg-2"></i>2x</span><span><i class="seg-1"></i>1x</span></div><div class="cards-section-grid"><div><h3 class="card-group-title">Base do deck</h3>${l.cards.filter((c) => c.category === "core").map((c) => renderCardRow(c, l.decklists)).join("") || `<p class="val-nd">—</p>`}</div><div><h3 class="card-group-title">Variações e techs</h3>${l.cards.filter((c) => c.category === "tech").map((c) => renderCardRow(c, l.decklists)).join("") || `<p class="val-nd">—</p>`}</div></div>` : `<p class="val-nd">${decklists.length ? `Clique em <strong>Listas de Top Cut (${decklists.length})</strong> para ver as listas reais.` : "Sem listas neste filtro."}</p>`)
        : (decklists.length ? `<div class="topcut-list">${decklists.slice(0, 30).map((item, idx) => `<div class="topcut-row"><div class="topcut-left"><span class="place-badge ${item.rec.p === 1 ? "place-1" : item.rec.p === 2 ? "place-2" : ""}">${item.rec.p}º</span><div><strong>${esc(item.tourney.name)}</strong><div class="mu-sub">${esc(item.tourney.date)} · ${esc(item.rec.pl || "Jogador")}</div></div></div><button type="button" class="btn btn-sm btn-primary" data-open-ldr-deck="${idx}">Abrir Lista</button></div>`).join("")}</div>` : `<p class="val-nd">Sem listas neste filtro.</p>`);
      cardsHtml = `<div class="card"><div class="card-header"><div><h2>Cartas e Listas (${esc(state.catView.shortLabel)})</h2><p class="card-desc">Clique em qualquer carta para ampliar.</p></div><div class="segmented" id="explorer-mode-toggle"><button type="button" data-mode="core_tech" class="${ct ? "active" : ""}">Base vs. Techs</button><button type="button" data-mode="decklists" class="${!ct ? "active" : ""}">Listas de Top Cut (${decklists.length})</button></div></div>${bodyHtml}</div>`;
    }

    panel.innerHTML = `<div class="card"><div class="profile-header"><div class="profile-hero">${leaderImgTag(l.code, "ldr-avatar-lg", true)}<div><h2 class="profile-title">${esc(l.name)} <span class="code-pill">${esc(l.code)}</span></h2><div class="profile-badges">${badges.join("")}</div></div></div><button type="button" class="btn" id="jump-to-matrix-btn">Ver confrontos →</button></div><div class="profile-stats"><div class="stat-mini"><div class="stat-mini-label">Quanto aparece</div><div class="stat-mini-value">${fmtIntPct(l.meta_share_pct)}</div><div class="stat-mini-sub">${fmtNum(l.top_cut)} ${state.catView.isSim ? "jogos" : `tops · ${l.titles} título(s)`}</div></div><div class="stat-mini"><div class="stat-mini-label">Força no Meta</div><div class="stat-mini-value ${l.chance_all === null ? "val-nd" : l.chance_all >= 50 ? "val-good" : "val-bad"}">${fmtIntPct(l.chance_all)}</div><div class="stat-mini-sub">${esc(mat.label)}</div></div><div class="stat-mini"><div class="stat-mini-label">Vitórias no geral</div><div class="stat-mini-value ${wrClass(l.s2_overall_wr)}">${fmtIntPct(l.s2_overall_wr)}</div><div class="stat-mini-sub">1º: ${fmtIntPct(l.s2_first_wr)} · 2º: ${fmtIntPct(l.s2_second_wr)}</div></div></div></div>${muHtml}${cardsHtml}`;
    attachZoomHandlers(panel);
    panel.querySelectorAll("[data-jump]").forEach((el) => el.addEventListener("click", () => { state.selectedLeader = el.dataset.jump; renderExplorerList(); renderExplorerDetail(); }));
    panel.querySelectorAll("#explorer-mode-toggle button").forEach((btn) => btn.addEventListener("click", () => { state.explorerCardMode = btn.dataset.mode; renderExplorerDetail(); }));
    panel.querySelectorAll("[data-open-ldr-deck]").forEach((btn) => btn.addEventListener("click", () => { const it = decklists[Number(btn.dataset.openLdrDeck)]; openDeckModal(it.rec, it.tourney); }));
    document.getElementById("jump-to-matrix-btn").addEventListener("click", () => { state.matrixSearch = l.code; document.getElementById("matrix-search").value = l.code; renderHeatmap(); switchTab("matrix"); });
  }

  // ========== ABA 4: SIMULADOR DE META LOCAL (100% INTEIROS!) ==========
  function getSimCodes() {
    const matched = state.catView.leaders.filter((l) => l.in_mat && l.meta_share_pct > 0).sort((a, b) => b.meta_share_pct - a.meta_share_pct);
    return state.simOnlyTop8 ? matched.slice(0, 8).map((l) => l.code) : matched.map((l) => l.code);
  }

  function resetSimShares(mode) {
    const matched = state.catView.leaders.filter((l) => l.in_mat && l.meta_share_pct > 0);
    const shares = {};
    if (mode === "official") {
      const sum = matched.reduce((s, l) => s + l.meta_share_pct, 0) || 1;
      matched.forEach((l) => (shares[l.code] = Math.round((l.meta_share_pct / sum) * 100)));
    } else if (mode === "top2") {
      const top2 = [...matched].sort((a, b) => b.meta_share_pct - a.meta_share_pct).slice(0, 2);
      matched.forEach((l) => (shares[l.code] = 0));
      if (top2[0]) shares[top2[0].code] = 50;
      if (top2[1]) shares[top2[1].code] = 50;
    }
    state.simShares = shares;
  }

  function renderSimulator() {
    const codes = getSimCodes(), wrap = document.getElementById("sim-sliders");
    const total = codes.reduce((s, c) => s + Math.round(Number(state.simShares[c]) || 0), 0);
    wrap.innerHTML = codes.map((c) => {
      const l = state.leaderByCode.get(c);
      const val = Math.round(Number(state.simShares[c]) || 0);
      const eff = total > 0 ? Math.round((val / total) * 100) : 0;
      return `<div class="sim-row"><div class="sim-leader-flex">${leaderImgTag(c, "ldr-avatar ldr-avatar-sm")}<div style="min-width:0"><span class="sim-leader-name">${esc(l.name)}</span><span class="sim-leader-code">Atual: ${fmtIntPct(l.meta_share_pct)}</span></div></div><input type="range" min="0" max="60" step="1" value="${val}" data-sim-range="${esc(c)}" /><input type="number" class="input sim-num-input" min="0" max="100" step="1" value="${val}" data-sim-num="${esc(c)}" /><span class="sim-eff-pct" data-sim-eff="${esc(c)}">${eff}%</span></div>`;
    }).join("");
    wrap.querySelectorAll("[data-sim-range]").forEach((rng) => rng.addEventListener("input", () => {
      const v = Math.round(Number(rng.value) || 0);
      state.simShares[rng.dataset.simRange] = v;
      wrap.querySelector(`[data-sim-num="${rng.dataset.simRange}"]`).value = String(v);
      updateSimResults();
    }));
    wrap.querySelectorAll("[data-sim-num]").forEach((num) => num.addEventListener("input", () => {
      const v = Math.max(0, Math.min(100, Math.round(Number(num.value) || 0)));
      state.simShares[num.dataset.simNum] = v;
      wrap.querySelector(`[data-sim-range="${num.dataset.simNum}"]`).value = String(Math.min(60, v));
      updateSimResults();
    }));
    updateSimResults();
  }

  function updateSimResults() {
    const mat = getActiveMatrix(), codes = getSimCodes();
    const total = codes.reduce((s, c) => s + Math.round(Number(state.simShares[c]) || 0), 0);
    const badge = document.getElementById("sim-sum-badge");
    badge.textContent = `Total: ${total}%`;
    badge.classList.toggle("off", Math.abs(total - 100) > 2);
    codes.forEach((c) => {
      const el = document.querySelector(`[data-sim-eff="${c}"]`);
      if (el) el.textContent = total > 0 ? `${Math.round(((Math.round(Number(state.simShares[c]) || 0)) / total) * 100)}%` : "0%";
    });

    const activeOpps = codes.filter((c) => Math.round(Number(state.simShares[c]) || 0) > 0).sort((a, b) => (Number(state.simShares[b]) || 0) - (Number(state.simShares[a]) || 0));
    const results = state.catView.leaders.filter((l) => l.in_mat && mat.win_rate[l.code]).map((l) => {
      let num = 0, den = 0;
      codes.forEach((opp) => {
        if (!state.simIncludeMirror && opp === l.code) return;
        const w = Math.round(Number(state.simShares[opp]) || 0);
        if (w <= 0 || mat.win_rate[l.code][opp] === undefined) return;
        num += w * mat.win_rate[l.code][opp];
        den += w;
      });
      const evSim = den > 0 ? num / den : null;
      return { leader: l, evSim, delta: evSim !== null && l.chance_all !== null ? evSim - l.chance_all : null };
    }).sort((a, b) => (b.evSim ?? -1) - (a.evSim ?? -1));

    const top2Sim = activeOpps.slice(0, 2);
    const getTip = (code) => {
      const good = activeOpps.filter((o) => o !== code && mat.win_rate[code][o] >= 55).slice(0, 2)
        .map((o) => `${shortLeaderName((state.leaderByCode.get(o) || {}).name || o)} (${fmtIntPct(mat.win_rate[code][o])})`);
      return good.length ? `Forte vs ${good.join(" e ")}` : "Bom equilíbrio geral.";
    };
    const picks = [];
    if (results[0]) picks.push({ r: results[0], cls: "pick-gold", badge: "🏆 Melhor escolha" });
    if (results[1]) picks.push({ r: results[1], cls: "pick-blue", badge: "⚡ Ótima opção" });
    const counter = top2Sim.length === 2 ? results.find((x) => !picks.some((p) => p.r.leader.code === x.leader.code) && mat.win_rate[x.leader.code][top2Sim[0]] >= 55 && mat.win_rate[x.leader.code][top2Sim[1]] >= 55) : null;
    if (counter) picks.push({ r: counter, cls: "pick-green", badge: "🎯 Counter do meta" });
    else if (results[2]) picks.push({ r: results[2], cls: "pick-green", badge: "🔥 Top 3 do dia" });

    const top3El = document.getElementById("sim-top3-grid");
    top3El.innerHTML = picks.map((p) => `<div class="top3-card ${p.cls}" data-code="${esc(p.r.leader.code)}"><span class="top3-badge">${p.badge}</span>${leaderImgTag(p.r.leader.code, "top3-avatar")}<span class="top3-name">${esc(p.r.leader.name)}</span><span class="top3-val">${fmtIntPct(p.r.evSim)}</span><span class="top3-delta ${Math.round(p.r.delta || 0) > 0 ? "delta-pos" : Math.round(p.r.delta || 0) < 0 ? "delta-neg" : "delta-zero"}">${p.r.delta !== null ? `${fmtIntDelta(p.r.delta)} vs atual` : ""}</span><span class="top3-tip">${esc(getTip(p.r.leader.code))}</span></div>`).join("");
    top3El.querySelectorAll("[data-code]").forEach((el) => el.addEventListener("click", () => openLeaderProfile(el.dataset.code)));

    const tbody = document.getElementById("sim-table-body");
    tbody.innerHTML = results.map((r, i) => {
      const dr = r.delta !== null ? Math.round(r.delta) : 0;
      const dCls = dr > 0 ? "delta-pos" : dr < 0 ? "delta-neg" : "delta-zero";
      return `<tr data-code="${esc(r.leader.code)}"><td style="color:var(--text-muted)">${i + 1}</td><td><div class="leader-cell">${leaderImgTag(r.leader.code, "ldr-avatar ldr-avatar-sm")}<strong>${esc(r.leader.name)}</strong></div></td><td class="num ${r.evSim === null ? "val-nd" : r.evSim >= 50 ? "val-good" : "val-bad"}">${fmtIntPct(r.evSim)}</td><td class="num ${dCls}">${r.delta !== null ? fmtIntDelta(r.delta) : "—"}</td><td class="num" style="color:var(--text-muted)">${fmtIntPct(r.leader.chance_all)}</td></tr>`;
    }).join("");
    tbody.querySelectorAll("tr").forEach((tr) => tr.addEventListener("click", () => openLeaderProfile(tr.dataset.code)));
  }

  // ========== EVENTS ==========
  function bindEvents() {
    document.querySelectorAll(".tab-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
    document.querySelectorAll(".cat-pill").forEach((b) => b.addEventListener("click", () => { state.category = b.dataset.cat; applyFilters(); }));
    document.querySelectorAll(".src-pill").forEach((b) => b.addEventListener("click", () => { state.matchupSource = b.dataset.msrc; applyFilters(); }));

    const bindModal = (id, closeId) => { const m = document.getElementById(id); document.getElementById(closeId).addEventListener("click", () => m.classList.add("hidden")); m.addEventListener("click", (e) => { if (e.target === m) m.classList.add("hidden"); }); };
    bindModal("help-modal", "help-close"); bindModal("tournament-modal", "t-modal-close"); bindModal("deck-modal", "d-modal-close"); bindModal("card-zoom-modal", "card-zoom-close");
    document.getElementById("help-btn").addEventListener("click", () => document.getElementById("help-modal").classList.remove("hidden"));
    document.getElementById("copy-optcgsim-btn").addEventListener("click", copyCurrentDeckOPTCGSim);
    document.querySelectorAll("#deck-sort-toggle button").forEach((b) => b.addEventListener("click", () => { document.querySelectorAll("#deck-sort-toggle button").forEach((x) => x.classList.remove("active")); b.classList.add("active"); state.deckSort = b.dataset.sort; renderDeckModalBody(); }));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") ["card-zoom-modal", "deck-modal", "tournament-modal", "help-modal"].forEach((id) => { const el = document.getElementById(id); if (!el.classList.contains("hidden")) { el.classList.add("hidden"); e.stopImmediatePropagation(); } }); });

    document.getElementById("overview-search").addEventListener("input", (e) => { state.overviewSearch = e.target.value; renderEVTable(); });
    document.getElementById("show-s1-only-overview").addEventListener("change", (e) => { state.showS1OnlyOverview = e.target.checked; renderEVTable(); });
    document.querySelectorAll("#ev-table thead th[data-sort]").forEach((th) => th.addEventListener("click", () => {
      const k = th.dataset.sort === "rank" ? "chance_all" : th.dataset.sort;
      if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
      else { state.sortKey = k; state.sortDir = k === "name" ? "asc" : "desc"; }
      renderEVTable();
    }));

    document.querySelectorAll("#matrix-metric-toggle button").forEach((b) => b.addEventListener("click", () => { document.querySelectorAll("#matrix-metric-toggle button").forEach((x) => x.classList.remove("active")); b.classList.add("active"); state.matrixMetric = b.dataset.metric; renderHeatmap(); }));
    document.getElementById("matrix-search").addEventListener("input", (e) => { state.matrixSearch = e.target.value; renderHeatmap(); });
    document.getElementById("matrix-hide-low").addEventListener("change", (e) => { state.matrixHideLow = e.target.checked; renderHeatmap(); });
    document.getElementById("matrix-show-nd").addEventListener("change", (e) => { state.matrixShowND = e.target.checked; renderHeatmap(); });
    document.getElementById("explorer-search").addEventListener("input", (e) => { state.explorerSearch = e.target.value; renderExplorerList(); });

    document.getElementById("sim-reset-official").addEventListener("click", () => { resetSimShares("official"); renderSimulator(); });
    document.getElementById("sim-preset-top2").addEventListener("click", () => { resetSimShares("top2"); renderSimulator(); });
    document.getElementById("sim-normalize").addEventListener("click", () => {
      const codes = getSimCodes(), total = codes.reduce((s, c) => s + Math.round(Number(state.simShares[c]) || 0), 0);
      if (total <= 0) return;
      codes.forEach((c) => (state.simShares[c] = Math.round(((Math.round(Number(state.simShares[c]) || 0)) / total) * 100)));
      renderSimulator();
    });
    document.getElementById("sim-include-mirror").addEventListener("change", (e) => { state.simIncludeMirror = e.target.checked; updateSimResults(); });
    document.getElementById("sim-only-top8").addEventListener("change", (e) => { state.simOnlyTop8 = e.target.checked; renderSimulator(); });
  }

  init();
})();
