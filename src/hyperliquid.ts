import {
  RestClient,
  WebsocketClient,
  type Candle,
  type OrderBookResponse,
  type PerpAccountSummaryResponse,
} from '@siebly/hyperliquid-api';
import type { BookLevel, CandlePoint, PerpMarket } from './types.js';

const silentLogger = {
  trace: (): void => {},
  info: (): void => {},
  error: (): void => {},
};

const stderrLogger = {
  trace: (): void => {},
  info: (): void => {},
  error: (...params: unknown[]): void => {
    console.error(...params);
  },
};

export function createRestClient(testnet: boolean): RestClient {
  return new RestClient({ testnet });
}

export function createWebsocketClient(testnet: boolean, silent = false): WebsocketClient {
  return new WebsocketClient(
    { testnet, connectionTimeout: 10_000 },
    silent ? silentLogger : stderrLogger,
  );
}

export async function loadPerpMarkets(client: RestClient): Promise<PerpMarket[]> {
  const [meta, contexts] = await client.getPerpAssetContexts();
  const markets: PerpMarket[] = [];
  meta.universe.forEach((asset, index) => {
    const context = contexts[index];
    if (context && !asset.isDelisted) {
      markets.push({ index, asset, context });
    }
  });
  return markets;
}

export function findMarket(markets: PerpMarket[], coin: string): PerpMarket {
  const exact = markets.find((m) => m.asset.name === coin);
  if (exact) return exact;

  const lower = coin.toLowerCase();
  const matches = markets.filter((m) => m.asset.name.toLowerCase() === lower);
  if (matches.length === 1 && matches[0]) {
    return matches[0];
  }
  throw new Error(`Unknown perpetual "${coin}". Run "hl-heatmap oi --top 20" to view active markets.`);
}

export function parseOrderBookLevels(book: OrderBookResponse): {
  bids: BookLevel[];
  asks: BookLevel[];
} {
  const [rawBids = [], rawAsks = []] = book.levels;
  const parseSide = (rows: typeof rawBids): BookLevel[] => {
    const out: BookLevel[] = [];
    for (const row of rows) {
      const price = Number(row.px);
      const size = Number(row.sz);
      const orders = Number(row.n ?? 1);
      if (Number.isFinite(price) && Number.isFinite(size) && price > 0 && size > 0) {
        out.push({
          price,
          size,
          notionalUsd: price * size,
          orders: Number.isFinite(orders) ? orders : 1,
        });
      }
    }
    return out;
  };
  return { bids: parseSide(rawBids), asks: parseSide(rawAsks) };
}

export async function fetchRecentCandles(
  client: RestClient,
  coin: string,
  hours = 48,
): Promise<CandlePoint[]> {
  const endTime = Date.now();
  const startTime = endTime - hours * 3_600_000;
  const raw: Candle[] = await client.getCandles({
    coin,
    interval: '1h',
    startTime,
    endTime,
  });
  return raw
    .map((c) => ({
      time: Number(c.t),
      open: Number(c.o),
      high: Number(c.h),
      low: Number(c.l),
      close: Number(c.c),
      volume: Number(c.v),
    }))
    .filter((c) => Number.isFinite(c.close) && c.close > 0);
}

interface LeaderboardRow {
  ethAddress?: string;
  accountValue?: string;
}

interface LeaderboardPayload {
  leaderboardRows?: LeaderboardRow[];
}

export async function fetchPublicLeaderboardWallets(limit: number): Promise<string[]> {
  const response = await fetch('https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Leaderboard endpoint returned HTTP ${response.status}`);
  }
  const data = (await response.json()) as LeaderboardPayload;
  const rows = data.leaderboardRows ?? [];
  const addresses: string[] = [];
  for (const row of rows) {
    const addr = row.ethAddress?.trim();
    if (addr && /^0x[0-9a-fA-F]{40}$/.test(addr)) {
      addresses.push(addr);
      if (addresses.length >= limit) break;
    }
  }
  return addresses;
}

export async function fetchWalletSummaries(
  client: RestClient,
  wallets: string[],
  concurrency = 5,
): Promise<Array<{ wallet: string; summary: PerpAccountSummaryResponse }>> {
  const results: Array<{ wallet: string; summary: PerpAccountSummaryResponse }> = [];
  for (let i = 0; i < wallets.length; i += concurrency) {
    const batch = wallets.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      batch.map(async (wallet) => ({
        wallet,
        summary: await client.getPerpAccountSummary({ user: wallet }),
      })),
    );
    for (const item of settled) {
      if (item.status === 'fulfilled') {
        results.push(item.value);
      }
    }
  }
  return results;
}
