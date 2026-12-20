import { getBool, getNumber, getOptionalString, getString } from '../args.js';
import { renderHeatmapTable } from '../format.js';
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
  const levRaw = getOptionalString(flags, 'leverages');
  const leverages = levRaw
    ? levRaw
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n >= 2)
    : undefined;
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
    ...(leverages && leverages.length > 0 ? { leverages } : {}),
  });

  if (json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(renderHeatmapTable(summary));
  }
}
