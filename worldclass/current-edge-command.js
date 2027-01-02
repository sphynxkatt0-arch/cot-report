(() => {
  "use strict";

  const M = () => window.__COT_CURRENT_EDGE_MODEL__;
  const HORIZONS = ["1w", "2w", "4w", "13w", "26w"];
  const VIEWS = ["today", "research", "live"];
  const VIEW_ALIASES = {
    overview: "today", edges: "today", week: "today", today: "today",
    data: "today", chart: "today", charts: "today", holdings: "today", positioning: "today", market: "today",
    research: "research", live: "live"
  };
  const MODEL_FAMILIES = ["combined", "cot", "macro"];
  const DIRECTIONAL_ROLES = new Set(["PRIMARY_DIRECTIONAL", "SECONDARY_DIRECTIONAL"]);
  const WEEKDAYS = [["monday", "MON"], ["tuesday", "MON–TUE"], ["wednesday", "MON–WED"], ["thursday", "MON–THU"], ["friday", "MON–FRI"]];

  const esc = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const finite = value => {
    const n = Number(value);
    return value === null || value === undefined || value === "" || !Number.isFinite(n) ? null : n;
  };
  const signed = (value, digits = 2, suffix = "") => {
    const n = finite(value);
    if (n === null) return "n/a";
    const body = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return `${n > 0 ? "+" : n < 0 ? "−" : ""}${body}${suffix}`;
  };
  const integer = value => finite(value) === null ? "n/a" : Math.round(finite(value)).toLocaleString("en-US");
  const percentile = value => finite(value) === null ? "n/a" : `P${Math.round(finite(value))}`;
  const pctProbability = value => {
    const n = finite(value);
    if (n === null) return "n/a";
    return `${Math.round(Math.abs(n) <= 1 ? n * 100 : n)}%`;
  };
  const horizonLabel = value => String(value || "").toUpperCase();
  const capital = value => { const text = String(value || "").toLowerCase(); return text.charAt(0).toUpperCase() + text.slice(1); };
  const toneForNumber = value => finite(value) === null || Math.abs(finite(value)) < 0.0001 ? "neutral" : finite(value) > 0 ? "positive" : "negative";
  const normalizeView = value => VIEW_ALIASES[String(value || "").toLowerCase()] || null;
  const WEEKS = { "1w": 1, "2w": 2, "4w": 4, "13w": 13, "26w": 26 };
  const FOLD_KEY = "cot-market-open-sections";
  // The chart is the main visual, so it starts open until the viewer collapses it once.
  const DEFAULT_OPEN_FOLDS = ["chartFold"];
  const storedFolds = () => { try { const saved = localStorage.getItem(FOLD_KEY); return saved === null ? DEFAULT_OPEN_FOLDS : JSON.parse(saved); } catch { return DEFAULT_OPEN_FOLDS; } };
  const state = { view: "today", family: "combined", regime: null, rendering: false, allColumns: false, sortCol: null, sortDir: "desc", open: new Set(storedFolds()) };

  function announceStatus(message) {
    let region = document.getElementById("cotLiveAnnouncer");
    if (!region) {
      region = document.createElement("div");
      region.id = "cotLiveAnnouncer";
      region.className = "sr-only";
      region.setAttribute("role", "status");
      region.setAttribute("aria-live", "polite");
      document.body.appendChild(region);
    }
    region.textContent = "";
    requestAnimationFrame(() => { region.textContent = message; });
  }

  function showToast(message) {
    let toast = document.getElementById("cotActionToast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "cotActionToast";
      toast.className = "cot-toast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toast._timer);
    toast._timer = window.setTimeout(() => toast.classList.remove("visible"), 2600);
  }

  // Secondary Market sections stay collapsed until the viewer opens them; the
  // choice is remembered per browser so a chart user does not reopen it daily.
  function saveFold(id, open) {
    if (open) state.open.add(id); else state.open.delete(id);
    try { localStorage.setItem(FOLD_KEY, JSON.stringify([...state.open])); } catch {}
  }
  function fold(id, title, meta, body, badge = "") {
    return `<details id="${id}" class="decision-fold" data-fold${state.open.has(id) ? " open" : ""}><summary><span>${title}</span><small>${meta}</small>${badge ? `<span class="decision-fold-badge">${badge}</span>` : ""}</summary><div class="decision-fold-body">${body}</div></details>`;
  }

  function urlState() {
    const url = new URL(window.location.href);
    const market = M()?.MARKETS?.[url.searchParams.get("market")] ? url.searchParams.get("market") : null;
    const horizon = HORIZONS.includes(url.searchParams.get("horizon")) ? url.searchParams.get("horizon") : null;
    const view = normalizeView(url.searchParams.get("view"));
    const family = MODEL_FAMILIES.includes(url.searchParams.get("model")) ? url.searchParams.get("model") : null;
    return { market, horizon, view, family };
  }

  function writeUrl({ push = false } = {}) {
    const url = new URL(window.location.href);
    url.searchParams.set("market", M().state.market);
    url.searchParams.set("horizon", M().state.horizon);
    url.searchParams.set("view", state.view);
    url.searchParams.set("model", state.family);
    history[push ? "pushState" : "replaceState"]({}, "", url);
  }

  function mount() {
    let root = document.getElementById("currentEdgeCommand");
    if (!root) {
      root = document.createElement("section");
      root.id = "currentEdgeCommand";
      root.className = "current-edge-command";
      root.setAttribute("aria-label", "Decision-first COT market intelligence");
    }
    const anchor = document.querySelector(".instrument-bar");
    if (anchor && anchor.nextElementSibling !== root) anchor.insertAdjacentElement("afterend", root);
    else if (!root.parentNode) document.querySelector("main")?.prepend(root);
    return root;
  }

  async function fetchRegime() {
    const version = window.__COT_RUNTIME_VERSION__ || "1";
    try {
      const response = await fetch(`worldclass/regime_backtest.json?v=${encodeURIComponent(version)}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      state.regime = await response.json();
    } catch (error) {
      console.warn("Decision-first model estimate source unavailable", error);
      state.regime = null;
    }
  }

  function datasetFor(market = M().state.market) {
    const datasets = state.regime?.markets?.[market]?.datasets || {};
    return datasets.tff || datasets.disaggregated || Object.values(datasets)[0] || null;
  }
  function familyFor(market = M().state.market, family = state.family) { return datasetFor(market)?.families?.[family] || null; }
  function currentRegime(market = M().state.market) {
    const block = datasetFor(market), current = block?.current || null;
    const dataset = block?.dataset || state.regime?.markets?.[market]?.presentation_dataset || 'tff';
    return window.__COT_RUNTIME_COHERENCE__?.regimeCurrent(dataset, market, current) || current;
  }

  function cotScoreRead(market = M().state.market) {
    const current = currentRegime(market);
    const score = finite(current?.cot_score);
    const raw = String(current?.cot_state || "").toLowerCase();
    const tone = raw === "bullish" || (score !== null && score >= 60) ? "positive" : raw === "bearish" || (score !== null && score <= 40) ? "negative" : "neutral";
    const label = tone === "positive" ? "BULLISH" : tone === "negative" ? "BEARISH" : score === null ? "UNAVAILABLE" : "NEUTRAL";
    return { score, label, tone, delta4w: finite(current?.cot_score_delta_4w), current };
  }

  function modelEstimate(market = M().state.market, horizon = M().state.horizon, family = state.family) {
    const model = familyFor(market, family);
    const metric = model?.horizons?.[horizon] || null;
    if (!metric || datasetFor(market)?.current?.report_date !== M().reportDates(market).report) return null;
    return {
      family,
      expected: finite(metric.mean_return_pct),
      median: finite(metric.median_return_pct),
      probability: finite(metric.hit_rate_pct),
      baseline: finite(metric.baseline_return_pct),
      excess: finite(metric.excess_return_pct),
      observations: finite(metric.observations ?? model.sample_size),
      confidence: metric.confidence || "n/a",
      matchRule: model.match_rule || "",
      current: currentRegime(market)
    };
  }

  function liveForecast(market = M().state.market, horizon = M().state.horizon) {
    const forecast = M().liveForecast(market, horizon, state.family);
    if (!forecast) return null;
    const model = forecast.model;
    const expected = finite(model[`expected_${horizon}_return_pct`] ?? model[`expected_${horizon}_return`] ?? model?.historical_horizons?.[horizon]?.expected_return_pct);
    const probability = finite(model[`probability_positive_${horizon}`] ?? model[`probability_positive_${horizon}_pct`] ?? model?.historical_horizons?.[horizon]?.probability_positive);
    if (expected === null && probability === null) return null;
    return { model, expected, probability, confidence: model.confidence || model?.historical_horizons?.[horizon]?.confidence || "n/a" };
  }

  function directionalRanked(summary = M().summary()) { return (summary.ranked || []).filter(item => DIRECTIONAL_ROLES.has(item?.row?.actor_role)); }
  function contextRanked(summary = M().summary()) { return (summary.ranked || []).filter(item => !DIRECTIONAL_ROLES.has(item?.row?.actor_role)); }
  function strongestDirectional(summary = M().summary()) { return directionalRanked(summary)[0] || null; }
  function governedMarketEdge(market = M().state.market) {
    const top = M().rankedEdges(M().state.horizon, market, { validatedOnly: true }).filter(item => DIRECTIONAL_ROLES.has(item?.row?.actor_role))[0] || null;
    const dir = top ? M().edgeDirection(top.metric) : { tone: "neutral", label: "—" };
    return { top, dir, grade: gradeFor(top) };
  }
  function gradeFor(item) { return item ? M().evidenceGrade(M().evidenceStatus(item.row, item.metric)) : null; }
  function gradeText(grade) {
    if (!grade) return "No evidence";
    return `${grade.grade} — ${grade.grade === "A" ? "STRONG" : grade.grade === "B" ? "SUPPORTED" : grade.grade === "C" ? "TENTATIVE" : "RESEARCH ONLY"}`;
  }
  function nearestWatch(market = M().state.market) { return M().thresholdWatchlist(50).find(item => item.market === market && DIRECTIONAL_ROLES.has(item?.row?.actor_role)) || null; }

  function evidenceDrawer(item) {
    if (!item) return "";
    const { row, metric } = item;
    const status = M().evidenceStatus(row, metric);
    const rawChange = finite(row.raw_weekly_change ?? row.weekly_change ?? row.net_change ?? row.change_value ?? row.delta_net_contracts);
    const discoveryN = finite(metric.discovery_n ?? row.discovery_n);
    const holdoutN = finite(metric.holdout_n ?? row.holdout_n);
    const positiveDiff = finite(metric.positive_rate_diff_pp ?? metric.positive_rate_excess_pp);
    const registry = M().state.registry || {};
    const active = M().state.active || {};
    const lookahead = registry.lookahead_safe ?? active.lookahead_safe ?? true;
    const era = metric.era_consistency ?? metric.era_stability ?? "n/a";
    const overlap = metric.overlap_correction ?? metric.overlap_method ?? "n/a";
    const modelVersion = registry.model_version || active.model_version || state.regime?.model_version || "n/a";
    return `<details class="decision-why"><summary>Why this edge? <span>→</span></summary><div class="decision-why-grid">
      <div><span>Current percentile</span><strong>${percentile(row.current_change_percentile ?? row.change_magnitude_percentile)}</strong></div>
      <div><span>Raw weekly change</span><strong>${rawChange === null ? "n/a" : signed(rawChange, 0)}</strong></div>
      <div><span>Frozen threshold</span><strong>P${esc(row.selected_threshold ?? "n/a")}</strong></div>
      <div><span>Discovery sample</span><strong>${integer(discoveryN)}</strong></div>
      <div><span>Holdout sample</span><strong>${integer(holdoutN)}</strong></div>
      <div><span>Independent N</span><strong>${integer(metric.independent_n ?? metric.n)}</strong></div>
      <div><span>Conditional mean</span><strong>${signed(metric.conditional_return_pct, 2, "%")}</strong></div>
      <div><span>Baseline mean</span><strong>${signed(metric.baseline_return_pct, 2, "%")}</strong></div>
      <div><span>Excess return</span><strong>${signed(metric.excess_vs_baseline_pp, 2, " pp")}</strong></div>
      <div><span>Positive-rate diff.</span><strong>${positiveDiff === null ? "n/a" : signed(positiveDiff, 1, " pp")}</strong></div>
      <div><span>Era consistency</span><strong>${esc(era)}</strong></div>
      <div><span>Overlap correction</span><strong>${esc(overlap)}</strong></div>
      <div><span>Evidence class</span><strong>${esc(status)}</strong></div>
      <div><span>Model version</span><strong>${esc(modelVersion)}</strong></div>
      <div><span>Lookahead safe</span><strong>${lookahead ? "YES" : "NO"}</strong></div>
    </div></details>`;
  }

  function horizonControls() {
    return `<div class="decision-horizons" role="group" aria-label="Selected forward horizon"><span class="decision-horizon-label">Horizon</span>${HORIZONS.map(h => `<button type="button" data-decision-horizon="${h}" class="${M().state.horizon === h ? "active" : ""}" aria-pressed="${M().state.horizon === h}">${horizonLabel(h)}</button>`).join("")}</div>`;
  }
  function modelControls() {
    const labels = { combined: "Combined", cot: "COT only", macro: "Macro only" };
    return `<div class="decision-horizons decision-model-family" role="group" aria-label="Current model family">${MODEL_FAMILIES.map(family => `<button type="button" data-model-family="${family}" class="${state.family === family ? "active" : ""}" aria-pressed="${state.family === family}">${labels[family]}</button>`).join("")}</div>`;
  }
  function navigation() {
    const labels = { today: "Market", research: "Research", live: "Live Record" };
    return `<div class="decision-nav"><nav aria-label="Dashboard sections">${VIEWS.map(v => `<button type="button" data-decision-view="${v}" class="${state.view === v ? "active" : ""}" aria-current="${state.view === v ? "page" : "false"}">${labels[v]}</button>`).join("")}</nav>${state.view === "today" ? horizonControls() : ""}</div>`;
  }

  function headerMeta() {
    const dates = M().reportDates();
    const live = M().state.live || {};
    const integrity = String(live?.ledger?.integrity || "UNKNOWN").toUpperCase();
    let meta = document.getElementById("decisionHeaderMeta");
    if (!meta) {
      meta = document.createElement("div");
      meta.id = "decisionHeaderMeta";
      meta.className = "decision-header-meta";
      document.querySelector(".topbar-actions")?.prepend(meta);
    }
    const delayed = dates.delayed
      ? `<span class="release-delayed" title="CFTC report for ${esc(dates.expected)} is not in the data yet; showing the last valid report.">${esc(dates.expected)} report pending</span>`
      : "";
    meta.innerHTML = `<span>Report <b>${esc(dates.report || "n/a")}</b></span><span>Released <b>${esc(dates.release || "n/a")}</b></span>${delayed}<span class="ledger ${integrity === "PASS" ? "pass" : ""}" title="Live forecast ledger integrity">Ledger ${esc(integrity)}</span>`;
    document.documentElement.classList.add("decision-first-ready");
  }

  function flowInterpretation(row) {
    const longDelta = finite(row?.delta_long_contracts);
    const shortDelta = finite(row?.delta_short_contracts);
    if (longDelta === null || shortDelta === null) return "Weekly side changes unavailable";
    if (longDelta > 0 && shortDelta < 0) return "Long add + short cover";
    if (longDelta > 0 && shortDelta > 0) return "Long add + shorts add";
    if (longDelta < 0 && shortDelta < 0) return "Long liquidation + short cover";
    if (longDelta < 0 && shortDelta > 0) return "Long liquidation + shorts add";
    if (longDelta > 0) return "Long add";
    if (longDelta < 0) return "Long liquidation";
    if (shortDelta > 0) return "Shorts add";
    if (shortDelta < 0) return "Short cover";
    return "Little gross positioning change";
  }

  // The one actor table on Market. "All columns" adds the share-of-open-interest
  // and gross-side detail that previously lived in two duplicate tables below.
  const ACTOR_COLUMNS = ["Net position", "Weekly Δ net", "Long Δ", "Short Δ", "Position %ile", "Weekly %ile"];
  const EXTRA_COLUMNS = ["Net / OI", "Δ net / OI", "Long", "Short"];
  const SORT_EXTRACTORS = {
    actor: row => String(row.actor_label || ""),
    net: row => finite(row.net_contracts),
    dnet: row => finite(row.delta_net_contracts),
    dlong: row => finite(row.delta_long_contracts),
    dshort: row => finite(row.delta_short_contracts),
    pos_pct: row => finite(row.position_percentile),
    wk_pct: row => finite(row.change_magnitude_percentile),
    net_oi: row => finite(row.net_oi_pct),
    dnet_oi: row => finite(row.delta_net_oi_pp),
    long: row => finite(row.long_contracts),
    short: row => finite(row.short_contracts)
  };
  const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  function sortedActorRows(market = M().state.market) {
    const rows = [...M().currentRows(market)];
    if (!state.sortCol || !SORT_EXTRACTORS[state.sortCol]) {
      return rows.sort((a, b) => {
        const role = (M().ROLE_ORDER?.[a.actor_role] ?? 9) - (M().ROLE_ORDER?.[b.actor_role] ?? 9);
        if (role) return role;
        return Math.abs(finite(b.delta_net_contracts) || 0) - Math.abs(finite(a.delta_net_contracts) || 0);
      });
    }
    const factor = state.sortDir === "asc" ? 1 : -1;
    const extract = SORT_EXTRACTORS[state.sortCol];
    return rows.sort((a, b) => {
      const va = extract(a), vb = extract(b);
      if (state.sortCol === "actor") return factor * COLLATOR.compare(va, vb);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return factor * (va - vb);
    });
  }

  function percentileMeter(value) {
    const n = finite(value);
    if (n === null) return "";
    const clamped = Math.max(0, Math.min(100, n));
    const zone = clamped >= 85 ? "extreme-high" : clamped <= 15 ? "extreme-low" : "";
    return `<i class="decision-pct-bar ${zone}" aria-hidden="true"><b style="width:${clamped.toFixed(1)}%"></b></i>`;
  }

  function flowDivergeBar(delta, maxAbs) {
    const n = finite(delta);
    if (n === null || !maxAbs) return "";
    const pct = Math.min(100, Math.max(4, (Math.abs(n) / maxAbs) * 100));
    const side = n > 0 ? "pos" : n < 0 ? "neg" : "flat";
    return `<i class="decision-flow-bar ${side}" aria-hidden="true"><b style="width:${pct.toFixed(1)}%"></b></i>`;
  }

  function sortHeaderCell(colKey, label, isExtra = false) {
    const active = state.sortCol === colKey;
    const ariaSort = active ? ` aria-sort="${state.sortDir === "asc" ? "ascending" : "descending"}"` : "";
    const cls = isExtra ? ` class="decision-col-extra"` : "";
    return `<span${cls} role="columnheader"${ariaSort}><button type="button" class="decision-sort-btn${active ? " sorted" : ""}" data-sort-col="${colKey}" aria-description="Sortable">${esc(label)}<i class="decision-sort-glyph" aria-hidden="true">${active ? (state.sortDir === "asc" ? "↑" : "↓") : "↕"}</i></button></span>`;
  }

  function latestCotChanges() {
    const rows = sortedActorRows(M().state.market);
    const dates = M().reportDates();
    if (!rows.length) {
      return `<section id="positionChanges" tabindex="-1" class="decision-latest-cot"><div class="decision-block-head"><div><span class="decision-kicker">Latest COT position changes</span><h3>No current actor state available</h3></div></div></section>`;
    }
    const maxAbsDelta = Math.max(1, ...rows.map(row => Math.abs(finite(row.delta_net_contracts) || 0)));
    const extra = (label, value, tone = "") => `<span class="decision-col-extra ${tone}" data-label="${label}">${value}</span>`;
    const mainKeys = ["net", "dnet", "dlong", "dshort", "pos_pct", "wk_pct"];
    const extraKeys = ["net_oi", "dnet_oi", "long", "short"];
    return `<section id="positionChanges" tabindex="-1" class="decision-latest-cot" data-decision-surface="latest-cot-changes">
      <div class="decision-block-head">
        <div>
          <span class="decision-kicker">Latest COT position changes</span>
          <h3>Who moved this week</h3>
          <p>Positions as of <b>${esc(dates.report || "n/a")}</b> · released <b>${esc(dates.release || "n/a")}</b> · weekly deltas are versus the prior COT report.</p>
        </div>
        <div class="decision-table-actions">
          ${state.sortCol ? `<button type="button" class="decision-columns-toggle" data-reset-sort>Reset order</button>` : ""}
          <button type="button" class="decision-columns-toggle" data-export-csv>Export CSV</button>
          <button type="button" class="decision-columns-toggle" data-actor-columns aria-pressed="${state.allColumns}">All columns</button>
        </div>
      </div>
      <div class="decision-cot-change-table decision-actor-table${state.allColumns ? " show-all" : ""}" role="table" aria-label="Latest COT actor position changes">
        <div class="decision-cot-change-head" role="row">${sortHeaderCell("actor", "Actor")}${ACTOR_COLUMNS.map((label, i) => sortHeaderCell(mainKeys[i], label)).join("")}${EXTRA_COLUMNS.map((label, i) => sortHeaderCell(extraKeys[i], label, true)).join("")}</div>
        ${rows.map(row => {
          const isDirectional = DIRECTIONAL_ROLES.has(row.actor_role);
          const posPct = finite(row.position_percentile);
          const wkPct = finite(row.change_magnitude_percentile);
          const posTone = posPct !== null && (posPct >= 85 || posPct <= 15) ? "decision-extreme-val" : "";
          const wkTone = wkPct !== null && wkPct >= 85 ? "decision-extreme-val" : "";
          return `<article class="decision-cot-change-row${isDirectional ? " is-directional" : ""}" role="row">
            <div><strong>${esc(row.actor_label)}</strong><small><span class="decision-role-tag${isDirectional ? " directional" : ""}">${esc(M().ROLE_LABEL?.[row.actor_role] || row.actor_role || "Actor")}</span> ${esc(flowInterpretation(row))}</small></div>
            <strong data-label="${ACTOR_COLUMNS[0]}">${signed(row.net_contracts, 0)}</strong>
            <strong class="decision-weekly-change ${toneForNumber(row.delta_net_contracts)}" data-label="${ACTOR_COLUMNS[1]}"><span class="decision-num">${signed(row.delta_net_contracts, 0)}</span>${flowDivergeBar(row.delta_net_contracts, maxAbsDelta)}</strong>
            <span class="${toneForNumber(row.delta_long_contracts)}" data-label="${ACTOR_COLUMNS[2]}">${signed(row.delta_long_contracts, 0)}</span>
            <span class="${toneForNumber(-finite(row.delta_short_contracts))}" data-label="${ACTOR_COLUMNS[3]}">${signed(row.delta_short_contracts, 0)}</span>
            <span class="decision-pct-cell ${posTone}" data-label="${ACTOR_COLUMNS[4]}"><span class="decision-num">${percentile(row.position_percentile)}</span>${percentileMeter(row.position_percentile)}</span>
            <span class="decision-pct-cell ${wkTone}" data-label="${ACTOR_COLUMNS[5]}"><span class="decision-num">${percentile(row.change_magnitude_percentile)}</span>${percentileMeter(row.change_magnitude_percentile)}</span>
            ${extra(EXTRA_COLUMNS[0], signed(row.net_oi_pct, 1, "%"))}
            ${extra(EXTRA_COLUMNS[1], signed(row.delta_net_oi_pp, 2, " pp"), toneForNumber(row.delta_net_oi_pp))}
            ${extra(EXTRA_COLUMNS[2], integer(row.long_contracts))}
            ${extra(EXTRA_COLUMNS[3], integer(row.short_contracts))}
          </article>`;
        }).join("")}
      </div>
    </section>`;
  }

  function scoreMeter(score, tone) {
    const n = finite(score);
    if (n === null) return `<div class="decision-meter empty" aria-hidden="true"></div>`;
    const clamped = Math.max(0, Math.min(100, n));
    return `<div class="decision-meter ${tone}" aria-hidden="true"><span class="decision-meter-tick" style="left:40%"></span><span class="decision-meter-tick" style="left:60%"></span><i style="width:${clamped.toFixed(1)}%"></i><b style="left:${clamped.toFixed(1)}%"></b></div>`;
  }

  function pillarGlyph(tone) {
    return tone === "positive" ? "▲" : tone === "negative" ? "▼" : "—";
  }

  // One plain-language read that reconciles the three layers. It is a display
  // summary only: COT, the governed edge and macro are never summed into a score.
  function verdict() {
    const cot = cotScoreRead();
    const { top, dir, grade } = governedMarketEdge();
    const { macro, sentiment } = M().layerAlignment();
    const h = horizonLabel(M().state.horizon);
    const pp = finite(top?.metric?.excess_vs_baseline_pp);
    const edgeSign = top ? dir.sign : 0;
    const cotSign = toneSign(cot.tone);
    const slight = pp !== null && Math.abs(pp) < 0.5 * Math.sqrt(WEEKS[M().state.horizon] || 1);
    const conflict = Boolean(edgeSign && cotSign && edgeSign !== cotSign);
    const clear = edgeSign && !conflict;
    const scoreText = cot.score === null ? "n/a" : Math.round(cot.score);
    const cotPart = cot.score === null ? "the positioning score is unavailable" : `positioning ${cotSign ? `leans ${cot.label.toLowerCase()}` : "is neutral"} (${scoreText})`;
    const edgePart = top ? `the strongest validated edge leans ${slight ? "slightly " : ""}${dir.label.toLowerCase()} (${signed(pp, 2, " pp")})` : `no validated actor threshold is active at ${h}`;
    const macroPart = macro.score === null ? "macro is unavailable" : `macro ${macro.label.toLowerCase()} (${Math.round(macro.score)})`;
    const sentence = clear ? `${edgePart}, ${cotSign ? "and" : "while"} ${cotPart}; ${macroPart}.` : `${cotPart}${conflict ? ", but " : "; "}${edgePart}; ${macroPart}.`;
    const watch = top ? null : nearestWatch();
    const pillars = [
      { label: "COT", tone: cot.tone },
      { label: `${h} edge`, tone: top ? dir.tone : "neutral" },
      { label: "Macro", tone: macro.tone },
      { label: "Mood", tone: sentiment.available ? sentiment.tone : "neutral" }
    ];
    const headline = clear
      ? `${slight ? `Slightly ${dir.label.toLowerCase()}` : capital(dir.label)} ${h} edge`
      : conflict
        ? `COT ${cot.label.toLowerCase()}, ${h} edge ${dir.label.toLowerCase()}`
        : `No validated ${h} edge`;
    return `<div class="decision-current decision-verdict">
      <div class="decision-title-row">
        <div>
          <span class="decision-kicker">${esc(M().MARKETS[M().state.market])} · ${h} read</span>
          <h2 class="${clear ? dir.tone : "neutral"}">${headline}</h2>
          <p>${esc(sentence.charAt(0).toUpperCase() + sentence.slice(1))}</p>
        </div>
        <div class="decision-verdict-rail">
          <div class="decision-pillar-rail" aria-label="Independent layer alignment">${pillars.map(p => `<span class="decision-pillar ${p.tone}"><i>${pillarGlyph(p.tone)}</i>${esc(p.label)}</span>`).join("")}</div>
          <div class="decision-verdict-actions">
            <button type="button" class="decision-action-pill" data-open-fold="chartFold">Open chart</button>
            <button type="button" class="decision-action-pill" data-copy-brief>Copy brief</button>
          </div>
        </div>
      </div>
      <div class="decision-chips">
        <div><span>COT positioning</span><strong class="${cot.tone}">${capital(cot.label)} · ${scoreText}</strong>${scoreMeter(cot.score, cot.tone)}<small>Governed COT score / 100 · 4W score change ${signed(cot.delta4w, 1)}</small></div>
        <button type="button" data-open-fold="edgeFold"><span class="decision-chip-head"><span>Validated ${h} edge</span><i class="decision-chip-arrow" aria-hidden="true">↗</i></span><strong class="${top ? dir.tone : "neutral"}">${top ? `${capital(dir.label)} ${signed(pp, 2, " pp")}` : "None active"}</strong><small>${top ? `${esc(top.row.actor_label)} · grade ${grade?.grade || "D"} · N ${integer(top.metric.independent_n ?? top.metric.n)}` : watch ? `Nearest trigger: ${esc(watch.row.actor_label)} ${percentile(watch.row.change_magnitude_percentile)} → P${Math.round(watch.edge.threshold)}` : "No actor is near a frozen trigger"}</small></button>
        <div><span>Macro liquidity</span><strong class="${macro.tone}">${esc(capital(macro.label))}</strong>${scoreMeter(macro.score, macro.tone)}<small>${macro.score === null ? "score unavailable" : `${Math.round(macro.score)} / 100`} · context only</small></div>
        <div><span>Sentiment</span><strong class="${sentiment.available ? sentiment.tone : "neutral"}">${esc(capital(sentiment.label))}${sentiment.index === null ? "" : ` · ${Math.round(sentiment.index)}`}</strong>${scoreMeter(sentiment.available ? sentiment.index : null, sentiment.available ? sentiment.tone : "neutral")}<small>${sentiment.available ? `${esc(sentiment.source === "CNN Fear & Greed" ? "CNN Fear & Greed" : "Media & social mix")}${sentiment.date ? ` · ${new Date(`${sentiment.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}` : "No current reading"} · context only</small></div>
      </div>
    </div>`;
  }
  function toneSign(tone) { return tone === "positive" ? 1 : tone === "negative" ? -1 : 0; }

  function currentModelCard() {
    const estimate = modelEstimate();
    if (!estimate) return `<div class="decision-semantic prospective unavailable"><span>CURRENT MODEL ESTIMATE</span><strong>n/a</strong><small>The ${esc(state.family)} estimate has not been rebuilt for report ${esc(M().reportDates().report || "n/a")} at ${horizonLabel(M().state.horizon)}.</small>${modelControls()}</div>`;
    return `<div class="decision-semantic prospective"><span>CURRENT MODEL ESTIMATE · ${esc(state.family.toUpperCase())}</span><strong>${signed(estimate.expected, 2, "%")}</strong><small>P(positive) ${pctProbability(estimate.probability)} · baseline ${signed(estimate.baseline, 2, "%")} · excess ${signed(estimate.excess, 2, " pp")} · N ${integer(estimate.observations)} · Confidence ${esc(estimate.confidence)}</small><small>${esc(estimate.matchRule)}</small>${modelControls()}</div>`;
  }
  function liveProspectiveCard() {
    const forecast = liveForecast();
    return forecast
      ? `<div class="decision-semantic prospective"><span>LIVE PROSPECTIVE FORECAST · FROZEN</span><strong>${signed(forecast.expected, 2, "%")}</strong><small>Expected ${horizonLabel(M().state.horizon)} return · P(positive) ${pctProbability(forecast.probability)} · Confidence ${esc(forecast.confidence)}</small></div>`
      : `<div class="decision-semantic prospective unavailable"><span>LIVE PROSPECTIVE RECORD</span><strong>NOT YET FROZEN</strong><small>No immutable live forecast exists for this market/release. Historical model estimates above are not relabeled as prospective.</small></div>`;
  }
  function expiryStrip() {
    const today = new Date();
    const ymd = date => date.toISOString().slice(0, 10);
    const monthly = [["2026-08-21", "AUG OPEX"], ["2026-09-18", "SEP QUARTERLY"], ["2026-10-16", "OCT OPEX"], ["2026-11-20", "NOV OPEX"], ["2026-12-18", "DEC QUARTERLY"], ["2027-01-15", "JAN OPEX"]];
    const vix = [["2026-08-19", "VIX AUG"], ["2026-09-16", "VIX SEP"], ["2026-10-21", "VIX OCT"], ["2026-11-18", "VIX NOV"], ["2026-12-16", "VIX DEC"], ["2027-01-20", "VIX JAN"]];
    const now = ymd(today);
    const nextMonthly = monthly.find(([date]) => date >= now) || monthly.at(-1);
    const nextVix = vix.find(([date]) => date >= now) || vix.at(-1);
    const fmt = date => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    return `<div class="decision-invalidation decision-expiries"><strong>Important expiries</strong><span>Next index OPEX: <b>${esc(nextMonthly[1])} · ${fmt(nextMonthly[0])}</b> · Next VIX expiry: <b>${esc(nextVix[1])} · ${fmt(nextVix[0])}</b>. Quarterly expiries are highlighted because index/futures/options positioning can rebalance more heavily around them.</span></div>`;
  }

  function overview(summary) {
    const strongest = strongestDirectional(summary);
    const edgeBadge = strongest
      ? `<span class="${M().edgeDirection(strongest.metric).tone}">${esc(gradeFor(strongest)?.grade || "D")} · ${signed(strongest.metric.excess_vs_baseline_pp, 2, " pp")}</span>`
      : `No active edge`;
    const allIds = ["edgeFold", "weekFold", "chartFold", "positioningFold", "macroFold", "sentimentFold", "methodologyFold"];
    const allOpen = allIds.every(id => state.open.has(id));
    return `<section class="decision-overview" data-decision-surface="today-overview">${verdict()}<aside class="decision-scanner">${opportunityScanner()}</aside>${latestCotChanges()}</section>
      <div class="decision-folds-bar"><span>Deep analysis &amp; evidence</span><button type="button" class="decision-columns-toggle" data-toggle-all-folds aria-expanded="${allOpen}">${allOpen ? "Collapse all" : "Expand all"}</button></div>
      ${fold("edgeFold", "Edge evidence & model estimates", "Strongest edge · model estimate · what changes the read", `${strongestPanel(strongest)}<div id="modelEstimates" tabindex="-1" class="decision-semantics">${currentModelCard()}${liveProspectiveCard()}</div><div class="decision-invalidation">${invalidation(strongest, summary)}</div>`, edgeBadge)}`;
  }

  function strongestPanel(strongest) {
    if (!strongest) {
      const watch = nearestWatch();
      return `<section class="decision-strongest no-edge"><div><span class="decision-kicker">STRONGEST CURRENT DIRECTIONAL EDGE</span><h3>NO ACTIVE DIRECTIONAL COT EDGE</h3><p>Context-only actors remain research evidence and cannot determine the market read.</p></div>${watch ? watchCard(watch, true) : "<small>No governed directional threshold is currently close enough to highlight.</small>"}</section>`;
    }
    const { row, metric } = strongest;
    const grade = gradeFor(strongest);
    const dir = M().edgeDirection(metric);
    return `<section class="decision-strongest"><div class="decision-block-head"><div><span class="decision-kicker">STRONGEST CURRENT DIRECTIONAL EDGE</span><h3>${esc(String(row.dataset || "").toUpperCase())} · ${esc(row.actor_label)} · ${percentile(row.current_change_percentile ?? row.change_magnitude_percentile)} ${esc(row.direction)}</h3></div><span class="decision-direction ${dir.tone}">${dir.label}</span></div><div class="decision-edge-metrics"><div><span>Trigger</span><strong>P${esc(row.selected_threshold)}</strong></div><div><span>Historical conditional</span><strong>${signed(metric.conditional_return_pct, 2, "%")}</strong></div><div><span>Normal return</span><strong>${signed(metric.baseline_return_pct, 2, "%")}</strong></div><div><span>Uplift vs normal</span><strong class="${dir.tone}">${signed(metric.excess_vs_baseline_pp, 2, " pp")}</strong></div><div><span>Independent N</span><strong>${integer(metric.independent_n ?? metric.n)}</strong></div><div><span>Evidence</span><strong>${gradeText(grade)}</strong></div></div>${evidenceDrawer(strongest)}</section>`;
  }

  function opportunityScanner() {
    const rows = M().MARKET_ORDER.map(market => {
      const { top, dir, grade } = governedMarketEdge(market);
      const cot = cotScoreRead(market);
      return { market, top, dir, grade, cot };
    }).sort((a, b) => Boolean(b.top) - Boolean(a.top) || (M().EVIDENCE_ORDER[M().evidenceStatus(b.top?.row, b.top?.metric)] ?? 0) - (M().EVIDENCE_ORDER[M().evidenceStatus(a.top?.row, a.top?.metric)] ?? 0) || Math.abs(finite(b.top?.metric?.excess_vs_baseline_pp) || 0) - Math.abs(finite(a.top?.metric?.excess_vs_baseline_pp) || 0));
    const activeCount = rows.filter(item => item.top).length;
    const maxAbsPp = Math.max(0.1, ...rows.map(item => Math.abs(finite(item.top?.metric?.excess_vs_baseline_pp) || 0)));
    const horizonCounts = HORIZONS.map(h => {
      const count = M().MARKET_ORDER.filter(market =>
        M().rankedEdges(h, market, { validatedOnly: true }).some(item => DIRECTIONAL_ROLES.has(item?.row?.actor_role))
      ).length;
      return { h, count };
    });
    return `<div class="decision-block-head">
        <div>
          <span class="decision-kicker">Opportunity scanner</span>
          <h3>Compare validated market edges</h3>
          <p class="decision-scanner-note">${horizonLabel(M().state.horizon)} historical uplift versus normal return. TFF and Legacy are evaluated together for financial markets.</p>
        </div>
        <span class="decision-radar-count">${activeCount} / ${rows.length} active</span>
      </div>
      <div class="decision-scanner-list">${rows.map(item => {
        const pp = finite(item.top?.metric?.excess_vs_baseline_pp);
        const barWidth = pp !== null ? Math.min(100, Math.max(10, (Math.abs(pp) / maxAbsPp) * 100)) : 0;
        const cotBadge = item.cot.score !== null ? `<em class="decision-radar-cot ${item.cot.tone}">COT ${Math.round(item.cot.score)}</em>` : "";
        return `<button type="button" data-decision-market="${item.market}" aria-pressed="${item.market === M().state.market}" class="${item.market === M().state.market ? "active" : ""}">
          <span class="decision-radar-name"><span>${esc(M().MARKETS[item.market])}</span>${cotBadge}</span>
          <strong class="${item.dir.tone}">${item.top ? signed(pp, 2, " pp") : "No edge"}${barWidth ? `<i class="decision-radar-bar ${item.dir.tone}" aria-hidden="true"><b style="width:${barWidth.toFixed(0)}%"></b></i>` : ""}</strong>
          <small class="decision-grade-pill ${item.grade ? item.grade.tone : ""}">${item.grade ? item.grade.grade : "—"}</small>
        </button>`;
      }).join("")}</div>
      <div class="decision-horizon-matrix" aria-label="Active validated edges across horizons">
        <span class="decision-horizon-matrix-label">Active edges by horizon</span>
        <div class="decision-horizon-matrix-grid">${horizonCounts.map(({ h, count }) => `<button type="button" data-radar-horizon="${h}" class="${M().state.horizon === h ? "active" : ""}" aria-pressed="${M().state.horizon === h}"><span>${horizonLabel(h)}</span><strong class="${count ? "positive" : ""}">${count}</strong></button>`).join("")}</div>
      </div>
      <p class="decision-scanner-note decision-scanner-legend">pp = percentage points · Letter = evidence grade.<br>Ranked by evidence quality, then absolute uplift. Discovery-only conditions do not headline.</p>`;
  }

  function edgeRow(item) {
    const { row, metric } = item;
    const dir = M().edgeDirection(metric);
    const grade = gradeFor(item);
    return `<article class="decision-edge-row"><div><strong>${esc(row.actor_label)}</strong><small>${percentile(row.current_change_percentile ?? row.change_magnitude_percentile)} ${esc(row.direction)} · trigger P${esc(row.selected_threshold)}</small></div><span class="decision-direction ${dir.tone}">${dir.label}</span><div><span>Historical result</span><strong>${signed(metric.conditional_return_pct, 2, "%")}</strong></div><div><span>Normal</span><strong>${signed(metric.baseline_return_pct, 2, "%")}</strong></div><div><span>Uplift</span><strong class="${dir.tone}">${signed(metric.excess_vs_baseline_pp, 2, " pp")}</strong></div><div><span>Evidence</span><strong>${grade?.grade || "D"}</strong><small>N ${integer(metric.independent_n ?? metric.n)}</small></div>${evidenceDrawer(item)}</article>`;
  }

  function watchCard(item, compact = false) {
    const current = finite(item.row.change_magnitude_percentile) ?? 0;
    const trigger = finite(item.edge.threshold) ?? 100;
    const width = Math.max(0, Math.min(100, trigger ? current / trigger * 100 : 0));
    return `<article class="decision-watch ${compact ? "compact" : ""}"><div><strong>${esc(item.row.actor_label)} ${esc(item.row.direction)}</strong><small>Current ${percentile(current)} · trigger P${Math.round(trigger)} · ${item.distance.toFixed(1)} percentile points away</small></div><div class="decision-progress" role="progressbar" aria-label="Current percentile toward trigger" aria-valuemin="0" aria-valuemax="${Math.round(trigger)}" aria-valuenow="${Math.round(current)}" aria-valuetext="Current percentile ${Math.round(current)} toward trigger ${Math.round(trigger)}"><i style="width:${width.toFixed(1)}%"></i><b style="left:${Math.max(0, Math.min(100, trigger))}%"></b></div><div class="${item.direction.tone}"><span>If triggered</span><strong>${signed(item.edge.best_holdout_edge_pp, 2, " pp")}</strong><small>${horizonLabel(item.edge.best_horizon)} historical uplift · Evidence ${item.grade.grade}</small></div></article>`;
  }

  function comingEdge() {
    const watches = M().thresholdWatchlist(24).filter(item => item.market === M().state.market && DIRECTIONAL_ROLES.has(item?.row?.actor_role)).slice(0, 4);
    return `<section class="decision-view-panel decision-coming-edge" id="triggerWatch" tabindex="-1" data-decision-surface="coming-edge"><div class="decision-block-head"><div><span class="decision-kicker">Coming edge</span><h2>Distance to governed directional trigger</h2><p>These are threshold watches only. They become active historical edges only after a future COT release crosses a frozen validation threshold.</p></div><span class="decision-condition-label">Conditional watch — not a prediction</span></div>${watches.length ? `<div class="decision-watch-list">${watches.map(item => watchCard(item)).join("")}</div>` : `<div class="decision-empty"><span>No validated directional threshold is close enough to form a governed watch.</span></div>`}</section>`;
  }

  function weekPath(summary) {
    const strongest = strongestDirectional(summary);
    if (!strongest) return `<section class="decision-view-panel" id="historicalPath" tabindex="-1" data-decision-surface="week-path"><span class="decision-kicker">This week — cumulative historical path</span><h2>No governed directional weekday path</h2><div class="decision-empty"><span>A weekday path appears only when a directional threshold is active.</span></div></section>`;
    const points = WEEKDAYS.map(([key, label]) => ({ label, metric: M().metricFor(strongest.row, key) })).filter(point => point.metric);
    const grade = gradeFor(strongest);
    return `<section class="decision-view-panel" id="historicalPath" tabindex="-1" data-decision-surface="week-path"><div class="decision-block-head"><div><span class="decision-kicker">This week — cumulative historical path</span><h2>${esc(strongest.row.actor_label)} · release-corrected weekday path</h2><p>Based on previous Tuesday COT positioning; publicly available Friday. Returns are cumulative to each weekday.</p></div><span class="decision-evidence-badge">${gradeText(grade)}</span></div><div class="decision-week-path">${points.map((point, index) => `<article><span>${esc(point.label)}</span><strong>${signed(point.metric.conditional_return_pct, 2, "%")}</strong><small>${finite(point.metric.positive_rate_pct) === null ? "" : `${Math.round(point.metric.positive_rate_pct)}% + · `}edge ${signed(point.metric.excess_vs_baseline_pp, 2, " pp")}</small>${index < points.length - 1 ? "<i>→</i>" : ""}</article>`).join("")}</div>${forwardHistory(strongest)}</section>`;
  }

  function forwardHistory(strongest) {
    return `<div class="decision-forward"><div class="decision-block-head"><div><span class="decision-kicker">Forward horizons</span><h3>Historical conditional path</h3></div></div><div class="decision-forward-grid">${HORIZONS.map(h => {
      const metric = M().metricFor(strongest.row, h);
      if (!metric) return `<div><span>${horizonLabel(h)}</span><strong>n/a</strong><small>No governed metric</small></div>`;
      const dir = M().edgeDirection(metric);
      return `<div><span>${horizonLabel(h)}</span><strong class="${dir.tone}">${signed(metric.conditional_return_pct, 2, "%")}</strong><small>normal ${signed(metric.baseline_return_pct, 2, "%")} · uplift ${signed(metric.excess_vs_baseline_pp, 2, " pp")} · N ${integer(metric.independent_n ?? metric.n)}</small></div>`;
    }).join("")}</div></div>`;
  }

  function invalidation(strongest, summary) {
    if (!strongest) return `<strong>What changes the read?</strong><span>A new COT release can change the governed score/state or activate a directional actor threshold. Macro changes affect the Combined model estimate, not the raw COT score.</span>`;
    const sign = M().edgeDirection(strongest.metric).sign;
    const opposing = directionalRanked(summary).find(item => M().edgeDirection(item.metric).sign === -sign);
    return `<strong>What could invalidate the edge?</strong><span>${opposing ? `${esc(opposing.row.actor_label)} already carries an opposing ${signed(opposing.metric.excess_vs_baseline_pp, 2, " pp")} historical edge. ` : ""}The historical edge weakens if its threshold deactivates on the next release. Macro can change the Combined model estimate separately.</span>`;
  }

  let macroEffectivenessData = null;
  async function loadMacroEffectiveness() {
    if (macroEffectivenessData) return macroEffectivenessData;
    try {
      const v = window.__COT_RUNTIME_VERSION__ || Date.now();
      const res = await fetch(`worldclass/macro-effectiveness.json?v=${encodeURIComponent(v)}`);
      if (res.ok) macroEffectivenessData = await res.json();
    } catch (_) {}
    return macroEffectivenessData;
  }

  function macroEffectivenessSection() {
    const data = macroEffectivenessData;
    if (!data || !data.aggregate) return "";
    const horizons = ["1W", "2W", "4W", "13W", "26W"];
    const findRow = (market, h) => (data.aggregate || []).find(r => r.target === `${market}_${h}`) || {};
    const rows = horizons.map(h => {
      const spx = findRow("SPX", h);
      const nq = findRow("NQ", h);
      const fmtRho = v => v === undefined || v === null ? "n/a" : (v >= 0 ? `+${Number(v).toFixed(3)}` : Number(v).toFixed(3));
      const fmtP = v => v === undefined || v === null ? "n/a" : Number(v).toFixed(3);
      const fmtOos = v => v === undefined || v === null ? "n/a" : `${(Number(v) * 100).toFixed(1)}%`;
      return `<tr><td>${h}</td><td class="${(spx.spearman || 0) >= 0 ? 'positive' : 'negative'}">${fmtRho(spx.spearman)}</td><td>${fmtP(spx.hac_p)}</td><td>${fmtOos(spx.oos_r2)}</td><td class="${(nq.spearman || 0) >= 0 ? 'positive' : 'negative'}">${fmtRho(nq.spearman)}</td><td>${fmtP(nq.hac_p)}</td><td>${fmtOos(nq.oos_r2)}</td></tr>`;
    }).join("");
    return `<div class="macro-research-section"><div class="decision-block-head compact"><div><span class="decision-kicker">03 · Aggregate score backtest</span><h3>Does a higher liquidity score predict higher future returns?</h3><p>Weekly observations, 2023-06 to 2026-08. ρ = rank correlation; HAC p adjusts for serial dependence; OOS R² tests chronological out-of-sample prediction.</p></div><span class="decision-evidence-badge">0% PRODUCTION WEIGHT</span></div><div class="macro-effectiveness-wrap"><table class="macro-effectiveness-table"><thead><tr><th rowspan="2">Horizon</th><th colspan="3">S&P 500</th><th colspan="3">Nasdaq-100</th></tr><tr><th>ρ</th><th>HAC p</th><th>OOS R²</th><th>ρ</th><th>HAC p</th><th>OOS R²</th></tr></thead><tbody>${rows}</tbody></table></div><p class="decision-footnote">No aggregate row passes the robustness standard. A positive return in a high-score regime is not enough; the relationship must survive dependence controls, eras and out-of-sample testing.</p></div>`;
  }

  function researchView(summary) {
    const directional = directionalRanked(summary);
    const context = contextRanked(summary);
    const strongest = strongestDirectional(summary);
    const alignment = M().layerAlignment();
    const dataset = datasetFor();
    const registry = M().state.registry || {};
    const active = M().state.active || {};
    return `<section class="decision-view-panel decision-research" data-decision-surface="research"><div class="decision-block-head"><div><span class="decision-kicker">Research</span><h2>Evidence behind the current read</h2><p>Deep evidence is grouped here first; specialist actor comparisons and the full governed research record continue below.</p></div></div>
      <details class="decision-research-group" open><summary>Positioning & actors <span>${directional.length + context.length} active conditions</span></summary><div class="decision-research-body"><div class="decision-edge-list">${directional.length ? directional.map(edgeRow).join("") : `<div class="decision-empty"><span>No active directional threshold.</span></div>`}</div>${context.length ? `<details class="decision-context"><summary>+ ${context.length} contextual signal${context.length === 1 ? "" : "s"}</summary><div class="decision-edge-list">${context.map(edgeRow).join("")}</div></details>` : ""}</div></details>
      <details class="decision-research-group"><summary>Backtests & regimes <span>${horizonLabel(M().state.horizon)} selected</span></summary><div class="decision-research-body">${strongest ? forwardHistory(strongest) : `<div class="decision-empty"><span>No active directional edge is available for forward conditional evidence.</span></div>`}<div class="decision-research-meta"><div><span>Current COT regime</span><strong>${esc(currentRegime()?.cot_state || "n/a")}</strong></div><div><span>Current macro regime</span><strong>${esc(currentRegime()?.macro_state || "n/a")}</strong></div><div><span>Combined regime</span><strong>${esc(currentRegime()?.combined_state || "n/a")}</strong></div><div><span>Historical signal count</span><strong>${integer(dataset?.historical_signal_count)}</strong></div></div></div></details>
      <details class="decision-research-group"><summary>Macro evidence <span>context / risk budget</span></summary><div class="decision-research-body"><div class="decision-research-meta"><div><span>Macro state</span><strong class="${alignment.macro.tone}">${esc(alignment.macro.label)}</strong></div><div><span>Macro score</span><strong>${alignment.macro.score === null ? "n/a" : `${Math.round(alignment.macro.score)} / 100`}</strong></div><div><span>Sentiment</span><strong class="${alignment.sentiment.tone}">${esc(alignment.sentiment.label)}</strong></div><div><span>Layer alignment</span><strong class="${alignment.tone}">${esc(alignment.label)}</strong></div></div><p>${esc(alignment.note)}</p>${macroEffectivenessSection()}</div></details>
      <details class="decision-research-group"><summary>Methodology & provenance <span>audit trail</span></summary><div class="decision-research-body"><div class="decision-research-meta"><div><span>Model version</span><strong>${esc(registry.model_version || active.model_version || state.regime?.model_version || "n/a")}</strong></div><div><span>Research generation</span><strong>${esc(M().state.current?.research_generation || state.regime?.research_generation || "n/a")}</strong></div><div><span>COT lookahead-safe</span><strong>${dataset?.methodology?.lookahead_safe_cot === false ? "NO" : "YES"}</strong></div><div><span>Macro vintage-safe</span><strong>${dataset?.methodology?.macro_vintage_safe === true ? "YES" : "NO"}</strong></div></div><p>${esc(dataset?.methodology?.cot_release_anchor || "COT availability is governed by the canonical CFTC release calendar.")}</p></div></details>
    </section>`;
  }

  function liveIntro() {
    const live = M().state.live || {};
    const integrity = String(live?.ledger?.integrity || "UNKNOWN").toUpperCase();
    return `<section class="decision-view-panel" data-decision-surface="live"><span class="decision-kicker">Live record</span><h2>Frozen prospective forecasts and realized outcomes</h2><div class="decision-live-summary"><div><span>Ledger</span><strong>${esc(integrity)}</strong></div><div><span>Forecasts</span><strong>${integer(live.forecast_count || 0)}</strong></div><div><span>Matured signals</span><strong>${integer(live.matured_signal_count || 0)}</strong></div><div><span>Historical backfill</span><strong>DISALLOWED</strong></div></div><p>Only forecasts recorded before outcomes count as live evidence. Current model estimates on Market are not retroactively entered into the live ledger.</p></section>`;
  }

  function today(summary) {
    const watches = M().thresholdWatchlist(24).filter(item => item.market === M().state.market && DIRECTIONAL_ROLES.has(item?.row?.actor_role));
    const weekBadge = watches.length ? `${watches.length} near trigger` : "Path & expiries";
    return `${overview(summary)}${fold("weekFold", "This week: path, trigger watch & expiries", "Conditional history, not predictions", `${weekPath(summary)}${comingEdge()}${expiryStrip()}`, weekBadge)}`;
  }

  function syncDataFoldBadges() {
    const cot = cotScoreRead();
    const { macro, sentiment } = M().layerAlignment();
    const modelVer = M().state.registry?.model_version || M().state.active?.model_version || state.regime?.model_version || "1.3";
    const badges = {
      chartFold: M().MARKETS[M().state.market] || "",
      positioningFold: cot.score === null ? "Score n/a" : `Score ${Math.round(cot.score)}`,
      macroFold: macro.score === null ? "Unavailable" : `${Math.round(macro.score)} / 100`,
      sentimentFold: sentiment.available ? `${capital(sentiment.label)}${sentiment.index !== null ? ` · ${Math.round(sentiment.index)}` : ""}` : capital(sentiment.label),
      methodologyFold: `v${modelVer}`
    };
    for (const [id, text] of Object.entries(badges)) {
      const summary = document.querySelector(`#${id} > summary`);
      if (!summary) continue;
      let badge = summary.querySelector(".decision-fold-badge");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "decision-fold-badge";
        summary.appendChild(badge);
      }
      badge.textContent = text;
    }
    const toggleAllBtn = document.querySelector("[data-toggle-all-folds]");
    if (toggleAllBtn) {
      const folds = [...document.querySelectorAll("details[data-fold]")];
      const allOpen = folds.length > 0 && folds.every(el => el.open);
      toggleAllBtn.setAttribute("aria-expanded", String(allOpen));
      toggleAllBtn.textContent = allOpen ? "Collapse all" : "Expand all";
    }
  }

  function buildBriefText() {
    const market = M().MARKETS[M().state.market] || M().state.market;
    const dates = M().reportDates();
    const cot = cotScoreRead();
    const { top, dir, grade } = governedMarketEdge();
    const { macro, sentiment } = M().layerAlignment();
    const h = horizonLabel(M().state.horizon);
    const rows = sortedActorRows(M().state.market).slice(0, 5);
    const lines = [
      `# COT Intelligence Brief — ${market} (${h})`,
      `Report: ${dates.report || "n/a"} | Released: ${dates.release || "n/a"}`,
      `- COT Positioning: ${capital(cot.label)} (${cot.score === null ? "n/a" : Math.round(cot.score)}/100)`,
      `- Validated ${h} Edge: ${top ? `${capital(dir.label)} ${signed(top.metric.excess_vs_baseline_pp, 2, " pp")} (${top.row.actor_label}, Grade ${grade?.grade || "D"}, N=${integer(top.metric.independent_n ?? top.metric.n)})` : "None active"}`,
      `- Macro Liquidity: ${capital(macro.label)} (${macro.score === null ? "n/a" : `${Math.round(macro.score)}/100`})`,
      `- Sentiment: ${capital(sentiment.label)}${sentiment.index !== null ? ` (${Math.round(sentiment.index)})` : ""}`,
      "",
      "Weekly Actor Moves:",
      ...rows.map(r => `- ${r.actor_label}: Net ${signed(r.net_contracts, 0)} (Δ ${signed(r.delta_net_contracts, 0)}, Pos ${percentile(r.position_percentile)}, Flow ${percentile(r.change_magnitude_percentile)})`)
    ];
    return lines.join("\n");
  }

  function exportActorCsv() {
    const rows = sortedActorRows(M().state.market);
    const dates = M().reportDates();
    const header = ["Market", "ReportDate", "Actor", "Role", "NetContracts", "DeltaNet", "DeltaLong", "DeltaShort", "PositionPercentile", "WeeklyPercentile", "NetOIPct", "DeltaNetOIPp", "LongContracts", "ShortContracts"];
    const cell = v => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const body = rows.map(r => [
      M().MARKETS[M().state.market] || M().state.market,
      dates.report || "",
      r.actor_label,
      r.actor_role,
      r.net_contracts,
      r.delta_net_contracts,
      r.delta_long_contracts,
      r.delta_short_contracts,
      r.position_percentile,
      r.change_magnitude_percentile,
      r.net_oi_pct,
      r.delta_net_oi_pp,
      r.long_contracts,
      r.short_contracts
    ].map(cell).join(","));
    const csv = [header.join(","), ...body].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cot-${M().state.market}-${dates.report || "latest"}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${M().MARKETS[M().state.market]} CSV`);
  }

  function setView(next, { push = true } = {}) {
    state.view = normalizeView(next) || "today";
    document.documentElement.dataset.cotDecisionView = state.view;
    writeUrl({ push });
    render();
  }

  function selectMarket(market, { push = true } = {}) {
    if (!M().MARKETS[market]) return;
    const button = document.querySelector(`#instrumentTabs [data-market="${market}"]`);
    if (button && market !== M().selectedMarket()) button.click();
    M().state.market = market;
    writeUrl({ push });
    render();
  }
  function selectHorizon(horizon, { push = true } = {}) {
    if (!HORIZONS.includes(horizon)) return;
    M().state.horizon = horizon;
    writeUrl({ push });
    render();
  }
  function selectFamily(family, { push = true } = {}) {
    if (!MODEL_FAMILIES.includes(family)) return;
    state.family = family;
    writeUrl({ push });
    render();
  }

  function render() {
    if (state.rendering || !M()) return;
    state.rendering = true;
    try {
      const root = mount();
      if (!M().state.current || !M().state.active || !M().state.registry) {
        return;
      }
      const summary = M().summary();
      headerMeta();
      document.documentElement.dataset.cotDecisionView = state.view;
      const content = state.view === "research" ? researchView(summary) : state.view === "live" ? liveIntro() : today(summary);
      root.innerHTML = `${navigation()}${content}`;
      if (state.view === "today") syncDataFoldBadges();
      document.getElementById("loadingOverlay")?.classList.add("done");
      writeUrl({ push: false });
      window.dispatchEvent(new CustomEvent("cot:decision-change", { detail: { market: M().state.market, horizon: M().state.horizon, view: state.view } }));
    } finally {
      state.rendering = false;
    }
  }

  function bind(root) {
    root.addEventListener("click", event => {
      const market = event.target.closest("[data-decision-market]")?.dataset.decisionMarket;
      if (market) return selectMarket(market);
      const horizon = event.target.closest("[data-decision-horizon]")?.dataset.decisionHorizon
        || event.target.closest("[data-radar-horizon]")?.dataset.radarHorizon;
      if (horizon) return selectHorizon(horizon);
      const view = event.target.closest("[data-decision-view]")?.dataset.decisionView;
      if (view) return setView(view);
      const family = event.target.closest("[data-model-family]")?.dataset.modelFamily;
      if (family) return selectFamily(family);
      const columns = event.target.closest("[data-actor-columns]");
      if (columns) {
        state.allColumns = !state.allColumns;
        columns.setAttribute("aria-pressed", String(state.allColumns));
        const table = root.querySelector(".decision-actor-table");
        if (!table) return;
        table.classList.toggle("show-all", state.allColumns);
        return table.setAttribute("aria-colcount", String(table.querySelectorAll(`.decision-cot-change-head > ${state.allColumns ? "*" : ":not(.decision-col-extra)"}`).length));
      }
      const sortBtn = event.target.closest("[data-sort-col]");
      if (sortBtn) {
        const col = sortBtn.dataset.sortCol;
        if (state.sortCol !== col) { state.sortCol = col; state.sortDir = col === "actor" ? "asc" : "desc"; }
        else if (state.sortDir === "desc") state.sortDir = "asc";
        else { state.sortCol = null; state.sortDir = "desc"; }
        render();
        const nextBtn = root.querySelector(`[data-sort-col="${CSS.escape(col)}"]`);
        nextBtn?.focus();
        announceStatus(state.sortCol ? `Sorted by ${col}, ${state.sortDir === "asc" ? "ascending" : "descending"}` : "Restored default actor order");
        return;
      }
      if (event.target.closest("[data-reset-sort]")) {
        state.sortCol = null;
        state.sortDir = "desc";
        render();
        announceStatus("Restored default actor order");
        return;
      }
      if (event.target.closest("[data-export-csv]")) return exportActorCsv();
      if (event.target.closest("[data-copy-brief]")) {
        const brief = buildBriefText();
        const btn = event.target.closest("[data-copy-brief]");
        navigator.clipboard?.writeText(brief).then(() => {
          btn.textContent = "Copied";
          showToast(`Copied ${M().MARKETS[M().state.market]} weekly brief`);
          window.setTimeout(() => { if (btn.isConnected) btn.textContent = "Copy brief"; }, 1800);
        }).catch(() => showToast("Clipboard unavailable in this context"));
        return;
      }
      const toggleAll = event.target.closest("[data-toggle-all-folds]");
      if (toggleAll) {
        const folds = [...document.querySelectorAll("details[data-fold]")];
        const expand = toggleAll.getAttribute("aria-expanded") !== "true";
        folds.forEach(details => {
          details.open = expand;
          saveFold(details.id, expand);
        });
        syncDataFoldBadges();
        if (expand) requestAnimationFrame(() => document.querySelectorAll(".js-plotly-plot").forEach(plot => window.Plotly?.Plots?.resize(plot)));
        return;
      }
      const target = document.getElementById(event.target.closest("[data-open-fold]")?.dataset.openFold || "");
      if (target) {
        target.open = true;
        saveFold(target.id, true);
        syncDataFoldBadges();
        requestAnimationFrame(() => target.querySelectorAll(".js-plotly-plot").forEach(plot => window.Plotly?.Plots?.resize(plot)));
        return target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  function bindFolds() {
    document.querySelectorAll("#dataWorkspace details[data-fold]").forEach(details => { if (state.open.has(details.id)) details.open = true; });
    document.addEventListener("toggle", event => {
      const details = event.target;
      if (!details.matches?.("details[data-fold]")) return;
      saveFold(details.id, details.open);
      syncDataFoldBadges();
      // Charts drawn while collapsed were measured at zero width.
      if (details.open) requestAnimationFrame(() => details.querySelectorAll(".js-plotly-plot").forEach(plot => window.Plotly?.Plots?.resize(plot)));
    }, true);
  }

  function observeMarket() {
    const tabs = document.getElementById("instrumentTabs");
    tabs?.addEventListener("click", event => {
      // Record the choice synchronously: bootstrap replays the URL market once
      // Plotly loads, which would otherwise undo a click made during startup.
      const clicked = event.target.closest?.("[data-market]")?.dataset.market;
      if (M().MARKETS?.[clicked]) {
        const url = new URL(window.location.href);
        url.searchParams.set("market", clicked);
        history.replaceState(history.state, "", url);
      }
      window.setTimeout(() => {
        if (!M().state.current) return; // applyInitialUrl picks up the URL market once loaded
        const market = M().selectedMarket();
        if (market !== M().state.market) {
          M().state.market = market;
          writeUrl({ push: true });
          render();
        }
      }, 0);
    });
  }

  function applyInitialUrl() {
    const initial = urlState();
    state.view = initial.view || "today";
    state.family = initial.family || "combined";
    M().state.horizon = initial.horizon || "1w";
    if (initial.market) {
      const button = document.querySelector(`#instrumentTabs [data-market="${initial.market}"]`);
      if (button && !button.classList.contains("active")) button.click();
      M().state.market = initial.market;
    } else {
      M().state.market = M().selectedMarket();
    }
    document.documentElement.dataset.cotDecisionView = state.view;
  }

  async function boot() {
    const root = mount();
    bind(root);
    bindFolds();
    if (!M()) throw new Error("Current Edge model missing");
    // Expose the requested workspace before the governed data loads. Otherwise every
    // workspace stays display:none for the whole load, leaving an empty page and
    // charts that are measured at zero width.
    document.documentElement.dataset.cotDecisionView = normalizeView(new URL(window.location.href).searchParams.get("view")) || "today";
    render();
    observeMarket();
    // The verdict and actor table only need the COT model; the 1 MB regime file
    // and macro effectiveness fill in the model estimate when they arrive.
    const extras = Promise.all([fetchRegime(), loadMacroEffectiveness()]);
    await M().load();
    applyInitialUrl();
    render();
    extras.then(render);
    window.addEventListener("popstate", () => {
      const initial = urlState();
      state.view = initial.view || "today";
      state.family = initial.family || "combined";
      M().state.horizon = initial.horizon || "1w";
      if (initial.market && initial.market !== M().selectedMarket()) document.querySelector(`#instrumentTabs [data-market="${initial.market}"]`)?.click();
      M().state.market = initial.market || M().selectedMarket();
      render();
    });
    window.addEventListener("cot:taxonomy-change", () => {
      const tax = window.__COT_REPORT_TAXONOMY__;
      if (tax?.rawPayloads && tax?.transforms) {
        const rawRegime = tax.rawPayloads.get("regime");
        if (rawRegime) state.regime = tax.transforms.regime(rawRegime);
      }
      M().reapplyTaxonomy?.();
      render();
    });
    window.addEventListener("cot:live-api-ready", () => {
      M().reapplyTaxonomy?.();
      render();
    });
    window.addEventListener("cot:intelligence-ready", render);
    window.__COT_APP_DATA_READY__?.then(render).catch(() => {});
  }

  boot().catch(error => {
    console.error("Decision-first COT command center failed to initialize.", error);
    const root = mount();
    root.innerHTML = `<div class="decision-loading"><strong>Decision layer unavailable.</strong><span>No forecast is fabricated; underlying research data remains untouched.</span></div>`;
  });
})();
