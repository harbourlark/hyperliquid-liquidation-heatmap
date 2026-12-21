import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CLUSTER_CSV_COLUMNS,
  buildClusterExport,
  clustersToCsv,
  clustersToJson,
  csvField,
  parseClusterFormat,
} from '../src/clusters.js';
import { buildLiquidationHeatmap } from '../src/heatmap.js';
import { escapeHtml, renderHeatmapHtml } from '../src/html.js';
import { parseLeverageTiers, resolveLeverageTiers } from '../src/leverage.js';
import type { BookLevel, CandlePoint, HeatmapSummary, PerpMarket } from '../src/types.js';

function makeMarket(name: string, markPx: number, oiCoins: number, maxLeverage = 50): PerpMarket {
  return {
    index: 0,
    asset: { name, szDecimals: 4, maxLeverage } as PerpMarket['asset'],
    context: {
      markPx: String(markPx),
      oraclePx: String(markPx),
      midPx: String(markPx),
      prevDayPx: String(markPx * 0.98),
      openInterest: String(oiCoins),
      dayNtlVlm: String(oiCoins * markPx * 2),
      funding: '0.0001',
      premium: '0.0001',
      impactPxs: [String(markPx - 1), String(markPx + 1)],
    } as PerpMarket['context'],
  };
}

const candles: CandlePoint[] = [
  { time: 1, open: 99_500, high: 100_200, low: 99_200, close: 100_000, volume: 120 },
  { time: 2, open: 100_000, high: 100_800, low: 99_700, close: 100_100, volume: 180 },
];
const bids: BookLevel[] = [{ price: 98_000, size: 30, notionalUsd: 2_940_000, orders: 8 }];
const asks: BookLevel[] = [{ price: 102_000, size: 25, notionalUsd: 2_550_000, orders: 7 }];

function heatmap(extra: Partial<Parameters<typeof buildLiquidationHeatmap>[0]> = {}, coin = 'BTC'): HeatmapSummary {
  return buildLiquidationHeatmap({
    market: makeMarket(coin, 100_000, 5_000),
    network: 'mainnet',
    candles,
    bids,
    asks,
    rangePct: 10,
    bucketCount: 20,
    ...extra,
  });
}

/** Minimal RFC 4180 record parser for verifying exported CSV. */
function parseCsv(text: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field);
      records.push(row);
      row = [];
      field = '';
      i++;
    } else field += ch;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }
  return records;
}

describe('v1.1.0 leverage tier weighting', () => {
  it('parses plain leverage lists with default weights', () => {
    const tiers = parseLeverageTiers('5,10,20,50');
    assert.deepEqual(
      tiers.map((t) => t.leverage),
      [5, 10, 20, 50],
    );
    assert.ok(tiers.every((t) => !t.customWeight && t.weight > 0));
    assert.equal(parseLeverageTiers('10x, 25x')[1]?.leverage, 25);
  });

  it('parses weighted leverage lists', () => {
    const tiers = parseLeverageTiers('5:1,10:3,25:2,50:1');
    assert.deepEqual(
      tiers.map((t) => t.weight),
      [1, 3, 2, 1],
    );
    assert.ok(tiers.every((t) => t.customWeight));
  });

  it('rejects invalid leverage input', () => {
    assert.throws(() => parseLeverageTiers(''), /at least one/);
    assert.throws(() => parseLeverageTiers('5,abc'), /must be a number/);
    assert.throws(() => parseLeverageTiers('1,10'), /2x or higher/);
    assert.throws(() => parseLeverageTiers('150'), /100x or lower/);
    assert.throws(() => parseLeverageTiers('10,10'), /Duplicate/);
    assert.throws(() => parseLeverageTiers('10:0'), /greater than 0/);
    assert.throws(() => parseLeverageTiers('10:-2'), /greater than 0/);
    assert.throws(() => parseLeverageTiers('10:x'), /Weight must be a number/);
    assert.throws(() => parseLeverageTiers('5:1:2'), /Invalid leverage entry/);
    assert.throws(() => parseLeverageTiers('5:1,10'), /Mixed/);
  });

  it('normalises weights and filters tiers above market max leverage', () => {
    const resolved = resolveLeverageTiers(parseLeverageTiers('5:1,10:3,50:1,100:5'), 50);
    assert.deepEqual(
      resolved.tiers.map((t) => t.leverage),
      [5, 10, 50],
    );
    const sum = resolved.normalisedWeights.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9);
    assert.ok(Math.abs((resolved.normalisedWeights[1] ?? 0) - 3 / 5) < 1e-9);
    assert.throws(() => resolveLeverageTiers(parseLeverageTiers('100'), 20), /None of the requested/);
  });

  it('keeps default heatmap output unchanged and applies custom weights', () => {
    const base = heatmap();
    const plain = heatmap({ leverageTiers: parseLeverageTiers('5,10,20,25,40,50') });
    assert.deepEqual(
      plain.buckets.map((b) => b.totalLiqUsd),
      base.buckets.map((b) => b.totalLiqUsd),
    );
    const weightSum = base.leverageWeights.reduce((a, t) => a + t.weight, 0);
    assert.ok(Math.abs(weightSum - 1) < 1e-4);

    // 15x and 40x long liquidation levels both fall inside a +/-10% range.
    const heavy50 = heatmap({ leverageTiers: parseLeverageTiers('15:1,40:99') });
    const heavy5 = heatmap({ leverageTiers: parseLeverageTiers('15:99,40:1') });
    assert.deepEqual(heavy50.leverages, [15, 40]);
    // Heavy high leverage concentrates long liquidations closer to the mark price.
    assert.ok(heavy50.topLongMagnet && heavy5.topLongMagnet);
    assert.ok(heavy50.topLongMagnet!.midPrice > heavy5.topLongMagnet!.midPrice);
  });
});

describe('v1.1.0 structured cluster export', () => {
  it('builds clusters with distances, notionals, and cumulative OI exposure', () => {
    const summary = heatmap();
    const data = buildClusterExport(summary);
    assert.equal(data.clusters.length, 20);
    assert.equal(data.coin, 'BTC');
    for (const c of data.clusters) {
      assert.ok(Math.abs(c.distanceBps - c.distancePct * 100) < 0.02);
      assert.ok(c.cumulativeOiExposureUsd >= 0);
    }
    const below = data.clusters.filter((c) => c.priceHigh <= summary.markPrice);
    for (let i = 1; i < below.length; i++) {
      assert.ok(below[i - 1]!.cumulativeOiExposureUsd >= below[i]!.cumulativeOiExposureUsd - 0.01);
    }
    const above = data.clusters.filter((c) => c.priceLow >= summary.markPrice);
    for (let i = 1; i < above.length; i++) {
      assert.ok(above[i]!.cumulativeOiExposureUsd >= above[i - 1]!.cumulativeOiExposureUsd - 0.01);
    }
    assert.ok(data.topMagnets.some((m) => m.side === 'long'));
    assert.ok(data.topMagnets.some((m) => m.side === 'short'));

    const parsed = JSON.parse(clustersToJson(summary));
    assert.equal(parsed.clusters.length, 20);
    assert.ok(Array.isArray(parsed.leverageDistribution));
  });

  it('writes RFC 4180 CSV with CRLF endings and escaped fields', () => {
    assert.equal(csvField('plain'), 'plain');
    assert.equal(csvField('a,b'), '"a,b"');
    assert.equal(csvField('say "hi"'), '"say ""hi"""');
    assert.equal(csvField('line\nbreak'), '"line\nbreak"');

    const summary = heatmap({}, 'kPEPE,"X"');
    const csv = clustersToCsv(summary);
    assert.ok(csv.endsWith('\r\n'));
    const records = parseCsv(csv);
    assert.deepEqual(records[0], [...CLUSTER_CSV_COLUMNS]);
    assert.equal(records.length, 21);
    for (const rec of records.slice(1)) {
      assert.equal(rec.length, CLUSTER_CSV_COLUMNS.length);
      assert.equal(rec[0], 'kPEPE,"X"');
    }
    assert.ok(csv.includes('"kPEPE,""X"""'));
  });

  it('selects export format from flag or file extension', () => {
    assert.equal(parseClusterFormat(undefined, undefined), 'json');
    assert.equal(parseClusterFormat(undefined, 'out.CSV'), 'csv');
    assert.equal(parseClusterFormat('csv', 'out.json'), 'csv');
    assert.equal(parseClusterFormat('JSON', 'out.csv'), 'json');
    assert.throws(() => parseClusterFormat('xml', 'out.xml'), /Unsupported/);
  });
});

describe('v1.1.0 HTML heatmap export', () => {
  it('renders a self-contained dark-theme HTML document', () => {
    const summary = heatmap();
    const html = renderHeatmapHtml(summary);
    assert.ok(html.startsWith('<!doctype html>'));
    assert.ok(html.includes('<html lang="en-GB">'));
    assert.ok(html.trimEnd().endsWith('</html>'));
    assert.ok(html.includes('--bg:#0b0f17'));
    assert.ok(!/<script[^>]+src=/.test(html));
    assert.ok(!/<link[^>]+stylesheet/.test(html));
    assert.equal((html.match(/class="row/g) ?? []).length, summary.buckets.length);
    assert.ok(html.includes('Mark '));
    assert.ok(html.includes('Open interest'));
    assert.ok(html.includes('Funding (hourly)'));
    assert.ok(html.includes('Top magnet levels'));
    assert.ok(html.includes('data-magnet="long-1"'));
    assert.ok(html.includes('data-magnet="short-1"'));
    assert.ok(html.includes('https://docs.siebly.com/hyperliquid/'));
    const opens = (html.match(/<(section|table|tbody|thead|main|div|tr)\b/g) ?? []).length;
    const closes = (html.match(/<\/(section|table|tbody|thead|main|div|tr)>/g) ?? []).length;
    assert.equal(opens, closes);
  });

  it('escapes coin names and unsafe characters in HTML', () => {
    assert.equal(escapeHtml('<b>&"\''), '&lt;b&gt;&amp;&quot;&#39;');
    const html = renderHeatmapHtml(heatmap({}, '<script>alert(1)</script>'));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  });
});
