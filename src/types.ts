import type { PerpAsset, PerpAssetContext } from '@siebly/hyperliquid-api';

export interface PerpMarket {
  index: number;
  asset: PerpAsset;
  context: PerpAssetContext;
}

export interface BookLevel {
  price: number;
  size: number;
  notionalUsd: number;
  orders: number;
}

export interface CandlePoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface HeatmapBucket {
  lowPrice: number;
  highPrice: number;
  midPrice: number;
  distancePct: number;
  longLiqUsd: number;
  shortLiqUsd: number;
  totalLiqUsd: number;
  bookBidUsd: number;
  bookAskUsd: number;
  onChainLiqUsd: number;
  intensity: number;
}

export interface HeatmapSummary {
  coin: string;
  network: 'mainnet' | 'testnet';
  timestamp: string;
  markPrice: number;
  oraclePrice: number;
  openInterestCoins: number;
  openInterestUsd: number;
  dayVolumeUsd: number;
  fundingHourlyPct: number;
  fundingAnnualPct: number;
  maxLeverage: number;
  rangePct: number;
  leverages: number[];
  /** Normalised share of modelled open interest per leverage tier (weights sum to 1). */
  leverageWeights: Array<{ leverage: number; weight: number }>;
  totalEstimatedLongLiqUsd: number;
  totalEstimatedShortLiqUsd: number;
  topLongMagnet: HeatmapBucket | null;
  topShortMagnet: HeatmapBucket | null;
  buckets: HeatmapBucket[];
}

export interface DepthBand {
  bandPct: number;
  bidUsd: number;
  askUsd: number;
  imbalancePct: number;
}

export interface SlippageEstimate {
  notionalUsd: number;
  buyAvgPrice: number | null;
  buySlippageBps: number | null;
  sellAvgPrice: number | null;
  sellSlippageBps: number | null;
}

export interface OrderbookWall {
  side: 'bid' | 'ask';
  price: number;
  size: number;
  notionalUsd: number;
  distancePct: number;
  multipleOfMean: number;
}

export interface OrderbookAnalysis {
  coin: string;
  network: 'mainnet' | 'testnet';
  timestamp: string;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadUsd: number;
  spreadBps: number;
  totalBidUsd: number;
  totalAskUsd: number;
  imbalancePct: number;
  depthBands: DepthBand[];
  walls: OrderbookWall[];
  slippage: SlippageEstimate[];
  bids: BookLevel[];
  asks: BookLevel[];
}

export interface OiMarketRow {
  coin: string;
  markPrice: number;
  change24hPct: number;
  openInterestUsd: number;
  dayVolumeUsd: number;
  oiToVolumeRatio: number;
  fundingHourlyPct: number;
  fundingAnnualPct: number;
  maxLeverage: number;
  atOiCap: boolean;
}

export interface WalletPositionRisk {
  wallet: string;
  coin: string;
  side: 'long' | 'short';
  size: number;
  entryPrice: number;
  markPrice: number;
  liquidationPrice: number;
  distancePct: number;
  positionValueUsd: number;
  marginUsedUsd: number;
  unrealizedPnlUsd: number;
  leverage: number;
}

export interface WalletLiquidationBand {
  lowPrice: number;
  highPrice: number;
  midPrice: number;
  distancePct: number;
  longCount: number;
  shortCount: number;
  longNotionalUsd: number;
  shortNotionalUsd: number;
  totalNotionalUsd: number;
}

export interface WalletScanResult {
  coin: string;
  network: 'mainnet' | 'testnet';
  timestamp: string;
  markPrice: number;
  walletsScanned: number;
  positionsFound: number;
  totalLongNotionalUsd: number;
  totalShortNotionalUsd: number;
  nearestPositions: WalletPositionRisk[];
  bands: WalletLiquidationBand[];
}
