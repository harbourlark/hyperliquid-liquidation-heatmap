import { getBool, getNumber, getString } from '../args.js';
import { renderOiTable } from '../format.js';
import { rankOpenInterest } from '../heatmap.js';
import { createRestClient, loadPerpMarkets } from '../hyperliquid.js';

export async function runOiCommand(flags: Record<string, string | boolean>): Promise<void> {
  const top = Math.round(getNumber(flags, 15, 'top', 'n'));
  const sortRaw = getString(flags, 'oi', 'sort', 's').toLowerCase();
  const sortBy: 'oi' | 'volume' | 'funding' | 'ratio' =
    sortRaw === 'volume' || sortRaw === 'funding' || sortRaw === 'ratio' ? sortRaw : 'oi';
  const testnet = getBool(flags, 'testnet');
  const json = getBool(flags, 'json');

  const client = createRestClient(testnet);
  const [markets, capCoins] = await Promise.all([
    loadPerpMarkets(client),
    client.getPerpsAtOpenInterestCap().catch(() => [] as string[]),
  ]);

  const rows = rankOpenInterest(markets, new Set(capCoins), sortBy, top);
  const network = testnet ? 'testnet' : 'mainnet';

  if (json) {
    console.log(JSON.stringify({ network, sortBy, count: rows.length, markets: rows }, null, 2));
  } else {
    console.log(renderOiTable(rows, network));
  }
}
