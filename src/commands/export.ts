import { writeFileSync } from 'node:fs';
import { getBool, getNumber, getOptionalString, getString } from '../args.js';
import { heatmapToCsv } from '../format.js';
import { analyseOrderbook, buildLiquidationHeatmap } from '../heatmap.js';
import {
  createRestClient,
  fetchRecentCandles,
  findMarket,
  loadPerpMarkets,
  parseOrderBookLevels,
} from '../hyperliquid.js';

export async function runExportCommand(flags: Record<string, string | boolean>): Promise<void> {
  const coin = getString(flags, 'BTC', 'coin', 'c').toUpperCase();
  const format = getString(flags, 'json', 'format', 'f').toLowerCase();
  const outPath = getOptionalString(flags, 'out', 'o');
  const rangePct = getNumber(flags, 8, 'range', 'r');
  const bucketCount = Math.round(getNumber(flags, 24, 'buckets', 'b'));
  const testnet = getBool(flags, 'testnet');

  const client = createRestClient(testnet);
  const markets = await loadPerpMarkets(client);
  const market = findMarket(markets, coin);
  const [candles, book] = await Promise.all([
    fetchRecentCandles(client, market.asset.name, 48),
    client.getOrderBook({ coin: market.asset.name }),
  ]);

  const { bids, asks } = book ? parseOrderBookLevels(book) : { bids: [], asks: [] };
  const network = testnet ? 'testnet' : 'mainnet';
  const heatmap = buildLiquidationHeatmap({
    market,
    network,
    candles,
    bids,
    asks,
    rangePct,
    bucketCount,
  });

  let output: string;
  if (format === 'csv') {
    output = heatmapToCsv(heatmap);
  } else {
    const orderbook = analyseOrderbook(market.asset.name, network, bids, asks);
    output = JSON.stringify({ heatmap, orderbook }, null, 2) + '\n';
  }

  if (outPath) {
    writeFileSync(outPath, output, 'utf8');
    console.log(`Exported ${market.asset.name} ${format.toUpperCase()} snapshot to ${outPath}`);
  } else {
    process.stdout.write(output);
  }
}
