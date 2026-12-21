import type { HeatmapSummary } from './types.js';

export type ClusterFormat = 'json' | 'csv';

export interface LiquidationCluster {
  bucket: number;
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  distancePct: number;
  distanceBps: number;
  side: 'long' | 'short' | 'mixed' | 'none';
  longNotionalUsd: number;
  shortNotionalUsd: number;
  totalNotionalUsd: number;
  onChainNotionalUsd: number;
  /**
   * Cumulative estimated liquidation notional between the mark price and this bucket,
   * walking outwards: long clusters below mark, short clusters above mark.
   */
  cumulativeOiExposureUsd: number;
  /** cumulativeOiExposureUsd as a percentage of total open interest notional. */
  cumulativeOiExposurePct: number;
  bookBidUsd: number;
  bookAskUsd: number;
  intensity: number;
}

export interface ClusterExport {
  coin: string;
  network: 'mainnet' | 'testnet';
  timestamp: string;
  markPrice: number;
  oraclePrice: number;
  openInterestUsd: number;
  fundingHourlyPct: number;
  fundingAnnualPct: number;
  maxLeverage: number;
  rangePct: number;
  leverageDistribution: Array<{ leverage: number; weight: number }>;
  totalEstimatedLongLiqUsd: number;
  totalEstimatedShortLiqUsd: number;
  topMagnets: Array<{
    rank: number;
    side: 'long' | 'short';
    priceMid: number;
    distancePct: number;
    distanceBps: number;
    notionalUsd: number;
  }>;
  clusters: LiquidationCluster[];
}

function round(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

function sideOf(longUsd: number, shortUsd: number): LiquidationCluster['side'] {
  if (longUsd <= 0 && shortUsd <= 0) return 'none';
  if (longUsd > 0 && shortUsd > 0) return 'mixed';
  return longUsd > 0 ? 'long' : 'short';
}

export function topMagnetLevels(
  summary: HeatmapSummary,
  perSide = 3,
): ClusterExport['topMagnets'] {
  const longs = summary.buckets
    .filter((b) => b.longLiqUsd > 0)
    .sort((a, b) => b.longLiqUsd - a.longLiqUsd)
    .slice(0, perSide)
    .map((b, i) => ({
      rank: i + 1,
      side: 'long' as const,
      priceMid: round(b.midPrice, 6),
      distancePct: round(b.distancePct, 4),
      distanceBps: round(b.distancePct * 100, 2),
      notionalUsd: round(b.longLiqUsd, 2),
    }));
  const shorts = summary.buckets
    .filter((b) => b.shortLiqUsd > 0)
    .sort((a, b) => b.shortLiqUsd - a.shortLiqUsd)
    .slice(0, perSide)
    .map((b, i) => ({
      rank: i + 1,
      side: 'short' as const,
      priceMid: round(b.midPrice, 6),
      distancePct: round(b.distancePct, 4),
      distanceBps: round(b.distancePct * 100, 2),
      notionalUsd: round(b.shortLiqUsd, 2),
    }));
  return [...shorts, ...longs];
}

export function buildClusterExport(summary: HeatmapSummary): ClusterExport {
  const n = summary.buckets.length;
  const cumulative = new Array<number>(n).fill(0);

  // Walk downwards from the mark: cumulative long liquidation exposure.
  let running = 0;
  for (let i = n - 1; i >= 0; i--) {
    const b = summary.buckets[i]!;
    if (b.lowPrice < summary.markPrice) {
      running += b.longLiqUsd;
      cumulative[i] = running;
    }
  }
  // Walk upwards from the mark: cumulative short liquidation exposure.
  running = 0;
  for (let i = 0; i < n; i++) {
    const b = summary.buckets[i]!;
    if (b.highPrice > summary.markPrice) {
      if (b.lowPrice < summary.markPrice) {
        // Band straddles the mark: report the larger side's exposure within the band.
        cumulative[i] = running + b.shortLiqUsd;
      } else {
        running += b.shortLiqUsd;
        cumulative[i] = running;
      }
    }
  }

  const clusters: LiquidationCluster[] = summary.buckets.map((b, i) => {
    const cum = cumulative[i] ?? 0;
    return {
      bucket: i + 1,
      priceLow: round(b.lowPrice, 6),
      priceHigh: round(b.highPrice, 6),
      priceMid: round(b.midPrice, 6),
      distancePct: round(b.distancePct, 4),
      distanceBps: round(b.distancePct * 100, 2),
      side: sideOf(b.longLiqUsd, b.shortLiqUsd),
      longNotionalUsd: round(b.longLiqUsd, 2),
      shortNotionalUsd: round(b.shortLiqUsd, 2),
      totalNotionalUsd: round(b.totalLiqUsd, 2),
      onChainNotionalUsd: round(b.onChainLiqUsd, 2),
      cumulativeOiExposureUsd: round(cum, 2),
      cumulativeOiExposurePct:
        summary.openInterestUsd > 0 ? round((cum / summary.openInterestUsd) * 100, 4) : 0,
      bookBidUsd: round(b.bookBidUsd, 2),
      bookAskUsd: round(b.bookAskUsd, 2),
      intensity: round(b.intensity, 4),
    };
  });

  return {
    coin: summary.coin,
    network: summary.network,
    timestamp: summary.timestamp,
    markPrice: summary.markPrice,
    oraclePrice: summary.oraclePrice,
    openInterestUsd: round(summary.openInterestUsd, 2),
    fundingHourlyPct: round(summary.fundingHourlyPct, 6),
    fundingAnnualPct: round(summary.fundingAnnualPct, 4),
    maxLeverage: summary.maxLeverage,
    rangePct: summary.rangePct,
    leverageDistribution: summary.leverageWeights,
    totalEstimatedLongLiqUsd: round(summary.totalEstimatedLongLiqUsd, 2),
    totalEstimatedShortLiqUsd: round(summary.totalEstimatedShortLiqUsd, 2),
    topMagnets: topMagnetLevels(summary),
    clusters,
  };
}

export function clustersToJson(summary: HeatmapSummary): string {
  return JSON.stringify(buildClusterExport(summary), null, 2) + '\n';
}

/** RFC 4180 field escaping: quote fields containing comma, quote, CR, or LF; double inner quotes. */
export function csvField(value: string | number): string {
  const text = typeof value === 'number' ? String(value) : value;
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export const CLUSTER_CSV_COLUMNS = [
  'coin',
  'bucket',
  'price_low',
  'price_high',
  'price_mid',
  'distance_pct',
  'distance_bps',
  'side',
  'long_notional_usd',
  'short_notional_usd',
  'total_notional_usd',
  'onchain_notional_usd',
  'cumulative_oi_exposure_usd',
  'cumulative_oi_exposure_pct',
  'book_bid_usd',
  'book_ask_usd',
  'intensity',
] as const;

export function clustersToCsv(summary: HeatmapSummary): string {
  const data = buildClusterExport(summary);
  const lines = [CLUSTER_CSV_COLUMNS.join(',')];
  for (const c of data.clusters) {
    lines.push(
      [
        csvField(data.coin),
        c.bucket,
        c.priceLow.toFixed(6),
        c.priceHigh.toFixed(6),
        c.priceMid.toFixed(6),
        c.distancePct.toFixed(4),
        c.distanceBps.toFixed(2),
        c.side,
        c.longNotionalUsd.toFixed(2),
        c.shortNotionalUsd.toFixed(2),
        c.totalNotionalUsd.toFixed(2),
        c.onChainNotionalUsd.toFixed(2),
        c.cumulativeOiExposureUsd.toFixed(2),
        c.cumulativeOiExposurePct.toFixed(4),
        c.bookBidUsd.toFixed(2),
        c.bookAskUsd.toFixed(2),
        c.intensity.toFixed(4),
      ]
        .join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

export function parseClusterFormat(raw: string | undefined, outPath: string | undefined): ClusterFormat {
  if (raw !== undefined) {
    const f = raw.toLowerCase();
    if (f === 'json' || f === 'csv') return f;
    throw new Error(`Unsupported --format "${raw}". Use json or csv.`);
  }
  if (outPath && outPath.toLowerCase().endsWith('.csv')) return 'csv';
  return 'json';
}

export function clustersToFormat(summary: HeatmapSummary, format: ClusterFormat): string {
  return format === 'csv' ? clustersToCsv(summary) : clustersToJson(summary);
}
