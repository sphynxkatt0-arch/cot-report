import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function open(page, query = '?market=sp500&view=overview') {
  await page.goto(`/worldclass_dashboard.html${query}`);
  await page.waitForFunction(() => document.documentElement.classList.contains('decision-first-ready'));
  await expect(page.locator('#currentEdgeCommand')).toBeVisible();
  await expect(page.locator('#loadingOverlay')).toBeHidden();
}

async function selectMarketWithActiveEdge(page) {
  const market = await page.evaluate(() => {
    const byMarket = window.__COT_CURRENT_EDGE_MODEL__?.state?.active?.by_market || {};
    return Object.entries(byMarket).find(([, block]) => (block?.active_thresholds || []).length > 0)?.[0] || null;
  });
  if (market) {
    await page.locator(`#instrumentTabs [data-market="${market}"]`).click();
    await expect(page).toHaveURL(new RegExp(`market=${market}`));
  }
  return market;
}

test('decision layer separates model/prospective estimates from the single historical edge headline', async ({ page }) => {
  await open(page);
  const panel = page.locator('#currentEdgeCommand');
  await expect(panel).toContainText('CURRENT MODEL ESTIMATE');
  await expect(panel).toContainText('LIVE PROSPECTIVE');
  await expect(panel).not.toContainText('ACTIVE HISTORICAL EDGE');
  await page.locator('#edgeFold > summary').click();
  await expect(page.locator('.decision-strongest')).toBeVisible();
  await expect(page.locator('#cotIntelligence')).toBeHidden();
  await expect(page.locator('#wcCommandCenter')).toBeHidden();
});

test('research positioning preserves conditional, normal, uplift and independent sample evidence', async ({ page }) => {
  await open(page);
  const market = await selectMarketWithActiveEdge(page);
  if (!market) return;

  await page.locator('[data-decision-view="research"]').click();
  const panel = page.locator('.decision-view-panel[data-decision-surface="research"]');
  await expect(panel).toContainText('Positioning & actors');
  const rows = panel.locator('.decision-edge-row');
  if (await rows.count()) {
    await expect(rows.first()).toContainText('Historical result');
    await expect(rows.first()).toContainText('Normal');
    await expect(rows.first()).toContainText('Uplift');
    await expect(rows.first()).toContainText(/N \d+/);
    await expect(rows.first()).toContainText(/pp/);
  }
});

test('research groups governed positioning, backtest, macro and provenance evidence', async ({ page }) => {
  await open(page, '?market=nq&view=research');
  const panel = page.locator('.decision-view-panel[data-decision-surface="research"]');
  await expect(panel.locator('.decision-research-group')).toHaveCount(4);
  await expect(panel).toContainText('Positioning & actors');
  await expect(panel).toContainText('Backtests & regimes');
  await expect(panel).toContainText('Macro evidence');
  await expect(panel).toContainText('Methodology & provenance');
  const backtests = panel.locator('.decision-research-group').filter({ hasText: 'Backtests & regimes' });
  await backtests.locator('summary').click();
  await expect(backtests).toContainText('Historical signal count');
  await expect(backtests).toContainText(/Current COT regime/i);
});

test('Research selected edge matches the authoritative selected-horizon Market edge', async ({ page }) => {
  for (const horizon of ['1w', '4w']) {
    await open(page, `?market=sp500&horizon=${horizon}&view=research&report=legacy`);
    await expect(page.locator('#cotResearchActiveEdges')).toBeVisible();
    const expected = await page.evaluate(() => {
      const model = window.__COT_CURRENT_EDGE_MODEL__;
      const directional = new Set(['PRIMARY_DIRECTIONAL', 'SECONDARY_DIRECTIONAL']);
      const top = model.rankedEdges(model.state.horizon, model.state.market, { validatedOnly: true })
        .find(item => directional.has(item?.row?.actor_role)) || null;
      return top ? {
        dataset: top.row.dataset,
        series: top.row.series,
        threshold: String(top.row.selected_threshold),
        status: model.evidenceStatus(top.row, top.metric),
        edge: Number(top.metric.excess_vs_baseline_pp)
      } : null;
    });

    const selected = page.locator('[data-research-edge-state="SELECTED EDGE"]');
    if (!expected) {
      await expect(selected).toHaveCount(0);
      continue;
    }
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveAttribute('data-series', expected.series);
    await expect(selected).toHaveAttribute('data-threshold', expected.threshold);
    await expect(selected).toHaveAttribute('data-horizon', horizon);
    await expect(selected).toHaveAttribute('data-dataset', expected.dataset);
    await expect(selected).toContainText(expected.status.replaceAll('_', ' '));
    const text = (await selected.innerText()).replaceAll('−', '-').replaceAll(',', '.');
    expect(text).toContain(Math.abs(expected.edge).toFixed(2));
    await expect(page.locator('#cotIntelligence')).not.toContainText('STRONGEST CURRENT DIRECTIONAL EDGE');
    const labels = await page.locator('[data-research-edge]').evaluateAll(nodes => nodes.map(node => node.dataset.researchEdgeState));
    expect(labels.every(label => ['SELECTED EDGE', 'OTHER ACTIVE CONDITION', 'CONTEXT ONLY'].includes(label))).toBeTruthy();
  }
});

test('horizon-specific threshold selection does not reuse the 1W trigger at 4W', async ({ page }) => {
  // Thresholds change with each weekly report, so assert the per-horizon rule, not fixed values.
  await open(page, '?market=sp500&horizon=1w&view=today');
  const mismatches = await page.evaluate(() => {
    const model = window.__COT_CURRENT_EDGE_MODEL__;
    const out = [];
    for (const block of Object.values(model.state.active.all_taxonomy_by_market || {})) {
      for (const row of block.active_thresholds || []) {
        for (const [horizon, selection] of Object.entries(row.horizon_selections || {})) {
          const effective = model.effectiveRow(row, horizon);
          const metric = model.metricFor(effective, horizon);
          if (Number(effective.selected_threshold) !== Number(selection.selected_threshold)
            || Math.abs(Number(metric?.excess_vs_baseline_pp) - Number(selection.excess_vs_baseline_pp)) > 1e-6) {
            out.push(`${row.series} ${horizon}`);
          }
        }
      }
    }
    return out;
  });
  expect(mismatches).toEqual([]);
});

test('research view exposes cross-market evidence only on demand', async ({ page }) => {
  await open(page, '?market=nq&view=overview');
  await expect(page.locator('#wcCrossActorPanel')).toBeHidden();
  await page.locator('[data-decision-view="research"]').click();
  await expect(page.locator('#wcCrossActorPanel')).toBeVisible();
  await expect(page.locator('#wcCrossActorPanel')).toContainText('CROSS-INSTRUMENT ACTOR TREND');
});

test('mobile decision surface stays within viewport and uses final mobile cascade', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.waitForFunction(() => document.documentElement.dataset.mobileUxReady === 'true');
  await expect(page.locator('.hero')).toBeHidden();
  const layout = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
    edge: document.querySelector('#currentEdgeCommand')?.getBoundingClientRect().width || 0
  }));
  expect(layout.scroll).toBeLessThanOrEqual(layout.viewport + 2);
  expect(layout.edge).toBeGreaterThan(layout.viewport - 30);
});

test('decision surface passes WCAG A/AA without page-level mobile overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.waitForFunction(() => document.documentElement.dataset.mobileUxReady === 'true');
  const widths = await page.evaluate(() => ({ client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client + 2);
  const results = await new AxeBuilder({ page })
    .include('#currentEdgeCommand')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('mobile day mode renders a readable light decision surface', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('cot-worldclass-theme', 'light'));
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const surface = page.locator('.decision-current');
  const colors = await surface.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color }));
  expect(colors.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(colors.color).not.toBe(colors.background);
});

test('live view never relabels historical research as prospective proof', async ({ page }) => {
  await open(page);
  await page.locator('[data-decision-view="live"]').click();
  const panel = page.locator('.decision-view-panel[data-decision-surface="live"]');
  await expect(panel).toContainText('Frozen prospective forecasts and realized outcomes');
  await expect(panel).toContainText('Only forecasts recorded before outcomes count as live evidence');
  await expect(panel).toContainText('Current model estimates on Market are not retroactively entered into the live ledger');
  await expect(panel).toContainText('DISALLOWED');
  await expect(page.locator('#liveTrackRecordPanel')).toBeVisible();
});
