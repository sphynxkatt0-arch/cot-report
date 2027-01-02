(() => {
  "use strict";

  const originalFetch = window.fetch.bind(window);
  let runtimeSyntheticHtml = null;
  let runtimeSyntheticSource = null;
  let sharedMetalsResponse = null;
  let runtimeReleaseOverride = null;

  // Install the shared runtime router synchronously, before bootstrap waits on
  // base.json. Direct HTML helpers can therefore never race ahead and issue
  // their own physical metals request.
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input?.url;
    if (url && /(^|\/)worldclass\/metals\.json(?:[?#].*)?$/.test(url)) {
      if (!sharedMetalsResponse) sharedMetalsResponse = originalFetch(input, init);
      return sharedMetalsResponse.then(response => response.clone());
    }
    if (runtimeSyntheticHtml && url && /(^|\/)interactive_cot_dashboard\.html(?:[?#].*)?$/.test(url)) {
      return Promise.resolve(new Response(runtimeSyntheticHtml, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "X-COT-Data-Source": runtimeSyntheticSource || "shared-runtime"
        }
      }));
    }
    if (runtimeReleaseOverride && url && /(^|\/)worldclass\/release-status\.json(?:[?#].*)?$/.test(url)) {
      return originalFetch(input, init).then(async response => {
        if (!response.ok) return response;
        try {
          const payload = await response.json();
          const merged = mergeRuntimeReleaseStatus(payload, runtimeReleaseOverride);
          return new Response(JSON.stringify(merged), {
            status: response.status,
            statusText: response.statusText,
            headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
          });
        } catch (error) {
          console.warn("Runtime COT API release overlay failed; using tracked release status.", error);
          return response;
        }
      });
    }
    return originalFetch(input, init);
  };

  const bootstrapScript = document.currentScript;
  const scriptVersion = (() => {
    try {
      return new URL(bootstrapScript?.src || window.location.href, window.location.href).searchParams.get("v");
    } catch (_) {
      return null;
    }
  })();
  const RUNTIME_VERSION = String(window.__COT_RUNTIME_VERSION__ || scriptVersion || Date.now());
  window.__COT_RUNTIME_VERSION__ = RUNTIME_VERSION;
  window.__COT_APP_DATA_READY__ = window.__COT_APP_DATA_READY__ || new Promise(resolve => { window.__COT_RESOLVE_APP_DATA_READY__ = resolve; });
  const CONSTANTS = ["COT_DATA","PRICE_DATA","FACTOR_DATA","LIQUIDITY_DATA","MACRO_MONITOR","MACRO_LENS","METADATA","RESEARCH","MODEL_SPEC"];
  const MACRO_CORE_GROUPS = [
    ["net_liquidity_4w_change"],
    ["bank_reserves_4w_change", "bank_reserves"],
    ["sofr_iorb_spread", "effr_iorb_spread"]
  ];

  function versionedAsset(src) {
    if (/^(?:https?:)?\/\//i.test(src)) return src;
    const clean = String(src).split("?")[0].split("#")[0];
    return `${clean}?v=${encodeURIComponent(RUNTIME_VERSION)}`;
  }

  function addStylesheet(href, dataKey) {
    if (document.querySelector(`link[${dataKey}]`)) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = versionedAsset(href);
    link.setAttribute(dataKey, "1");
    document.head.appendChild(link);
  }

  function addScript(src, onload) {
    const script = document.createElement("script");
    script.src = versionedAsset(src);
    script.defer = true;
    if (onload) script.addEventListener("load", onload, { once: true });
    document.body.appendChild(script);
    return script;
  }

  function loadDeepIntelligence() {
    if (document.documentElement.dataset.cotDeepIntelligence === "loaded") return;
    document.documentElement.dataset.cotDeepIntelligence = "loaded";
    addStylesheet("worldclass/decision-system.css", "data-worldclass-decision-system");
    addScript("worldclass/decision-system.js", () => {
      addScript("worldclass/macro-control-fallback.js", () => {
        addScript("worldclass/macro-state-renderer.js", () => {
          addScript("worldclass/macro-live-sources.js");
        });
      });
    });
  }

  function scheduleDeepIntelligence() {
    const schedule = () => {
      if ("requestIdleCallback" in window) window.requestIdleCallback(loadDeepIntelligence, { timeout: 1800 });
      else window.setTimeout(loadDeepIntelligence, 900);
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
  }

  function loadEnhancements() {
    addStylesheet("worldclass/enhancements.css", "data-worldclass-enhancements");
    addStylesheet("worldclass/kpi-accent.css", "data-worldclass-kpi-accent");
    addStylesheet("worldclass/cross-actor.7ab31b9992d3.css", "data-worldclass-cross-actor");
    addStylesheet("worldclass/sentiment-panel.css", "data-worldclass-sentiment");
    addScript("worldclass/enhancements.js");
    addScript("worldclass/sentiment-panel.js");
    // The old terminal-v3 command center duplicated the canonical decision shell
    // and was permanently hidden by current-edge-command.css. Keep the useful
    // cross-actor research module, but do not boot a second top-level dashboard.
    addScript("worldclass/cross-actor.e87b9ff4c165.js");
    scheduleDeepIntelligence();
  }

  function loadApp() {
    addScript("worldclass/app.js", () => {
      window.__COT_RESOLVE_APP_DATA_READY__?.({ bootstrap: true, source: window.__COT_BOOTSTRAP_SOURCE__ || "unknown", runtimeVersion: RUNTIME_VERSION });
      loadEnhancements();
    });
  }

  function announcePlotlyReady() {
    window.dispatchEvent(new CustomEvent("cot:plotly-ready"));
    window.setTimeout(() => {
      const requestedMarket = new URL(window.location.href).searchParams.get("market");
      const requestedTab = requestedMarket
        ? document.querySelector(`#instrumentTabs [data-market="${CSS.escape(requestedMarket)}"]`)
        : null;
      (requestedTab || document.querySelector("#instrumentTabs [data-market].active"))?.click();
    }, 0);
  }

  function loadPlotlyFallback() {
    if (window.Plotly) return announcePlotlyReady();
    const cdn = addScript("https://cdn.plot.ly/plotly-2.35.2.min.js", announcePlotlyReady);
    cdn.addEventListener("error", () => console.warn("Plotly could not be loaded from local or CDN sources."), { once: true });
  }

  function loadPlotly() {
    if (window.Plotly) return announcePlotlyReady();
    const local = addScript("dashboard_template/plotly-2.35.2.min.js", announcePlotlyReady);
    local.addEventListener("error", loadPlotlyFallback, { once: true });
  }

  function schedulePlotly() {
    if ("requestIdleCallback" in window) window.requestIdleCallback(loadPlotly, { timeout: 900 });
    else window.setTimeout(loadPlotly, 80);
  }

  const hasKeys = value => value && typeof value === "object" && Object.keys(value).length > 0;
  const finiteNumber = value => {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };

  function findMetric(node, keys, depth = 0) {
    if (!node || depth > 10 || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i -= 1) {
        const found = findMetric(node[i], keys, depth + 1);
        if (found !== null) return found;
      }
      return null;
    }
    for (const key of keys) {
      if (key in node) {
        const value = finiteNumber(node[key]);
        if (value !== null) return value;
      }
    }
    for (const key of ["latest", "current", "state"]) {
      const found = findMetric(node[key], keys, depth + 1);
      if (found !== null) return found;
    }
    for (const [key, value] of Object.entries(node)) {
      if (["latest", "current", "state"].includes(key)) continue;
      const found = findMetric(value, keys, depth + 1);
      if (found !== null) return found;
    }
    return null;
  }

  function validateMacroMonitor(macro) {
    if (!hasKeys(macro)) throw new Error("runtime bundle has no MACRO_MONITOR");
    const missing = MACRO_CORE_GROUPS.filter(group => findMetric(macro, group) === null).map(group => group.join("/"));
    if (missing.length) throw new Error(`runtime MACRO_MONITOR missing core metrics: ${missing.join(", ")}`);
  }

  function validateModelSpec(spec) {
    if (!spec || typeof spec !== "object") throw new Error("runtime MODEL_SPEC is not an object");
    if (!spec.model_version) throw new Error("runtime MODEL_SPEC has no model_version");
    if (!/^[a-f0-9]{64}$/i.test(String(spec.model_spec_hash || ""))) throw new Error("runtime MODEL_SPEC has no valid SHA-256 hash");
    if (!hasKeys(spec.score_models)) throw new Error("runtime MODEL_SPEC has no score_models");
    for (const dataset of ["tff", "legacy", "disaggregated"]) {
      if (!hasKeys(spec.score_models?.[dataset]?.category_weights)) throw new Error(`runtime MODEL_SPEC has no ${dataset} category weights`);
    }
    return spec;
  }

  function validateBase(base) {
    if (!base || typeof base !== "object") throw new Error("runtime bundle is not an object");
    if (!hasKeys(base.COT_DATA)) throw new Error("runtime bundle has no COT_DATA");
    if (!hasKeys(base.PRICE_DATA)) throw new Error("runtime bundle has no PRICE_DATA");
    validateMacroMonitor(base.MACRO_MONITOR);
    validateModelSpec(base.MODEL_SPEC);
    return base;
  }

  const reportDay = value => value ? String(value).slice(0, 10) : null;
  const pct = (value, total) => Number.isFinite(value) && Number.isFinite(total) && total !== 0 ? value / total * 100 : null;

  function runtimeActorRow(actor, openInterest) {
    if (!actor) return null;
    const long = finiteNumber(actor.long);
    const short = finiteNumber(actor.short);
    const net = finiteNumber(actor.net) ?? (long !== null && short !== null ? long - short : null);
    return { long, short, net, netPctOpenInterest: pct(net, openInterest), shortPctOpenInterest: pct(short, openInterest) };
  }

  function buildRuntimeRecord(dataset, apiMarket) {
    const date = reportDay(dataset === 'legacy' ? apiMarket?.legacy?.reportDate : apiMarket?.reportDate);
    const openInterest = finiteNumber(apiMarket?.openInterest);
    if (!date || openInterest === null) return null;
    const record = { date, open_interest: openInterest, change_open_interest: finiteNumber(apiMarket?.changeOpenInterest), runtime_authority: '/api/cot' };
    const actors = dataset === "tff"
      ? {
          dealer: runtimeActorRow(apiMarket?.tff?.dealer, openInterest),
          asset_mgr: runtimeActorRow(apiMarket?.tff?.assetManager, openInterest),
          lev_money: runtimeActorRow(apiMarket?.tff?.leveragedFunds, openInterest),
          other_reportable: runtimeActorRow(apiMarket?.tff?.otherReportables, openInterest),
          non_reportable: runtimeActorRow(apiMarket?.tff?.nonReportable, openInterest)
        }
      : {
          noncommercial: runtimeActorRow(apiMarket?.legacy?.nonCommercial, openInterest),
          commercial: runtimeActorRow(apiMarket?.legacy?.commercial, openInterest),
          nonreportable: runtimeActorRow(apiMarket?.legacy?.nonReportable, openInterest)
        };
    if (dataset === "legacy" && actors.nonreportable) {
      const nr = actors.nonreportable;
      actors.total_reportable = runtimeActorRow({
        long: openInterest - nr.long,
        short: openInterest - nr.short,
        net: -nr.net
      }, openInterest);
    }
    for (const [key, actor] of Object.entries(actors)) {
      if (!actor) continue;
      record[`${key}_long`] = actor.long;
      record[`${key}_short`] = actor.short;
      record[`${key}_net`] = actor.net;
      record[`${key}_net_oi_pct`] = actor.netPctOpenInterest;
      record[`${key}_short_oi_pct`] = actor.shortPctOpenInterest;
    }
    return record;
  }

  function upsertRuntimeRecord(payload, record) {
    if (!payload || !record) return;
    const rows = Array.isArray(payload.records) ? payload.records : [];
    const byDate = new Map(rows.filter(row => row?.date).map(row => [reportDay(row.date), row]));
    byDate.set(record.date, { ...(byDate.get(record.date) || {}), ...record });
    payload.records = [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }

  function mergeLiveCotApi(base, api) {
    if (!base || !api?.markets) return base;
    for (const market of ["sp500", "nq"]) {
      const apiMarket = api.markets?.[market];
      if (!apiMarket) continue;
      for (const dataset of ["tff", "legacy"]) {
        const payload = base.COT_DATA?.[dataset]?.[market];
        if (!payload) continue;
        const history = apiMarket.history?.[dataset];
        if (Array.isArray(history) && history.length) {
          for (const record of history) upsertRuntimeRecord(payload, record);
        } else {
          upsertRuntimeRecord(payload, buildRuntimeRecord(dataset, apiMarket));
        }
      }
    }
    base.bundle_meta = { ...(base.bundle_meta || {}), runtime_cot_api: {
      latest_report_date: reportDay(api.latestReportDate),
      fetched_at: api.fetchedAt || null,
      authority: api.snapshot ? "worldclass/cot-api-snapshot.json" : "/api/cot",
      markets: Object.keys(api.markets || {})
    } };
    return base;
  }

  // One current-data owner for the workbench and decision shell. Historical
  // model estimates/immutable forecasts are not silently restamped as current.
  function applyCurrent(current) {
    const base = window.__COT_WORLDCLASS_BASE__;
    if (!base?.COT_DATA || !window.__COT_LIVE_API__?.markets) return current;
    const all = { ...(current?.all_taxonomy_actor_states || {}), ...(current?.actor_states || {}) };
    const overlaid = new Set();
    for (const market of ['sp500', 'nq']) for (const dataset of ['tff', 'legacy']) {
      const payload = base.COT_DATA[dataset]?.[market], records = payload?.records || [];
      const row = records.at(-1), prior = records.at(-2);
      if (!row?.runtime_authority) continue;
      const comparable = prior && row.prior_report_date === prior.date;
      for (const [actor, label] of Object.entries(payload.categories || {})) {
        const series = `${dataset}:${market}:${actor}`, old = all[series] || {};
        overlaid.add(series);
        const get = suffix => finiteNumber(row[`${actor}_${suffix}`]);
        const level = get('net_oi_pct'), before = comparable ? finiteNumber(prior[`${actor}_net_oi_pct`]) : null;
        const delta = level !== null && before !== null ? level - before : null;
        const dl = get('delta_long'), ds = get('delta_short'), dn = get('delta_net');
        all[series] = { ...old, series, dataset, market, actor, actor_label: old.actor_label || label,
          report_date_tuesday: row.date, release_date_friday: row.release_date || null,
          availability_at_utc: null, availability_source_type: row.release_source || 'UNVERIFIED', signal_date: row.release_date || null,
          observed_at_utc: window.__COT_LIVE_API__.fetchedAt,
          long_contracts: get('long'), short_contracts: get('short'), net_contracts: get('net'),
          open_interest: row.open_interest, long_oi_pct: pct(get('long'), row.open_interest), short_oi_pct: get('short_oi_pct'), net_oi_pct: level,
          position_percentile: get('position_percentile'), change_magnitude_percentile: get('change_percentile'),
          delta_long_contracts: dl, delta_short_contracts: ds, delta_net_contracts: dn, delta_net_oi_pp: delta,
          direction: delta === null ? 'UNAVAILABLE' : Math.abs(delta) <= 1e-12 ? 'FLAT' : delta > 0 ? 'ADD' : 'CUT',
          action_type: dl > 0 && ds < 0 ? 'LONG_ADD_SHORT_COVER' : dl < 0 && ds > 0 ? 'LONG_LIQUIDATE_SHORT_ADD' : dn > 0 ? 'NET_ADD' : dn < 0 ? 'NET_CUT' : 'FLAT',
          delta_open_interest: finiteNumber(row.change_open_interest),
          delta_open_interest_pct: comparable && prior.open_interest ? row.change_open_interest / prior.open_interest * 100 : null,
          prior_report_date: row.prior_report_date || null, runtime_authority: '/api/cot' };
      }
    }
    const selected = current?.presentation_selection?.financial_report;
    // Keep the presentation set: rows already shown plus rows the overlay
    // refreshed. all_taxonomy also holds e.g. Legacy rows for Gold and Silver.
    const shown = current?.actor_states || {};
    return { ...current, all_taxonomy_actor_states: all,
      actor_states: Object.fromEntries(Object.entries(all).filter(([series, row]) => (series in shown || overlaid.has(series))
        && (!selected || !['tff', 'legacy'].includes(row.dataset) || row.dataset === selected))) };
  }

  function scoreAt(dataset, row) {
    if (!row) return null;
    const weights = window.__COT_WORLDCLASS_BASE__?.MODEL_SPEC?.score_models?.[dataset]?.category_weights || {};
    let sum = 0, weightSum = 0;
    for (const [actor, value] of Object.entries(weights)) {
      const weight = finiteNumber(value);
      if (!weight) continue;
      const rank = finiteNumber(row[`${actor}_position_percentile`]);
      if (rank === null) return null;
      sum += weight * (rank - 50); weightSum += Math.abs(weight);
    }
    return weightSum ? Math.max(0, Math.min(100, 50 + sum / weightSum)) : null;
  }
  // Static-bundle path: the governed regime file can lag the COT bundle by several
  // releases. When cot-current-state.json carries percentiles for the newest report,
  // score that report instead of presenting the older regime score as current.
  function snapshotRegimeCurrent(dataset, market, fallback) {
    const records = window.__COT_WORLDCLASS_BASE__?.COT_DATA?.[dataset]?.[market]?.records || [];
    const latestDate = records.at(-1)?.date;
    const states = currentStateSnapshot?.actor_states || {};
    if (!latestDate || (fallback?.report_date && fallback.report_date >= latestDate)) return fallback;
    const weights = window.__COT_WORLDCLASS_BASE__?.MODEL_SPEC?.score_models?.[dataset]?.category_weights || {};
    const row = { date: latestDate };
    for (const actor of Object.keys(weights)) {
      const actorState = states[`${dataset}:${market}:${actor}`];
      if (actorState?.report_date_tuesday !== latestDate) continue;
      row[`${actor}_position_percentile`] = actorState.position_percentile;
    }
    const score = scoreAt(dataset, row);
    if (score === null) return fallback;
    const thresholds = window.__COT_WORLDCLASS_BASE__?.MODEL_SPEC?.thresholds || {};
    const cotState = score >= (thresholds.bullish ?? 60) ? 'bullish' : score <= (thresholds.bearish ?? 40) ? 'bearish' : 'neutral';
    const fourWeeksBefore = new Date(`${latestDate}T12:00:00Z`); fourWeeksBefore.setUTCDate(fourWeeksBefore.getUTCDate() - 28);
    const priorScore = fallback?.report_date === fourWeeksBefore.toISOString().slice(0, 10) ? finiteNumber(fallback.cot_score) : null;
    const release = states[`${dataset}:${market}:${Object.keys(weights)[0]}`]?.release_date_friday || null;
    return { ...fallback, report_date: latestDate, release_target_date: release, signal_date: release,
      cot_score: score, cot_state: cotState, cot_score_delta_4w: priorScore === null ? null : score - priorScore,
      extreme_count: undefined, combined_state: `${cotState} COT / ${fallback?.macro_state || 'unavailable'} macro`,
      runtime_authority: 'cot-current-state' };
  }
  function regimeCurrent(dataset, market, fallback) {
    const records = window.__COT_WORLDCLASS_BASE__?.COT_DATA?.[dataset]?.[market]?.records || [];
    const row = records.at(-1);
    if (!row?.runtime_authority) return snapshotRegimeCurrent(dataset, market, fallback);
    const score = scoreAt(dataset, row), thresholds = window.__COT_WORLDCLASS_BASE__?.MODEL_SPEC?.thresholds || {};
    const cotState = score === null ? 'unavailable' : score >= (thresholds.bullish ?? 60) ? 'bullish' : score <= (thresholds.bearish ?? 40) ? 'bearish' : 'neutral';
    // Same rule as the governed regime builder: four reports back, not 28
    // calendar days, so holiday-shifted report dates still find the prior row.
    const priorScore = scoreAt(dataset, records.at(-5));
    return { ...fallback, report_date: row.date, release_target_date: row.release_date || null,
      cot_score: score, cot_state: cotState, cot_score_delta_4w: score !== null && priorScore !== null ? score - priorScore : null,
      combined_state: `${cotState} COT / ${fallback?.macro_state || 'unavailable'} macro`, runtime_authority: '/api/cot' };
  }
  let currentStateSnapshot = null;
  function governedPercentile(dataset, market, actor, reportDate) {
    const row = currentStateSnapshot?.actor_states?.[`${dataset}:${market}:${actor}`];
    return row && (!reportDate || row.report_date_tuesday === reportDate) ? finiteNumber(row.position_percentile) : null;
  }
  window.__COT_RUNTIME_COHERENCE__ = { applyCurrent, regimeCurrent, governedPercentile };

  function buildRuntimeReleaseOverride(api) {
    const markets = {};
    for (const market of ["sp500", "nq"]) {
      const payload = api?.markets?.[market];
      const latest = reportDay(payload?.reportDate);
      if (!latest) continue;
      const sourceState = String(payload?.release?.state || "current").toLowerCase();
      const state = sourceState === "current" ? "LIVE" : sourceState === "delayed" ? "DELAYED" : sourceState === "stale" ? "STALE" : "UNVERIFIED";
      markets[market] = { state, latest_report_date: latest, age_days: payload?.release?.ageDays ?? null };
    }
    return { latest_report_date: reportDay(api?.latestReportDate), fetched_at: api?.fetchedAt || null, markets };
  }

  function mergeRuntimeReleaseStatus(payload, override) {
    const merged = { ...(payload || {}) };
    merged.market_states = { ...(merged.market_states || {}) };
    merged.markets = { ...(merged.markets || {}) };
    for (const [market, live] of Object.entries(override?.markets || {})) {
      const previousState = merged.market_states[market] || {};
      const previousMarket = merged.markets[market] || {};
      merged.market_states[market] = {
        ...previousState,
        state: live.state,
        latest_cot_report_date: live.latest_report_date,
        expected_cot_report_date: live.latest_report_date,
        runtime_authority: "/api/cot"
      };
      merged.markets[market] = {
        ...previousMarket,
        status: live.state,
        latest_report_date: live.latest_report_date,
        expected_report_date: live.latest_report_date,
        runtime_authority: "/api/cot"
      };
    }
    const dates = [merged.latest_cot_report_date, override?.latest_report_date].filter(Boolean).sort();
    if (dates.length) merged.latest_cot_report_date = dates.at(-1);
    const expectedDates = [merged.expected_cot_report_date, override?.latest_report_date].filter(Boolean).sort();
    if (expectedDates.length) merged.expected_cot_report_date = expectedDates.at(-1);
    merged.runtime_cot_api = {
      authority: "/api/cot",
      latest_report_date: override?.latest_report_date || null,
      fetched_at: override?.fetched_at || null,
      overlaid_markets: Object.keys(override?.markets || {})
    };
    return merged;
  }

  async function loadLiveCotApi() {
    const controller = new AbortController();
    // Cold serverless starts plus CFTC history downloads can exceed four
    // seconds. Keep the request alive through a normal upstream response.
    const timer = window.setTimeout(() => controller.abort(), 30000);
    try {
      // The API owns freshness with a five-minute shared cache. A unique URL
      // on every page load defeats it and forces another cold upstream fetch.
      const response = await originalFetch("/api/cot", { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(`/api/cot HTTP ${response.status}`);
      const payload = await response.json();
      if (!payload?.latestReportDate || !payload?.markets?.sp500 || !payload?.markets?.nq) throw new Error("/api/cot payload is incomplete");
      return payload;
    } finally {
      window.clearTimeout(timer);
    }
  }

  function extractEmbeddedConstant(text, name) {
    const marker = `const ${name} = `;
    const markerIndex = text.indexOf(marker);
    if (markerIndex < 0) return {};
    let cursor = markerIndex + marker.length;
    while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;
    const start = cursor;
    let depth = 0, started = false, inString = false, escaped = false;
    for (; cursor < text.length; cursor += 1) {
      const char = text[cursor];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') { inString = true; continue; }
      if (char === "{" || char === "[") { depth += 1; started = true; continue; }
      if (char === "}" || char === "]") {
        depth -= 1;
        if (started && depth === 0) return JSON.parse(text.slice(start, cursor + 1));
      }
    }
    throw new Error(`embedded constant ${name} is truncated`);
  }

  async function loadCompactBase() {
    const response = await originalFetch(versionedAsset("worldclass/base.json"));
    if (!response.ok) throw new Error(`base.json HTTP ${response.status}`);
    const text = await response.text();
    if (!text.trim()) throw new Error("base.json is empty");
    return validateBase(JSON.parse(text));
  }

  async function loadRuntimeModelSpec() {
    const response = await originalFetch(versionedAsset("worldclass/model-spec.json"));
    if (!response.ok) throw new Error(`model-spec.json HTTP ${response.status}`);
    const text = await response.text();
    if (!text.trim()) throw new Error("model-spec.json is empty");
    return validateModelSpec(JSON.parse(text));
  }

  async function loadLegacyBase() {
    const [legacyResponse, modelSpec] = await Promise.all([
      originalFetch(`interactive_cot_dashboard.html?v=${Date.now()}`, { cache: "no-store" }),
      loadRuntimeModelSpec()
    ]);
    if (!legacyResponse.ok) throw new Error(`interactive dashboard HTTP ${legacyResponse.status}`);
    const text = await legacyResponse.text();
    const base = Object.fromEntries(CONSTANTS.filter(name => name !== "MODEL_SPEC").map(name => [name, extractEmbeddedConstant(text, name)]));
    base.MODEL_SPEC = modelSpec;
    base.bundle_meta = {
      source: "legacy-html-runtime-recovery",
      source_html_bytes: text.length,
      recovered_at_utc: new Date().toISOString(),
      macro_core_contract: "PASS",
      model_version: modelSpec.model_version,
      model_spec_hash: modelSpec.model_spec_hash
    };
    return validateBase(base);
  }

  function installSharedBase(base, source) {
    window.__COT_WORLDCLASS_BASE__ = base;
    window.__COT_BOOTSTRAP_SOURCE__ = source;
    runtimeSyntheticSource = source;
    runtimeSyntheticHtml = CONSTANTS.map(name => `const ${name} = ${JSON.stringify(base[name] || {})};`).join("\n");
  }

  function exposeRecoveryState(error) {
    window.__COT_BOOTSTRAP_SOURCE__ = "legacy-app-direct";
    window.__COT_BOOTSTRAP_ERROR__ = String(error?.message || error || "runtime data unavailable");
    console.error("Both compact and legacy shared-data bootstrap failed; app.js will surface a hard data/model contract error rather than inventing a neutral score.", error);
  }

  async function loadCurrentStateSnapshot() {
    const response = await originalFetch(versionedAsset("worldclass/cot-current-state.json"));
    if (!response.ok) throw new Error(`cot-current-state.json HTTP ${response.status}`);
    currentStateSnapshot = await response.json();
  }

  // Static hosts such as GitHub Pages have no serverless API. The deploy
  // publishes the same payload, so they score the current report from the same
  // full CFTC history as /api/cot.
  async function loadPublishedCotApi() {
    const response = await originalFetch(versionedAsset("worldclass/cot-api-snapshot.json"));
    if (!response.ok) throw new Error(`cot-api-snapshot.json HTTP ${response.status}`);
    const payload = await response.json();
    if (!payload?.latestReportDate || !payload?.markets?.sp500 || !payload?.markets?.nq) throw new Error("cot-api-snapshot.json is incomplete");
    return { ...payload, snapshot: payload.snapshot || { generator: "unknown" } };
  }

  function useCotApi(base, api) {
    window.__COT_LIVE_API__ = api;
    // A published snapshot is only as new as the deploy, so release-status.json
    // keeps the freshness verdict; only the live API may override it.
    runtimeReleaseOverride = api.snapshot ? null : buildRuntimeReleaseOverride(api);
    mergeLiveCotApi(base, api);
  }

  function applyLiveApiOverlay(base, liveApi) {
    if (!base || !liveApi) return;
    useCotApi(base, liveApi);
    installSharedBase(base, window.__COT_BOOTSTRAP_SOURCE__ || "compact-base");
    window.dispatchEvent(new CustomEvent("cot:live-api-ready", { detail: { liveApi } }));
  }

  async function boot() {
    const snapshotPromise = loadCurrentStateSnapshot().catch(error => {
      console.warn("Current COT state snapshot unavailable; governed scores use the regime file only.", error);
    });
    const liveApiPromise = loadLiveCotApi().catch(error => {
      console.warn("Live /api/cot unavailable; using the published CFTC snapshot.", error);
      return null;
    });
    // Never stall initial paint for 30s on a cold /api/cot function. Warm responses
    // take about 2s, so wait up to 3s, then paint from the published snapshot;
    // later live responses are overlaid and every surface re-renders on
    // cot:live-api-ready.
    const fastLiveApi = Promise.race([
      liveApiPromise,
      new Promise(resolve => window.setTimeout(() => resolve(null), 3000))
    ]).then(api => api || loadPublishedCotApi().catch(error => {
      console.warn("Published CFTC snapshot unavailable; retaining validated static COT bundle.", error);
      return null;
    }));
    let loadedBase = null;
    try {
      const base = await loadCompactBase();
      loadedBase = base;
      const liveApi = await fastLiveApi;
      if (liveApi) useCotApi(base, liveApi);
      await snapshotPromise;
      installSharedBase(base, "compact-base");
    } catch (compactError) {
      console.warn("Compact data bundle incomplete; recovering from tracked legacy dashboard.", compactError);
      try {
        const base = await loadLegacyBase();
        loadedBase = base;
        const liveApi = await fastLiveApi;
        if (liveApi) useCotApi(base, liveApi);
        await snapshotPromise;
        installSharedBase(base, "legacy-html-runtime-recovery");
        console.info("Recovered COT, price and macro data with canonical model metadata.");
      } catch (legacyError) {
        exposeRecoveryState(legacyError);
      }
    }
    loadApp();
    schedulePlotly();
    const awaitingLiveApi = () => !window.__COT_LIVE_API__ || Boolean(window.__COT_LIVE_API__.snapshot);
    if (loadedBase && awaitingLiveApi()) {
      liveApiPromise.then(lateApi => {
        if (lateApi && awaitingLiveApi()) applyLiveApiOverlay(loadedBase, lateApi);
      });
    }
  }

  boot();
})();
