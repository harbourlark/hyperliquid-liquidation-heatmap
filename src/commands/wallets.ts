import { getBool, getNumber, getOptionalString, getString } from '../args.js';
import { renderWalletScanTable } from '../format.js';
import { aggregateWalletLiquidations } from '../heatmap.js';
import {
  createRestClient,
  fetchPublicLeaderboardWallets,
  fetchWalletSummaries,
  findMarket,
  loadPerpMarkets,
} from '../hyperliquid.js';

export async function runWalletsCommand(flags: Record<string, string | boolean>): Promise<void> {
  const coin = getString(flags, 'BTC', 'coin', 'c').toUpperCase();
  const walletsRaw = getOptionalString(flags, 'wallets', 'w');
  const leaderboardLimit = Math.round(getNumber(flags, 15, 'leaderboard', 'l'));
  const buckets = Math.round(getNumber(flags, 16, 'buckets', 'b'));
  const rangePct = getNumber(flags, 20, 'range', 'r');
  const testnet = getBool(flags, 'testnet');
  const json = getBool(flags, 'json');

  const client = createRestClient(testnet);
  const markets = await loadPerpMarkets(client);
  const market = findMarket(markets, coin);
  const markPrice = Number(market.context.markPx);

  let wallets: string[];
  if (walletsRaw) {
    wallets = walletsRaw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^0x[0-9a-fA-F]{40}$/.test(s));
    if (wallets.length === 0) {
      throw new Error('Provide one or more valid 0x Ethereum addresses via --wallets.');
    }
  } else {
    if (testnet) {
      throw new Error('Pass --wallets 0x... when scanning accounts on testnet.');
    }
    wallets = await fetchPublicLeaderboardWallets(Math.max(1, Math.min(50, leaderboardLimit)));
  }

  const summaries = await fetchWalletSummaries(client, wallets, 5);
  const result = aggregateWalletLiquidations(
    market.asset.name,
    testnet ? 'testnet' : 'mainnet',
    markPrice,
    summaries,
    buckets,
    rangePct,
  );

  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(renderWalletScanTable(result));
  }
}
