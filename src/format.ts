import type {
  HeatmapSummary,
  OiMarketRow,
  OrderbookAnalysis,
  WalletScanResult,
} from './types.js';

export function fmtUsd(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

export function fmtPrice(value: number): string {
  if (value >= 10_000) return value.toFixed(1);
  if (value >= 100) return value.toFixed(2);
  if (value >= 1) return value.toFixed(4);
  return value.toFixed(6);
}

export function fmtSignedPct(value: number, decimals = 2): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(decimals)}%`;
}

function heatBar(intensity: number, width: number, side: 'long' | 'short' | 'mixed'): string {
  const filled = Math.round(Math.max(0, Math.min(1, intensity)) * width);
  if (filled === 0) return '.'.repeat(width);
  const ch = side === 'short' ? '#' : side === 'long' ? '=' : '*';
  return ch.repeat(filled) + '.'.repeat(width - filled);
}

export function renderHeatmapTable(summary: HeatmapSummary): string {
  const lines: string[] = [];
  lines.push(
    `Hyperliquid Liquidation Heatmap: ${summary.coin} (${summary.network}) | Mark: $${fmtPrice(summary.markPrice)} | OI: ${fmtUsd(summary.openInterestUsd)} | 24h Vol: ${fmtUsd(summary.dayVolumeUsd)}`,
  );
  lines.push(
    `Funding: ${fmtSignedPct(summary.fundingHourlyPct, 4)}/hr (${fmtSignedPct(summary.fundingAnnualPct, 1)} APR) | Max Lev: ${summary.maxLeverage}x | Range: +/- ${summary.rangePct}%`,
  );
  lines.push(
    `Price Band (USD)       Dist%    Side   Est. Liq USD   L2 Wall USD  Heatmap Density`,
  );
  lines.push('-'.repeat(94));

  // Display highest price at top, lowest at bottom (standard orderbook/heatmap orientation)
  const ordered = [...summary.buckets].sort((a, b) => b.midPrice - a.midPrice);
  let markInserted = false;

  for (const b of ordered) {
    if (!markInserted && b.midPrice < summary.markPrice) {
      lines.push(
        `--- MARK PRICE: $${fmtPrice(summary.markPrice)} (Oracle: $${fmtPrice(summary.oraclePrice)}) `.padEnd(94, '-'),
      );
      markInserted = true;
    }

    const side: 'long' | 'short' | 'mixed' =
      b.shortLiqUsd > b.longLiqUsd ? 'short' : b.longLiqUsd > b.shortLiqUsd ? 'long' : 'mixed';
    const sideLabel =
      b.totalLiqUsd === 0 ? '  -  ' : side === 'short' ? 'SHORT' : side === 'long' ? ' LONG' : ' BOTH';
    const bandLabel = `${fmtPrice(b.lowPrice).padStart(9)}-${fmtPrice(b.highPrice).padEnd(9)}`;
    const dist = fmtSignedPct(b.distancePct, 2).padStart(7);
    const liqStr = fmtUsd(b.totalLiqUsd).padStart(12);
    const wallUsd = b.midPrice >= summary.markPrice ? b.bookAskUsd : b.bookBidUsd;
    const wallStr = wallUsd > 0 ? fmtUsd(wallUsd).padStart(12) : '           -';
    const bar = heatBar(b.intensity, 24, side);

    lines.push(`${bandLabel}  ${dist}  ${sideLabel}  ${liqStr}  ${wallStr}  [${bar}]`);
  }

  lines.push('-'.repeat(94));
  const longMag = summary.topLongMagnet
    ? `$${fmtPrice(summary.topLongMagnet.midPrice)} (${fmtSignedPct(summary.topLongMagnet.distancePct, 2)}, ${fmtUsd(summary.topLongMagnet.longLiqUsd)})`
    : 'none in range';
  const shortMag = summary.topShortMagnet
    ? `$${fmtPrice(summary.topShortMagnet.midPrice)} (${fmtSignedPct(summary.topShortMagnet.distancePct, 2)}, ${fmtUsd(summary.topShortMagnet.shortLiqUsd)})`
    : 'none in range';
  lines.push(`Top short liq cluster: ${shortMag}`);
  lines.push(`Top long liq cluster:  ${longMag}`);
  return lines.join('\n');
}

export function renderOrderbookTable(analysis: OrderbookAnalysis): string {
  const lines: string[] = [];
  lines.push(
    `Hyperliquid L2 Order Book: ${analysis.coin} (${analysis.network}) | Mid: $${fmtPrice(analysis.midPrice)} | Spread: $${fmtPrice(analysis.spreadUsd)} (${analysis.spreadBps.toFixed(2)} bps)`,
  );
  lines.push(
    `Visible Depth: Bids ${fmtUsd(analysis.totalBidUsd)} | Asks ${fmtUsd(analysis.totalAskUsd)} | Imbalance: ${fmtSignedPct(analysis.imbalancePct, 1)}`,
  );
  lines.push('');
  lines.push('Depth Bands:');
  lines.push('Band      Bid Liquidity   Ask Liquidity   Imbalance');
  lines.push('-'.repeat(54));
  for (const band of analysis.depthBands) {
    lines.push(
      `+/- ${band.bandPct.toFixed(1)}%  ${fmtUsd(band.bidUsd).padStart(13)}   ${fmtUsd(band.askUsd).padStart(13)}   ${fmtSignedPct(band.imbalancePct, 1).padStart(9)}`,
    );
  }

  if (analysis.walls.length > 0) {
    lines.push('');
    lines.push('Detected Liquidity Walls (>= 2.2x mean level size):');
    lines.push('Side   Price          Size         Notional      Dist%    Ratio');
    lines.push('-'.repeat(66));
    for (const w of analysis.walls.slice(0, 8)) {
      lines.push(
        `${w.side.toUpperCase().padEnd(5)}  ${fmtPrice(w.price).padStart(11)}  ${w.size.toFixed(3).padStart(11)}  ${fmtUsd(w.notionalUsd).padStart(12)}  ${fmtSignedPct(w.distancePct, 2).padStart(7)}  ${w.multipleOfMean.toFixed(1).padStart(5)}x`,
      );
    }
  }

  lines.push('');
  lines.push('Simulated Market Order Slippage:');
  lines.push('Order USD     Buy Avg Px    Buy Slip    Sell Avg Px   Sell Slip');
  lines.push('-'.repeat(66));
  for (const s of analysis.slippage) {
    const buyPx = s.buyAvgPrice !== null ? fmtPrice(s.buyAvgPrice).padStart(11) : '  thin book';
    const buySlip = s.buySlippageBps !== null ? `${s.buySlippageBps.toFixed(2)} bps`.padStart(9) : '        -';
    const sellPx = s.sellAvgPrice !== null ? fmtPrice(s.sellAvgPrice).padStart(11) : '  thin book';
    const sellSlip = s.sellSlippageBps !== null ? `${s.sellSlippageBps.toFixed(2)} bps`.padStart(9) : '        -';
    lines.push(
      `${fmtUsd(s.notionalUsd).padEnd(11)}  ${buyPx}  ${buySlip}  ${sellPx}  ${sellSlip}`,
    );
  }

  return lines.join('\n');
}

export function renderOiTable(rows: OiMarketRow[], network: 'mainnet' | 'testnet'): string {
  const lines: string[] = [];
  lines.push(`Hyperliquid Open Interest & Funding Overview (${network}) | Top ${rows.length} Perpetuals`);
  lines.push(
    'Coin        Mark Price     24h%   Open Interest    24h Volume   OI/Vol   Funding/hr   MaxLev  Cap',
  );
  lines.push('-'.repeat(98));
  for (const r of rows) {
    lines.push(
      `${r.coin.padEnd(10)}  ${fmtPrice(r.markPrice).padStart(10)}  ${fmtSignedPct(r.change24hPct, 1).padStart(7)}  ${fmtUsd(r.openInterestUsd).padStart(14)}  ${fmtUsd(r.dayVolumeUsd).padStart(12)}  ${r.oiToVolumeRatio.toFixed(2).padStart(6)}x  ${fmtSignedPct(r.fundingHourlyPct, 4).padStart(10)}  ${String(r.maxLeverage + 'x').padStart(7)}  ${r.atOiCap ? 'CAP' : ' - '}`,
    );
  }
  return lines.join('\n');
}

export function renderWalletScanTable(scan: WalletScanResult): string {
  const lines: string[] = [];
  lines.push(
    `Hyperliquid On-Chain Wallet Liquidation Map: ${scan.coin} (${scan.network}) | Mark: $${fmtPrice(scan.markPrice)}`,
  );
  lines.push(
    `Scanned ${scan.walletsScanned} wallets | Active ${scan.coin} positions: ${scan.positionsFound} | Longs: ${fmtUsd(scan.totalLongNotionalUsd)} | Shorts: ${fmtUsd(scan.totalShortNotionalUsd)}`,
  );
  if (scan.nearestPositions.length === 0) {
    lines.push('No active leveraged positions with liquidation prices found in the scanned wallets.');
    return lines.join('\n');
  }
  lines.push('');
  lines.push('Closest On-Chain Liquidation Levels:');
  lines.push('Wallet         Side   Lev      Notional    Entry Px      Liq Px    Dist%       uPnL');
  lines.push('-'.repeat(86));
  for (const p of scan.nearestPositions) {
    const shortAddr = `${p.wallet.slice(0, 6)}..${p.wallet.slice(-4)}`;
    lines.push(
      `${shortAddr}  ${p.side.toUpperCase().padEnd(5)}  ${String(p.leverage + 'x').padStart(4)}  ${fmtUsd(p.positionValueUsd).padStart(12)}  ${fmtPrice(p.entryPrice).padStart(10)}  ${fmtPrice(p.liquidationPrice).padStart(10)}  ${fmtSignedPct(p.distancePct, 2).padStart(7)}  ${fmtUsd(p.unrealizedPnlUsd).padStart(10)}`,
    );
  }
  return lines.join('\n');
}

export function heatmapToCsv(summary: HeatmapSummary): string {
  const header =
    'low_price,high_price,mid_price,distance_pct,long_liq_usd,short_liq_usd,total_liq_usd,book_bid_usd,book_ask_usd,onchain_liq_usd,intensity';
  const rows = summary.buckets.map((b) =>
    [
      b.lowPrice.toFixed(6),
      b.highPrice.toFixed(6),
      b.midPrice.toFixed(6),
      b.distancePct.toFixed(4),
      b.longLiqUsd.toFixed(2),
      b.shortLiqUsd.toFixed(2),
      b.totalLiqUsd.toFixed(2),
      b.bookBidUsd.toFixed(2),
      b.bookAskUsd.toFixed(2),
      b.onChainLiqUsd.toFixed(2),
      b.intensity.toFixed(4),
    ].join(','),
  );
  return [header, ...rows].join('\n') + '\n';
}
