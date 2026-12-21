import type { PerpAccountSummaryResponse } from '@siebly/hyperliquid-api';
import type {
  BookLevel,
  CandlePoint,
  DepthBand,
  HeatmapBucket,
  HeatmapSummary,
  OiMarketRow,
  OrderbookAnalysis,
  OrderbookWall,
  PerpMarket,
  SlippageEstimate,
  WalletLiquidationBand,
  WalletPositionRisk,
  WalletScanResult,
} from './types.js';
import {
  resolveLeverageTiers,
  tiersFromLeverages,
  type LeverageTier,
} from './leverage.js';

export function maintenanceMarginRate(maxLeverage: number): number {
  const safeMax = Math.max(2, maxLeverage);
  return 1 / (2 * safeMax);
}

/**
 * Computes isolated liquidation price for a perpetual position using Hyperliquid's
 * maintenance margin fraction (1 / (2 * maxLeverage)).
 */
export function estimateLiquidationPrice(
  entryPrice: number,
  leverage: number,
  side: 'long' | 'short',
  maxLeverage: number,
): number {
  const mmr = maintenanceMarginRate(maxLeverage);
  const clampedLev = Math.max(1, Math.min(leverage, maxLeverage));
  if (side === 'long') {
    return Math.max(0, entryPrice * (1 - 1 / clampedLev + mmr));
  }
  return entryPrice * (1 + 1 / clampedLev - mmr);
}

export interface BuildHeatmapOptions {
  market: PerpMarket;
  network: 'mainnet' | 'testnet';
  candles: CandlePoint[];
  bids: BookLevel[];
  asks: BookLevel[];
  rangePct?: number;
  bucketCount?: number;
  leverages?: number[];
  /** Leverage tiers with optional custom weights (takes precedence over leverages). */
  leverageTiers?: LeverageTier[];
  onChainPositions?: WalletPositionRisk[];
}

export function buildLiquidationHeatmap(options: BuildHeatmapOptions): HeatmapSummary {
  const { market, network, candles, bids, asks } = options;
  const markPrice = Number(market.context.markPx);
  const oraclePrice = Number(market.context.oraclePx);
  const openInterestCoins = Number(market.context.openInterest);
  const openInterestUsd = openInterestCoins * markPrice;
  const dayVolumeUsd = Number(market.context.dayNtlVlm);
  const fundingHourlyPct = Number(market.context.funding) * 100;
  const fundingAnnualPct = fundingHourlyPct * 24 * 365;
  const maxLeverage = Math.max(2, Number(market.asset.maxLeverage));

  const rangePct = Math.max(1, Math.min(50, options.rangePct ?? 8));
  const bucketCount = Math.max(8, Math.min(60, options.bucketCount ?? 24));
  const requestedTiers =
    options.leverageTiers && options.leverageTiers.length > 0
      ? options.leverageTiers
      : options.leverages
        ? tiersFromLeverages(options.leverages)
        : undefined;
  const resolved = resolveLeverageTiers(requestedTiers, maxLeverage);
  const activeLeverages = resolved.tiers.map((t) => t.leverage);

  const minPrice = markPrice * (1 - rangePct / 100);
  const maxPrice = markPrice * (1 + rangePct / 100);
  const step = (maxPrice - minPrice) / bucketCount;

  const buckets: HeatmapBucket[] = [];
  for (let i = 0; i < bucketCount; i++) {
    const lowPrice = minPrice + i * step;
    const highPrice = lowPrice + step;
    const midPrice = (lowPrice + highPrice) / 2;
    buckets.push({
      lowPrice,
      highPrice,
      midPrice,
      distancePct: ((midPrice - markPrice) / markPrice) * 100,
      longLiqUsd: 0,
      shortLiqUsd: 0,
      totalLiqUsd: 0,
      bookBidUsd: 0,
      bookAskUsd: 0,
      onChainLiqUsd: 0,
      intensity: 0,
    });
  }

  const placeInBucket = (price: number): HeatmapBucket | undefined => {
    if (price < minPrice || price > maxPrice) return undefined;
    const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((price - minPrice) / step)));
    return buckets[idx];
  };

  // Overlay live L2 order book liquidity
  for (const bid of bids) {
    const bucket = placeInBucket(bid.price);
    if (bucket) bucket.bookBidUsd += bid.notionalUsd;
  }
  for (const ask of asks) {
    const bucket = placeInBucket(ask.price);
    if (bucket) bucket.bookAskUsd += ask.notionalUsd;
  }

  // Build entry-price anchors from recent candle volume profile (or mark price fallback)
  const anchors: Array<{ price: number; weight: number }> = [];
  if (candles.length > 0) {
    const totalVol = candles.reduce((sum, c) => sum + Math.max(0.0001, c.volume), 0);
    for (const c of candles) {
      const typical = (c.high + c.low + c.close) / 3;
      anchors.push({ price: typical, weight: Math.max(0.0001, c.volume) / totalVol });
    }
  } else {
    anchors.push({ price: markPrice, weight: 1 });
  }

  // Weight leverage tiers (custom distribution when supplied, otherwise default tier weights)
  const levWeights = resolved.normalisedWeights;
  const totalLevWeight = 1;

  // Bias slightly by funding sign: positive funding indicates slightly heavier long positioning
  const fundingBias = Math.max(-0.08, Math.min(0.08, fundingHourlyPct * 8));
  const longSideOi = openInterestUsd * (0.5 + fundingBias);
  const shortSideOi = openInterestUsd * (0.5 - fundingBias);

  for (const anchor of anchors) {
    activeLeverages.forEach((lev, idx) => {
      const w = ((levWeights[idx] ?? 0.1) / totalLevWeight) * anchor.weight;

      const longLiq = estimateLiquidationPrice(anchor.price, lev, 'long', maxLeverage);
      if (longLiq < markPrice) {
        const b = placeInBucket(longLiq);
        if (b) b.longLiqUsd += longSideOi * w;
      }

      const shortLiq = estimateLiquidationPrice(anchor.price, lev, 'short', maxLeverage);
      if (shortLiq > markPrice) {
        const b = placeInBucket(shortLiq);
        if (b) b.shortLiqUsd += shortSideOi * w;
      }
    });
  }

  // Overlay exact on-chain wallet liquidation positions if supplied
  for (const pos of options.onChainPositions ?? []) {
    const b = placeInBucket(pos.liquidationPrice);
    if (b) b.onChainLiqUsd += pos.positionValueUsd;
  }

  let maxLiq = 0;
  let totalEstimatedLongLiqUsd = 0;
  let totalEstimatedShortLiqUsd = 0;
  let topLongMagnet: HeatmapBucket | null = null;
  let topShortMagnet: HeatmapBucket | null = null;

  for (const b of buckets) {
    b.totalLiqUsd = b.longLiqUsd + b.shortLiqUsd;
    totalEstimatedLongLiqUsd += b.longLiqUsd;
    totalEstimatedShortLiqUsd += b.shortLiqUsd;
    if (b.totalLiqUsd > maxLiq) maxLiq = b.totalLiqUsd;
    if (b.longLiqUsd > 0 && (!topLongMagnet || b.longLiqUsd > topLongMagnet.longLiqUsd)) {
      topLongMagnet = b;
    }
    if (b.shortLiqUsd > 0 && (!topShortMagnet || b.shortLiqUsd > topShortMagnet.shortLiqUsd)) {
      topShortMagnet = b;
    }
  }

  for (const b of buckets) {
    b.intensity = maxLiq > 0 ? b.totalLiqUsd / maxLiq : 0;
  }

  return {
    coin: market.asset.name,
    network,
    timestamp: new Date().toISOString(),
    markPrice,
    oraclePrice,
    openInterestCoins,
    openInterestUsd,
    dayVolumeUsd,
    fundingHourlyPct,
    fundingAnnualPct,
    maxLeverage,
    rangePct,
    leverages: activeLeverages,
    leverageWeights: resolved.tiers.map((t, i) => ({
      leverage: t.leverage,
      weight: Number((resolved.normalisedWeights[i] ?? 0).toFixed(6)),
    })),
    totalEstimatedLongLiqUsd,
    totalEstimatedShortLiqUsd,
    topLongMagnet,
    topShortMagnet,
    buckets,
  };
}

function simulateMarketFill(
  levels: BookLevel[],
  targetUsd: number,
  midPrice: number,
  side: 'buy' | 'sell',
): { avgPrice: number | null; slippageBps: number | null } {
  let remainingUsd = targetUsd;
  let filledCoins = 0;
  let filledUsd = 0;

  for (const level of levels) {
    if (remainingUsd <= 0) break;
    const takeUsd = Math.min(remainingUsd, level.notionalUsd);
    filledUsd += takeUsd;
    filledCoins += takeUsd / level.price;
    remainingUsd -= takeUsd;
  }

  if (remainingUsd > targetUsd * 0.001 || filledCoins <= 0) {
    return { avgPrice: null, slippageBps: null };
  }

  const avgPrice = filledUsd / filledCoins;
  const slippageBps =
    side === 'buy'
      ? ((avgPrice - midPrice) / midPrice) * 10_000
      : ((midPrice - avgPrice) / midPrice) * 10_000;
  return { avgPrice, slippageBps };
}

export function analyseOrderbook(
  coin: string,
  network: 'mainnet' | 'testnet',
  bids: BookLevel[],
  asks: BookLevel[],
): OrderbookAnalysis {
  const bestBid = bids[0]?.price ?? 0;
  const bestAsk = asks[0]?.price ?? 0;
  const midPrice = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : bestBid || bestAsk;
  const spreadUsd = bestBid > 0 && bestAsk > 0 ? bestAsk - bestBid : 0;
  const spreadBps = midPrice > 0 ? (spreadUsd / midPrice) * 10_000 : 0;

  const totalBidUsd = bids.reduce((s, b) => s + b.notionalUsd, 0);
  const totalAskUsd = asks.reduce((s, a) => s + a.notionalUsd, 0);
  const totalBook = totalBidUsd + totalAskUsd;
  const imbalancePct = totalBook > 0 ? ((totalBidUsd - totalAskUsd) / totalBook) * 100 : 0;

  const depthBands: DepthBand[] = [0.1, 0.5, 1.0, 2.0].map((bandPct) => {
    const minBid = midPrice * (1 - bandPct / 100);
    const maxAsk = midPrice * (1 + bandPct / 100);
    const bidUsd = bids.filter((b) => b.price >= minBid).reduce((s, b) => s + b.notionalUsd, 0);
    const askUsd = asks.filter((a) => a.price <= maxAsk).reduce((s, a) => s + a.notionalUsd, 0);
    const sum = bidUsd + askUsd;
    return {
      bandPct,
      bidUsd,
      askUsd,
      imbalancePct: sum > 0 ? ((bidUsd - askUsd) / sum) * 100 : 0,
    };
  });

  const meanBid = bids.length > 0 ? totalBidUsd / bids.length : 0;
  const meanAsk = asks.length > 0 ? totalAskUsd / asks.length : 0;
  const walls: OrderbookWall[] = [];

  for (const b of bids) {
    if (meanBid > 0 && b.notionalUsd >= meanBid * 2.2) {
      walls.push({
        side: 'bid',
        price: b.price,
        size: b.size,
        notionalUsd: b.notionalUsd,
        distancePct: midPrice > 0 ? ((b.price - midPrice) / midPrice) * 100 : 0,
        multipleOfMean: b.notionalUsd / meanBid,
      });
    }
  }
  for (const a of asks) {
    if (meanAsk > 0 && a.notionalUsd >= meanAsk * 2.2) {
      walls.push({
        side: 'ask',
        price: a.price,
        size: a.size,
        notionalUsd: a.notionalUsd,
        distancePct: midPrice > 0 ? ((a.price - midPrice) / midPrice) * 100 : 0,
        multipleOfMean: a.notionalUsd / meanAsk,
      });
    }
  }
  walls.sort((a, b) => b.notionalUsd - a.notionalUsd);

  const slippage: SlippageEstimate[] = [10_000, 100_000, 500_000, 1_000_000].map((notionalUsd) => {
    const buy = simulateMarketFill(asks, notionalUsd, midPrice, 'buy');
    const sell = simulateMarketFill(bids, notionalUsd, midPrice, 'sell');
    return {
      notionalUsd,
      buyAvgPrice: buy.avgPrice,
      buySlippageBps: buy.slippageBps,
      sellAvgPrice: sell.avgPrice,
      sellSlippageBps: sell.slippageBps,
    };
  });

  return {
    coin,
    network,
    timestamp: new Date().toISOString(),
    bestBid,
    bestAsk,
    midPrice,
    spreadUsd,
    spreadBps,
    totalBidUsd,
    totalAskUsd,
    imbalancePct,
    depthBands,
    walls: walls.slice(0, 10),
    slippage,
    bids,
    asks,
  };
}

export function rankOpenInterest(
  markets: PerpMarket[],
  oiCapCoins: Set<string>,
  sortBy: 'oi' | 'volume' | 'funding' | 'ratio',
  top: number,
): OiMarketRow[] {
  const rows: OiMarketRow[] = markets
    .map((m) => {
      const markPrice = Number(m.context.markPx);
      const prevDayPx = Number(m.context.prevDayPx);
      const change24hPct = prevDayPx > 0 ? ((markPrice - prevDayPx) / prevDayPx) * 100 : 0;
      const openInterestUsd = Number(m.context.openInterest) * markPrice;
      const dayVolumeUsd = Number(m.context.dayNtlVlm);
      const oiToVolumeRatio = dayVolumeUsd > 0 ? openInterestUsd / dayVolumeUsd : 0;
      const fundingHourlyPct = Number(m.context.funding) * 100;
      return {
        coin: m.asset.name,
        markPrice,
        change24hPct,
        openInterestUsd,
        dayVolumeUsd,
        oiToVolumeRatio,
        fundingHourlyPct,
        fundingAnnualPct: fundingHourlyPct * 24 * 365,
        maxLeverage: Number(m.asset.maxLeverage),
        atOiCap: oiCapCoins.has(m.asset.name),
      };
    })
    .filter((r) => Number.isFinite(r.openInterestUsd) && r.openInterestUsd > 0);

  rows.sort((a, b) => {
    if (sortBy === 'volume') return b.dayVolumeUsd - a.dayVolumeUsd;
    if (sortBy === 'funding') return Math.abs(b.fundingHourlyPct) - Math.abs(a.fundingHourlyPct);
    if (sortBy === 'ratio') return b.oiToVolumeRatio - a.oiToVolumeRatio;
    return b.openInterestUsd - a.openInterestUsd;
  });

  return rows.slice(0, Math.max(1, top));
}

export function aggregateWalletLiquidations(
  coin: string,
  network: 'mainnet' | 'testnet',
  markPrice: number,
  summaries: Array<{ wallet: string; summary: PerpAccountSummaryResponse }>,
  bucketCount = 16,
  rangePct = 20,
): WalletScanResult {
  const positions: WalletPositionRisk[] = [];

  for (const { wallet, summary } of summaries) {
    for (const item of summary.assetPositions ?? []) {
      const p = item.position;
      if (p.coin.toUpperCase() !== coin.toUpperCase()) continue;
      const size = Number(p.szi);
      const liqPrice = p.liquidationPx !== null ? Number(p.liquidationPx) : NaN;
      const entryPrice = Number(p.entryPx ?? markPrice);
      const positionValueUsd = Math.abs(Number(p.positionValue));
      const marginUsedUsd = Number(p.marginUsed);
      const unrealizedPnlUsd = Number(p.unrealizedPnl);
      const leverage = Number(p.leverage?.value ?? 1);

      if (!Number.isFinite(size) || size === 0 || !Number.isFinite(liqPrice) || liqPrice <= 0) {
        continue;
      }

      const side: 'long' | 'short' = size > 0 ? 'long' : 'short';
      const distancePct = ((liqPrice - markPrice) / markPrice) * 100;

      positions.push({
        wallet,
        coin: p.coin,
        side,
        size: Math.abs(size),
        entryPrice,
        markPrice,
        liquidationPrice: liqPrice,
        distancePct,
        positionValueUsd,
        marginUsedUsd,
        unrealizedPnlUsd,
        leverage,
      });
    }
  }

  positions.sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct));

  const minPrice = markPrice * (1 - rangePct / 100);
  const maxPrice = markPrice * (1 + rangePct / 100);
  const step = (maxPrice - minPrice) / Math.max(4, bucketCount);
  const bands: WalletLiquidationBand[] = [];
  for (let i = 0; i < Math.max(4, bucketCount); i++) {
    const lowPrice = minPrice + i * step;
    const highPrice = lowPrice + step;
    const midPrice = (lowPrice + highPrice) / 2;
    bands.push({
      lowPrice,
      highPrice,
      midPrice,
      distancePct: ((midPrice - markPrice) / markPrice) * 100,
      longCount: 0,
      shortCount: 0,
      longNotionalUsd: 0,
      shortNotionalUsd: 0,
      totalNotionalUsd: 0,
    });
  }

  let totalLongNotionalUsd = 0;
  let totalShortNotionalUsd = 0;

  for (const pos of positions) {
    if (pos.side === 'long') totalLongNotionalUsd += pos.positionValueUsd;
    else totalShortNotionalUsd += pos.positionValueUsd;

    if (pos.liquidationPrice >= minPrice && pos.liquidationPrice <= maxPrice) {
      const idx = Math.min(
        bands.length - 1,
        Math.max(0, Math.floor((pos.liquidationPrice - minPrice) / step)),
      );
      const band = bands[idx];
      if (band) {
        if (pos.side === 'long') {
          band.longCount += 1;
          band.longNotionalUsd += pos.positionValueUsd;
        } else {
          band.shortCount += 1;
          band.shortNotionalUsd += pos.positionValueUsd;
        }
        band.totalNotionalUsd = band.longNotionalUsd + band.shortNotionalUsd;
      }
    }
  }

  return {
    coin,
    network,
    timestamp: new Date().toISOString(),
    markPrice,
    walletsScanned: summaries.length,
    positionsFound: positions.length,
    totalLongNotionalUsd,
    totalShortNotionalUsd,
    nearestPositions: positions.slice(0, 12),
    bands,
  };
}
