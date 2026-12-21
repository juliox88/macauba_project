(() => {
  "use strict";

  const STORAGE_KEY_DATA = "macauba_lb_custom_data_v3";
  const STORAGE_KEY_GEMINI = "macauba_lb_gemini_key_v1";

  const OP_COLOR_HEX = {
    Red: "#ef4444",
    Green: "#22c55e",
    Blue: "#3b82f6",
    Purple: "#a855f7",
    Black: "#71717a",
    Yellow: "#eab308",
  };

  const OP_COLOR_PT = {
    Red: "Vermelho",
    Green: "Verde",
    Blue: "Azul",
    Purple: "Roxo",
    Black: "Preto",
    Yellow: "Amarelo",
  };

  // Tabela oficial de pontos Macaúba TCG: J/T (qtd de pessoas no torneio) -> [1º, 2º, 3º, 4º, 5º, 6º, 7º, 8º]
  const POINTS_TABLE = {
    4:  [3, 1, 0, 0, 0, 0, 0, 0],
    5:  [3, 1, 1, 0, 0, 0, 0, 0],
    6:  [3, 2, 1, 0, 0, 0, 0, 0],
    7:  [3, 2, 1, 1, 0, 0, 0, 0],
    8:  [4, 2, 1, 1, 0, 0, 0, 0],
    9:  [4, 3, 1, 1, 0, 0, 0, 0],
    10: [4, 3, 2, 1, 0, 0, 0, 0],
    11: [4, 3, 2, 2, 0, 0, 0, 0],
    12: [5, 3, 2, 2, 0, 0, 0, 0],
    13: [5, 3, 2, 2, 1, 0, 0, 0],
    14: [5, 3, 2, 2, 1, 1, 0, 0],
    15: [5, 3, 2, 2, 1, 1, 1, 0],
    16: [5, 3, 2, 2, 1, 1, 1, 1],
    17: [5, 4, 2, 2, 1, 1, 1, 1],
    18: [6, 4, 3, 2, 1, 1, 1, 1],
    19: [6, 4, 3, 2, 1, 1, 1, 1],
    20: [6, 4, 3, 3, 1, 1, 1, 1],
    21: [6, 4, 3, 3, 2, 1, 1, 1],
    22: [6, 4, 3, 3, 2, 2, 1, 1],
    23: [6, 4, 3, 3, 2, 2, 2, 1],
    24: [6, 4, 3, 3, 2, 2, 2, 2],
    25: [7, 4, 3, 3, 2, 2, 2, 2],
    26: [7, 5, 3, 3, 2, 2, 2, 2],
    27: [7, 5, 4, 3, 2, 2, 2, 2],
    28: [7, 5, 4, 4, 2, 2, 2, 2],
    29: [7, 5, 4, 4, 3, 2, 2, 2],
    30: [7, 5, 4, 4, 3, 3, 2, 2],
    31: [7, 5, 4, 4, 3, 3, 3, 2],
    32: [7, 5, 4, 4, 3, 3, 3, 3],
    33: [8, 5, 4, 4, 3, 3, 3, 3],
    34: [8, 6, 4, 4, 3, 3, 3, 3],
    35: [8, 6, 5, 4, 3, 3, 3, 3],
    36: [8, 6, 5, 5, 3, 3, 3, 3],
    37: [8, 6, 5, 5, 4, 3, 3, 3],
    38: [8, 6, 5, 5, 4, 4, 3, 3],
    39: [8, 6, 5, 5, 4, 4, 4, 3],
    40: [8, 6, 5, 5, 4, 4, 4, 4],
    41: [9, 6, 5, 5, 4, 4, 4, 4],
    42: [9, 7, 5, 5, 4, 4, 4, 4],
    43: [9, 7, 6, 5, 4, 4, 4, 4],
    44: [9, 7, 6, 6, 4, 4, 4, 4],
    45: [9, 7, 6, 6, 5, 4, 4, 4],
    46: [9, 7, 6, 6, 5, 5, 4, 4],
    47: [9, 7, 6, 6, 5, 5, 5, 4],
    48: [9, 7, 6, 6, 5, 5, 5, 5],
    49: [10, 7, 6, 6, 5, 5, 5, 5],
  };

  function getTournamentPoints(playersCount, place) {
    const p = Math.round(Number(playersCount) || 0);
    const pl = Math.round(Number(place) || 0);
    if (p < 4 || pl < 1 || pl > 8) return 0;
    const clamped = Math.min(49, Math.max(4, p));
    const row = POINTS_TABLE[clamped];
    return row ? (row[pl - 1] || 0) : 0;
  }

  const state = {
    leaders: {},
    imageBase: "https://img.egmanevents.com/optcg/",
    fallbackBase: "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/one-piece/",
    baseData: null,
    data: null,
    hasLocalChanges: false,

    activeTab: "ranking",
    scope: "all", // 'all' | 'regular' | 'simulador' | 'especial' | edition.id
    colorFilter: "all",
    searchQuery: "",
    onlyTop: false,
    sortKey: "points",
    sortDir: "desc",
    playerSearch: "",
    playerSortKey: "tops",
    playerSortDir: "desc",
    historyFilter: "all", // 'all' | 'regular' | 'simulador' | 'especial'

    uploadedFiles: [],
    toastTimer: null,
  };

  // ========== HELPERS & FORMATTERS ==========
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const norm = (s) =>
    String(s ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  function fmtPct(v) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    const rounded = Math.round(v * 10) / 10;
    if (Math.abs(rounded - Math.round(rounded)) < 0.05) {
      return `${Math.round(rounded)}%`;
    }
    return `${rounded.toFixed(1).replace(".", ",")}%`;
  }

  function fmtDateBR(iso) {
    if (!iso) return "Data não informada";
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return iso;
    return `${m[3]}/${m[2]}/${m[1]}`;
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.add("hidden"), 3400);
  }

  // ========== LEADER CATALOG & MULTI-FALLBACK IMAGES ==========
  function getLeaderInfo(code) {
    const key = String(code || "").toUpperCase().trim();
    if (state.leaders[key]) {
      return { code: key, ...state.leaders[key] };
    }
    return {
      code: key || "UNKNOWN",
      name: key || "Líder Desconhecido",
      colors: [],
      set: key.split("-")[0] || "",
      img: key ? `${key}.webp` : "",
      aliases: [],
    };
  }

  function getLeaderImageUrls(code) {
    const info = getLeaderInfo(code);
    const urls = [];
    if (info.img) {
      urls.push(/^https?:\/\//i.test(info.img) ? info.img : `${state.imageBase}${info.img}`);
    }
    if (info.set && info.code && info.code !== "UNKNOWN") {
      const en = `${state.fallbackBase}${info.set}/${info.code}_EN.webp`;
      const jp = `${state.fallbackBase}${info.set}/${info.code}_JP.webp`;
      if (!urls.includes(en)) urls.push(en);
      if (!urls.includes(jp)) urls.push(jp);
    }
    return urls;
  }

  window.__macaubaAvatarFail = function (img) {
    if (!img) return;
    const fallbacks = (img.dataset.fallbacks || "").split("|").filter(Boolean);
    const step = Number(img.dataset.step || 0);
    if (step < fallbacks.length) {
      img.dataset.step = String(step + 1);
      img.src = fallbacks[step];
      return;
    }
    const code = img.dataset.code || "OP";
    const initials = (img.dataset.initials || code.slice(0, 3)).slice(0, 3);
    const cls = img.dataset.cls || "ldr-avatar-sm";
    const span = document.createElement("span");
    span.className = `ldr-fallback ${cls}`;
    span.innerHTML = `<span>${esc(initials)}</span><span class="fb-sub">${esc(code)}</span>`;
    img.replaceWith(span);
  };

  function leaderAvatarHtml(code, sizeCls = "ldr-avatar-sm") {
    const info = getLeaderInfo(code);
    const urls = getLeaderImageUrls(code);
    const initials = info.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join("");
    if (!urls.length) {
      return `<span class="ldr-fallback ${esc(sizeCls)}"><span>${esc(initials || "?")}</span><span class="fb-sub">${esc(info.code)}</span></span>`;
    }
    const [first, ...rest] = urls;
    return `<img
      src="${esc(first)}"
      alt="${esc(info.name)} (${esc(info.code)})"
      class="ldr-avatar ${esc(sizeCls)}"
      loading="lazy"
      referrerpolicy="no-referrer"
      data-code="${esc(info.code)}"
      data-initials="${esc(initials)}"
      data-cls="${esc(sizeCls)}"
      data-fallbacks="${esc(rest.join("|"))}"
      data-step="0"
      onerror="window.__macaubaAvatarFail(this)"
    />`;
  }

  function colorDotsHtml(colors) {
    if (!colors || !colors.length) return "";
    return colors
      .map((c) => `<span class="dot dot-${esc(c)}" title="${esc(OP_COLOR_PT[c] || c)}"></span>`)
      .join("");
  }

  function colorGradientCss(colors) {
    if (!colors || !colors.length) return "linear-gradient(90deg, #c98f3f, #e67324)";
    if (colors.length === 1) {
      const hex = OP_COLOR_HEX[colors[0]] || "#c98f3f";
      return `linear-gradient(90deg, ${hex}, ${hex}cc)`;
    }
    const c1 = OP_COLOR_HEX[colors[0]] || "#c98f3f";
    const c2 = OP_COLOR_HEX[colors[1]] || "#e67324";
    return `linear-gradient(90deg, ${c1}, ${c2})`;
  }

  function resolveLeaderCode(input) {
    const raw = String(input || "").trim();
    if (!raw) return "";
    const codeMatch = raw.toUpperCase().match(/\b((?:OP|EB|ST|PRB)\d{2}-\d{3})\b/);
    if (codeMatch) return codeMatch[1];

    const n = norm(raw);
    let bestCode = "";
    let bestScore = 0;
    const setHintMatch = raw.toUpperCase().match(/\b(OP|EB|ST|S)[- ]?(\d{2})\b/);
    const setHint = setHintMatch
      ? `${setHintMatch[1] === "S" ? "ST" : setHintMatch[1]}${setHintMatch[2]}`
      : "";

    for (const [code, info] of Object.entries(state.leaders)) {
      const candidates = [info.name, `${info.name} ${info.set}`, ...(info.aliases || [])];
      for (const cand of candidates) {
        const cn = norm(cand);
        if (!cn) continue;
        if (cn === n) return code;
        let score = 0;
        if (n.includes(cn) || cn.includes(n)) {
          score = Math.min(n.length, cn.length) * 2;
        } else {
          const words = cn.split(" ").filter((w) => w.length >= 3);
          const hits = words.filter((w) => n.includes(w)).length;
          if (hits > 0) score = hits * 5;
        }
        if (setHint && info.set === setHint) score += 25;
        if (score > bestScore) {
          bestScore = score;
          bestCode = code;
        }
      }
    }
    return bestScore >= 8 ? bestCode : raw.toUpperCase();
  }

  // ========== PLAYER NORMALIZATION & AGGREGATION ==========
  const PLAYER_ALIASES = {
    "ozorio": "Ozório",
    "lucas ozorio": "Ozório",
    "maciota": "Felipe Maciota",
    "felipe maciota": "Felipe Maciota",
    "f maciota": "Felipe Maciota",
    "felipe": "Felipe Maciota",
    "julio": "Júlio",
    "bruno maciel": "Bruno Maciel",
    "maciel": "Bruno Maciel",
    "philipe peixe love": "Philipe Peixe Love",
    "philipe": "Philipe Peixe Love",
    "phillipe": "Philipe Peixe Love",
    "alex blackall": "Alex BlackAll",
    "afio": "Áfio",
    "pv": "PV",
    "pa": "PA",
    "jp": "JP",
  };

  function canonicalPlayerName(raw) {
    const cleaned = String(raw || "")
      .replace(/\s*\([^)]*\)\s*$/, "")
      .trim();
    if (!cleaned) return "Jogador";
    const key = norm(cleaned);
    return PLAYER_ALIASES[key] || cleaned;
  }

  // ========== DATA AGGREGATION ENGINE ==========
  function getActiveEditions() {
    const all = state.data?.editions || [];
    if (state.scope === "all") return all;
    if (["regular", "simulador", "especial"].includes(state.scope)) {
      return all.filter((e) => e.type === state.scope);
    }
    return all.filter((e) => e.id === state.scope);
  }

  function computePlayerBreakdown(editions) {
    const map = new Map();

    for (const ed of editions) {
      for (const s of ed.standings || []) {
        const playerName = canonicalPlayerName(s.player);
        const code = String(s.leader || "").toUpperCase().trim();
        if (!code) continue;

        if (!map.has(playerName)) {
          map.set(playerName, {
            name: playerName,
            tops: 0,
            wins: 0,
            losses: 0,
            ties: 0,
            games: 0,
            win_rate: null,
            titles: 0,
            podiums: 0,
            leaderMap: new Map(),
            logs: [],
          });
        }
        const p = map.get(playerName);
        const w = Number(s.wins || 0);
        const l = Number(s.losses || 0);
        const t = Number(s.ties || 0);
        const isTop = s.is_top !== false;
        const isTitle = Number(s.place) === 1;
        const isPodium = Number(s.place) >= 1 && Number(s.place) <= 3;

        if (isTop) p.tops += 1;
        p.wins += w;
        p.losses += l;
        p.ties += t;
        p.games += w + l + t;
        if (isTitle) p.titles += 1;
        if (isPodium) p.podiums += 1;

        if (!p.leaderMap.has(code)) {
          const info = getLeaderInfo(code);
          p.leaderMap.set(code, {
            code,
            name: info.name,
            colors: info.colors || [],
            count: 0,
            wins: 0,
            losses: 0,
            titles: 0,
          });
        }
        const lp = p.leaderMap.get(code);
        lp.count += 1;
        lp.wins += w;
        lp.losses += l;
        if (isTitle) lp.titles += 1;

        p.logs.push({
          editionId: ed.id,
          label: ed.label,
          date: ed.date,
          format: ed.format,
          place: s.place,
          leader: code,
          wins: w,
          losses: l,
          rawPlayer: s.player,
        });
      }
    }

    return Array.from(map.values()).map((p) => {
      const denom = p.wins + p.losses + p.ties;
      p.win_rate = denom > 0 ? (p.wins / denom) * 100 : null;
      p.leadersList = Array.from(p.leaderMap.values()).sort(
        (a, b) => b.count - a.count || b.titles - a.titles || b.wins - a.wins || a.name.localeCompare(b.name, "pt-BR")
      );
      p.mainLeader = p.leadersList[0] || null;
      p.otherLeaders = p.leadersList.slice(1);
      p.uniqueLeaders = p.leadersList.length;
      return p;
    });
  }

  function computeBreakdown(editions) {
    const map = new Map();
    let totalEntries = 0;
    let totalTopCuts = 0;
    let totalGamesRecorded = 0;
    let editionsWithData = 0;

    const ensure = (code) => {
      const cleanCode = String(code || "").toUpperCase().trim();
      if (!map.has(cleanCode)) {
        const info = getLeaderInfo(cleanCode);
        map.set(cleanCode, {
          code: cleanCode,
          name: info.name,
          colors: info.colors || [],
          set: info.set || "",
          appearances: 0,
          editionsCount: 0,
          wins: 0,
          losses: 0,
          ties: 0,
          games: 0,
          win_rate: null,
          tops: 0,
          top_conversion: 0,
          titles: 0,
          podiums: 0,
          points: 0,
          editionLogs: [],
        });
      }
      return map.get(cleanCode);
    };

    for (const ed of editions) {
      const meta = ed.meta_breakdown || {};
      const standings = ed.standings || [];
      const hasData = ed.has_leader_data !== false && (Object.keys(meta).length > 0 || standings.length > 0);
      if (hasData) editionsWithData += 1;

      const stByCode = new Map();
      for (const s of standings) {
        const c = String(s.leader || "").toUpperCase().trim();
        if (!c) continue;
        if (!stByCode.has(c)) stByCode.set(c, []);
        stByCode.get(c).push(s);
      }

      const codesInEd = new Set([...Object.keys(meta), ...stByCode.keys()]);
      let edEntrySum = 0;

      for (const code of codesInEd) {
        const row = ensure(code);
        const stList = stByCode.get(code) || [];
        const metaQty = Number(meta[code] || 0);
        const playersQty = Math.max(metaQty, stList.length);
        edEntrySum += playersQty;

        let edWins = 0, edLosses = 0, edTies = 0, edTops = 0, edTitles = 0, edPodiums = 0, edPoints = 0;
        const edPlayersCount = Number(ed.players || 0);
        const enrichedStandings = [];
        for (const s of stList) {
          const w = Number(s.wins || 0);
          const l = Number(s.losses || 0);
          const t = Number(s.ties || 0);
          const pts = s.is_top !== false ? getTournamentPoints(edPlayersCount, s.place) : 0;
          edWins += w;
          edLosses += l;
          edTies += t;
          edPoints += pts;
          if (s.is_top !== false) edTops += 1;
          if (Number(s.place) === 1) edTitles += 1;
          if (Number(s.place) >= 1 && Number(s.place) <= 3) edPodiums += 1;
          enrichedStandings.push({ ...s, points: pts });
        }

        row.appearances += playersQty;
        row.editionsCount += 1;
        row.wins += edWins;
        row.losses += edLosses;
        row.ties += edTies;
        row.games += edWins + edLosses + edTies;
        row.tops += edTops;
        row.titles += edTitles;
        row.podiums += edPodiums;
        row.points += edPoints;

        row.editionLogs.push({
          editionId: ed.id,
          label: ed.label,
          date: ed.date,
          format: ed.format,
          edPlayers: edPlayersCount,
          playersQty,
          standings: enrichedStandings,
          wins: edWins,
          losses: edLosses,
          tops: edTops,
          titles: edTitles,
          points: edPoints,
        });

        totalTopCuts += edTops;
        totalGamesRecorded += edWins + edLosses + edTies;
      }

      if (hasData) {
        totalEntries += Math.max(Number(ed.players || 0), edEntrySum);
      }
    }

    const rows = Array.from(map.values()).map((r) => {
      const denom = r.wins + r.losses + r.ties;
      r.win_rate = denom > 0 ? (r.wins / denom) * 100 : null;
      r.meta_share = totalEntries > 0 ? (r.appearances / totalEntries) * 100 : 0;
      r.top_conversion = r.appearances > 0 ? (r.tops / r.appearances) * 100 : 0;
      return r;
    });

    return {
      editions,
      rows,
      totalEditions: editions.length,
      editionsWithData,
      totalEntries,
      totalTopCuts,
      totalGamesRecorded,
    };
  }

  // ========== RENDER: TOPBAR & COUNTS ==========
  function populateEditionSelect() {
    const editions = state.data?.editions || [];

    const regCount = editions.filter((e) => e.type === "regular").length;
    const simCount = editions.filter((e) => e.type === "simulador").length;
    const espCount = editions.filter((e) => e.type === "especial").length;

    const allPill = document.querySelector('.scope-pill[data-scope="all"]');
    if (allPill) allPill.textContent = `Todos (${editions.length})`;
    const regPill = document.querySelector('.scope-pill[data-scope="regular"]');
    if (regPill) regPill.textContent = `Torneios Regulares (${regCount})`;
    const simPill = document.querySelector('.scope-pill[data-scope="simulador"]');
    if (simPill) simPill.textContent = `Simulador (${simCount})`;
    const espPill = document.querySelector('.scope-pill[data-scope="especial"]');
    if (espPill) espPill.textContent = `Especiais (${espCount})`;

    const incompleteCount = editions.filter((e) => e.has_leader_data === false).length;
    const badge = document.getElementById("pending-count-badge");
    badge.textContent = String(incompleteCount);
    badge.classList.toggle("hidden", incompleteCount === 0);

    document.getElementById("hist-all-count").textContent = String(editions.length);
    document.getElementById("hist-regular-count").textContent = String(regCount);
    document.getElementById("hist-simulador-count").textContent = String(simCount);
    document.getElementById("hist-especial-count").textContent = String(espCount);

    document.getElementById("local-changes-banner").classList.toggle("hidden", !state.hasLocalChanges);

    const withData = editions.filter((e) => e.has_leader_data !== false).length;
    document.getElementById("footer-meta").textContent =
      `${editions.length} posts oficiais do @macaubatcg (${withData} com tabela de líderes) · Fortaleza, CE`;
  }

  function populateLeaderDatalist() {
    const dl = document.getElementById("leader-catalog-datalist");
    const items = Object.entries(state.leaders)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([code, info]) => {
        const cols = (info.colors || []).map((c) => OP_COLOR_PT[c] || c).join("/");
        return `<option value="${esc(code)}">${esc(info.name)} (${esc(cols)})</option>`;
      });
    dl.innerHTML = items.join("");
  }

  // ========== RENDER: KPI OVERVIEW CARDS ==========
  function renderKPIs(summary) {
    const grid = document.getElementById("kpi-grid");
    const { rows, totalEditions, editionsWithData, totalEntries, totalTopCuts } = summary;
    const isSingle = totalEditions === 1;

    const titleCandidates = [...rows]
      .filter((r) => r.titles > 0)
      .sort((a, b) => b.titles - a.titles || b.points - a.points || b.podiums - a.podiums || b.tops - a.tops || (b.win_rate ?? -1) - (a.win_rate ?? -1));
    const mostTitles = titleCandidates[0];
    const topTitleLeaders = mostTitles
      ? titleCandidates.filter((r) => r.titles === mostTitles.titles)
      : [];
    const shortKpiName = (n) =>
      String(n || "")
        .replace(/^Portgas D\.\s*/i, "")
        .replace(/^Monkey D\.\s*/i, "")
        .replace(/^Marshall D\.\s*/i, "")
        .replace(/^Rocks D\.\s*/i, "")
        .replace(/^Dracule\s+/i, "")
        .replace(/^Nefeltari\s+/i, "")
        .replace(/^Charlotte\s+/i, "")
        .replace(/^Donquixote\s+/i, "");

    const mostConsistent = [...rows]
      .filter((r) => r.tops > 0)
      .sort((a, b) => b.tops - a.tops || b.titles - a.titles || b.appearances - a.appearances || (b.win_rate ?? -1) - (a.win_rate ?? -1))[0];

    const minTopsFilter = isSingle ? 1 : 3;
    let wrPool = rows.filter((r) => r.win_rate !== null && r.tops >= minTopsFilter);
    let wrNote = isSingle ? "nesta edição" : "mín. 3 Tops";
    if (!wrPool.length) {
      wrPool = rows.filter((r) => r.win_rate !== null && r.tops >= 2);
      wrNote = isSingle ? "nesta edição" : "mín. 2 Tops";
    }
    if (!wrPool.length) {
      wrPool = rows.filter((r) => r.win_rate !== null);
      wrNote = "entre líderes com placar";
    }
    const highestWR = [...wrPool].sort(
      (a, b) => (b.win_rate ?? -1) - (a.win_rate ?? -1) || b.wins - a.wins || b.tops - a.tops
    )[0];

    const scopeText = isSingle
      ? `${summary.editions[0].label} · ${summary.editions[0].format || "Suíço"}`
      : state.scope === "regular"
        ? `Torneios regulares 14ª–39ª (${editionsWithData} com tabela)`
        : state.scope === "simulador"
          ? "Simulador · On The Line 01 e 02"
          : state.scope === "especial"
            ? "Torneio Estrutural 01 · 3v3 1ª edição"
            : `${editionsWithData} com tabela de líderes (de ${totalEditions} posts)`;

    grid.innerHTML = `
      <div class="kpi-card kpi-ocean">
        <div class="kpi-label">
          <span>📅 Edições Analisadas</span>
          <span>Instagram</span>
        </div>
        <div class="kpi-main">
          <div>
            <div class="kpi-big-num">${editionsWithData}${!isSingle && editionsWithData < totalEditions ? `<span style="font-size:17px;color:var(--text-muted);font-weight:700"> / ${totalEditions}</span>` : ""}</div>
            <div class="kpi-stat-highlight">${totalEntries} participações · ${totalTopCuts} Top Cuts</div>
          </div>
        </div>
        <div class="kpi-sub">
          <span>${esc(scopeText)}</span>
        </div>
      </div>

      ${topTitleLeaders.length > 1 ? `
      <div class="kpi-card kpi-gold">
        <div class="kpi-label">
          <span>🏆 Líderes com Mais Títulos</span>
          <span>${mostTitles.titles} ${mostTitles.titles === 1 ? "título" : "títulos"} cada</span>
        </div>
        <div class="kpi-tied-list">
          ${topTitleLeaders
            .map(
              (l) => `
              <button type="button" class="kpi-tied-chip" data-open-leader="${esc(l.code)}" title="${esc(l.name)} (${esc(l.code)}) · ${l.titles} ${l.titles === 1 ? "título" : "títulos"} · ${l.points} pts · ${l.wins}V-${l.losses}D">
                ${leaderAvatarHtml(l.code, "ldr-avatar-xs")}
                <span>${esc(shortKpiName(l.name))}</span>
              </button>`
            )
            .join("")}
        </div>
        <div class="kpi-sub">
          <span>Empate entre ${topTitleLeaders.length} líderes · clique para detalhar</span>
        </div>
      </div>
      ` : `
      <div class="kpi-card kpi-gold ${mostTitles ? "clickable" : ""}" ${mostTitles ? `data-open-leader="${esc(mostTitles.code)}"` : ""}>
        <div class="kpi-label">
          <span>🏆 Líder com Mais Títulos</span>
          <span>1º Lugar</span>
        </div>
        ${mostTitles ? `
          <div class="kpi-main">
            ${leaderAvatarHtml(mostTitles.code, "ldr-avatar-md")}
            <div>
              <div class="kpi-leader-name">${esc(mostTitles.name)}</div>
              <div class="kpi-stat-highlight">${mostTitles.titles} ${mostTitles.titles === 1 ? "título" : "títulos"} · ${mostTitles.podiums} ${mostTitles.podiums === 1 ? "pódio" : "pódios"}</div>
            </div>
          </div>
          <div class="kpi-sub">
            <span>${colorDotsHtml(mostTitles.colors)} <code>${esc(mostTitles.code)}</code></span>
            <span>${mostTitles.wins}V - ${mostTitles.losses}D (${fmtPct(mostTitles.win_rate)})</span>
          </div>
        ` : `<div class="kpi-sub">Sem títulos registrados neste recorte.</div>`}
      </div>
      `}

      <div class="kpi-card ${mostConsistent ? "clickable" : ""}" ${mostConsistent ? `data-open-leader="${esc(mostConsistent.code)}"` : ""}>
        <div class="kpi-label">
          <span>🔥 Líder Mais Constante</span>
          <span>Top Cut</span>
        </div>
        ${mostConsistent ? `
          <div class="kpi-main">
            ${leaderAvatarHtml(mostConsistent.code, "ldr-avatar-md")}
            <div>
              <div class="kpi-leader-name">${esc(mostConsistent.name)}</div>
              <div class="kpi-stat-highlight">${mostConsistent.tops} ${mostConsistent.tops === 1 ? "vez no Top" : "vezes no Top"}</div>
            </div>
          </div>
          <div class="kpi-sub">
            <span>${colorDotsHtml(mostConsistent.colors)} <code>${esc(mostConsistent.code)}</code></span>
            <span>${mostConsistent.appearances} presenças · ${fmtPct(mostConsistent.top_conversion)} conv.</span>
          </div>
        ` : `<div class="kpi-sub">Sem Top Cuts registrados neste recorte.</div>`}
      </div>

      <div class="kpi-card kpi-green ${highestWR ? "clickable" : ""}" ${highestWR ? `data-open-leader="${esc(highestWR.code)}"` : ""}>
        <div class="kpi-label">
          <span>📈 Maior Taxa de Vitória</span>
          <span>${esc(wrNote)}</span>
        </div>
        ${highestWR ? `
          <div class="kpi-main">
            ${leaderAvatarHtml(highestWR.code, "ldr-avatar-md")}
            <div>
              <div class="kpi-leader-name">${esc(highestWR.name)}</div>
              <div class="kpi-stat-highlight" style="color:#4ade80">${fmtPct(highestWR.win_rate)} de vitória</div>
            </div>
          </div>
          <div class="kpi-sub">
            <span>${colorDotsHtml(highestWR.colors)} <code>${esc(highestWR.code)}</code></span>
            <span>Placar: ${highestWR.wins}V - ${highestWR.losses}D (${highestWR.tops} Tops)</span>
          </div>
        ` : `<div class="kpi-sub">Sem placares registrados neste recorte.</div>`}
      </div>
    `;

    grid.querySelectorAll("[data-open-leader]").forEach((card) => {
      card.addEventListener("click", () => openLeaderModal(card.dataset.openLeader));
    });
  }

  function renderSingleEditionStrip(summary) {
    const strip = document.getElementById("single-edition-strip");
    if (summary.totalEditions !== 1) {
      strip.classList.add("hidden");
      return;
    }
    const ed = summary.editions[0];
    const champs = (ed.standings || []).filter((s) => Number(s.place) === 1);
    const champText = champs.length
      ? champs
          .map((c) => `${c.player} (${getLeaderInfo(c.leader).name}, ${c.wins}-${c.losses})`)
          .join(" · ")
      : "";

    strip.classList.remove("hidden");
    strip.innerHTML = `
      <div class="edition-strip-left">
        <span class="ed-badge ${ed.type === "especial" ? "online" : ""}">${esc(ed.label)}</span>
        <div>
          <div class="edition-strip-title">${esc(ed.title)}</div>
          <div class="edition-strip-meta">
            📅 ${fmtDateBR(ed.date)} · 🃏 ${esc(ed.format || "Suíço")} · 👥 ${ed.players} jogadores
            ${champText ? ` · 🏆 Campeão: <strong>${esc(champText)}</strong>` : ""}
          </div>
          ${ed.note ? `<div class="edition-strip-meta" style="color:var(--gold-bright);margin-top:3px">ℹ️ ${esc(ed.note)}</div>` : ""}
        </div>
      </div>
      <div class="ed-links">
        ${ed.instagram_url ? `<a class="btn-ghost-sm" href="${esc(ed.instagram_url)}" target="_blank" rel="noopener">Ver post no Instagram ↗</a>` : ""}
        <button type="button" class="btn-secondary btn-xs" id="clear-single-ed-btn">Voltar para Todos</button>
      </div>
    `;
    document.getElementById("clear-single-ed-btn").addEventListener("click", () => setScope("all"));
  }

  // ========== RENDER: LEADER BREAKDOWN TABLE ==========
  function getSortedFilteredRows(rows) {
    let list = [...rows];
    if (state.colorFilter !== "all") {
      list = list.filter((r) => (r.colors || []).includes(state.colorFilter));
    }
    if (state.onlyTop) {
      list = list.filter((r) => r.tops > 0);
    }
    if (state.searchQuery.trim()) {
      const q = norm(state.searchQuery);
      list = list.filter((r) => {
        const info = getLeaderInfo(r.code);
        const hay = norm(`${r.name} ${r.code} ${(info.aliases || []).join(" ")} ${(r.colors || []).map((c) => OP_COLOR_PT[c] || c).join(" ")}`);
        return hay.includes(q);
      });
    }

    const dir = state.sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      let va, vb;
      switch (state.sortKey) {
        case "name":
          return dir * a.name.localeCompare(b.name, "pt-BR");
        case "appearances":
          va = a.appearances; vb = b.appearances; break;
        case "wins":
          va = a.wins; vb = b.wins; break;
        case "win_rate":
          va = a.win_rate === null ? -1 : a.win_rate;
          vb = b.win_rate === null ? -1 : b.win_rate;
          break;
        case "titles":
          va = a.titles * 100 + a.podiums;
          vb = b.titles * 100 + b.podiums;
          break;
        case "tops":
          va = a.tops; vb = b.tops; break;
        case "points":
        case "rank":
        default:
          va = a.points; vb = b.points; break;
      }
      if (va !== vb) return dir * (va - vb);
      return (
        b.points - a.points ||
        b.titles - a.titles ||
        b.tops - a.tops ||
        b.appearances - a.appearances ||
        (b.win_rate ?? -1) - (a.win_rate ?? -1)
      );
    });

    return list;
  }

  function renderLeaderTable(summary) {
    const tbody = document.getElementById("leader-tbody");
    const rows = getSortedFilteredRows(summary.rows);

    document.getElementById("ranking-count-pill").textContent =
      `${rows.length} ${rows.length === 1 ? "líder" : "líderes"}`;

    document.querySelectorAll("#leader-table thead th[data-sort]").forEach((th) => {
      const active = th.dataset.sort === state.sortKey;
      th.classList.toggle("sort-active", active);
      th.classList.toggle("sort-asc", active && state.sortDir === "asc");
    });

    if (!rows.length) {
      const singleNoData = summary.totalEditions === 1 && summary.editions[0].has_leader_data === false;
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center; padding: 34px; color: var(--text-muted);">
            ${singleNoData
              ? `O post oficial da <strong>${esc(summary.editions[0].label)}</strong> contém apenas fotos do evento (sem tabela de líderes). Você pode adicionar a tabela na aba <strong>Importar Reports</strong>.`
              : `Nenhum líder encontrado com os filtros selecionados.`}
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = rows
      .map((r, idx) => {
        const rank = idx + 1;
        const rankCls = rank === 1 ? "rank-1" : rank === 2 ? "rank-2" : rank === 3 ? "rank-3" : "";
        const rankLabel = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank;

        const wrCls =
          r.win_rate === null ? "wr-nd" : r.win_rate >= 65 ? "wr-high" : r.win_rate >= 50 ? "wr-mid" : "wr-low";
        const wrBarColor =
          r.win_rate === null ? "transparent" : r.win_rate >= 65 ? "#22c55e" : r.win_rate >= 50 ? "#f59e0b" : "#ef4444";

        const recordHtml =
          r.games > 0
            ? `<span class="record-pill"><span class="rec-w">${r.wins}V</span><span class="rec-sep">/</span><span class="rec-l">${r.losses}D</span>${r.ties ? `<span class="rec-sep">/</span><span>${r.ties}E</span>` : ""}</span>`
            : `<span class="wr-nd">Sem placar</span>`;

        const wrHtml =
          r.win_rate !== null
            ? `<div class="wr-wrap">
                 <span class="wr-val ${wrCls}">${fmtPct(r.win_rate)}</span>
                 <div class="mini-bar"><div class="mini-bar-fill" style="width:${Math.min(100, Math.round(r.win_rate))}%; background:${wrBarColor}"></div></div>
               </div>`
            : `<span class="wr-nd">—</span>`;

        const topsHtml =
          r.tops > 0
            ? `<div class="metric-stack">
                 <span class="top-pill">${r.tops}</span>
                 <span class="metric-sub">${fmtPct(r.top_conversion)} conv.</span>
               </div>`
            : `<span class="top-pill zero">0</span>`;

        const titlesHtml =
          r.titles > 0
            ? `<div class="metric-stack">
                 <span class="trophy-pill">🏆 ${r.titles}</span>
                 <span class="metric-sub">${r.podiums} ${r.podiums === 1 ? "pódio" : "pódios"}</span>
               </div>`
            : r.podiums > 0
              ? `<div class="metric-stack">
                   <span class="trophy-pill zero">0</span>
                   <span class="metric-sub">${r.podiums} ${r.podiums === 1 ? "pódio" : "pódios"}</span>
                 </div>`
              : `<span class="trophy-pill zero">0</span>`;

        return `
          <tr data-leader-code="${esc(r.code)}" title="Clique para ver o histórico de ${esc(r.name)} no Macaúba">
            <td><span class="rank-badge ${rankCls}">${rankLabel}</span></td>
            <td>
              <div class="leader-cell">
                ${leaderAvatarHtml(r.code, "ldr-avatar-sm")}
                <div class="leader-meta">
                  <div class="leader-name">${esc(r.name)}</div>
                  <div class="leader-sub">
                    ${colorDotsHtml(r.colors)}
                    <span class="code-pill">${esc(r.code)}</span>
                    <span>${r.editionsCount} ${r.editionsCount === 1 ? "edição" : "edições"}</span>
                  </div>
                </div>
              </div>
            </td>
            <td class="num">
              <div class="metric-stack">
                <span class="metric-primary">${r.appearances}</span>
                <span class="metric-sub">${fmtPct(r.meta_share)} de participação</span>
              </div>
            </td>
            <td class="num">${recordHtml}</td>
            <td class="num">${wrHtml}</td>
            <td class="num">${topsHtml}</td>
            <td class="num">${titlesHtml}</td>
            <td class="num">
              <span class="points-pill ${r.points > 0 ? "" : "zero"}">${r.points > 0 ? `${r.points} pts` : "0"}</span>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("tr[data-leader-code]").forEach((tr) => {
      tr.addEventListener("click", () => openLeaderModal(tr.dataset.leaderCode));
    });
  }

  // ========== RENDER: LÍDERES MAIS JOGADOS POR JOGADOR ==========
  function getSortedFilteredPlayers(players) {
    let list = [...players];
    if (state.playerSearch.trim()) {
      const q = norm(state.playerSearch);
      list = list.filter((p) => {
        const hay = norm(
          `${p.name} ${p.leadersList.map((l) => `${l.name} ${l.code}`).join(" ")}`
        );
        return hay.includes(q);
      });
    }

    const dir = state.playerSortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      let va, vb;
      switch (state.playerSortKey) {
        case "name":
          return dir * a.name.localeCompare(b.name, "pt-BR");
        case "main_count":
          va = a.mainLeader?.count || 0;
          vb = b.mainLeader?.count || 0;
          break;
        case "wins":
          va = a.wins;
          vb = b.wins;
          break;
        case "win_rate":
          va = a.win_rate === null ? -1 : a.win_rate;
          vb = b.win_rate === null ? -1 : b.win_rate;
          break;
        case "titles":
          va = a.titles * 100 + a.podiums;
          vb = b.titles * 100 + b.podiums;
          break;
        case "tops":
        case "rank":
        default:
          va = a.tops;
          vb = b.tops;
          break;
      }
      if (va !== vb) return dir * (va - vb);
      return b.tops - a.tops || b.titles - a.titles || b.wins - a.wins || a.name.localeCompare(b.name, "pt-BR");
    });

    return list;
  }

  function renderPlayersView() {
    const tbody = document.getElementById("player-tbody");
    if (!tbody) return;
    const allPlayers = computePlayerBreakdown(getActiveEditions());
    const rows = getSortedFilteredPlayers(allPlayers);

    document.getElementById("players-count-pill").textContent =
      `${rows.length} ${rows.length === 1 ? "jogador" : "jogadores"}`;

    document.querySelectorAll("#player-table thead th[data-psort]").forEach((th) => {
      const active = th.dataset.psort === state.playerSortKey;
      th.classList.toggle("sort-active", active);
      th.classList.toggle("sort-asc", active && state.playerSortDir === "asc");
    });

    if (!rows.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center; padding: 32px; color: var(--text-muted);">
            Nenhum jogador encontrado neste recorte.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = rows
      .map((p, idx) => {
        const rank = idx + 1;
        const rankCls = rank === 1 ? "rank-1" : rank === 2 ? "rank-2" : rank === 3 ? "rank-3" : "";
        const rankLabel = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : rank;

        const m = p.mainLeader;
        const mainHtml = m
          ? `<div class="leader-cell">
               ${leaderAvatarHtml(m.code, "ldr-avatar-sm")}
               <div class="leader-meta">
                 <div class="leader-name">${esc(m.name)} <span class="count-pill">${m.count}×</span></div>
                 <div class="leader-sub">
                   ${colorDotsHtml(m.colors)}
                   <span class="code-pill">${esc(m.code)}</span>
                   <span>${m.wins}V - ${m.losses}D</span>
                 </div>
               </div>
             </div>`
          : "—";

        const othersHtml = p.otherLeaders.length
          ? `<div class="other-leaders-wrap">
               ${p.otherLeaders
                 .map(
                   (l) => `
                   <span class="mini-ldr-chip" data-chip-leader="${esc(l.code)}" title="${esc(l.name)} (${esc(l.code)}) · ${l.count}× no Top (${l.wins}V-${l.losses}D)">
                     ${leaderAvatarHtml(l.code, "ldr-avatar-xs")}
                     <span>${esc(l.name)} <strong>(${l.count}×)</strong></span>
                   </span>`
                 )
                 .join("")}
             </div>`
          : `<span class="wr-nd">Só jogou com o principal</span>`;

        const wrCls =
          p.win_rate === null ? "wr-nd" : p.win_rate >= 65 ? "wr-high" : p.win_rate >= 50 ? "wr-mid" : "wr-low";
        const wrBarColor =
          p.win_rate === null ? "transparent" : p.win_rate >= 65 ? "#22c55e" : p.win_rate >= 50 ? "#f59e0b" : "#ef4444";

        const titlesHtml =
          p.titles > 0
            ? `<div class="metric-stack">
                 <span class="trophy-pill">🏆 ${p.titles}</span>
                 <span class="metric-sub">${p.podiums} ${p.podiums === 1 ? "pódio" : "pódios"}</span>
               </div>`
            : p.podiums > 0
              ? `<div class="metric-stack">
                   <span class="trophy-pill zero">0</span>
                   <span class="metric-sub">${p.podiums} ${p.podiums === 1 ? "pódio" : "pódios"}</span>
                 </div>`
              : `<span class="trophy-pill zero">0</span>`;

        return `
          <tr data-player-name="${esc(p.name)}" title="Clique para ver o histórico de ${esc(p.name)}">
            <td><span class="rank-badge ${rankCls}">${rankLabel}</span></td>
            <td>
              <div class="player-name-cell">
                <span class="player-name-main">${esc(p.name)}</span>
                <span class="player-name-sub">${p.uniqueLeaders} ${p.uniqueLeaders === 1 ? "líder usado" : "líderes diferentes"}</span>
              </div>
            </td>
            <td>${mainHtml}</td>
            <td>${othersHtml}</td>
            <td class="num"><span class="top-pill">${p.tops}</span></td>
            <td class="num">
              <span class="record-pill"><span class="rec-w">${p.wins}V</span><span class="rec-sep">/</span><span class="rec-l">${p.losses}D</span></span>
            </td>
            <td class="num">
              <div class="wr-wrap">
                <span class="wr-val ${wrCls}">${fmtPct(p.win_rate)}</span>
                <div class="mini-bar"><div class="mini-bar-fill" style="width:${Math.min(100, Math.round(p.win_rate || 0))}%; background:${wrBarColor}"></div></div>
              </div>
            </td>
            <td class="num">${titlesHtml}</td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-chip-leader]").forEach((chip) => {
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        openLeaderModal(chip.dataset.chipLeader);
      });
    });

    tbody.querySelectorAll("tr[data-player-name]").forEach((tr) => {
      tr.addEventListener("click", () => openPlayerModal(tr.dataset.playerName));
    });
  }

  function openPlayerModal(playerName) {
    const list = computePlayerBreakdown(getActiveEditions());
    const p =
      list.find((x) => x.name === playerName) ||
      computePlayerBreakdown(state.data.editions).find((x) => x.name === playerName);
    if (!p) return;

    const body = document.getElementById("leader-modal-body");

    const leadersSummaryHtml = p.leadersList
      .map(
        (l) => `
        <div class="modal-ed-item" style="cursor:pointer" data-modal-open-leader="${esc(l.code)}">
          <div class="leader-cell">
            ${leaderAvatarHtml(l.code, "ldr-avatar-sm")}
            <div>
              <strong>${esc(l.name)}</strong> <span class="code-pill">${esc(l.code)}</span>
              <div style="font-size:12px; color:var(--text-muted)">${colorDotsHtml(l.colors)} Placar: ${l.wins}V - ${l.losses}D${l.titles ? ` · 🏆 ${l.titles} ${l.titles === 1 ? "título" : "títulos"}` : ""}</div>
            </div>
          </div>
          <span class="count-pill">${l.count}× no Top</span>
        </div>`
      )
      .join("");

    const logsHtml = p.logs
      .map((log) => {
        const info = getLeaderInfo(log.leader);
        const badge = log.place === 1 ? "🏆 1º" : log.place === 2 ? "🥈 2º" : log.place === 3 ? "🥉 3º" : `${log.place}º`;
        return `
          <div class="modal-ed-item">
            <div>
              <strong>${esc(log.label)}</strong>
              <span style="color:var(--text-muted); font-size:12px"> · ${fmtDateBR(log.date)}</span>
              <div style="font-size:12.5px; margin-top:3px">
                <strong>${badge}</strong> · ${colorDotsHtml(info.colors)} ${esc(info.name)} <span class="code-pill">${esc(log.leader)}</span>
              </div>
            </div>
            <span class="record-pill"><span class="rec-w">${log.wins}V</span><span class="rec-sep">/</span><span class="rec-l">${log.losses}D</span></span>
          </div>`;
      })
      .join("");

    body.innerHTML = `
      <div class="modal-leader-hero">
        ${p.mainLeader ? leaderAvatarHtml(p.mainLeader.code, "ldr-avatar-lg") : ""}
        <div>
          <h2 id="leader-modal-title" style="margin:0 0 6px">👤 ${esc(p.name)}</h2>
          <p class="card-desc" style="margin:0">
            Líder principal: <strong>${esc(p.mainLeader?.name || "—")}</strong> (${p.mainLeader?.count || 0}×) · Usou <strong>${p.uniqueLeaders}</strong> ${p.uniqueLeaders === 1 ? "líder" : "líderes diferentes"} no recorte selecionado.
          </p>
        </div>
      </div>

      <div class="modal-kpi-strip">
        <div class="modal-kpi">
          <div class="modal-kpi-lbl">Vezes no Top</div>
          <div class="modal-kpi-val" style="color:#8fd0f5">${p.tops}</div>
        </div>
        <div class="modal-kpi">
          <div class="modal-kpi-lbl">Placar</div>
          <div class="modal-kpi-val">${p.wins}V-${p.losses}D</div>
        </div>
        <div class="modal-kpi">
          <div class="modal-kpi-lbl">Taxa de Vitória</div>
          <div class="modal-kpi-val" style="color:${p.win_rate >= 60 ? "#4ade80" : "var(--gold-bright)"}">${fmtPct(p.win_rate)}</div>
        </div>
        <div class="modal-kpi">
          <div class="modal-kpi-lbl">Títulos (1º)</div>
          <div class="modal-kpi-val">🏆 ${p.titles}</div>
        </div>
      </div>

      <h3 style="margin:0 0 8px; font-size:15px">Líderes mais jogados</h3>
      <div class="modal-ed-list" style="margin-bottom:16px">${leadersSummaryHtml}</div>

      <h3 style="margin:0 0 8px; font-size:15px">Histórico de Top Cuts</h3>
      <div class="modal-ed-list">${logsHtml}</div>
    `;

    body.querySelectorAll("[data-modal-open-leader]").forEach((el) => {
      el.addEventListener("click", () => openLeaderModal(el.dataset.modalOpenLeader));
    });

    document.getElementById("leader-modal").classList.remove("hidden");
  }

  function exportPlayersCsv() {
    const rows = getSortedFilteredPlayers(computePlayerBreakdown(getActiveEditions()));
    const header = ["Posicao", "Jogador", "Lider_Mais_Jogado", "Codigo_Principal", "Vezes_Principal", "Outros_Lideres", "Vezes_no_Top", "Vitorias", "Derrotas", "Taxa_Vitoria_%", "Titulos_1Lugar", "Podios_Top3"];
    const lines = [header.join(",")];
    rows.forEach((p, idx) => {
      const others = p.otherLeaders.map((l) => `${l.name} (${l.code}) ${l.count}x`).join(" | ");
      lines.push([
        idx + 1,
        `"${p.name.replace(/"/g, '""')}"`,
        `"${(p.mainLeader?.name || "").replace(/"/g, '""')}"`,
        p.mainLeader?.code || "",
        p.mainLeader?.count || 0,
        `"${others.replace(/"/g, '""')}"`,
        p.tops,
        p.wins,
        p.losses,
        p.win_rate !== null ? p.win_rate.toFixed(1) : "",
        p.titles,
        p.podiums,
      ].join(","));
    });
    downloadFile("macauba_lideres_por_jogador.csv", "\uFEFF" + lines.join("\n"), "text/csv;charset=utf-8");
    showToast("Planilha CSV de líderes por jogador baixada!");
  }

  // ========== RENDER: HISTÓRICO POR EDIÇÃO ==========
  function renderHistory() {
    const container = document.getElementById("history-list");
    let list = [...(state.data?.editions || [])];
    if (["regular", "simulador", "especial"].includes(state.historyFilter)) {
      list = list.filter((e) => e.type === state.historyFilter);
    }

    const cardsHtml = list.map((ed) => {
      const hasData = ed.has_leader_data !== false && ((ed.standings || []).length > 0 || Object.keys(ed.meta_breakdown || {}).length > 0);

      if (!hasData) {
        return `
          <article class="edition-card edition-card-pending">
            <div class="ed-card-head">
              <div>
                <div class="ed-title-row">
                  <span class="ed-badge pending">${esc(ed.label)}</span>
                  <h3 class="ed-card-title">${esc(ed.title)}</h3>
                </div>
                <div class="ed-meta-chips">
                  <span>📅 ${fmtDateBR(ed.date)}</span>
                  <span>👥 ${ed.players} jogadores</span>
                  <span>📸 Apenas fotos no post (sem tabela)</span>
                </div>
              </div>
              <div class="ed-links">
                ${ed.instagram_url ? `<a class="btn-ghost-sm" href="${esc(ed.instagram_url)}" target="_blank" rel="noopener">Instagram ↗</a>` : ""}
              </div>
            </div>
            <p class="card-desc" style="margin:0">${esc(ed.note || "Este post não contém tabela de líderes. Suba o print da tabela na aba Importar Reports.")}</p>
            <div class="ed-card-footer">
              <button type="button" class="btn-primary btn-xs" data-edit-edition="${esc(ed.id)}">
                📷 Adicionar tabela desta edição
              </button>
            </div>
          </article>
        `;
      }

      const standings = [...(ed.standings || [])].sort((a, b) => a.place - b.place);
      const topOnly = standings.filter((s) => s.is_top !== false);
      const is3v3 = ed.id === "3v3-01" || topOnly.filter((s) => s.place === 1).length > 1;
      const podium = topOnly.slice(0, 3);
      const restTop = topOnly.slice(3);

      const podiumHtml = podium
        .map((s) => {
          const info = getLeaderInfo(s.leader);
          const medal = is3v3
            ? "🏆 1º Time Campeão"
            : s.place === 1 ? "🏆 1º Campeão" : s.place === 2 ? "🥈 2º Lugar" : "🥉 3º Lugar";
          return `
            <div class="podium-slot place-${is3v3 ? 1 : s.place}" data-open-leader="${esc(s.leader)}">
              <span class="podium-medal">${medal}</span>
              ${leaderAvatarHtml(s.leader, "ldr-avatar-md")}
              <div class="podium-player">${esc(s.player)}</div>
              <div class="podium-leader">${colorDotsHtml(info.colors)} ${esc(info.name)}</div>
              <span class="podium-rec">${s.wins}-${s.losses}${s.ties ? `-${s.ties}` : ""}</span>
            </div>
          `;
        })
        .join("");

      const restHtml = restTop.length
        ? `<div class="top-rest-list">
            ${restTop
              .map((s) => {
                const info = getLeaderInfo(s.leader);
                return `
                  <div class="top-rest-item" data-open-leader="${esc(s.leader)}">
                    <div class="top-rest-left">
                      <span class="top-rest-place">${s.place}º</span>
                      ${leaderAvatarHtml(s.leader, "ldr-avatar-sm")}
                      <div class="top-rest-info">
                        <div class="top-rest-player">${esc(s.player)}</div>
                        <div class="top-rest-leader">${colorDotsHtml(info.colors)} ${esc(info.name)} (${esc(s.leader)})</div>
                      </div>
                    </div>
                    <span class="top-rest-rec">${s.wins}-${s.losses}</span>
                  </div>
                `;
              })
              .join("")}
          </div>`
        : "";

      const metaEntries = Object.entries(ed.meta_breakdown || {}).sort((a, b) => b[1] - a[1]);
      const maxCount = metaEntries[0]?.[1] || 1;
      const metaBarsHtml = metaEntries.length
        ? `<details class="meta-details">
             <summary>📊 Ver Meta Breakdown completo (${metaEntries.length} líderes · ${ed.players} inscritos)</summary>
             <div class="meta-bars">
               ${metaEntries
                 .map(([code, qty]) => {
                   const info = getLeaderInfo(code);
                   const pct = Math.max(8, Math.round((qty / maxCount) * 100));
                   return `
                     <div class="meta-bar-row">
                       <div class="meta-bar-label" title="${esc(info.name)} (${esc(code)})">
                         ${colorDotsHtml(info.colors)}
                         <span>${esc(info.name)} <small style="color:var(--text-muted)">(${esc(info.set || code)})</small></span>
                       </div>
                       <div class="meta-bar-track">
                         <div class="meta-bar-fill" style="width:${pct}%; background:${colorGradientCss(info.colors)}"></div>
                       </div>
                       <div class="meta-bar-count">${qty}</div>
                     </div>
                   `;
                 })
                 .join("")}
             </div>
           </details>`
        : "";

      return `
        <article class="edition-card">
          <div class="ed-card-head">
            <div>
              <div class="ed-title-row">
                <span class="ed-badge ${ed.type === "simulador" ? "simulador" : ed.type === "especial" ? "especial" : ""}">${esc(ed.label)}</span>
                <h3 class="ed-card-title">${esc(ed.title)}</h3>
              </div>
              <div class="ed-meta-chips">
                <span>📅 ${fmtDateBR(ed.date)}</span>
                <span>🃏 ${esc(ed.format || "Suíço")}</span>
                <span>👥 ${ed.players} jogadores</span>
                ${ed.rounds ? `<span>⚔️ ${ed.rounds} rodadas</span>` : ""}
              </div>
            </div>
            <div class="ed-links">
              ${ed.instagram_url ? `<a class="btn-ghost-sm" href="${esc(ed.instagram_url)}" target="_blank" rel="noopener">Instagram ↗</a>` : ""}
            </div>
          </div>

          <div class="podium-grid">${podiumHtml}</div>
          ${restHtml}
          ${ed.note ? `<p class="card-desc" style="margin:0">ℹ️ ${esc(ed.note)}</p>` : ""}
          ${metaBarsHtml}

          <div class="ed-card-footer">
            <button type="button" class="btn-secondary btn-xs" data-filter-edition="${esc(ed.id)}">
              🔎 Ver só esta edição no Ranking
            </button>
            <button type="button" class="btn-ghost-sm btn-xs" data-edit-edition="${esc(ed.id)}">
              ✏️ Editar dados
            </button>
          </div>
        </article>
      `;
    });

    container.innerHTML = cardsHtml.length
      ? cardsHtml.join("")
      : `<div class="card" style="grid-column:1/-1; text-align:center; color:var(--text-muted)">Nenhuma edição nesta visualização.</div>`;

    container.querySelectorAll("[data-open-leader]").forEach((el) => {
      el.addEventListener("click", () => openLeaderModal(el.dataset.openLeader));
    });
    container.querySelectorAll("[data-filter-edition]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setScope(btn.dataset.filterEdition);
        switchTab("ranking");
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });
    container.querySelectorAll("[data-edit-edition]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ed = (state.data.editions || []).find((e) => e.id === btn.dataset.editEdition);
        if (ed) {
          fillEditorFromEdition(ed);
          switchTab("importer");
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    });
  }

  // ========== LEADER DETAIL MODAL ==========
  function openLeaderModal(code) {
    const summary = computeBreakdown(getActiveEditions());
    const row =
      summary.rows.find((r) => r.code === code) ||
      computeBreakdown(state.data.editions).rows.find((r) => r.code === code);
    if (!row) return;
    const info = getLeaderInfo(code);

    const body = document.getElementById("leader-modal-body");
    const colorLabels = (info.colors || []).map((c) => OP_COLOR_PT[c] || c).join(" / ") || "—";

    const edLogsHtml = row.editionLogs
      .map((log) => {
        const topSummary = log.standings.length
          ? `<span style="color:var(--text-muted)">Top Cut:</span> ` +
            log.standings
              .map((s) => {
                const badge = s.place === 1 ? "🏆 1º" : s.place === 2 ? "🥈 2º" : s.place === 3 ? "🥉 3º" : `${s.place}º`;
                const ptsTag = s.points > 0 ? ` <span style="color:var(--gold-bright)">+${s.points} pts</span>` : "";
                return `<strong>${badge}</strong> ${esc(s.player)} (${s.wins}-${s.losses})${ptsTag}`;
              })
              .join(" · ")
          : `<span style="color:var(--text-muted)">Não chegou ao Top Cut nesta edição</span>`;

        return `
          <div class="modal-ed-item">
            <div>
              <strong>${esc(log.label)}</strong>
              <span style="color:var(--text-muted); font-size:12px"> · ${fmtDateBR(log.date)} · ${esc(log.format || "")}</span>
              <div style="font-size:12.5px; margin-top:4px">${topSummary}</div>
            </div>
            <span class="count-pill" title="Quantos jogadores usaram este líder nesta edição">Usado por ${log.playersQty} ${log.playersQty === 1 ? "jogador" : "jogadores"}</span>
          </div>
        `;
      })
      .join("");

    body.innerHTML = `
      <div class="modal-leader-hero">
        ${leaderAvatarHtml(row.code, "ldr-avatar-lg")}
        <div>
          <h2 id="leader-modal-title" style="margin:0 0 6px">${esc(row.name)}</h2>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px">
            ${colorDotsHtml(row.colors)}
            <span style="color:var(--text-soft); font-weight:600">${esc(colorLabels)}</span>
            <span class="code-pill">${esc(row.code)}</span>
          </div>
          <p class="card-desc" style="margin:0">
            Apareceu em <strong>${row.editionsCount}</strong> ${row.editionsCount === 1 ? "edição" : "edições"} no recorte selecionado.
          </p>
        </div>
      </div>

      <div class="modal-kpi-strip">
        <div class="modal-kpi">
          <div class="modal-kpi-lbl">Pontos (J/T)</div>
          <div class="modal-kpi-val">${row.points} pts</div>
        </div>
        <div class="modal-kpi">
          <div class="modal-kpi-lbl">Presenças</div>
          <div class="modal-kpi-val">${row.appearances}</div>
        </div>
        <div class="modal-kpi">
          <div class="modal-kpi-lbl">Taxa de Vitória</div>
          <div class="modal-kpi-val" style="color:${row.win_rate !== null && row.win_rate >= 60 ? "#4ade80" : "var(--gold-bright)"}">${fmtPct(row.win_rate)}</div>
        </div>
        <div class="modal-kpi">
          <div class="modal-kpi-lbl">Tops / Títulos</div>
          <div class="modal-kpi-val" style="color:#8fd0f5">${row.tops} · 🏆 ${row.titles}</div>
        </div>
      </div>

      <h3 style="margin:0 0 10px; font-size:15px">Desempenho por Edição</h3>
      <div class="modal-ed-list">${edLogsHtml}</div>
    `;

    document.getElementById("leader-modal").classList.remove("hidden");
  }

  // ========== IMPORTER: INCOMPLETE CHIPS & VISUAL EDITOR ==========
  function renderPendingQuickChips() {
    const box = document.getElementById("pending-quick-chips");
    const incomplete = (state.data?.editions || []).filter((e) => e.has_leader_data === false);
    if (!incomplete.length) {
      box.innerHTML = `<span class="card-desc">Todas as 22 edições oficiais estão com tabela completa!</span>`;
      return;
    }
    box.innerHTML = incomplete
      .map(
        (ed) =>
          `<button type="button" class="pending-chip" data-pend-id="${esc(ed.id)}" title="${esc(ed.title)} (${fmtDateBR(ed.date)}, ${ed.players} jogadores)">${esc(ed.label)} (${ed.players} jog.)</button>`
      )
      .join("");

    box.querySelectorAll("[data-pend-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ed = (state.data.editions || []).find((x) => x.id === btn.dataset.pendId);
        if (ed) fillEditorFromEdition(ed);
      });
    });
  }

  function addStandingRow(data = {}) {
    const container = document.getElementById("standing-rows");
    const nextPlace = data.place || container.children.length + 1;
    const row = document.createElement("div");
    row.className = "standing-row";
    row.innerHTML = `
      <input type="number" class="input st-place" min="1" value="${esc(nextPlace)}" title="Colocação" placeholder="Pos" />
      <input type="text" class="input st-player" value="${esc(data.player || "")}" placeholder="Nome do jogador" />
      <input type="text" class="input st-leader" list="leader-catalog-datalist" value="${esc(data.leader || "")}" placeholder="Código/Líder (ex: OP09-042)" />
      <input type="number" class="input st-wins" min="0" value="${esc(data.wins ?? 0)}" title="Vitórias" placeholder="V" />
      <input type="number" class="input st-losses" min="0" value="${esc(data.losses ?? 0)}" title="Derrotas" placeholder="D" />
      <label class="top-check" title="Chegou no Top Cut?">
        <input type="checkbox" class="st-top" ${data.is_top !== false ? "checked" : ""} /> Top
      </label>
      <button type="button" class="row-del-btn" title="Remover linha">✕</button>
    `;
    row.querySelector(".row-del-btn").addEventListener("click", () => row.remove());
    container.appendChild(row);
  }

  function addMetaRow(code = "", qty = 1) {
    const container = document.getElementById("meta-rows");
    const row = document.createElement("div");
    row.className = "meta-row";
    row.innerHTML = `
      <input type="text" class="input mb-leader" list="leader-catalog-datalist" value="${esc(code)}" placeholder="Código ou nome do líder (ex: OP17-039)" />
      <input type="number" class="input mb-qty" min="1" value="${esc(qty)}" placeholder="Players" />
      <button type="button" class="row-del-btn" title="Remover linha">✕</button>
    `;
    row.querySelector(".row-del-btn").addEventListener("click", () => row.remove());
    container.appendChild(row);
  }

  function resetEditor() {
    document.getElementById("edition-editor-form").reset();
    document.getElementById("edition-editor-form").dataset.editingId = "";
    document.getElementById("standing-rows").innerHTML = "";
    document.getElementById("meta-rows").innerHTML = "";
    for (let i = 1; i <= 4; i++) addStandingRow({ place: i, wins: 0, losses: 0, is_top: true });
    addMetaRow("", 1);
  }

  function fillEditorFromEdition(ed) {
    document.getElementById("edition-editor-form").dataset.editingId = ed.id || "";
    document.getElementById("ed-label").value = ed.label || "";
    document.getElementById("ed-date").value = ed.date || "";
    document.getElementById("ed-format").value = ed.has_leader_data === false ? "" : (ed.format || "");
    document.getElementById("ed-players").value = ed.players || "";
    document.getElementById("ed-type").value = ["regular", "simulador", "especial"].includes(ed.type) ? ed.type : "regular";
    document.getElementById("ed-ig-url").value = ed.instagram_url || "";

    document.getElementById("standing-rows").innerHTML = "";
    if ((ed.standings || []).length) {
      ed.standings.forEach((s) => addStandingRow(s));
    } else {
      for (let i = 1; i <= 4; i++) addStandingRow({ place: i, wins: 0, losses: 0, is_top: true });
    }

    document.getElementById("meta-rows").innerHTML = "";
    if (Object.keys(ed.meta_breakdown || {}).length) {
      Object.entries(ed.meta_breakdown).forEach(([code, qty]) => addMetaRow(code, qty));
    } else {
      addMetaRow("", 1);
    }
    showToast(`Carregada ${ed.label} no editor.`);
  }

  // ========== IMPORTER: UPLOAD + GEMINI VISION + TESSERACT OCR ==========
  function addUploadedFiles(fileList) {
    const images = Array.from(fileList || []).filter((f) => f.type.startsWith("image/"));
    if (!images.length) {
      showToast("Nenhuma imagem (PNG/JPG/WEBP) encontrada na seleção.");
      return;
    }
    images.forEach((file) => {
      state.uploadedFiles.push({
        file,
        name: file.webkitRelativePath || file.name,
        url: URL.createObjectURL(file),
      });
    });
    renderUploadPreviews();
  }

  function renderUploadPreviews() {
    const strip = document.getElementById("upload-preview-list");
    const runBtn = document.getElementById("run-extract-btn");
    runBtn.disabled = state.uploadedFiles.length === 0;

    if (!state.uploadedFiles.length) {
      strip.classList.add("hidden");
      strip.innerHTML = "";
      return;
    }
    strip.classList.remove("hidden");
    strip.innerHTML = state.uploadedFiles
      .map(
        (item, idx) => `
        <div class="preview-thumb">
          <img src="${item.url}" alt="${esc(item.name)}" />
          <div class="preview-thumb-name" title="${esc(item.name)}">${esc(item.name)}</div>
          <button type="button" class="preview-remove" data-rm-img="${idx}" aria-label="Remover imagem">✕</button>
        </div>`
      )
      .join("");

    strip.querySelectorAll("[data-rm-img]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.rmImg);
        URL.revokeObjectURL(state.uploadedFiles[i].url);
        state.uploadedFiles.splice(i, 1);
        renderUploadPreviews();
      });
    });
  }

  function setExtractStatus(msg, type = "info") {
    const el = document.getElementById("extract-status");
    el.classList.remove("hidden", "error", "success");
    if (type === "error") el.classList.add("error");
    if (type === "success") el.classList.add("success");
    el.textContent = msg;
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function extractWithGemini(apiKey) {
    setExtractStatus("Enviando prints para leitura com Gemini Vision…");
    const parts = [];

    const catalogList = Object.entries(state.leaders)
      .map(([c, info]) => `${c}: ${info.name} (${(info.colors || []).join("/")})`)
      .join("\n");

    parts.push({
      text: `Você é um extrator especialista em Tournament Reports do Macaúba TCG (One Piece Card Game).
Analise todas as imagens enviadas (podem incluir Slide 1 de Top Cut / Pódio e Slide 2 de Meta Breakdown).
Retorne APENAS um JSON válido (sem markdown) no formato:
{
  "label": "40ª edição",
  "date": "YYYY-MM-DD",
  "format": "OP18",
  "players": 18,
  "standings": [
    { "place": 1, "player": "Nome", "leader": "OP09-042", "wins": 5, "losses": 0, "is_top": true }
  ],
  "meta_breakdown": {
    "OP09-042": 3
  }
}
Mapeie cada líder para o código oficial usando este catálogo quando possível:
${catalogList}`,
    });

    for (const item of state.uploadedFiles) {
      const b64 = await fileToBase64(item.file);
      parts.push({
        inlineData: {
          mimeType: item.file.type || "image/png",
          data: b64,
        },
      });
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
      }),
    });

    if (!res.ok) {
      const errTxt = await res.text();
      throw new Error(`Erro Gemini API (${res.status}): ${errTxt.slice(0, 180)}`);
    }

    const json = await res.json();
    const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return JSON.parse(rawText.replace(/^```json\s*|\s*```$/g, "").trim());
  }

  async function ensureTesseractLoaded() {
    if (window.Tesseract) return window.Tesseract;
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
      s.onload = () => resolve(window.Tesseract);
      s.onerror = () => reject(new Error("Não foi possível carregar o motor OCR local."));
      document.head.appendChild(s);
    });
  }

  function parseOcrTextToEdition(fullText) {
    const out = {
      label: "",
      date: "",
      format: "",
      players: null,
      standings: [],
      meta_breakdown: {},
    };

    const edMatch = fullText.match(/(?:#|edi[cç][aã]o\s*#?|semanal\s*)(\d{2})|(\d{2})\s*[#ªº°]/i);
    if (edMatch) out.label = `${Number(edMatch[1] || edMatch[2])}ª edição`;

    const dateMatch = fullText.match(/\b(\d{2})[\/.-](\d{2})[\/.-](20\d{2})\b/);
    if (dateMatch) out.date = `${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`;

    const fmtMatch = fullText.match(/\b(OP[- ]?\d{2}(?:\.\d)?(?:\+EB\d{2})?)\b/i);
    if (fmtMatch) out.format = fmtMatch[1].toUpperCase().replace(/\s+/g, "");

    const playersMatch = fullText.match(/(?:inscritos|jogadores|players)\D{0,10}(\d{1,3})/i);
    if (playersMatch) out.players = Number(playersMatch[1]);

    const lines = fullText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let placeCounter = 1;

    for (const line of lines) {
      const recMatch = line.match(/\b([0-9])\s*[-–]\s*([0-9])\b/);
      if (recMatch && Number(recMatch[1]) + Number(recMatch[2]) >= 2 && Number(recMatch[1]) + Number(recMatch[2]) <= 8) {
        const leaderCode = resolveLeaderCode(line);
        const cleanPlayer = line
          .replace(recMatch[0], "")
          .replace(/\b\d{1,3}%\b/g, "")
          .replace(/\b\d[º°]\s*(?:lugar)?/gi, "")
          .replace(/\((?:OP|EB|ST|S)[- ]?\d{2}\)/gi, "")
          .trim()
          .slice(0, 32);
        out.standings.push({
          place: placeCounter++,
          player: cleanPlayer || `Jogador ${placeCounter - 1}`,
          leader: state.leaders[leaderCode] ? leaderCode : "",
          wins: Number(recMatch[1]),
          losses: Number(recMatch[2]),
          is_top: true,
        });
        continue;
      }

      const metaMatch = line.match(/^(.+?\((?:OP|EB|ST|S)[- ]?\d{2}\)?).*?(\d{1,2})\s*$/i);
      if (metaMatch) {
        const code = resolveLeaderCode(metaMatch[1]);
        const qty = Number(metaMatch[2]);
        if (code && qty > 0 && qty <= 30) {
          out.meta_breakdown[code] = (out.meta_breakdown[code] || 0) + qty;
        }
      }
    }

    return out;
  }

  async function extractWithLocalOcr() {
    setExtractStatus("Carregando motor OCR local (Tesseract.js)…");
    const Tesseract = await ensureTesseractLoaded();
    let combinedText = "";

    for (let i = 0; i < state.uploadedFiles.length; i++) {
      const item = state.uploadedFiles[i];
      setExtractStatus(`Lendo imagem ${i + 1} de ${state.uploadedFiles.length} (${item.name})…`);
      const res = await Tesseract.recognize(item.file, "por+eng");
      combinedText += `\n${res.data.text || ""}\n`;
    }

    return parseOcrTextToEdition(combinedText);
  }

  async function handleRunExtraction() {
    const mode = document.querySelector('input[name="reader-mode"]:checked')?.value || "ocr";
    const apiKey = document.getElementById("gemini-api-key").value.trim();

    try {
      let extracted;
      if (mode === "gemini") {
        if (!apiKey) {
          setExtractStatus("Informe sua chave Gemini API acima ou troque para o modo OCR Local (gratuito).", "error");
          return;
        }
        extracted = await extractWithGemini(apiKey);
      } else {
        extracted = await extractWithLocalOcr();
      }

      if (extracted.label && !document.getElementById("ed-label").value) {
        document.getElementById("ed-label").value = extracted.label;
      }
      if (extracted.date) document.getElementById("ed-date").value = extracted.date;
      if (extracted.format) document.getElementById("ed-format").value = extracted.format;
      if (extracted.players) document.getElementById("ed-players").value = extracted.players;

      if (Array.isArray(extracted.standings) && extracted.standings.length) {
        document.getElementById("standing-rows").innerHTML = "";
        extracted.standings.forEach((s) =>
          addStandingRow({
            ...s,
            leader: resolveLeaderCode(s.leader),
          })
        );
      }
      if (extracted.meta_breakdown && Object.keys(extracted.meta_breakdown).length) {
        document.getElementById("meta-rows").innerHTML = "";
        Object.entries(extracted.meta_breakdown).forEach(([k, qty]) => {
          addMetaRow(resolveLeaderCode(k), qty);
        });
      }

      setExtractStatus("Leitura concluída! Confira os campos à direita e clique em Salvar Edição.", "success");
      showToast("Dados extraídos para o editor!");
    } catch (err) {
      setExtractStatus(`Falha na leitura: ${err.message}`, "error");
    }
  }

  // ========== SAVE EDITION & EXPORT JSON / CSV ==========
  function persistCustomData() {
    localStorage.setItem(STORAGE_KEY_DATA, JSON.stringify(state.data));
    state.hasLocalChanges = true;
    renderAll();
  }

  function handleSaveEdition(evt) {
    evt.preventDefault();
    const label = document.getElementById("ed-label").value.trim();
    if (!label) {
      showToast("Informe o nome da edição (ex: 40ª edição).");
      return;
    }

    const editingId = document.getElementById("edition-editor-form").dataset.editingId || "";
    const type = document.getElementById("ed-type").value;
    const date = document.getElementById("ed-date").value || new Date().toISOString().slice(0, 10);
    const format = document.getElementById("ed-format").value.trim() || "Suíço";
    const igUrl = document.getElementById("ed-ig-url").value.trim() || null;

    const standings = [];
    document.querySelectorAll("#standing-rows .standing-row").forEach((row) => {
      const player = row.querySelector(".st-player").value.trim();
      const leaderRaw = row.querySelector(".st-leader").value.trim();
      if (!player && !leaderRaw) return;
      standings.push({
        place: Number(row.querySelector(".st-place").value) || standings.length + 1,
        player: player || "Jogador",
        leader: resolveLeaderCode(leaderRaw),
        wins: Number(row.querySelector(".st-wins").value) || 0,
        losses: Number(row.querySelector(".st-losses").value) || 0,
        ties: 0,
        is_top: row.querySelector(".st-top").checked,
      });
    });

    const meta_breakdown = {};
    document.querySelectorAll("#meta-rows .meta-row").forEach((row) => {
      const leaderRaw = row.querySelector(".mb-leader").value.trim();
      const qty = Number(row.querySelector(".mb-qty").value) || 0;
      if (!leaderRaw || qty <= 0) return;
      const code = resolveLeaderCode(leaderRaw);
      meta_breakdown[code] = (meta_breakdown[code] || 0) + qty;
    });

    if (!Object.keys(meta_breakdown).length) {
      standings.forEach((s) => {
        if (s.leader) meta_breakdown[s.leader] = (meta_breakdown[s.leader] || 0) + 1;
      });
    }

    const metaSum = Object.values(meta_breakdown).reduce((a, b) => a + b, 0);
    const players = Number(document.getElementById("ed-players").value) || Math.max(metaSum, standings.length);
    const edNumMatch = label.match(/(\d+)/);
    const edNum = type === "regular" && edNumMatch ? Number(edNumMatch[1]) : null;
    const id = editingId || `custom-${norm(label).replace(/\s+/g, "-")}`;

    const newEd = {
      id,
      edition_number: edNum,
      label,
      title: `${label} — Macaúba TCG`,
      type,
      date,
      format,
      players,
      rounds: standings[0] ? standings[0].wins + standings[0].losses : 5,
      top_cut_size: standings.filter((s) => s.is_top).length || 8,
      has_leader_data: standings.length > 0 || Object.keys(meta_breakdown).length > 0,
      instagram_url: igUrl,
      standings: standings.sort((a, b) => a.place - b.place),
      meta_breakdown,
    };

    const existingIdx = state.data.editions.findIndex((e) => e.id === id);
    if (existingIdx >= 0) {
      state.data.editions[existingIdx] = newEd;
    } else {
      state.data.editions.unshift(newEd);
    }

    state.data.meta.last_updated = new Date().toISOString().slice(0, 10);
    persistCustomData();
    showToast(`Edição "${label}" salva no Leader Breakdown!`);
    switchTab("ranking");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function exportTournamentsJson() {
    downloadFile("tournaments.json", JSON.stringify(state.data, null, 2), "application/json;charset=utf-8");
    showToast("Arquivo tournaments.json baixado! Substitua em data/tournaments.json.");
  }

  function exportRankingCsv() {
    const summary = computeBreakdown(getActiveEditions());
    const rows = getSortedFilteredRows(summary.rows);
    const header = ["Posicao", "Codigo", "Lider", "Cores", "Presencas", "Participacao_%", "Vitorias", "Derrotas", "Taxa_Vitoria_%", "Vezes_no_Top", "Conversao_Top_%", "Titulos_1Lugar", "Podios_Top3", "Pontos"];
    const lines = [header.join(",")];
    rows.forEach((r, idx) => {
      const cols = (r.colors || []).map((c) => OP_COLOR_PT[c] || c).join("/");
      lines.push([
        idx + 1,
        r.code,
        `"${r.name.replace(/"/g, '""')}"`,
        `"${cols}"`,
        r.appearances,
        r.meta_share.toFixed(1),
        r.wins,
        r.losses,
        r.win_rate !== null ? r.win_rate.toFixed(1) : "",
        r.tops,
        r.top_conversion.toFixed(1),
        r.titles,
        r.podiums,
        r.points,
      ].join(","));
    });
    downloadFile("macauba_leader_ranking.csv", "\uFEFF" + lines.join("\n"), "text/csv;charset=utf-8");
    showToast("Planilha CSV do ranking baixada!");
  }

  function exportFullDatabaseCsv() {
    const header = ["edicao", "data", "formato", "tipo", "inscritos_edicao", "instagram_url", "codigo_lider", "nome_lider", "cor", "players_lider", "vitorias", "derrotas", "vezes_no_top", "podios_top3", "titulos_1lugar"];
    const lines = [header.join(",")];
    (state.data.editions || []).forEach((ed) => {
      const stByCode = new Map();
      (ed.standings || []).forEach((s) => {
        if (!stByCode.has(s.leader)) stByCode.set(s.leader, []);
        stByCode.get(s.leader).push(s);
      });
      const codes = new Set([...Object.keys(ed.meta_breakdown || {}), ...stByCode.keys()]);
      [...codes].sort().forEach((code) => {
        const info = getLeaderInfo(code);
        const list = stByCode.get(code) || [];
        const qty = ed.meta_breakdown?.[code] ?? list.length;
        const w = list.reduce((a, x) => a + (x.wins || 0), 0);
        const l = list.reduce((a, x) => a + (x.losses || 0), 0);
        const tops = list.filter((x) => x.is_top !== false).length;
        const pod = list.filter((x) => x.place <= 3).length;
        const tit = list.filter((x) => x.place === 1).length;
        lines.push([
          `"${ed.label}"`,
          ed.date || "",
          `"${ed.format || ""}"`,
          ed.type || "regular",
          ed.players || "",
          `"${ed.instagram_url || ""}"`,
          code,
          `"${info.name.replace(/"/g, '""')}"`,
          `"${(info.colors || []).join("/")}"`,
          qty,
          w,
          l,
          tops,
          pod,
          tit,
        ].join(","));
      });
    });
    downloadFile("macauba_breakdown.csv", "\uFEFF" + lines.join("\n"), "text/csv;charset=utf-8");
    showToast("Planilha completa macauba_breakdown.csv baixada!");
  }

  async function handleImportDataFile(file) {
    if (!file) return;
    const text = await file.text();
    try {
      if (file.name.toLowerCase().endsWith(".json")) {
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed.editions)) throw new Error("JSON sem campo 'editions'.");
        state.data = parsed;
        persistCustomData();
        showToast(`Base JSON importada com ${parsed.editions.length} edições!`);
      } else {
        const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
        const headers = lines[0].split(",").map((h) => h.replace(/^"|"$/g, "").trim());
        const edMap = new Map();
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].match(/(".*?"|[^,]+|(?<=,)(?=,)|(?<=,)$|^(?=,))/g) || [];
          const obj = {};
          headers.forEach((h, idx) => {
            obj[h] = (cols[idx] || "").replace(/^"|"$/g, "").trim();
          });
          const key = obj.edicao || "Edição importada";
          if (!edMap.has(key)) {
            edMap.set(key, {
              id: `csv-${norm(key).replace(/\s+/g, "-")}`,
              label: key,
              title: `${key} — Macaúba TCG`,
              type: obj.tipo || "regular",
              date: obj.data || "",
              format: obj.formato || "Suíço",
              players: Number(obj.inscritos_edicao) || 0,
              has_leader_data: true,
              instagram_url: obj.instagram_url || null,
              standings: [],
              meta_breakdown: {},
            });
          }
          const ed = edMap.get(key);
          const code = resolveLeaderCode(obj.codigo_lider || obj.nome_lider);
          const qty = Number(obj.players_lider) || 1;
          ed.meta_breakdown[code] = qty;
          const tops = Number(obj.vezes_no_top) || 0;
          const wins = Number(obj.vitorias) || 0;
          const losses = Number(obj.derrotas) || 0;
          const titles = Number(obj.titulos_1lugar) || 0;
          if (tops > 0 || wins > 0 || losses > 0) {
            ed.standings.push({
              place: titles > 0 ? 1 : ed.standings.length + 2,
              player: obj.nome_lider || code,
              leader: code,
              wins,
              losses,
              ties: 0,
              is_top: tops > 0,
            });
          }
        }
        state.data.editions = Array.from(edMap.values());
        persistCustomData();
        showToast(`Planilha CSV importada (${state.data.editions.length} edições)!`);
      }
    } catch (err) {
      showToast(`Erro ao importar arquivo: ${err.message}`);
    }
  }

  // ========== NAVIGATION & EVENTS ==========
  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const a = b.dataset.tab === tabId;
      b.classList.toggle("active", a);
      b.setAttribute("aria-selected", String(a));
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tabId}`);
    });
  }

  function setScope(newScope) {
    state.scope = newScope;
    document.querySelectorAll(".scope-pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.scope === newScope);
    });
    renderRankingView();
    renderPlayersView();
  }

  function renderRankingView() {
    const summary = computeBreakdown(getActiveEditions());
    renderKPIs(summary);
    renderSingleEditionStrip(summary);
    renderLeaderTable(summary);
  }

  function renderAll() {
    populateEditionSelect();
    renderRankingView();
    renderPlayersView();
    renderHistory();
    renderPendingQuickChips();
  }

  function bindEvents() {
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll(".scope-pill").forEach((pill) => {
      pill.addEventListener("click", () => setScope(pill.dataset.scope));
    });

    document.getElementById("leader-search")?.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderRankingView();
    });

    document.getElementById("player-search")?.addEventListener("input", (e) => {
      state.playerSearch = e.target.value;
      renderPlayersView();
    });

    document.querySelectorAll("#player-table thead th[data-psort]").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.psort;
        if (state.playerSortKey === key) {
          state.playerSortDir = state.playerSortDir === "desc" ? "asc" : "desc";
        } else {
          state.playerSortKey = key;
          state.playerSortDir = key === "name" ? "asc" : "desc";
        }
        renderPlayersView();
      });
    });

    document.getElementById("export-players-csv-btn")?.addEventListener("click", exportPlayersCsv);

    document.querySelectorAll(".color-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        state.colorFilter = chip.dataset.color;
        document.querySelectorAll(".color-chip").forEach((c) => c.classList.toggle("active", c === chip));
        renderRankingView();
      });
    });

    document.getElementById("only-top-toggle").addEventListener("change", (e) => {
      state.onlyTop = e.target.checked;
      renderRankingView();
    });

    document.querySelectorAll("#leader-table thead th[data-sort]").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        } else {
          state.sortKey = key;
          state.sortDir = key === "name" ? "asc" : "desc";
        }
        renderRankingView();
      });
    });

    document.querySelectorAll(".hist-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.historyFilter = pill.dataset.hfilter;
        document.querySelectorAll(".hist-pill").forEach((p) => p.classList.toggle("active", p === pill));
        renderHistory();
      });
    });

    document.getElementById("help-btn").addEventListener("click", () => {
      document.getElementById("help-modal").classList.remove("hidden");
    });
    document.querySelectorAll("[data-close-modal]").forEach((el) => {
      el.addEventListener("click", () => {
        document.getElementById(el.dataset.closeModal).classList.add("hidden");
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal").forEach((m) => m.classList.add("hidden"));
      }
    });

    document.querySelectorAll('input[name="reader-mode"]').forEach((r) => {
      r.addEventListener("change", () => {
        const isGemini = document.querySelector('input[name="reader-mode"]:checked')?.value === "gemini";
        document.getElementById("gemini-key-box").classList.toggle("hidden", !isGemini);
      });
    });

    const savedKey = localStorage.getItem(STORAGE_KEY_GEMINI) || "";
    document.getElementById("gemini-api-key").value = savedKey;
    document.getElementById("save-api-key-btn").addEventListener("click", () => {
      localStorage.setItem(STORAGE_KEY_GEMINI, document.getElementById("gemini-api-key").value.trim());
      showToast("Chave Gemini salva localmente neste navegador.");
    });

    const dz = document.getElementById("dropzone");
    ["dragenter", "dragover"].forEach((ev) =>
      dz.addEventListener(ev, (e) => {
        e.preventDefault();
        dz.classList.add("drag-over");
      })
    );
    ["dragleave", "drop"].forEach((ev) =>
      dz.addEventListener(ev, (e) => {
        e.preventDefault();
        dz.classList.remove("drag-over");
      })
    );
    dz.addEventListener("drop", (e) => addUploadedFiles(e.dataTransfer.files));

    document.getElementById("image-file-input").addEventListener("change", (e) => {
      addUploadedFiles(e.target.files);
      e.target.value = "";
    });
    document.getElementById("folder-file-input").addEventListener("change", (e) => {
      addUploadedFiles(e.target.files);
      e.target.value = "";
    });

    document.getElementById("run-extract-btn").addEventListener("click", handleRunExtraction);

    document.getElementById("add-standing-row-btn").addEventListener("click", () => addStandingRow());
    document.getElementById("add-meta-row-btn").addEventListener("click", () => addMetaRow());
    document.getElementById("clear-editor-btn").addEventListener("click", resetEditor);
    document.getElementById("sync-meta-from-top-btn").addEventListener("click", () => {
      const counts = new Map();
      document.querySelectorAll("#standing-rows .standing-row").forEach((row) => {
        const code = resolveLeaderCode(row.querySelector(".st-leader").value);
        if (code) counts.set(code, (counts.get(code) || 0) + 1);
      });
      if (!counts.size) return;
      document.getElementById("meta-rows").innerHTML = "";
      counts.forEach((qty, code) => addMetaRow(code, qty));
      showToast("Meta Breakdown preenchido a partir do Top Cut.");
    });
    document.getElementById("edition-editor-form").addEventListener("submit", handleSaveEdition);

    document.getElementById("export-ranking-csv-btn").addEventListener("click", exportRankingCsv);
    document.getElementById("download-json-btn").addEventListener("click", exportTournamentsJson);
    document.getElementById("banner-export-btn").addEventListener("click", exportTournamentsJson);
    document.getElementById("download-csv-btn").addEventListener("click", exportFullDatabaseCsv);
    document.getElementById("import-data-file").addEventListener("change", (e) => {
      handleImportDataFile(e.target.files?.[0]);
      e.target.value = "";
    });
    document.getElementById("reset-local-btn").addEventListener("click", () => {
      localStorage.removeItem(STORAGE_KEY_DATA);
      state.data = structuredClone(state.baseData);
      state.hasLocalChanges = false;
      renderAll();
      showToast("Base oficial restaurada!");
    });
  }

  // ========== INIT ==========
  async function init() {
    try {
      const [leadersRes, dataRes] = await Promise.all([
        fetch("data/leaders.json?v=20261220-4", { cache: "no-cache" }),
        fetch("data/tournaments.json?v=20261220-4", { cache: "no-cache" }),
      ]);
      const leadersJson = await leadersRes.json();
      const dataJson = await dataRes.json();

      state.leaders = leadersJson.leaders || {};
      state.imageBase = leadersJson.image_base || state.imageBase;
      state.fallbackBase = leadersJson.fallback_base || state.fallbackBase;
      state.baseData = dataJson;

      const savedRaw = localStorage.getItem(STORAGE_KEY_DATA);
      if (savedRaw) {
        try {
          const parsed = JSON.parse(savedRaw);
          if (Array.isArray(parsed.editions)) {
            state.data = parsed;
            state.hasLocalChanges = true;
          }
        } catch (_) {}
      }
      if (!state.data) {
        state.data = structuredClone(dataJson);
      }

      populateLeaderDatalist();
      bindEvents();
      resetEditor();
      renderAll();
    } catch (err) {
      document.getElementById("kpi-grid").innerHTML = `
        <div class="card" style="grid-column:1/-1; border-color:var(--red)">
          <h3>Não foi possível carregar os dados</h3>
          <p class="card-desc">Abra o site através de um servidor local (ex: <code>.\\scripts\\serve.ps1</code>) ou pelo GitHub Pages para permitir o carregamento de <code>data/tournaments.json</code>.</p>
          <p class="card-desc">Detalhe técnico: ${esc(err.message)}</p>
        </div>
      `;
    }
  }

  init();
})();
