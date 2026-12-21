import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { getBool, getNumber, getOptionalString, getString } from '../args.js';
import { clustersToFormat, parseClusterFormat } from '../clusters.js';
import { renderHeatmapTable } from '../format.js';
import { renderHeatmapHtml } from '../html.js';
import { parseLeverageTiers, type LeverageTier } from '../leverage.js';
import { buildLiquidationHeatmap } from '../heatmap.js';
import {
  createRestClient,
  fetchRecentCandles,
  findMarket,
  loadPerpMarkets,
  parseOrderBookLevels,
} from '../hyperliquid.js';

function parseSigFigs(raw: string | undefined): 2 | 3 | 4 | 5 | undefined {
  if (raw === '2') return 2;
  if (raw === '3') return 3;
  if (raw === '4') return 4;
  if (raw === '5') return 5;
  return undefined;
}

export async function runHeatmapCommand(flags: Record<string, string | boolean>): Promise<void> {
  const coin = getString(flags, 'BTC', 'coin', 'c').toUpperCase();
  const rangePct = getNumber(flags, 8, 'range', 'r');
  const bucketCount = Math.round(getNumber(flags, 20, 'buckets', 'b'));
  const hours = Math.round(getNumber(flags, 48, 'hours'));
  const nSigFigs = parseSigFigs(getOptionalString(flags, 'sig-figs'));
  if (flags['leverages'] === true) {
    throw new Error('Missing value for --leverages. Example: --leverages 5,10,25,50 or --leverages 5:1,10:3,25:2,50:1');
  }
  const levRaw = getOptionalString(flags, 'leverages');
  const leverageTiers: LeverageTier[] | undefined = levRaw ? parseLeverageTiers(levRaw) : undefined;
  const outPath = getOptionalString(flags, 'out', 'o');
  const htmlPath = getOptionalString(flags, 'html');
  if (flags['out'] === true || flags['o'] === true) {
    throw new Error('Missing value for --out. Provide an output file path.');
  }
  if (flags['html'] === true) {
    throw new Error('Missing value for --html. Provide an output .html file path.');
  }
  const formatRaw = getOptionalString(flags, 'format', 'f');
  const clusterFormat = outPath ? parseClusterFormat(formatRaw, outPath) : undefined;
  const testnet = getBool(flags, 'testnet');
  const json = getBool(flags, 'json');

  const client = createRestClient(testnet);
  const markets = await loadPerpMarkets(client);
  const market = findMarket(markets, coin);

  const [candles, book] = await Promise.all([
    fetchRecentCandles(client, market.asset.name, hours),
    client.getOrderBook(
      nSigFigs !== undefined
        ? { coin: market.asset.name, nSigFigs }
        : { coin: market.asset.name },
    ),
  ]);

  const { bids, asks } = book ? parseOrderBookLevels(book) : { bids: [], asks: [] };
  const summary = buildLiquidationHeatmap({
    market,
    network: testnet ? 'testnet' : 'mainnet',
    candles,
    bids,
    asks,
    rangePct,
    bucketCount,
    ...(leverageTiers ? { leverageTiers } : {}),
  });

  if (json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(renderHeatmapTable(summary));
  }

  if (leverageTiers) {
    const dist = summary.leverageWeights
      .map((t) => `${t.leverage}x ${(t.weight * 100).toFixed(1)}%`)
      .join(', ');
    const skipped = leverageTiers
      .filter((t) => !summary.leverages.includes(t.leverage))
      .map((t) => `${t.leverage}x`);
    if (!json) {
      console.log(`Leverage distribution: ${dist}`);
    }
    if (skipped.length > 0) {
      console.error(
        `Note: skipped leverage tiers above the ${summary.maxLeverage}x market maximum: ${skipped.join(', ')}`,
      );
    }
  }

  if (outPath && clusterFormat) {
    writeOutputFile(outPath, clustersToFormat(summary, clusterFormat));
    console.error(
      `Exported ${summary.buckets.length} ${summary.coin} liquidation clusters to ${outPath} (${clusterFormat.toUpperCase()})`,
    );
  }

  if (htmlPath) {
    writeOutputFile(htmlPath, renderHeatmapHtml(summary));
    console.error(`Exported ${summary.coin} HTML liquidation heatmap to ${htmlPath}`);
  }
}

function writeOutputFile(path: string, contents: string): void {
  const dir = dirname(path);
  if (dir && dir !== '.') {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(path, contents, 'utf8');
}
