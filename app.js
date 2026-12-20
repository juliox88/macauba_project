(() => {
  "use strict";

  const state = {
    data: null,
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
    explorerSearch: "",
    simShares: {},
    simIncludeMirror: true,
    simOnlyTop8: false,
  };

  // Formatters (pt-BR)
  const fmtPct = (v, d = 1) =>
    v === null || v === undefined || Number.isNaN(v)
      ? "N/D"
      : `${Number(v).toFixed(d).replace(".", ",")}%`;
  const fmtNum = (v) =>
    v === null || v === undefined || Number.isNaN(v)
      ? "N/D"
      : Math.round(v).toLocaleString("pt-BR");
  const fmtSignedPP = (v) => {
    const abs = Math.abs(v).toFixed(2).replace(".", ",");
    if (v > 0.005) return `+${abs} pp`;
    if (v < -0.005) return `-${abs} pp`;
    return `0,00 pp`;
  };
  const fmtBRDate = (iso) => {
    if (!iso) return "N/D";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    const fmt = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(dt).map((p) => [p.type, p.value]));
    return `${parts.day}/${parts.month}/${parts.year} às ${parts.hour}:${parts.minute}`;
  };

  const wrClass = (wr) => {
    if (wr === null || wr === undefined) return "val-nd";
    if (wr >= 55) return "val-good";
    if (wr <= 45) return "val-bad";
    return "val-even";
  };

  const heatmapBg = (wr, isMirror) => {
    if (wr === null || wr === undefined) return "rgba(187, 173, 150, 0.05)";
    if (isMirror) return "rgba(187, 173, 150, 0.10)";
    if (wr >= 55) {
      const t = Math.min(1, (wr - 55) / 25);
      return `rgba(34, 197, 94, ${(0.24 + t * 0.44).toFixed(2)})`;
    }
    if (wr <= 45) {
      const t = Math.min(1, (45 - wr) / 25);
      return `rgba(239, 68, 68, ${(0.24 + t * 0.44).toFixed(2)})`;
    }
    // Equilibrado 45.1 - 54.9 (neutro slate p/ não conflitar com âmbar Macauba)
    const dist = Math.abs(wr - 50) / 5;
    return `rgba(148, 163, 184, ${(0.12 + (1 - dist) * 0.14).toFixed(2)})`;
  };

  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  // Tooltip helpers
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
  function hideTooltip() {
    tooltip.classList.add("hidden");
  }

  // Tab switching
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

  // Load JSON
  async function init() {
    try {
      const resp = await fetch("./data/meta_data.json", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      state.data = data;
      state.leaderByCode = new Map(data.leaders.map((l) => [l.code, l]));

      const updatedText = data.last_updated_brt || fmtBRDate(data.last_updated);
      document.getElementById("format-badge").textContent = data.format || "OP18";
      document.getElementById("last-updated-badge").innerHTML =
        `<span class="sync-dot" aria-hidden="true"></span>Última atualização: ${esc(updatedText)}`;
      document.getElementById("footer-updated").textContent =
        `Última sincronização: ${updatedText} (BRT) · Dados: data/meta_data.json`;
      document.getElementById("sources-subtitle").textContent =
        `Egman Events · ${data.sources.tournaments.events_count} ${data.sources.tournaments.event_type}s (${data.sources.tournaments.date_range}) × TCG Matchmaking (${data.sources.matchups.dataset})`;

      const egmanLink = document.getElementById("egman-all-link");
      if (egmanLink && data.sources.tournaments.url) {
        egmanLink.href = data.sources.tournaments.url;
      }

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
      bindEvents();
    } catch (err) {
      const banner = document.getElementById("error-banner");
      banner.classList.remove("hidden");
      banner.innerHTML = `<strong>Falha ao carregar <code>data/meta_data.json</code> (${esc(err.message)}).</strong><br/>
      Se abriu o arquivo via <code>file://</code>, inicie um servidor local na pasta do projeto (ex.: <code>python -m http.server 8000</code> ou <code>npx serve</code>) ou hospede no GitHub Pages.`;
    }
  }

  // ================== TAB 1: VISÃO GERAL ==================
  function renderKPIs() {
    const k = state.data.kpis;
    const grid = document.getElementById("kpi-grid");
    const cards = [
      {
        color: "#C98F3F",
        label: "Melhor EV Ponderado (EV 16)",
        value: fmtPct(k.best_ev_overall.ev_16, 2),
        leader: `${k.best_ev_overall.name} (${k.best_ev_overall.code})`,
        meta: `${k.best_ev_overall.top_cut} TCs (${fmtPct(k.best_ev_overall.share_pct, 2)}) · Top 8 líder: ${k.best_ev_top8.code} (${fmtPct(k.best_ev_top8.ev_top8, 2)})`,
        code: k.best_ev_overall.code,
      },
      {
        color: "#369EDA",
        label: "Maior Meta Share (Egman Events)",
        value: fmtPct(k.highest_share.share_pct, 2),
        leader: `${k.highest_share.name} (${k.highest_share.code})`,
        meta: `${k.highest_share.top_cut} Top Cuts · WR S2: ${fmtPct(k.highest_share.s2_overall_wr, 1)} · EV 16: ${fmtPct(k.highest_share.ev_16, 2)}`,
        code: k.highest_share.code,
      },
      {
        color: "#22C55E",
        label: "Melhor Anti-Meta (WR ≥ 55% vs Top 2)",
        value: fmtPct(k.best_anti_meta.weighted_vs_top2, 1),
        leader: `${k.best_anti_meta.name} (${k.best_anti_meta.code})`,
        meta: `${fmtPct(k.best_anti_meta.share_pct, 2)} share · vs Buggy ${fmtPct(k.best_anti_meta.vs_buggy_wr, 1)} (n=${fmtNum(k.best_anti_meta.vs_buggy_n)}) · vs Xebec ${fmtPct(k.best_anti_meta.vs_xebec_wr, 1)} (n=${fmtNum(k.best_anti_meta.vs_xebec_n)})`,
        code: k.best_anti_meta.code,
      },
      {
        color: "#EF4444",
        label: "Maior Risco Estatístico (EV < 50%)",
        value: fmtPct(k.highest_risk.ev_16, 2),
        leader: `${k.highest_risk.name} (${k.highest_risk.code})`,
        meta: `${k.highest_risk.top_cut} TCs (${fmtPct(k.highest_risk.share_pct, 2)}) · ${k.highest_risk.played} partic. (${fmtPct(k.highest_risk.played_share_pct, 2)}) · WR S2: ${fmtPct(k.highest_risk.s2_overall_wr, 1)}`,
        code: k.highest_risk.code,
      },
    ];

    grid.innerHTML = cards
      .map(
        (c) => `
        <div class="kpi-card" style="--kpi-color:${c.color}" data-open-leader="${esc(c.code)}">
          <span class="kpi-label">${esc(c.label)}</span>
          <span class="kpi-value" style="color:${c.color}">${esc(c.value)}</span>
          <span class="kpi-leader">${esc(c.leader)}</span>
          <span class="kpi-meta">${esc(c.meta)}</span>
        </div>`
      )
      .join("");
    grid.querySelectorAll("[data-open-leader]").forEach((el) =>
      el.addEventListener("click", () => openLeaderProfile(el.dataset.openLeader))
    );
  }

  function renderScopeSummary() {
    const s1 = state.data.sources.tournaments;
    const s2 = state.data.sources.matchups;
    const k = state.data.kpis;
    const teachVsTop2 =
      state.data.matrix.win_rate[k.best_ev_overall.code] &&
      state.data.matrix.win_rate[k.best_ev_overall.code]["OP17-039"] !== undefined
        ? ` e faz <strong>${fmtPct(state.data.matrix.win_rate[k.best_ev_overall.code]["OP17-039"], 1)}</strong> (n=${fmtNum(state.data.matrix.games[k.best_ev_overall.code]["OP17-039"])}) vs OP17-039`
        : "";
    document.getElementById("scope-summary").innerHTML = `
      <div class="scope-box">
        <h3>Fonte 1 · <a href="${esc(s1.url || "https://deckbuilder.egmanevents.com/optcg/tournaments?format=OP18")}" target="_blank" rel="noopener">Egman Events ↗</a></h3>
        <p><strong>${s1.events_count}</strong> eventos <code>${esc(s1.event_type)}</code> (${esc(s1.date_range)}). <strong>${s1.top_cut_total}</strong> vagas de Top Cut · <strong>${s1.decklists_total}</strong> decklists · <strong>${fmtNum(s1.played_entries_total)}</strong> participações em <strong>${s1.breakdown_events_count}</strong> evento(s) com breakdown.</p>
      </div>
      <div class="scope-box">
        <h3>Fonte 2 · <a href="${esc(s2.url || "https://stats.tcgmatchmaking.com/matchups")}" target="_blank" rel="noopener">TCG Matchmaking ↗</a></h3>
        <p>Dataset <code>${esc(s2.dataset)}</code> (<code>${s2.tracked_leaders}×${s2.tracked_leaders}</code> líderes). Menor amostra na grade: <strong>n = ${s2.min_cell_games}</strong>. ${esc(s2.notes)}</p>
      </div>
      <div class="scope-box">
        <h3>Cobertura do Cruzamento</h3>
        <p><strong>${s1.matched_top_cut_total}/${s1.top_cut_total}</strong> vagas de Top Cut (<strong>${fmtPct(s1.matched_top_cut_pct, 2)}</strong>) têm EV calculado. Ausentes da Fonte 2: ${s1.missing_from_s2.map(esc).join("; ") || "nenhum"}.</p>
      </div>
      <div class="scope-box">
        <h3>Leitura Rápida</h3>
        <p><strong>${esc(k.best_ev_overall.code)} (${esc(k.best_ev_overall.name)})</strong> lidera o EV 16 (${fmtPct(k.best_ev_overall.ev_16, 2)}) com <strong>${k.best_ev_overall.top_cut} TCs</strong>${teachVsTop2}. No Top 8, <strong>${esc(k.best_ev_top8.code)} (${esc(k.best_ev_top8.name)})</strong> lidera EV Top 8 (${fmtPct(k.best_ev_top8.ev_top8, 2)}) e EV por Participações (${fmtPct(k.best_ev_top8.ev_played, 2)}).</p>
      </div>`;
  }

  function renderTournamentsTable() {
    const tbody = document.getElementById("tournaments-table-body");
    if (!tbody) return;
    const list = state.data.tournaments || [];
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="val-nd">Lista detalhada de torneios não disponível neste snapshot.</td></tr>`;
      return;
    }
    tbody.innerHTML = list
      .map((t) => {
        const players = t.players ? fmtNum(t.players) : `<span class="val-nd">N/D</span>`;
        const link = t.url || state.data.sources.tournaments.url;
        return `
          <tr style="cursor:default">
            <td style="color:var(--muted);font-variant-numeric:tabular-nums">${esc(t.date || "N/D")}</td>
            <td><a href="${esc(link)}" target="_blank" rel="noopener"><strong>${esc(t.name)}</strong> ↗</a></td>
            <td><span class="tag tag-muted">${esc(t.event_type || "Large Official Event")}</span></td>
            <td class="num">${players}</td>
            <td class="num">${t.top_cut ?? "N/D"}</td>
            <td class="num">${t.decklists ?? "N/D"}${t.top_cut ? `/${t.top_cut}` : ""}</td>
          </tr>`;
      })
      .join("");
  }

  function renderScatter() {
    const svg = document.getElementById("scatter-svg");
    const basis = state.evBasis;
    const pts = state.data.leaders.filter((l) => l.in_s2 && l[basis] !== null);

    const W = 760, H = 400;
    const m = { top: 28, right: 28, bottom: 48, left: 56 };
    const iw = W - m.left - m.right;
    const ih = H - m.top - m.bottom;

    const maxShare = Math.max(25, ...pts.map((p) => p.meta_share_pct)) * 1.05;
    const evVals = pts.map((p) => p[basis]);
    const minEV = Math.floor((Math.min(...evVals) - 2) / 2) * 2;
    const maxEV = Math.ceil((Math.max(...evVals) + 2) / 2) * 2;

    const x = (s) => m.left + (s / maxShare) * iw;
    const y = (e) => m.top + ih - ((e - minEV) / (maxEV - minEV)) * ih;
    const rScale = (tc) => Math.max(5.5, Math.min(20, 4.5 + Math.sqrt(tc) * 1.7));

    let grid = "";
    for (let e = minEV; e <= maxEV; e += 2) {
      const yy = y(e);
      const is50 = e === 50;
      grid += `<line x1="${m.left}" y1="${yy}" x2="${W - m.right}" y2="${yy}" stroke="${is50 ? "#369EDA" : "#3A2E23"}" stroke-width="${is50 ? 1.5 : 0.75}" stroke-dasharray="${is50 ? "5 4" : "none"}" opacity="${is50 ? 0.9 : 0.7}" />`;
      grid += `<text x="${m.left - 10}" y="${yy + 4}" text-anchor="end" font-size="11" fill="${is50 ? "#7CC4EC" : "#A69885"}">${e}%</text>`;
    }
    for (let s = 0; s <= Math.ceil(maxShare); s += 5) {
      const xx = x(s);
      grid += `<line x1="${xx}" y1="${m.top}" x2="${xx}" y2="${H - m.bottom}" stroke="#3A2E23" stroke-width="0.75" opacity="0.55" />`;
      grid += `<text x="${xx}" y="${H - m.bottom + 18}" text-anchor="middle" font-size="11" fill="#A69885">${s}%</text>`;
    }

    const labelOffsets = {
      "ST10-002": { dx: 2, dy: -16, anchor: "start" },
      "OP18-021": { dx: 4, dy: 16, anchor: "start" },
      "OP17-039": { dx: 5, dy: 2, anchor: "start" },
      "OP09-042": { dx: -6, dy: 4, anchor: "end" },
      "OP15-058": { dx: 5, dy: -6, anchor: "start" },
      "OP14-001": { dx: 5, dy: -10, anchor: "start" },
      "OP13-001": { dx: 5, dy: 14, anchor: "start" },
      "EB05-010": { dx: -5, dy: 22, anchor: "start" },
      "OP18-079": { dx: 6, dy: 6, anchor: "start" },
      "OP18-060": { dx: 5, dy: 4, anchor: "start" },
      "OP09-081": { dx: 5, dy: 4, anchor: "start" },
    };

    const circles = pts
      .sort((a, b) => b.top_cut - a.top_cut)
      .map((p) => {
        const cx = x(p.meta_share_pct);
        const cy = y(p[basis]);
        const r = rScale(p.top_cut);
        const ev = p[basis];
        const color = ev >= 52 ? "#22C55E" : ev >= 48 ? "#C98F3F" : "#EF4444";
        const stroke = p.low_sample_tournament ? "#F7E387" : "#0B0806";
        const dash = p.low_sample_tournament ? 'stroke-dasharray="3 2"' : "";
        const off = labelOffsets[p.code];
        const label = off
          ? `<text x="${cx + (off.anchor === "end" ? -r + off.dx : r + off.dx)}" y="${cy + off.dy}" text-anchor="${off.anchor}" font-size="10.5" font-weight="600" fill="#FAF5EE" style="pointer-events:none">${esc(p.name === p.code ? p.code : `${p.name.split(".")[0]} (${p.code})`)}</text>`
          : "";
        return `
          <g class="scatter-pt" data-code="${esc(p.code)}" style="cursor:pointer">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" fill-opacity="0.78" stroke="${stroke}" stroke-width="1.6" ${dash} />
            ${label}
          </g>`;
      })
      .join("");

    const basisLabel =
      basis === "ev_16" ? "EV 16 (%)" : basis === "ev_top8" ? "EV Top 8 (%)" : "EV Participações (%)";

    svg.innerHTML = `
      <rect x="${m.left}" y="${m.top}" width="${iw}" height="${ih}" fill="#0B0806" rx="6" />
      ${grid}
      <text x="${m.left + iw / 2}" y="${H - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="#DFD5C7">Meta Share no Top Cut OP18 (%)</text>
      <text x="16" y="${m.top + ih / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="#DFD5C7" transform="rotate(-90 16 ${m.top + ih / 2})">${basisLabel}</text>
      <text x="${W - m.right - 6}" y="${y(50) - 22}" text-anchor="end" font-size="10" fill="#7CC4EC">Linha de equilíbrio (50%)</text>
      ${circles}
    `;

    svg.querySelectorAll(".scatter-pt").forEach((g) => {
      const l = state.leaderByCode.get(g.dataset.code);
      g.addEventListener("mouseenter", (evt) => {
        showTooltip(
          `<div class="tt-title">${esc(l.name)} <span style="color:#94a3b8">(${esc(l.code)})</span></div>
           <div class="tt-row"><span class="tt-label">Meta Share (Top Cut)</span><strong>${fmtPct(l.meta_share_pct, 2)} (n=${l.top_cut})</strong></div>
           <div class="tt-row"><span class="tt-label">${basisLabel}</span><strong class="${l[basis] >= 50 ? "val-good" : "val-bad"}">${fmtPct(l[basis], 2)}</strong></div>
           <div class="tt-row"><span class="tt-label">WR Geral (Fonte 2)</span><strong>${fmtPct(l.s2_overall_wr, 1)}</strong></div>
           <div class="tt-row"><span class="tt-label">Participações (S1)</span><strong>${l.played > 0 ? `${fmtNum(l.played)} (${fmtPct(l.played_share_pct, 2)})` : "n/d"}</strong></div>
           ${l.low_sample_tournament ? `<div class="tt-status" style="color:#fde047">⚠ Amostra baixa em torneio (&lt; 3 TCs)</div>` : `<div class="tt-status" style="color:#94a3b8">Clique para abrir perfil e cartas</div>`}`,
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
    let rows = state.data.leaders.filter((l) => {
      if (!state.showS1OnlyOverview && !l.in_s2) return false;
      if (state.showS1OnlyOverview && !l.in_s1 && !l.in_s2) return false;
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

    document.querySelectorAll("#ev-table thead th").forEach((th) => {
      th.classList.toggle("sort-active", th.dataset.sort === key);
    });

    const maxShare = Math.max(...state.data.leaders.map((l) => l.meta_share_pct || 0), 1);
    const barEV = (val) => {
      if (val === null || val === undefined) return `<span class="val-nd">N/D</span>`;
      const pct = Math.max(0, Math.min(100, ((val - 38) / 22) * 100));
      const color = val >= 52 ? "#22C55E" : val >= 48 ? "#C98F3F" : "#EF4444";
      return `<div class="bar-wrap"><div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%;background:${color}"></div></div><span class="${val >= 50 ? "val-good" : "val-bad"}">${fmtPct(val, 2)}</span></div>`;
    };

    const tbody = document.getElementById("ev-table-body");
    tbody.innerHTML = rows
      .map((l, idx) => {
        const badges = [];
        if (l.in_top8) badges.push(`<span class="tag tag-t8">Top 8</span>`);
        if (l.code === state.data.kpis.best_anti_meta.code) badges.push(`<span class="tag tag-anti">Anti-Meta</span>`);
        if (l.low_sample_tournament) badges.push(`<span class="tag tag-warn">Inconclusivo (&lt;3 TCs)</span>`);
        else if (!l.in_s2) badges.push(`<span class="tag tag-muted">Sem Fonte 2</span>`);
        else if (l.top_cut >= 15 && l.ev_16 < 45) badges.push(`<span class="tag tag-risk">Risco</span>`);
        if (!l.in_s1) badges.push(`<span class="tag tag-muted">Só Fonte 2</span>`);

        const shareW = ((l.meta_share_pct || 0) / maxShare) * 100;
        return `
          <tr data-code="${esc(l.code)}">
            <td style="color:var(--muted)">${idx + 1}</td>
            <td>
              <div class="leader-cell">
                <span class="code-pill">${esc(l.code)}</span>
                <strong>${esc(l.name)}</strong>
              </div>
            </td>
            <td class="num">
              <div class="bar-wrap">
                <div class="bar-track"><div class="bar-fill" style="width:${shareW.toFixed(1)}%;background:#369EDA"></div></div>
                <span>${fmtPct(l.meta_share_pct, 2)}</span>
              </div>
            </td>
            <td class="num">${l.top_cut}</td>
            <td class="num ${wrClass(l.s2_overall_wr)}">${fmtPct(l.s2_overall_wr, 1)}</td>
            <td class="num">${barEV(l.ev_16)}</td>
            <td class="num">${barEV(l.ev_top8)}</td>
            <td class="num">${barEV(l.ev_played)}</td>
            <td>${badges.join(" ") || `<span class="tag tag-muted">—</span>`}</td>
          </tr>`;
      })
      .join("");

    tbody.querySelectorAll("tr").forEach((tr) =>
      tr.addEventListener("click", () => openLeaderProfile(tr.dataset.code))
    );
  }

  // ================== TAB 2: MATRIZ DE MATCHUPS ==================
  function renderHeatmap() {
    const table = document.getElementById("heatmap-table");
    const { matrix_codes, matrix } = state.data;
    const q = state.matrixSearch.trim().toLowerCase();
    const minN = Number(state.matrixMinN);

    const allCodes = [...matrix_codes];
    if (state.matrixShowND) {
      state.data.leaders.forEach((l) => {
        if (!l.in_s2 && l.top_cut > 0 && !allCodes.includes(l.code)) allCodes.push(l.code);
      });
    }

    const rowCodes = allCodes.filter((c) => {
      if (!q) return true;
      const l = state.leaderByCode.get(c);
      return `${l.name} ${l.code}`.toLowerCase().includes(q);
    });

    const matchSet = new Set(rowCodes);
    let lowCount = 0;

    let thead = `<thead><tr><th class="corner">Líder ↓ vs Oponente →</th>`;
    allCodes.forEach((c, ci) => {
      const l = state.leaderByCode.get(c);
      const dim = q && !matchSet.has(c) ? ' style="opacity:0.4"' : "";
      thead += `<th data-col="${ci}"${dim} title="${esc(l.name)} (${esc(c)}) — ${fmtPct(l.meta_share_pct, 2)} Top Cut">
        <span class="col-head-code">${esc(c)}</span>
        <span class="col-head-share">${fmtPct(l.meta_share_pct, 1)}</span>
      </th>`;
    });
    thead += `</tr></thead>`;

    let tbody = "<tbody>";
    rowCodes.forEach((r, ri) => {
      const rl = state.leaderByCode.get(r);
      tbody += `<tr><th class="row-head" data-row="${ri}" data-open="${esc(r)}" title="Abrir perfil de ${esc(rl.name)}">
        <div class="row-head-inner">
          <span class="row-head-name">${esc(rl.name)}</span>
          <span class="row-head-code">${esc(r)} · ${fmtPct(rl.meta_share_pct, 1)} TC</span>
        </div>
      </th>`;
      allCodes.forEach((c, ci) => {
        const hasCell = matrix.win_rate[r] && matrix.win_rate[r][c] !== undefined;
        const isMirror = r === c;
        const dimCls = q && !matchSet.has(c) ? " dimmed" : "";
        if (!hasCell) {
          tbody += `<td class="hm-cell nd${dimCls}" data-row="${ri}" data-col="${ci}" data-r="${esc(r)}" data-c="${esc(c)}">N/D</td>`;
          return;
        }
        const wr = matrix.win_rate[r][c];
        const n = matrix.games[r][c];
        const sp = matrix.split_1st_2nd[r][c];
        const isLow = n < minN;
        if (isLow) lowCount++;

        let label = "";
        if (state.matrixMetric === "wr") label = fmtPct(wr, 1);
        else if (state.matrixMetric === "split") label = sp;
        else label = fmtNum(n);

        if (isLow && state.matrixLowMode === "hide") label = "—";
        const bg = heatmapBg(wr, isMirror);
        const cls = [
          "hm-cell",
          isMirror ? "mirror" : "",
          isLow ? "low-sample" : "",
          dimCls.trim(),
        ].filter(Boolean).join(" ");

        const textColor = isMirror ? "#A69885" : wr >= 55 ? "#DCFCE7" : wr <= 45 ? "#FEE2E2" : "#FAF5EE";
        tbody += `<td class="${cls}" style="background:${bg};color:${textColor}" data-row="${ri}" data-col="${ci}" data-r="${esc(r)}" data-c="${esc(c)}">${esc(label)}</td>`;
      });
      tbody += `</tr>`;
    });
    tbody += "</tbody>";
    table.innerHTML = thead + tbody;

    document.getElementById("matrix-footnote").textContent =
      `Exibindo ${rowCodes.length} linha(s) × ${allCodes.length} coluna(s). Células abaixo do limite n < ${minN}: ${lowCount}. Vitórias/Derrotas no tooltip são estimadas a partir de WR × n (já que a Fonte 2 publica WR percentual e n total).`;

    // Hover crosshair & tooltip
    const clearHL = () => {
      table.querySelectorAll(".row-hl, .col-hl, .cell-active").forEach((el) =>
        el.classList.remove("row-hl", "col-hl", "cell-active")
      );
    };

    table.querySelectorAll("tbody th.row-head").forEach((th) =>
      th.addEventListener("click", () => openLeaderProfile(th.dataset.open))
    );

    table.querySelectorAll("td.hm-cell").forEach((td) => {
      td.addEventListener("mouseenter", (evt) => {
        clearHL();
        const r = td.dataset.row;
        const c = td.dataset.col;
        td.classList.add("cell-active");
        table.querySelectorAll(`[data-row="${r}"]`).forEach((el) => el.classList.add("row-hl"));
        table.querySelectorAll(`[data-col="${c}"]`).forEach((el) => el.classList.add("col-hl"));

        const rc = td.dataset.r;
        const cc = td.dataset.c;
        const rl = state.leaderByCode.get(rc);
        const cl = state.leaderByCode.get(cc);
        const hasCell = matrix.win_rate[rc] && matrix.win_rate[rc][cc] !== undefined;
        if (!hasCell) {
          showTooltip(
            `<div class="tt-title">${esc(rl.name)} vs ${esc(cl.name)}</div>
             <div class="tt-row"><span class="tt-label">Dados na Fonte 2</span><strong class="val-nd">N/D (ausente do Top 20)</strong></div>`,
            evt
          );
          return;
        }
        const wr = matrix.win_rate[rc][cc];
        const n = matrix.games[rc][cc];
        const sp = matrix.split_1st_2nd[rc][cc];
        const wins = Math.round((wr / 100) * n);
        const losses = n - wins;
        const isLow = n < minN;
        const isStrictLow = n < 30;
        const statusHtml = isStrictLow
          ? `<div class="tt-status" style="color:#f87171">⚠ Amostra Baixa (n &lt; 30 · inconclusivo)</div>`
          : isLow
          ? `<div class="tt-status" style="color:#fde047">⚠ Abaixo do filtro selecionado (n &lt; ${minN})</div>`
          : `<div class="tt-status" style="color:#4ade80">✓ Amostra Confiável (n = ${fmtNum(n)})</div>`;

        showTooltip(
          `<div class="tt-title">${esc(rl.name)} (${esc(rc)}) <span style="color:#94a3b8">vs</span> ${esc(cl.name)} (${esc(cc)})</div>
           <div class="tt-row"><span class="tt-label">Win Rate Exato</span><strong class="${wrClass(wr)}">${fmtPct(wr, 1)}</strong></div>
           <div class="tt-row"><span class="tt-label">Partidas (n)</span><strong>${fmtNum(n)}</strong></div>
           <div class="tt-row"><span class="tt-label">Vitórias / Derrotas (est.)</span><strong>${fmtNum(wins)}V / ${fmtNum(losses)}D</strong></div>
           <div class="tt-row"><span class="tt-label">1º / 2º Turno</span><strong>${esc(sp)}</strong></div>
           ${statusHtml}`,
          evt
        );
      });
      td.addEventListener("mousemove", positionTooltip);
      td.addEventListener("mouseleave", () => {
        clearHL();
        hideTooltip();
      });
      td.addEventListener("click", () => openLeaderProfile(td.dataset.r));
    });
  }

  // ================== TAB 3: EXPLORADOR DE LÍDERES ==================
  function renderExplorerList() {
    const q = state.explorerSearch.trim().toLowerCase();
    const list = state.data.leaders
      .filter((l) => !q || `${l.name} ${l.code}`.toLowerCase().includes(q))
      .sort((a, b) => (b.top_cut - a.top_cut) || ((b.ev_16 ?? -1) - (a.ev_16 ?? -1)));

    const container = document.getElementById("explorer-leader-list");
    container.innerHTML = list
      .map((l) => {
        const active = l.code === state.selectedLeader ? "active" : "";
        const evColor = l.ev_16 === null ? "var(--muted)" : l.ev_16 >= 50 ? "#4ade80" : "#f87171";
        return `
          <button type="button" class="leader-item ${active}" data-code="${esc(l.code)}">
            <div>
              <span class="leader-item-name">${esc(l.name)} ${l.in_top8 ? "★" : ""}</span>
              <span class="leader-item-sub">${esc(l.code)} · ${l.top_cut} TCs (${fmtPct(l.meta_share_pct, 1)})</span>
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
    const seg = (k, cls) =>
      d[k] ? `<div class="${cls}" style="width:${((d[k] / totalLists) * 100).toFixed(1)}%" title="${k}x em ${d[k]} listas"></div>` : "";
    const distTxt = Object.entries(d)
      .map(([k, v]) => `${k}x:${v}`)
      .join(" · ");
    return `
      <div class="deck-card-row">
        <div class="deck-card-top">
          <span class="deck-card-name"><span class="code-pill">${esc(c.code)}</span> ${esc(c.name)}</span>
          <span class="deck-card-pct">${fmtPct(c.pct, 1)} (${c.lists}/${totalLists})</span>
        </div>
        <div class="dist-bar">
          ${seg("6", "seg-56")}${seg("5", "seg-56")}${seg("4", "seg-4")}${seg("3", "seg-3")}${seg("2", "seg-2")}${seg("1", "seg-1")}
        </div>
        <div class="deck-card-meta">
          <span>${esc(distTxt)} · Média: ${String(c.avg_inc).replace(".", ",")}x (nas listas c/ carta)</span>
          ${worstMuText ? `<span style="color:#cbd5e1">Coincide c/ risco: ${esc(worstMuText)}</span>` : ""}
        </div>
      </div>`;
  }

  function renderExplorerDetail() {
    const l = state.leaderByCode.get(state.selectedLeader);
    const panel = document.getElementById("explorer-detail");
    if (!l) return;

    const badges = [];
    if (l.in_top8) badges.push(`<span class="tag tag-t8">Top 8 OP18</span>`);
    if (l.color && l.color !== "—") badges.push(`<span class="tag tag-muted">Cor: ${esc(l.color)}</span>`);
    if (l.code === state.data.kpis.best_anti_meta.code) badges.push(`<span class="tag tag-anti">Anti-Meta (≥55% vs Top 2)</span>`);
    if (l.low_sample_tournament) badges.push(`<span class="tag tag-warn">Amostra baixa (&lt;3 TCs)</span>`);
    if (!l.in_s2) badges.push(`<span class="tag tag-muted">Ausente da Fonte 2</span>`);

    // Best 3 / Worst 3 matchups
    let muHtml = "";
    let worstMetaImpactText = "";
    if (l.in_s2) {
      const oppList = state.data.matrix_codes
        .filter((o) => o !== l.code)
        .map((o) => {
          const ol = state.leaderByCode.get(o);
          const wr = state.data.matrix.win_rate[l.code][o];
          const n = state.data.matrix.games[l.code][o];
          const sp = state.data.matrix.split_1st_2nd[l.code][o];
          const impact = (50 - wr) * (ol.meta_share_pct / 100);
          return { code: o, name: ol.name, share: ol.meta_share_pct, wr, n, sp, impact };
        });

      const best3 = [...oppList].sort((a, b) => b.wr - a.wr).slice(0, 3);
      const worst3 = [...oppList].sort((a, b) => a.wr - b.wr).slice(0, 3);
      const topNeg = [...oppList]
        .filter((o) => o.wr < 50 && o.share > 0)
        .sort((a, b) => b.impact - a.impact)
        .slice(0, 2);
      worstMetaImpactText = topNeg
        .map((x) => `${x.code} (${fmtPct(x.wr, 1)}, -${x.impact.toFixed(2).replace(".", ",")} pp)`)
        .join(" / ");

      const rowHtml = (m, cls) => `
        <div class="mu-row ${cls}" data-jump="${esc(m.code)}">
          <div>
            <div class="mu-name">${esc(m.name)} <span class="code-pill">${esc(m.code)}</span></div>
            <div class="mu-sub">n = ${fmtNum(m.n)} · 1º/2º: ${esc(m.sp)} · Share: ${fmtPct(m.share, 2)}</div>
          </div>
          <span class="mu-wr ${cls === "fav" ? "val-good" : "val-bad"}">${fmtPct(m.wr, 1)}</span>
        </div>`;

      muHtml = `
        <div class="mu-pair-grid">
          <div class="card">
            <h3 class="card-group-title" style="color:#4ade80">3 Melhores Matchups</h3>
            <div class="mu-list">${best3.map((m) => rowHtml(m, "fav")).join("")}</div>
          </div>
          <div class="card">
            <h3 class="card-group-title" style="color:#f87171">3 Piores Matchups</h3>
            <div class="mu-list">${worst3.map((m) => rowHtml(m, "unfav")).join("")}</div>
          </div>
        </div>`;
    } else {
      muHtml = `<div class="card"><p class="val-nd" style="margin:0">Este líder não está no Top 20 de <code>${esc(state.data.sources.matchups.dataset)}</code> (Fonte 2) — matchups exibidos como <strong>N/D</strong>.</p></div>`;
    }

    // Cards section (Core vs Techs)
    let cardsHtml = "";
    if (l.cards && l.cards.length > 0) {
      const core = l.cards.filter((c) => c.category === "core");
      const tech = l.cards.filter((c) => c.category === "tech");
      const flex = l.cards.filter((c) => c.category === "flex");
      const totalDL = l.decklists;

      cardsHtml = `
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Análise de Cartas · Core vs. Techs (somente Large Official Events)</h2>
              <p class="card-desc">Base: <strong>${totalDL}</strong> listas publicadas de <strong>${esc(l.name)}</strong> (${esc(l.code)}).</p>
            </div>
          </div>
          <div class="dist-legend">
            <span><i class="seg-56"></i>5x–6x</span>
            <span><i class="seg-4"></i>4x</span>
            <span><i class="seg-3"></i>3x</span>
            <span><i class="seg-2"></i>2x</span>
            <span><i class="seg-1"></i>1x</span>
          </div>
          <div class="mu-note-box">
            <strong>Rigor amostral:</strong> A Fonte 1 (Egman Events) publica as listas finais agregadas sem log de partidas individuais por decklist. Logo, os matchups ao lado das techs indicam <em>coincidência estatística</em> com as maiores perdas ponderadas do líder no meta — não ganho causal comprovado por carta.
          </div>
          <div class="cards-section-grid">
            <div>
              <h3 class="card-group-title">Core Obrigatório (3x–4x em &gt;75%) <span class="tag tag-t8">${core.length}</span></h3>
              ${core.map((c) => renderCardRow(c, totalDL, "")).join("") || `<p class="val-nd">Nenhuma carta atingiu o critério estrito.</p>`}
            </div>
            <div>
              <h3 class="card-group-title">Techs / Variações (1x–2x ou 25%–60%) <span class="tag tag-warn">${tech.length}</span></h3>
              ${tech.map((c) => renderCardRow(c, totalDL, worstMetaImpactText)).join("") || `<p class="val-nd">Nenhuma variação relevante nessa faixa.</p>`}
            </div>
          </div>
          ${flex.length ? `<details class="flex-collapse"><summary>Mostrar outras cartas / flex (&lt; 25% ou não-core) (${flex.length})</summary>${flex.map((c) => renderCardRow(c, totalDL, "")).join("")}</details>` : ""}
        </div>`;
    } else {
      cardsHtml = `
        <div class="card">
          <h2 style="margin:0 0 6px;font-size:15.5px">Análise de Cartas (Core vs. Techs)</h2>
          <p class="val-nd" style="margin:0">N/D — A extração detalhada de listas por carta cobre atualmente apenas o <strong>Top 8</strong> dos Large Official Events da OP18 (85,17% do Top Cut).</p>
        </div>`;
    }

    panel.innerHTML = `
      <div class="card">
        <div class="profile-header">
          <div>
            <h2 class="profile-title">${esc(l.name)} <span class="code-pill">${esc(l.code)}</span></h2>
            <div class="profile-badges">${badges.join("")}</div>
          </div>
          <button type="button" class="btn" id="jump-to-matrix-btn">Ver na Matriz →</button>
        </div>
        <div class="profile-stats">
          <div class="stat-mini">
            <div class="stat-mini-label">Meta Share (TC)</div>
            <div class="stat-mini-value">${fmtPct(l.meta_share_pct, 2)}</div>
            <div class="stat-mini-sub">${l.top_cut} tops · ${l.titles} título(s)</div>
          </div>
          <div class="stat-mini">
            <div class="stat-mini-label">EV 16 (Oficial)</div>
            <div class="stat-mini-value ${l.ev_16 === null ? "val-nd" : l.ev_16 >= 50 ? "val-good" : "val-bad"}">${fmtPct(l.ev_16, 2)}</div>
            <div class="stat-mini-sub">Top 8: ${fmtPct(l.ev_top8, 2)}</div>
          </div>
          <div class="stat-mini">
            <div class="stat-mini-label">WR Geral (S2)</div>
            <div class="stat-mini-value ${wrClass(l.s2_overall_wr)}">${fmtPct(l.s2_overall_wr, 1)}</div>
            <div class="stat-mini-sub">1º: ${fmtPct(l.s2_first_wr, 1)} · 2º: ${fmtPct(l.s2_second_wr, 1)}</div>
          </div>
          <div class="stat-mini">
            <div class="stat-mini-label">Participações</div>
            <div class="stat-mini-value">${l.played > 0 ? fmtNum(l.played) : "n/d"}</div>
            <div class="stat-mini-sub">${l.conv_pct !== null ? `Conv.: ${fmtPct(l.conv_pct, 2)} (${l.conv_num}/${l.conv_den})` : "Sem base ≥90%"}</div>
          </div>
        </div>
      </div>
      ${muHtml}
      ${cardsHtml}`;

    panel.querySelectorAll("[data-jump]").forEach((el) =>
      el.addEventListener("click", () => {
        state.selectedLeader = el.dataset.jump;
        renderExplorerList();
        renderExplorerDetail();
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
    const matched = state.data.leaders
      .filter((l) => l.in_s2 && l.top_cut > 0)
      .sort((a, b) => b.top_cut - a.top_cut);
    return state.simOnlyTop8 ? matched.slice(0, 8).map((l) => l.code) : matched.map((l) => l.code);
  }

  function resetSimShares(mode) {
    const matched = state.data.leaders.filter((l) => l.in_s2 && l.top_cut > 0);
    const shares = {};
    if (mode === "official") {
      const sum = matched.reduce((s, l) => s + l.top_cut, 0);
      matched.forEach((l) => (shares[l.code] = Number(((l.top_cut / sum) * 100).toFixed(1))));
    } else if (mode === "played") {
      const withPl = matched.filter((l) => l.played > 0);
      const sum = withPl.reduce((s, l) => s + l.played, 0);
      matched.forEach((l) => (shares[l.code] = l.played > 0 ? Number(((l.played / sum) * 100).toFixed(1)) : 0));
    } else if (mode === "top2") {
      matched.forEach((l) => (shares[l.code] = 0));
      shares["OP09-042"] = 50;
      shares["OP17-039"] = 50;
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
            <div>
              <span class="sim-leader-name">${esc(l.name)}</span>
              <span class="sim-leader-code">${esc(c)} · Oficial: ${fmtPct(l.meta_share_pct, 1)}</span>
            </div>
            <input type="range" min="0" max="60" step="0.5" value="${val}" data-sim-range="${esc(c)}" />
            <input type="number" class="input sim-num-input" min="0" max="100" step="0.5" value="${val}" data-sim-num="${esc(c)}" />
            <span class="sim-eff-pct" data-sim-eff="${esc(c)}">${fmtPct(eff, 1)}</span>
          </div>`;
      })
      .join("");

    wrap.querySelectorAll("[data-sim-range]").forEach((rng) => {
      rng.addEventListener("input", () => {
        const c = rng.dataset.simRange;
        state.simShares[c] = Number(rng.value);
        wrap.querySelector(`[data-sim-num="${c}"]`).value = rng.value;
        updateSimResults();
      });
    });
    wrap.querySelectorAll("[data-sim-num]").forEach((num) => {
      num.addEventListener("input", () => {
        const c = num.dataset.simNum;
        const v = Math.max(0, Math.min(100, Number(num.value) || 0));
        state.simShares[c] = v;
        wrap.querySelector(`[data-sim-range="${c}"]`).value = Math.min(60, v);
        updateSimResults();
      });
    });

    updateSimResults();
  }

  function updateSimResults() {
    const codes = getSimCodes();
    const total = codes.reduce((s, c) => s + (Number(state.simShares[c]) || 0), 0);
    const badge = document.getElementById("sim-sum-badge");
    badge.textContent = `Soma: ${fmtPct(total, 1)}`;
    badge.classList.toggle("off", Math.abs(total - 100) > 0.25);

    codes.forEach((c) => {
      const effEl = document.querySelector(`[data-sim-eff="${c}"]`);
      if (effEl) effEl.textContent = total > 0 ? fmtPct(((Number(state.simShares[c]) || 0) / total) * 100, 1) : "0,0%";
    });

    const evalLeaders = state.data.leaders.filter((l) => l.in_s2);
    const results = evalLeaders.map((l) => {
      let num = 0, den = 0;
      codes.forEach((opp) => {
        if (!state.simIncludeMirror && opp === l.code) return;
        const w = Number(state.simShares[opp]) || 0;
        if (w <= 0) return;
        num += w * state.data.matrix.win_rate[l.code][opp];
        den += w;
      });
      const evSim = den > 0 ? num / den : null;
      const delta = evSim !== null && l.ev_16 !== null ? evSim - l.ev_16 : null;
      return { leader: l, evSim, delta };
    });

    results.sort((a, b) => (b.evSim ?? -1) - (a.evSim ?? -1));

    const tbody = document.getElementById("sim-table-body");
    tbody.innerHTML = results
      .map((r, i) => {
        const dCls = r.delta === null ? "delta-zero" : r.delta > 0.01 ? "delta-pos" : r.delta < -0.01 ? "delta-neg" : "delta-zero";
        return `
          <tr data-code="${esc(r.leader.code)}">
            <td style="color:var(--muted)">${i + 1}</td>
            <td>
              <div class="leader-cell">
                <span class="code-pill">${esc(r.leader.code)}</span>
                <strong>${esc(r.leader.name)}</strong>
                ${r.leader.low_sample_tournament ? `<span class="tag tag-warn">&lt;3 TC</span>` : ""}
              </div>
            </td>
            <td class="num ${r.evSim === null ? "val-nd" : r.evSim >= 50 ? "val-good" : "val-bad"}">${fmtPct(r.evSim, 2)}</td>
            <td class="num ${dCls}">${r.delta !== null ? fmtSignedPP(r.delta) : "N/D"}</td>
            <td class="num" style="color:var(--muted)">${fmtPct(r.leader.ev_16, 2)}</td>
          </tr>`;
      })
      .join("");

    tbody.querySelectorAll("tr").forEach((tr) =>
      tr.addEventListener("click", () => openLeaderProfile(tr.dataset.code))
    );
  }

  // ================== EVENTS ==================
  function bindEvents() {
    document.querySelectorAll(".tab-btn").forEach((b) =>
      b.addEventListener("click", () => switchTab(b.dataset.tab))
    );

    // Help modal
    const modal = document.getElementById("help-modal");
    const openHelp = () => modal.classList.remove("hidden");
    const closeHelp = () => modal.classList.add("hidden");
    document.getElementById("help-btn").addEventListener("click", openHelp);
    document.getElementById("open-help-inline").addEventListener("click", openHelp);
    document.getElementById("help-close").addEventListener("click", closeHelp);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeHelp(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeHelp(); });

    // Overview
    document.querySelectorAll("#ev-basis-toggle button").forEach((b) =>
      b.addEventListener("click", () => {
        document.querySelectorAll("#ev-basis-toggle button").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.evBasis = b.dataset.basis;
        renderScatter();
      })
    );
    document.getElementById("overview-search").addEventListener("input", (e) => {
      state.overviewSearch = e.target.value;
      renderEVTable();
    });
    document.getElementById("show-s1-only-overview").addEventListener("change", (e) => {
      state.showS1OnlyOverview = e.target.checked;
      renderEVTable();
    });
    document.querySelectorAll("#ev-table thead th[data-sort]").forEach((th) => {
      th.addEventListener("click", () => {
        const k = th.dataset.sort === "rank" ? "ev_16" : th.dataset.sort;
        if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        else { state.sortKey = k; state.sortDir = k === "name" ? "asc" : "desc"; }
        renderEVTable();
      });
    });

    // Matrix
    document.querySelectorAll("#matrix-metric-toggle button").forEach((b) =>
      b.addEventListener("click", () => {
        document.querySelectorAll("#matrix-metric-toggle button").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.matrixMetric = b.dataset.metric;
        renderHeatmap();
      })
    );
    document.getElementById("matrix-search").addEventListener("input", (e) => {
      state.matrixSearch = e.target.value;
      renderHeatmap();
    });
    document.getElementById("matrix-min-n").addEventListener("change", (e) => {
      state.matrixMinN = Number(e.target.value);
      renderHeatmap();
    });
    document.getElementById("matrix-low-mode").addEventListener("change", (e) => {
      state.matrixLowMode = e.target.value;
      renderHeatmap();
    });
    document.getElementById("matrix-show-nd").addEventListener("change", (e) => {
      state.matrixShowND = e.target.checked;
      renderHeatmap();
    });

    // Explorer
    document.getElementById("explorer-search").addEventListener("input", (e) => {
      state.explorerSearch = e.target.value;
      renderExplorerList();
    });

    // Simulator
    document.getElementById("sim-reset-official").addEventListener("click", () => {
      resetSimShares("official");
      renderSimulator();
    });
    document.getElementById("sim-preset-played").addEventListener("click", () => {
      resetSimShares("played");
      renderSimulator();
    });
    document.getElementById("sim-preset-top2").addEventListener("click", () => {
      resetSimShares("top2");
      renderSimulator();
    });
    document.getElementById("sim-normalize").addEventListener("click", () => {
      const codes = getSimCodes();
      const total = codes.reduce((s, c) => s + (Number(state.simShares[c]) || 0), 0);
      if (total <= 0) return;
      codes.forEach((c) => {
        state.simShares[c] = Number((((Number(state.simShares[c]) || 0) / total) * 100).toFixed(1));
      });
      renderSimulator();
    });
    document.getElementById("sim-include-mirror").addEventListener("change", (e) => {
      state.simIncludeMirror = e.target.checked;
      updateSimResults();
    });
    document.getElementById("sim-only-top8").addEventListener("change", (e) => {
      state.simOnlyTop8 = e.target.checked;
      renderSimulator();
    });
  }

  init();
})();
