(() => {
  "use strict";

  const FINANCIAL_MARKETS = new Set(["sp500", "nq", "vix", "rty", "dow"]);
  const METALS_MARKETS = new Set(["gold", "silver"]);
  const originalFetch = window.fetch.bind(window);
  let selectorFrame = 0;

  function requestedFinancialDataset() {
    const params = new URL(window.location.href).searchParams;
    const value = String(params.get("report") || params.get("dataset") || "tff").toLowerCase();
    return value === "legacy" ? "legacy" : "tff";
  }

  let financialDataset = requestedFinancialDataset();
  const rawPayloads = new Map();

  function datasetForMarket(market) {
    const key = String(market || "").toLowerCase();
    if (METALS_MARKETS.has(key)) return "disaggregated";
    return financialDataset;
  }

  function inferDataset(row, fallback = null) {
    const explicit = String(row?.dataset || row?.cot_dataset || row?.report_type || "").toLowerCase();
    if (["tff", "legacy", "disaggregated"].includes(explicit)) return explicit;
    const prefix = String(row?.series || fallback || "").split(":")[0]?.toLowerCase();
    return ["tff", "legacy", "disaggregated"].includes(prefix) ? prefix : null;
  }

  function inferMarket(row, fallback = null) {
    const explicit = String(row?.market || "").toLowerCase();
    if (FINANCIAL_MARKETS.has(explicit) || METALS_MARKETS.has(explicit)) return explicit;
    const parts = String(row?.series || fallback || "").split(":");
    return parts.length > 1 ? String(parts[1]).toLowerCase() : String(fallback || "").toLowerCase();
  }

  function matchesSelection(row, fallbackKey = null, fallbackMarket = null) {
    const market = inferMarket(row, fallbackMarket || fallbackKey);
    const dataset = inferDataset(row, fallbackKey);
    return !market || !dataset || dataset === datasetForMarket(market);
  }

  function filterKeyedObject(value, fallbackMarket = null) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).filter(([key, row]) => matchesSelection(row, key, fallbackMarket)));
  }

  function selectionMeta() {
    return { financial_report: financialDataset, metals_report: "disaggregated", filtered_for_presentation: true };
  }

  function transformCurrent(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const allTaxonomyActorStates = payload.actor_states || {};
    const actorStates = filterKeyedObject(allTaxonomyActorStates);
    const marketSources = Object.fromEntries(Object.entries(payload.market_sources || {}).filter(([key, row]) => {
      const market = inferMarket(row, key);
      const dataset = inferDataset(row, key);
      return !market || !dataset || dataset === datasetForMarket(market);
    }));
    return { ...payload, actor_states: actorStates, all_taxonomy_actor_states: allTaxonomyActorStates, market_sources: marketSources, presentation_selection: selectionMeta() };
  }

  function transformActive(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const allTaxonomyByMarket = payload.by_market || {};
    let total = 0;
    const byMarket = Object.fromEntries(Object.entries(payload.by_market || {}).map(([market, block]) => {
      const rows = (block?.active_thresholds || []).filter(row => matchesSelection(row, null, market));
      total += rows.length;
      return [market, { ...block, active_thresholds: rows, active_threshold_count: rows.length }];
    }));
    return { ...payload, by_market: byMarket, all_taxonomy_by_market: allTaxonomyByMarket, active_threshold_count: total, presentation_selection: selectionMeta() };
  }

  function transformRegistry(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const edges = payload.threshold_edges;
    const thresholdEdges = Array.isArray(edges)
      ? edges.filter(row => matchesSelection(row))
      : edges && typeof edges === "object" ? filterKeyedObject(edges) : edges;
    return { ...payload, threshold_edges: thresholdEdges, all_taxonomy_threshold_edges: edges, presentation_selection: selectionMeta() };
  }

  function transformRegime(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const markets = Object.fromEntries(Object.entries(payload.markets || {}).map(([market, block]) => {
      const datasets = block?.datasets || {};
      const selected = datasetForMarket(market);
      if (FINANCIAL_MARKETS.has(market) && datasets[selected]) {
        return [market, { ...block, datasets: { ...datasets, tff: datasets[selected] }, presentation_dataset: selected }];
      }
      return [market, { ...block, presentation_dataset: selected }];
    }));
    return { ...payload, markets, presentation_selection: selectionMeta() };
  }

  function liveRowMatches(row) {
    const market = inferMarket(row);
    if (!market) return true;
    const selected = datasetForMarket(market);
    const dataset = inferDataset(row);
    if (dataset) return dataset === selected;
    return METALS_MARKETS.has(market) || selected === "tff";
  }

  function transformLive(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const currentPredictions = (payload.current_predictions || []).filter(liveRowMatches);
    const edgeEvidence = payload.edge_evidence && typeof payload.edge_evidence === "object"
      ? { ...payload.edge_evidence, current_predictions: (payload.edge_evidence.current_predictions || []).filter(liveRowMatches) }
      : payload.edge_evidence;
    return { ...payload, current_predictions: currentPredictions, edge_evidence: edgeEvidence, presentation_selection: selectionMeta() };
  }

  function filterSeriesMap(value, market) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).filter(([series, row]) => matchesSelection(row, series, market)));
  }

  function transformDetail(payload) {
    if (!payload || typeof payload !== "object") return payload;
    const market = String(payload.market || "").toLowerCase();
    return {
      ...payload,
      actors: (payload.actors || []).filter(row => matchesSelection(row, null, market)),
      threshold_signals: (payload.threshold_signals || []).filter(row => matchesSelection(row, row?.series, market)),
      threshold_percentile_profiles: filterSeriesMap(payload.threshold_percentile_profiles, market),
      actor_flow_x_oi_direction: filterSeriesMap(payload.actor_flow_x_oi_direction, market),
      presentation_selection: selectionMeta()
    };
  }

  function responseWithJson(response, payload) {
    const headers = new Headers(response.headers);
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.delete("Content-Length");
    headers.delete("Content-Encoding");
    return new Response(JSON.stringify(payload), { status: response.status, statusText: response.statusText, headers });
  }

  window.fetch = async (input, init) => {
    const response = await originalFetch(input, init);
    if (!response.ok) return response;
    let pathname = "";
    try {
      const raw = typeof input === "string" ? input : input?.url;
      pathname = new URL(raw, window.location.href).pathname;
    } catch (_) {
      return response;
    }

    let key = null;
    let transform = null;
    if (/\/worldclass\/cot-current-state\.json$/.test(pathname)) { key = "current"; transform = transformCurrent; }
    else if (/\/worldclass\/cot-active-edges\.json$/.test(pathname)) { key = "active"; transform = transformActive; }
    else if (/\/worldclass\/cot-edge-registry\.json$/.test(pathname)) { key = "registry"; transform = transformRegistry; }
    else if (/\/worldclass\/regime_backtest\.json$/.test(pathname)) { key = "regime"; transform = transformRegime; }
    else if (/\/worldclass\/live-track-record\.json$/.test(pathname)) { key = "live"; transform = transformLive; }
    else if (/\/worldclass\/cot-edge-details(?:-v2)?\/([a-z0-9_-]+)\.json$/.test(pathname)) { key = `detail:${RegExp.$1}`; transform = transformDetail; }
    if (!transform) return response;

    try {
      const raw = await response.clone().json();
      if (key) rawPayloads.set(key, raw);
      return responseWithJson(response, transform(raw));
    } catch (error) {
      console.warn("Could not apply COT report taxonomy filter", pathname, error);
      return response;
    }
  };

  function activeMarket() {
    const fromModel = String(window.__COT_CURRENT_EDGE_MODEL__?.state?.market || "").toLowerCase();
    if (FINANCIAL_MARKETS.has(fromModel) || METALS_MARKETS.has(fromModel)) return fromModel;
    const fromUrl = String(new URL(window.location.href).searchParams.get("market") || "").toLowerCase();
    if (FINANCIAL_MARKETS.has(fromUrl) || METALS_MARKETS.has(fromUrl)) return fromUrl;
    return document.querySelector("#instrumentTabs [data-market].active")?.dataset?.market || "sp500";
  }

  function applyFinancialDataset(dataset, { push = true } = {}) {
    const next = dataset === "legacy" ? "legacy" : "tff";
    if (next === financialDataset) return;
    financialDataset = next;
    const url = new URL(window.location.href);
    url.searchParams.set("report", financialDataset);
    url.searchParams.delete("dataset");
    history[push ? "pushState" : "replaceState"](history.state, "", url);
    renderSelector();
    window.dispatchEvent(new CustomEvent("cot:taxonomy-change", { detail: { dataset: financialDataset } }));
  }

  function chooseDataset(dataset) {
    if (!FINANCIAL_MARKETS.has(activeMarket()) || dataset === financialDataset) return;
    applyFinancialDataset(dataset, { push: true });
  }

  function renderSelector() {
    const nav = document.querySelector(".decision-nav");
    if (!nav) return;
    const market = activeMarket();
    const mode = METALS_MARKETS.has(market) ? "disaggregated" : financialDataset;
    const renderKey = `${market}|${mode}`;
    let control = document.getElementById("reportTaxonomyControl");

    if (!control) {
      control = document.createElement("div");
      control.id = "reportTaxonomyControl";
      control.className = "report-taxonomy-control";
      control.setAttribute("aria-label", "COT report type");
      nav.insertBefore(control, nav.querySelector(".decision-horizons") || null);
    } else if (control.parentElement !== nav) {
      nav.insertBefore(control, nav.querySelector(".decision-horizons") || null);
    }

    if (control.dataset.renderKey === renderKey) return;
    control.dataset.renderKey = renderKey;

    if (METALS_MARKETS.has(market)) {
      control.dataset.marketType = "metals";
      control.innerHTML = '<span class="report-taxonomy-label">Report type</span><span class="report-taxonomy-locked" title="Gold and Silver use CFTC Disaggregated Futures Only">Disaggregated</span>';
      return;
    }

    control.dataset.marketType = "financial";
    control.innerHTML = `<span class="report-taxonomy-label">Report type</span><div class="report-taxonomy-buttons" role="group" aria-label="Financial futures COT report type"><button type="button" data-report-dataset="tff" class="${financialDataset === "tff" ? "active" : ""}" aria-pressed="${financialDataset === "tff"}">TFF</button><button type="button" data-report-dataset="legacy" class="${financialDataset === "legacy" ? "active" : ""}" aria-pressed="${financialDataset === "legacy"}">Legacy</button></div>`;
    control.querySelectorAll("[data-report-dataset]").forEach(button => {
      button.addEventListener("click", () => chooseDataset(button.dataset.reportDataset));
    });
  }

  function scheduleSelector() {
    if (selectorFrame) return;
    selectorFrame = requestAnimationFrame(() => {
      selectorFrame = 0;
      renderSelector();
    });
  }

  function canonicalizeQuery() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("dataset")) return;
    if (!url.searchParams.has("report")) url.searchParams.set("report", financialDataset);
    url.searchParams.delete("dataset");
    history.replaceState(history.state, "", url);
  }

  function bootSelector() {
    canonicalizeQuery();
    scheduleSelector();
    const observer = new MutationObserver(scheduleSelector);
    observer.observe(document.querySelector("main") || document.body, { subtree: true, childList: true });
    window.addEventListener("popstate", () => {
      const next = requestedFinancialDataset();
      if (next !== financialDataset) applyFinancialDataset(next, { push: false });
      else scheduleSelector();
    });
    window.addEventListener("cot:market-change", scheduleSelector);
  }

  window.__COT_REPORT_TAXONOMY__ = {
    get financialDataset() { return financialDataset; },
    set financialDataset(value) { financialDataset = value === "legacy" ? "legacy" : "tff"; },
    datasetForMarket,
    inferDataset,
    inferMarket,
    matchesSelection,
    setFinancialDataset: chooseDataset,
    rawPayloads,
    transforms: {
      current: transformCurrent,
      active: transformActive,
      registry: transformRegistry,
      regime: transformRegime,
      live: transformLive,
      detail: transformDetail
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bootSelector, { once: true });
  else bootSelector();
})();
