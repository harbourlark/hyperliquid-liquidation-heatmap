import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getBool, getNumber, getString, parseArgs } from '../src/args.js';
import { heatmapToCsv } from '../src/format.js';
import {
  aggregateWalletLiquidations,
  analyseOrderbook,
  buildLiquidationHeatmap,
  estimateLiquidationPrice,
  maintenanceMarginRate,
  rankOpenInterest,
} from '../src/heatmap.js';
import type { BookLevel, CandlePoint, PerpMarket } from '../src/types.js';

function makeMarket(name: string, markPx: number, oiCoins: number, funding = 0.0001): PerpMarket {
  return {
    index: 0,
    asset: {
      name,
      szDecimals: 4,
      maxLeverage: 50,
    } as PerpMarket['asset'],
    context: {
      markPx: String(markPx),
      oraclePx: String(markPx),
      midPx: String(markPx),
      prevDayPx: String(markPx * 0.98),
      openInterest: String(oiCoins),
      dayNtlVlm: String(oiCoins * markPx * 2),
      funding: String(funding),
      premium: '0.0001',
      impactPxs: [String(markPx - 1), String(markPx + 1)],
    } as PerpMarket['context'],
  };
}

describe('liquidation math & heatmap engine', () => {
  it('computes maintenance margin rate and long/short liquidation prices', () => {
    assert.equal(maintenanceMarginRate(50), 0.01);
    const long10x = estimateLiquidationPrice(100_000, 10, 'long', 50);
    const short10x = estimateLiquidationPrice(100_000, 10, 'short', 50);
    assert.ok(long10x > 90_000 && long10x < 92_000);
    assert.ok(short10x > 108_000 && short10x < 110_000);
  });

  it('builds a liquidation heatmap with L2 walls and identifies top magnets', () => {
    const market = makeMarket('BTC', 100_000, 5_000);
    const candles: CandlePoint[] = [
      { time: 1, open: 99_500, high: 100_200, low: 99_200, close: 100_000, volume: 120 },
      { time: 2, open: 100_000, high: 100_800, low: 99_700, close: 100_100, volume: 180 },
    ];
    const bids: BookLevel[] = [
      { price: 99_500, size: 15, notionalUsd: 1_492_500, orders: 4 },
      { price: 98_000, size: 30, notionalUsd: 2_940_000, orders: 8 },
    ];
    const asks: BookLevel[] = [
      { price: 100_500, size: 12, notionalUsd: 1_206_000, orders: 5 },
      { price: 102_000, size: 25, notionalUsd: 2_550_000, orders: 7 },
    ];

    const summary = buildLiquidationHeatmap({
      market,
      network: 'mainnet',
      candles,
      bids,
      asks,
      rangePct: 10,
      bucketCount: 20,
    });

    assert.equal(summary.coin, 'BTC');
    assert.equal(summary.buckets.length, 20);
    assert.ok(summary.totalEstimatedLongLiqUsd > 0);
    assert.ok(summary.totalEstimatedShortLiqUsd > 0);
    assert.ok(summary.topLongMagnet !== null);
    assert.ok(summary.topShortMagnet !== null);

    const csv = heatmapToCsv(summary);
    const csvLines = csv.trim().split('\n');
    assert.equal(csvLines.length, 21);
  });

  it('analyses L2 order book walls, depth bands, and market order slippage', () => {
    const bids: BookLevel[] = [
      { price: 99_990, size: 2, notionalUsd: 199_980, orders: 2 },
      { price: 99_950, size: 2, notionalUsd: 199_900, orders: 2 },
      { price: 99_900, size: 2, notionalUsd: 199_800, orders: 2 },
      { price: 99_500, size: 20, notionalUsd: 1_990_000, orders: 10 },
    ];
    const asks: BookLevel[] = [
      { price: 100_010, size: 2, notionalUsd: 200_020, orders: 2 },
      { price: 100_050, size: 2, notionalUsd: 200_100, orders: 2 },
      { price: 100_100, size: 2, notionalUsd: 200_200, orders: 2 },
      { price: 100_500, size: 15, notionalUsd: 1_507_500, orders: 9 },
    ];

    const analysis = analyseOrderbook('BTC', 'mainnet', bids, asks);
    assert.equal(analysis.midPrice, 100_000);
    assert.equal(analysis.spreadUsd, 20);
    assert.ok(analysis.walls.length >= 2);
    assert.equal(analysis.depthBands.length, 4);
    assert.ok(analysis.slippage[0]?.buySlippageBps !== null);
    assert.ok(analysis.slippage[0]?.sellSlippageBps !== null);
  });

  it('ranks open interest markets and flags OI cap coins', () => {
    const markets = [
      makeMarket('BTC', 100_000, 10_000, 0.0001),
      makeMarket('ETH', 3_000, 100_000, 0.0003),
      makeMarket('SOL', 200, 500_000, -0.0005),
    ];
    const ranked = rankOpenInterest(markets, new Set(['SOL']), 'oi', 3);
    assert.equal(ranked[0]?.coin, 'BTC');
    assert.equal(ranked[2]?.atOiCap, true);

    const byFunding = rankOpenInterest(markets, new Set(), 'funding', 3);
    assert.equal(byFunding[0]?.coin, 'SOL');
  });

  it('aggregates on-chain wallet liquidation positions into price bands', () => {
    const summaries = [
      {
        wallet: '0x1111111111111111111111111111111111111111',
        summary: {
          assetPositions: [
            {
              position: {
                coin: 'BTC',
                szi: '2.5',
                entryPx: '98000',
                liquidationPx: '92000',
                positionValue: '250000',
                marginUsed: '25000',
                unrealizedPnl: '5000',
                leverage: { type: 'cross', value: 10 },
              },
            },
          ],
        } as unknown as Parameters<typeof aggregateWalletLiquidations>[3][number]['summary'],
      },
    ];

    const scan = aggregateWalletLiquidations('BTC', 'mainnet', 100_000, summaries, 10, 15);
    assert.equal(scan.positionsFound, 1);
    assert.equal(scan.totalLongNotionalUsd, 250_000);
    assert.equal(scan.nearestPositions[0]?.side, 'long');
  });

  it('parses CLI flags accurately', () => {
    const parsed = parseArgs(['heatmap', '--coin', 'ETH', '--range=12', '--testnet', '--json']);
    assert.equal(parsed.positionals[0], 'heatmap');
    assert.equal(getString(parsed.flags, 'BTC', 'coin'), 'ETH');
    assert.equal(getNumber(parsed.flags, 8, 'range'), 12);
    assert.equal(getBool(parsed.flags, 'testnet'), true);
    assert.equal(getBool(parsed.flags, 'json'), true);
  });
});
