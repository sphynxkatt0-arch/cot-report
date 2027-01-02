/* Observatory runtime polish: native Command Palette (Cmd/Ctrl+K or /),
   keyboard navigation ([ ] markets, { } horizons), and quick-jump actions.
   Enhances navigation only; never mutates governed research calculations. */
(() => {
  "use strict";

  const MARKETS = [
    ["sp500", "S&P 500", "SPX ES equity index"],
    ["nq", "Nasdaq-100", "NQ NDX tech index"],
    ["vix", "VIX Futures", "VX volatility"],
    ["rty", "Russell 2000", "RTY small cap"],
    ["dow", "Dow Jones", "YM DJIA"],
    ["gold", "Gold", "GC XAU metals"],
    ["silver", "Silver", "SI XAG metals"]
  ];
  const HORIZONS = ["1w", "2w", "4w", "13w", "26w"];
  const FOLDS = [
    ["edgeFold", "Edge evidence & model estimates", "Strongest edge, model estimate, invalidation"],
    ["weekFold", "This week: path, trigger watch & expiries", "Weekday path, threshold watches, OPEX"],
    ["chartFold", "Chart workbench", "Holdings history, price overlay, macro overlay"],
    ["positioningFold", "Positioning regime & score breakdown", "Historical extremes, COT score weights"],
    ["macroFold", "Macro liquidity", "Fed liquidity, reserves, SOFR, real yields, credit"],
    ["sentimentFold", "Market sentiment", "Daily crowd and prediction-market mood"],
    ["methodologyFold", "Data integrity & methodology", "Model versions, actor roles, governance"]
  ];
  const DIRECTIONAL_ROLES = new Set(["PRIMARY_DIRECTIONAL", "SECONDARY_DIRECTIONAL"]);
  const esc = v => String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

  function instrumentButton(market) {
    return document.querySelector(`#instrumentTabs [data-market="${CSS.escape(market)}"]`);
  }

  function horizonButton(horizon) {
    return document.querySelector(`[data-decision-horizon="${CSS.escape(horizon)}"]`);
  }

  function currentMarketIndex() {
    const active = document.querySelector("#instrumentTabs [data-market].active");
    const index = MARKETS.findIndex(([key]) => key === active?.dataset.market);
    return index < 0 ? 0 : index;
  }

  function stepMarket(step) {
    const next = (currentMarketIndex() + step + MARKETS.length) % MARKETS.length;
    const btn = instrumentButton(MARKETS[next][0]);
    btn?.click();
    btn?.focus();
  }

  function stepHorizon(step) {
    const active = document.querySelector("[data-decision-horizon].active");
    let index = HORIZONS.indexOf(active?.dataset.decisionHorizon);
    if (index < 0) index = 0;
    const next = Math.min(Math.max(index + step, 0), HORIZONS.length - 1);
    const btn = horizonButton(HORIZONS[next]);
    btn?.click();
    btn?.focus();
  }

  function marketMetaBadge(key) {
    const model = window.__COT_CURRENT_EDGE_MODEL__;
    if (!model?.state?.current) return "";
    const h = model.state.horizon || "1w";
    const top = model.rankedEdges?.(h, key, { validatedOnly: true })?.find(item => DIRECTIONAL_ROLES.has(item?.row?.actor_role));
    if (!top) return "No edge";
    const pp = Number(top.metric?.excess_vs_baseline_pp);
    if (!Number.isFinite(pp)) return "";
    return `${pp >= 0 ? "+" : "−"}${Math.abs(pp).toFixed(2)} pp`;
  }

  function openFoldAndScroll(id) {
    const marketTab = document.querySelector('[data-decision-view="today"]');
    if (marketTab && !marketTab.classList.contains("active")) marketTab.click();
    window.setTimeout(() => {
      const target = document.getElementById(id);
      if (!target) return;
      target.open = true;
      requestAnimationFrame(() => {
        target.querySelectorAll(".js-plotly-plot").forEach(plot => window.Plotly?.Plots?.resize(plot));
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }, 60);
  }

  function buildCommands() {
    const activeMarket = document.querySelector("#instrumentTabs [data-market].active")?.dataset.market || "sp500";
    const activeHorizon = document.querySelector("[data-decision-horizon].active")?.dataset.decisionHorizon || "1w";
    const activeView = document.documentElement.dataset.cotDecisionView || "today";
    const isLight = document.documentElement.getAttribute("data-theme") === "light";

    const items = [];
    for (const [key, label, keywords] of MARKETS) {
      items.push({
        group: "Markets",
        label,
        hint: marketMetaBadge(key),
        active: key === activeMarket,
        keywords: `${label} ${key} ${keywords}`,
        run: () => instrumentButton(key)?.click()
      });
    }
    for (const [id, label, desc] of FOLDS) {
      items.push({
        group: "Sections",
        label,
        hint: "Jump",
        active: false,
        keywords: `${label} ${desc} ${id}`,
        run: () => openFoldAndScroll(id)
      });
    }
    for (const h of HORIZONS) {
      items.push({
        group: "Horizons",
        label: `${h.toUpperCase()} forward horizon`,
        hint: h === activeHorizon ? "Active" : "",
        active: h === activeHorizon,
        keywords: `${h} horizon timeframe forward`,
        run: () => {
          const marketTab = document.querySelector('[data-decision-view="today"]');
          if (marketTab && !marketTab.classList.contains("active")) marketTab.click();
          window.setTimeout(() => horizonButton(h)?.click(), 20);
        }
      });
    }
    for (const [view, label, kw] of [
      ["today", "Market view", "overview verdict scanner actors"],
      ["research", "Research view", "evidence matrix cross actor backtest"],
      ["live", "Live Record view", "prospective ledger frozen forecasts"]
    ]) {
      items.push({
        group: "Views",
        label,
        hint: view === activeView ? "Active" : "",
        active: view === activeView,
        keywords: `${label} ${kw}`,
        run: () => document.querySelector(`[data-decision-view="${view}"]`)?.click()
      });
    }
    items.push(
      {
        group: "Actions",
        label: "Copy weekly market brief",
        hint: "Markdown",
        active: false,
        keywords: "copy brief summary markdown clipboard export",
        run: () => document.querySelector("[data-copy-brief]")?.click()
      },
      {
        group: "Actions",
        label: "Export actor table as CSV",
        hint: "CSV",
        active: false,
        keywords: "export csv download table actors spreadsheet",
        run: () => document.querySelector("[data-export-csv]")?.click()
      },
      {
        group: "Actions",
        label: "Toggle all actor table columns",
        hint: "Columns",
        active: false,
        keywords: "all columns gross long short open interest",
        run: () => document.querySelector("[data-actor-columns]")?.click()
      },
      {
        group: "Actions",
        label: "Expand or collapse all sections",
        hint: "Folds",
        active: false,
        keywords: "expand collapse all folds sections open close",
        run: () => document.querySelector("[data-toggle-all-folds]")?.click()
      },
      {
        group: "Actions",
        label: isLight ? "Switch to dark theme" : "Switch to light theme",
        hint: "Theme",
        active: false,
        keywords: "theme dark light mode appearance",
        run: () => document.getElementById("themeToggle")?.click()
      }
    );
    return items;
  }

  let paletteDialog = null;
  let filteredCommands = [];
  let selectedIndex = 0;

  function ensurePalette() {
    if (paletteDialog) return paletteDialog;
    const dialog = document.createElement("dialog");
    dialog.id = "cotCommandPalette";
    dialog.className = "cot-cmd-dialog";
    dialog.setAttribute("closedby", "any");
    dialog.setAttribute("aria-labelledby", "cotCmdTitle");
    dialog.innerHTML = `
      <div class="cot-cmd-shell">
        <div class="cot-cmd-head">
          <h1 id="cotCmdTitle" class="sr-only">Command palette</h1>
          <svg class="cot-cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
          <input id="cotCmdInput" class="cot-cmd-input" type="search" placeholder="Jump to market, horizon, section, or action…" autocomplete="off" spellcheck="false" aria-label="Filter commands" autofocus />
          <form method="dialog"><button type="submit" class="cot-cmd-close" aria-label="Close command palette">Esc</button></form>
        </div>
        <div id="cotCmdList" class="cot-cmd-list" role="listbox" aria-label="Matching commands"></div>
        <div class="cot-cmd-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> select</span>
          <span><kbd>[</kbd><kbd>]</kbd> markets</span>
          <span><kbd>{</kbd><kbd>}</kbd> horizons</span>
        </div>
      </div>`;
    document.body.appendChild(dialog);

    // Fallback for browsers without native dialog closedby="any" light dismiss.
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = (e, el) => {
        const r = el.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", e => { pressedOutside = outside(e, dialog); });
      dialog.addEventListener("pointerup", e => { if (pressedOutside && outside(e, dialog)) dialog.close(); });
    }

    const input = dialog.querySelector("#cotCmdInput");
    const list = dialog.querySelector("#cotCmdList");

    input.addEventListener("input", () => {
      selectedIndex = 0;
      renderCommands(input.value);
    });

    input.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (filteredCommands.length) {
          selectedIndex = (selectedIndex + 1) % filteredCommands.length;
          syncSelection(list);
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (filteredCommands.length) {
          selectedIndex = (selectedIndex - 1 + filteredCommands.length) % filteredCommands.length;
          syncSelection(list);
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        executeCommand(selectedIndex);
      }
    });

    list.addEventListener("click", e => {
      const item = e.target.closest("[data-cmd-index]");
      if (item) executeCommand(Number(item.dataset.cmdIndex));
    });

    list.addEventListener("pointermove", e => {
      const item = e.target.closest("[data-cmd-index]");
      if (!item) return;
      const idx = Number(item.dataset.cmdIndex);
      if (idx !== selectedIndex) {
        selectedIndex = idx;
        syncSelection(list);
      }
    });

    dialog.addEventListener("close", () => {
      dialog.returnValue = "";
    });

    paletteDialog = dialog;
    return dialog;
  }

  function syncSelection(list) {
    const items = list.querySelectorAll("[data-cmd-index]");
    items.forEach((node, idx) => {
      const isSelected = idx === selectedIndex;
      node.classList.toggle("selected", isSelected);
      node.setAttribute("aria-selected", String(isSelected));
      if (isSelected) node.scrollIntoView({ block: "nearest" });
    });
  }

  function renderCommands(query = "") {
    const list = paletteDialog?.querySelector("#cotCmdList");
    if (!list) return;
    const q = query.trim().toLowerCase();
    const terms = q ? q.split(/\s+/) : [];
    const all = buildCommands();
    filteredCommands = terms.length
      ? all.filter(item => {
          const hay = `${item.group} ${item.label} ${item.keywords}`.toLowerCase();
          return terms.every(t => hay.includes(t));
        })
      : all;

    if (!filteredCommands.length) {
      list.innerHTML = `<div class="cot-cmd-empty">No matching markets, sections, or actions for "${esc(query)}".</div>`;
      return;
    }
    if (selectedIndex >= filteredCommands.length) selectedIndex = 0;

    let html = "";
    let lastGroup = "";
    filteredCommands.forEach((item, idx) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        html += `<div class="cot-cmd-group">${esc(item.group)}</div>`;
      }
      html += `<button type="button" role="option" class="cot-cmd-item${idx === selectedIndex ? " selected" : ""}${item.active ? " is-active" : ""}" data-cmd-index="${idx}" aria-selected="${idx === selectedIndex}">
        <span>${esc(item.label)}</span>
        ${item.hint ? `<small>${esc(item.hint)}</small>` : ""}
      </button>`;
    });
    list.innerHTML = html;
  }

  function executeCommand(index) {
    const cmd = filteredCommands[index];
    if (!cmd) return;
    paletteDialog?.close();
    cmd.run();
  }

  function openPalette() {
    const dialog = ensurePalette();
    const input = dialog.querySelector("#cotCmdInput");
    input.value = "";
    selectedIndex = 0;
    renderCommands("");
    if (!dialog.open) dialog.showModal();
    input.focus();
  }

  function mountTriggerButton() {
    const actions = document.querySelector(".topbar-actions");
    const themeToggle = document.getElementById("themeToggle");
    if (!actions || document.getElementById("cotCommandTrigger")) return;
    const btn = document.createElement("button");
    btn.id = "cotCommandTrigger";
    btn.type = "button";
    btn.className = "cot-cmd-trigger";
    btn.setAttribute("aria-label", "Open command palette (Ctrl+K or /)");
    btn.title = "Quick jump (Ctrl+K or /)";
    const isMac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || "");
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg><span>Jump</span><kbd>${isMac ? "⌘K" : "Ctrl K"}</kbd>`;
    btn.addEventListener("click", openPalette);
    if (themeToggle && themeToggle.parentElement === actions) actions.insertBefore(btn, themeToggle);
    else actions.appendChild(btn);
  }

  function onKeydown(event) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (paletteDialog?.open) paletteDialog.close();
      else openPalette();
      return;
    }
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    const inField = target instanceof HTMLElement
      && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    if (inField) return;

    if (event.key === "/") { event.preventDefault(); openPalette(); }
    else if (event.key === "[") { event.preventDefault(); stepMarket(-1); }
    else if (event.key === "]") { event.preventDefault(); stepMarket(1); }
    else if (event.key === "{" || event.key === "}") { event.preventDefault(); stepHorizon(event.key === "{" ? -1 : 1); }
  }

  function addHint(target, text) {
    if (!target || target.dataset.obsHint === text) return;
    target.dataset.obsHint = text;
    target.title = `${target.title ? `${target.title} · ` : ""}${text}`;
  }

  function addHints() {
    MARKETS.forEach(([market], index) => {
      const previous = MARKETS[(index - 1 + MARKETS.length) % MARKETS.length][0].toUpperCase();
      const next = MARKETS[(index + 1) % MARKETS.length][0].toUpperCase();
      addHint(instrumentButton(market), `[ prev ${previous} · ] next ${next}`);
    });
    HORIZONS.forEach((horizon, index) => {
      const previous = index > 0 ? HORIZONS[index - 1].toUpperCase() : "none";
      const next = index < HORIZONS.length - 1 ? HORIZONS[index + 1].toUpperCase() : "none";
      addHint(horizonButton(horizon), `{ prev ${previous} · } next ${next}`);
    });
  }

  function boot() {
    mountTriggerButton();
    document.addEventListener("keydown", onKeydown);
    if ("requestIdleCallback" in window) window.requestIdleCallback(addHints, { timeout: 2200 });
    else window.setTimeout(addHints, 900);
    document.documentElement.classList.add("observatory-ux-ready");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
