import { getBool, getOptionalString, getString } from '../args.js';
import { renderOrderbookTable } from '../format.js';
import { analyseOrderbook } from '../heatmap.js';
import {
  createRestClient,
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

export async function runOrderbookCommand(flags: Record<string, string | boolean>): Promise<void> {
  const coin = getString(flags, 'BTC', 'coin', 'c').toUpperCase();
  const nSigFigs = parseSigFigs(getOptionalString(flags, 'sig-figs'));
  const testnet = getBool(flags, 'testnet');
  const json = getBool(flags, 'json');

  const client = createRestClient(testnet);
  const markets = await loadPerpMarkets(client);
  const market = findMarket(markets, coin);

  const book = await client.getOrderBook(
    nSigFigs !== undefined
      ? { coin: market.asset.name, nSigFigs }
      : { coin: market.asset.name },
  );
  if (!book) {
    throw new Error(`No L2 order book data returned for ${market.asset.name}.`);
  }

  const { bids, asks } = parseOrderBookLevels(book);
  const analysis = analyseOrderbook(
    market.asset.name,
    testnet ? 'testnet' : 'mainnet',
    bids,
    asks,
  );

  if (json) {
    console.log(JSON.stringify(analysis, null, 2));
  } else {
    console.log(renderOrderbookTable(analysis));
  }
}
