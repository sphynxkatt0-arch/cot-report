# Dashboard architecture

This is the runtime ownership contract for `worldclass_dashboard.html`. The goal is to keep one stable application shell while allowing deep analytical modules to remain independently maintainable.

## Canonical page hierarchy

`topbar` and `instrument-bar` are persistent global chrome. `#currentEdgeCommand` is the only top-level decision shell and owns the primary navigation (`Market`, `Research`, `Live Record`) plus URL state for market, horizon, view and model family. The internal `today` route remains the canonical Market route for backwards compatibility; old `data`, `chart`, `holdings` and `positioning` URLs normalize to it.

Specialist content lives in exactly one explicit workspace below that shell:

- `#dataWorkspace`: the analytical half of the Market view: chart controls, holdings history, weekly changes, positioning, macro, methodology, taxonomy, sentiment and other analytical enhancements. It is visible together with the decision shell on Market rather than behind a separate Charts & data tab. The chart fold starts open on a first visit; every other fold starts collapsed, and the viewer's open/closed choices are remembered in `localStorage` (`cot-market-open-sections`).

Report freshness has one home in the top bar: `#decisionHeaderMeta` (report and release dates, ledger state) plus the `#wcDataHealthButton` source-freshness dialog. The verdict card does not repeat a data-health chip, and the legacy `#freshnessPill` is hidden once the decision header is ready.
- `#researchWorkspace`: `#cotIntelligence` plus `#wcCrossActorPanel`. The specialist explorer is a single progressive page; it must not reintroduce a second row of Actor state / Active edges / Horizon / Actor / Cross-market / Validation tabs.
- `#liveWorkspace`: `#liveTrackRecordPanel`.

Market is rendered by `#currentEdgeCommand` plus `#dataWorkspace`. Research and Live Record remain separate specialist destinations.

## State ownership

The URL is the durable navigation contract: `market`, `horizon`, `view`, `model` and report-family parameters must survive top-level view changes. `current-edge-command.js` applies URL state first and synchronizes the instrument bar through explicit selection events. Rendering must never infer a default active DOM tab and overwrite a valid requested market during asynchronous startup.

Positioning context and directional-edge selection deliberately have different taxonomy scope. The COT score, positioning tables and actor workbench remain report-family-specific: financial markets can show either TFF or Legacy, and those positioning scores are allowed to differ. The authoritative directional edge is taxonomy-agnostic: `cot-current-state.json`, `cot-active-edges.json` and `cot-edge-registry.json` preserve an unfiltered TFF + Legacy candidate set for edge selection while exposing a report-filtered presentation set for the workbench.

Active threshold selection is horizon-specific. Each active actor row records `horizon_selections` and matching `threshold_profiles`; a threshold validated at one horizon must never be reused as the authoritative trigger at another horizon. Nested thresholds are collapsed to one evidence-best crossed condition per actor and selected horizon. The Market headline and Opportunity Scanner compare only independently validated directional conditions across report families; discovery-only conditions remain visible in Research but cannot control the authoritative headline. The Research evidence fold shows the selected condition first, then other active directional conditions and context actors with their exact selected-horizon threshold, status, uplift and independent sample.

`regime_backtest.json` is reserved for the explicitly labeled regime/model estimate family. The retired `backtest.json` nearest-analog surface must not be mounted in Market; presenting it beside the governed edge created a second incompatible "backtest" result for the same market/report selection.

## Current COT data source

For S&P 500 and Nasdaq-100, the current COT score and actor percentiles are ranked against the full CFTC history for each contract (back to 2010), as computed by `api/cot.js`. Every host uses that calculation. `bootstrap.js` waits up to 3 s for `/api/cot`; if the API is missing (GitHub Pages), failing or slow, it paints from `worldclass/cot-api-snapshot.json`, which the deploy builds from the same code with `analysis/build_cot_api_snapshot.mjs`. A late live response replaces the snapshot and every surface re-renders on `cot:live-api-ready`. A snapshot never overrides `release-status.json` freshness, because it is only as new as the deploy. The 4W score change compares with the report four releases back, matching the governed regime builder. Other markets use the static research bundle.

## Mounting rules

No feature module may `prepend()` a new application to `<main>` or insert a competing top-level dashboard after the instrument bar. Research and live modules mount directly into their named workspaces. Data enhancements mount relative to anchors already inside `#dataWorkspace`, which keeps their DOM ownership contained automatically.

`terminal-v3.js` is a retired UI owner and is intentionally not booted. Its cross-market actor analysis remains available through the standalone `cross-actor.js` module.

## Styling rules

Route visibility is controlled only at workspace level. Do not reintroduce CSS routing that individually toggles a long list of `main > ...` components with `!important`; that was the main source of visual diffusion and tab-specific page identities.

Module CSS must remain scoped beneath the module root. Research overrides in `current-edge-command.css` normalize specialist panel geometry to the shared shell without changing statistical calculations.

## Regression contract

`analysis/e2e/worldclass-cot-ux-order.spec.mjs` verifies that Market includes the analytical workbench, specialist modules have the correct parent workspace, the primary shell remains above Research, market/horizon/model state survives navigation, legacy data URLs normalize to Market, Research has no second tab bar, the report selector cannot arbitrarily change the authoritative cross-taxonomy edge, and the workbench does not mount a competing historical-backtest/decision edge. `worldclass-cot-intelligence.spec.mjs` additionally verifies that Research's selected evidence card matches Market and that a 1W threshold is not reused at 4W. `worldclass-command-center.spec.mjs` verifies that the retired duplicate command center is not mounted. The remaining Worldclass suites cover taxonomy, cross-actor research, accessibility, mobile overflow and data functionality.
