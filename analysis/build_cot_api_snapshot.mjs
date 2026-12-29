// Publishes the /api/cot payload as a static file so hosts without the
// serverless API (GitHub Pages) score the current report from the same full
// CFTC history as Vercel. Vercel also uses it when the live API is unavailable.
import { readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildCotPayload } from '../api/cot.js';

const OUTPUT = fileURLToPath(new URL('./worldclass/cot-api-snapshot.json', import.meta.url));

function contentKey(payload) {
  const markets = Object.fromEntries(Object.entries(payload?.markets || {}).map(([key, market]) => [
    key, { ...market, release: { ...(market?.release || {}), ageDays: null } },
  ]));
  return JSON.stringify({ ...payload, fetchedAt: null, snapshot: null, markets });
}

const payload = await buildCotPayload();
for (const market of ['sp500', 'nq']) {
  const history = payload.markets?.[market]?.history;
  if (!payload.latestReportDate || !history?.tff?.length || !history?.legacy?.length) {
    throw new Error(`CFTC payload is incomplete for ${market}; keeping the previous snapshot`);
  }
}

const previous = await readFile(OUTPUT, 'utf8').then(JSON.parse).catch(() => null);
if (previous && contentKey(previous) === contentKey(payload)) {
  console.log(`COT API snapshot unchanged (report ${payload.latestReportDate}); kept ${previous.fetchedAt}`);
} else {
  const snapshot = { ...payload, snapshot: { generator: 'analysis/build_cot_api_snapshot.mjs' } };
  await writeFile(`${OUTPUT}.tmp`, `${JSON.stringify(snapshot)}\n`, 'utf8');
  await rename(`${OUTPUT}.tmp`, OUTPUT);
  console.log(`Wrote COT API snapshot for report ${payload.latestReportDate}`);
}
