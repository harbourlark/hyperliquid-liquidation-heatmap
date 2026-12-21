import { buildClusterExport, topMagnetLevels } from './clusters.js';
import type { HeatmapSummary } from './types.js';

export function escapeHtml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtUsd(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

function fmtPrice(value: number): string {
  if (value >= 1000) return value.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (value >= 1) return value.toFixed(3);
  return value.toPrecision(5);
}

function fmtSigned(value: number, decimals: number, suffix: string): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(decimals)}${suffix}`;
}

const STYLE = `
:root{--bg:#0b0f17;--panel:#121826;--line:#1f2a3d;--text:#e6edf7;--muted:#8b9bb4;--long:#3b82f6;--short:#f97316;--mark:#facc15;--bid:#22c55e;--ask:#ef4444}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1080px;margin:0 auto;padding:24px 16px 40px}
h1{font-size:22px;margin:0 0 4px}
.sub{color:var(--muted);margin:0 0 18px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:18px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.card .k{color:var(--muted);font-size:12px}
.card .v{font-size:17px;font-weight:600;margin-top:2px}
section{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-bottom:16px}
h2{font-size:15px;margin:0 0 10px}
.controls{display:flex;gap:14px;flex-wrap:wrap;color:var(--muted);font-size:13px;margin-bottom:8px}
.row{display:grid;grid-template-columns:150px 70px 1fr 92px;align-items:center;gap:8px;padding:2px 0;border-radius:4px;cursor:default}
.row:hover{background:#182236}
.row .px,.row .dist,.row .val{font-variant-numeric:tabular-nums;font-size:12px}
.row .dist{color:var(--muted);text-align:right}
.row .val{text-align:right}
.bars{position:relative;height:16px;display:flex;align-items:center}
.bars .l{display:flex;justify-content:flex-end;width:50%;height:100%}
.bars .s{display:flex;justify-content:flex-start;width:50%;height:100%}
.bars i{display:block;height:100%;border-radius:3px}
.bars .l i{background:var(--long)}
.bars .s i{background:var(--short)}
.bars .wall{position:absolute;bottom:0;height:3px;border-radius:2px;opacity:.85}
.mark{display:grid;grid-template-columns:150px 70px 1fr 92px;gap:8px;margin:4px 0;color:var(--mark);font-weight:600;font-size:12px}
.mark .line{border-top:1px dashed var(--mark);align-self:center}
.magnet{outline:1px solid #ffffff55;outline-offset:1px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:5px 6px;border-bottom:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums}
th:first-child,td:first-child,th:nth-child(2),td:nth-child(2){text-align:left}
th{color:var(--muted);font-weight:500}
.tag{display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600}
.tag.long{background:#1d3a6b;color:#bfdbfe}
.tag.short{background:#5a2d12;color:#fed7aa}
.legend span{margin-right:14px;color:var(--muted);font-size:12px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
#tip{position:fixed;pointer-events:none;background:#000d;border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:12px;display:none;z-index:9;white-space:pre;font-variant-numeric:tabular-nums}
footer{color:var(--muted);font-size:12px}
footer a{color:#93c5fd}
body.hide-long .side-long,body.hide-short .side-short{display:none}
`;

const SCRIPT = `
(function(){
  var tip=document.getElementById('tip');
  var rows=document.querySelectorAll('.row[data-tip]');
  for(var i=0;i<rows.length;i++){(function(r){
    r.addEventListener('mousemove',function(e){tip.textContent=r.getAttribute('data-tip');tip.style.display='block';tip.style.left=(e.clientX+14)+'px';tip.style.top=(e.clientY+14)+'px';});
    r.addEventListener('mouseleave',function(){tip.style.display='none';});
  })(rows[i]);}
  var tl=document.getElementById('toggle-long'),ts=document.getElementById('toggle-short');
  if(tl){tl.addEventListener('change',function(){document.body.classList.toggle('hide-long',!tl.checked);});}
  if(ts){ts.addEventListener('change',function(){document.body.classList.toggle('hide-short',!ts.checked);});}
})();
`;

export function renderHeatmapHtml(summary: HeatmapSummary): string {
  const data = buildClusterExport(summary);
  const magnets = topMagnetLevels(summary, 3);
  const magnetKeys = new Set(
    [summary.topLongMagnet, summary.topShortMagnet]
      .filter((m): m is NonNullable<typeof m> => m !== null)
      .map((m) => m.midPrice.toFixed(6)),
  );
  const maxWall = Math.max(1, ...summary.buckets.map((b) => Math.max(b.bookBidUsd, b.bookAskUsd)));
  const coin = escapeHtml(summary.coin);

  const rowsDesc = [...data.clusters].reverse();
  const rowHtml: string[] = [];
  let markDrawn = false;
  for (const c of rowsDesc) {
    if (!markDrawn && c.priceMid < summary.markPrice) {
      rowHtml.push(
        `<div class="mark"><div>Mark ${escapeHtml(fmtPrice(summary.markPrice))}</div><div></div><div class="line"></div><div></div></div>`,
      );
      markDrawn = true;
    }
    const peak = Math.max(1e-9, maxTotal(data));
    const longPct = Math.min(100, (c.longNotionalUsd / peak) * 100);
    const shortPct = Math.min(100, (c.shortNotionalUsd / peak) * 100);
    const wallUsd = Math.max(c.bookBidUsd, c.bookAskUsd);
    const wallPct = (wallUsd / maxWall) * 50;
    const wallColour = c.bookBidUsd >= c.bookAskUsd ? 'var(--bid)' : 'var(--ask)';
    const isMagnet = magnetKeys.has(summary.buckets[c.bucket - 1]!.midPrice.toFixed(6));
    const tip = [
      `Band ${fmtPrice(c.priceLow)} to ${fmtPrice(c.priceHigh)}`,
      `Distance ${fmtSigned(c.distancePct, 2, '%')} (${fmtSigned(c.distanceBps, 1, ' bps')})`,
      `Long liq ${fmtUsd(c.longNotionalUsd)}`,
      `Short liq ${fmtUsd(c.shortNotionalUsd)}`,
      `Cumulative OI exposure ${fmtUsd(c.cumulativeOiExposureUsd)} (${c.cumulativeOiExposurePct.toFixed(2)}% of OI)`,
      `L2 bids ${fmtUsd(c.bookBidUsd)} | L2 asks ${fmtUsd(c.bookAskUsd)}`,
    ].join('\n');
    rowHtml.push(
      `<div class="row${isMagnet ? ' magnet' : ''}" data-bucket="${c.bucket}" data-tip="${escapeHtml(tip)}">` +
        `<div class="px">${escapeHtml(fmtPrice(c.priceLow))} - ${escapeHtml(fmtPrice(c.priceHigh))}</div>` +
        `<div class="dist">${escapeHtml(fmtSigned(c.distancePct, 2, '%'))}</div>` +
        `<div class="bars">` +
        `<div class="l"><i class="side-long" style="width:${longPct.toFixed(2)}%"></i></div>` +
        `<div class="s"><i class="side-short" style="width:${shortPct.toFixed(2)}%"></i></div>` +
        (wallUsd > 0
          ? `<span class="wall" style="left:${c.bookBidUsd >= c.bookAskUsd ? (50 - wallPct).toFixed(2) : '50'}%;width:${wallPct.toFixed(2)}%;background:${wallColour}"></span>`
          : '') +
        `</div>` +
        `<div class="val">${escapeHtml(fmtUsd(c.totalNotionalUsd))}</div>` +
        `</div>`,
    );
  }
  if (!markDrawn) {
    rowHtml.push(
      `<div class="mark"><div>Mark ${escapeHtml(fmtPrice(summary.markPrice))}</div><div></div><div class="line"></div><div></div></div>`,
    );
  }

  const magnetRows = magnets
    .map(
      (m) =>
        `<tr data-magnet="${m.side}-${m.rank}"><td><span class="tag ${m.side}">${m.side.toUpperCase()}</span></td><td>#${m.rank}</td><td>${escapeHtml(fmtPrice(m.priceMid))}</td><td>${escapeHtml(fmtSigned(m.distancePct, 2, '%'))}</td><td>${escapeHtml(fmtSigned(m.distanceBps, 1, ''))}</td><td>${escapeHtml(fmtUsd(m.notionalUsd))}</td></tr>`,
    )
    .join('\n');

  const levRows = data.leverageDistribution
    .map(
      (t) =>
        `<tr><td>${escapeHtml(t.leverage)}x</td><td>${escapeHtml((t.weight * 100).toFixed(1))}%</td></tr>`,
    )
    .join('\n');

  const fundingSign = summary.fundingHourlyPct >= 0 ? '+' : '';

  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${coin} Hyperliquid liquidation heatmap</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${coin} Hyperliquid liquidation heatmap</h1>
<p class="sub">${escapeHtml(summary.network)} snapshot from ${escapeHtml(summary.timestamp)} | range +/- ${escapeHtml(summary.rangePct)}% | ${data.clusters.length} price bands</p>
<div class="cards">
<div class="card"><div class="k">Mark price</div><div class="v">$${escapeHtml(fmtPrice(summary.markPrice))}</div></div>
<div class="card"><div class="k">Oracle price</div><div class="v">$${escapeHtml(fmtPrice(summary.oraclePrice))}</div></div>
<div class="card"><div class="k">Open interest</div><div class="v">${escapeHtml(fmtUsd(summary.openInterestUsd))}</div></div>
<div class="card"><div class="k">24h volume</div><div class="v">${escapeHtml(fmtUsd(summary.dayVolumeUsd))}</div></div>
<div class="card"><div class="k">Funding (hourly)</div><div class="v">${escapeHtml(fundingSign + summary.fundingHourlyPct.toFixed(4))}%</div></div>
<div class="card"><div class="k">Funding (annualised)</div><div class="v">${escapeHtml(fundingSign + summary.fundingAnnualPct.toFixed(2))}%</div></div>
<div class="card"><div class="k">Est. long liquidations</div><div class="v">${escapeHtml(fmtUsd(summary.totalEstimatedLongLiqUsd))}</div></div>
<div class="card"><div class="k">Est. short liquidations</div><div class="v">${escapeHtml(fmtUsd(summary.totalEstimatedShortLiqUsd))}</div></div>
</div>
<section>
<h2>Liquidation clusters around mark price</h2>
<div class="controls"><label><input type="checkbox" id="toggle-long" checked> Long liquidations</label><label><input type="checkbox" id="toggle-short" checked> Short liquidations</label></div>
<div class="legend"><span><i style="background:var(--long)"></i>Long liquidation cluster</span><span><i style="background:var(--short)"></i>Short liquidation cluster</span><span><i style="background:var(--bid)"></i>L2 bid wall</span><span><i style="background:var(--ask)"></i>L2 ask wall</span><span>Outlined bands mark the top magnet levels</span></div>
${rowHtml.join('\n')}
</section>
<section>
<h2>Top magnet levels</h2>
<table>
<thead><tr><th>Side</th><th>Rank</th><th>Price</th><th>Distance</th><th>bps</th><th>Est. notional</th></tr></thead>
<tbody>
${magnetRows}
</tbody>
</table>
</section>
<section>
<h2>Leverage distribution</h2>
<table>
<thead><tr><th>Leverage tier</th><th>Share of modelled OI</th></tr></thead>
<tbody>
${levRows}
</tbody>
</table>
</section>
<footer>Built with <a href="https://github.com/harbourlark/hyperliquid-liquidation-heatmap">hyperliquid-liquidation-heatmap</a> and the <a href="https://docs.siebly.com/hyperliquid/">Siebly Hyperliquid SDK</a>. Liquidation clusters are model estimates based on open interest, recent volume anchors, funding skew, and leverage tiers.</footer>
</main>
<div id="tip"></div>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

function maxTotal(data: ReturnType<typeof buildClusterExport>): number {
  return Math.max(0, ...data.clusters.map((c) => c.totalNotionalUsd));
}
