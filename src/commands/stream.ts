import { getBool, getNumber, getOptionalString, getString } from '../args.js';
import { fmtPrice, fmtSignedPct, fmtUsd } from '../format.js';
import { createRestClient, createWebsocketClient, findMarket, loadPerpMarkets } from '../hyperliquid.js';

interface StreamAlert {
  type: 'l2_wall' | 'large_trade' | 'oi_shift';
  coin: string;
  network: 'mainnet' | 'testnet';
  timestamp: string;
  summary: string;
  details: Record<string, number | string>;
}

async function emitAlert(
  alert: StreamAlert,
  json: boolean,
  webhookUrl: string | undefined,
  live: boolean,
): Promise<void> {
  if (json) {
    console.log(JSON.stringify(alert));
  } else {
    const tag = alert.type.toUpperCase().padEnd(11);
    console.log(`[${alert.timestamp.slice(11, 19)}] ${tag} ${alert.summary}`);
  }

  if (webhookUrl) {
    if (!live) {
      if (!json) {
        console.log(`  [dry-run webhook] Would POST to ${webhookUrl} (pass --live to deliver)`);
      }
      return;
    }
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alert),
      });
      if (!res.ok && !json) {
        console.error(`Webhook returned HTTP ${res.status}`);
      }
    } catch (err: unknown) {
      if (!json) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`Webhook delivery error: ${msg}`);
      }
    }
  }
}

export async function runStreamCommand(flags: Record<string, string | boolean>): Promise<void> {
  const coin = getString(flags, 'BTC', 'coin', 'c').toUpperCase();
  const durationSec = Math.max(1, getNumber(flags, 15, 'duration', 'd'));
  const wallUsd = Math.max(1_000, getNumber(flags, 250_000, 'wall-usd'));
  const tradeUsd = Math.max(1_000, getNumber(flags, 50_000, 'trade-usd'));
  const webhookUrl = getOptionalString(flags, 'webhook');
  const live = getBool(flags, 'live');
  const testnet = getBool(flags, 'testnet');
  const json = getBool(flags, 'json');
  const network = testnet ? 'testnet' : 'mainnet';

  const rest = createRestClient(testnet);
  const markets = await loadPerpMarkets(rest);
  const market = findMarket(markets, coin);
  const canonicalCoin = market.asset.name;

  if (!json) {
    const modeNote = webhookUrl
      ? live
        ? ` | Webhook: LIVE (${webhookUrl})`
        : ` | Webhook: DRY-RUN (${webhookUrl})`
      : '';
    console.log(
      `Streaming ${canonicalCoin} (${network}) L2 walls (>= ${fmtUsd(wallUsd)}), trades (>= ${fmtUsd(tradeUsd)}), and OI for ${durationSec}s${modeNote}`,
    );
  }

  const ws = createWebsocketClient(testnet, json);
  let updates = 0;
  let lastOiUsd: number | null = null;
  let lastWallKey = '';
  let stopping = false;

  const done = new Promise<void>((resolve) => {
    const stop = (): void => {
      if (!stopping) {
        stopping = true;
        resolve();
      }
    };
    setTimeout(stop, durationSec * 1000);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });

  ws.on('message', (event) => {
    const now = new Date().toISOString();

    if (event.channel === 'l2Book') {
      updates += 1;
      const [rawBids = [], rawAsks = []] = event.data.levels;
      const bestBid = rawBids[0] ? Number(rawBids[0].px) : 0;
      const bestAsk = rawAsks[0] ? Number(rawAsks[0].px) : 0;
      const mid = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : 0;

      let topBid = { px: 0, notional: 0 };
      for (const lvl of rawBids) {
        const px = Number(lvl.px);
        const notional = px * Number(lvl.sz);
        if (notional > topBid.notional) topBid = { px, notional };
      }

      let topAsk = { px: 0, notional: 0 };
      for (const lvl of rawAsks) {
        const px = Number(lvl.px);
        const notional = px * Number(lvl.sz);
        if (notional > topAsk.notional) topAsk = { px, notional };
      }

      const topWall =
        topBid.notional >= topAsk.notional
          ? { side: 'bid', px: topBid.px, notional: topBid.notional }
          : { side: 'ask', px: topAsk.px, notional: topAsk.notional };

      const key = `${topWall.side}:${topWall.px.toFixed(1)}:${Math.round(topWall.notional / 50_000)}`;
      if (topWall.notional >= wallUsd && key !== lastWallKey) {
        lastWallKey = key;
        const distPct = mid > 0 ? ((topWall.px - mid) / mid) * 100 : 0;
        void emitAlert(
          {
            type: 'l2_wall',
            coin: canonicalCoin,
            network,
            timestamp: now,
            summary: `${topWall.side.toUpperCase()} wall ${fmtUsd(topWall.notional)} @ $${fmtPrice(topWall.px)} (${fmtSignedPct(distPct, 2)} from mid $${fmtPrice(mid)})`,
            details: {
              side: topWall.side,
              price: topWall.px,
              notionalUsd: Number(topWall.notional.toFixed(2)),
              midPrice: mid,
            },
          },
          json,
          webhookUrl,
          live,
        );
      }
      return;
    }

    if (event.channel === 'trades') {
      for (const t of event.data) {
        const px = Number(t.px);
        const sz = Number(t.sz);
        const notional = px * sz;
        if (notional >= tradeUsd) {
          updates += 1;
          const side = t.side === 'B' ? 'BUY' : 'SELL';
          void emitAlert(
            {
              type: 'large_trade',
              coin: canonicalCoin,
              network,
              timestamp: now,
              summary: `${side} sweep ${fmtUsd(notional)} (${sz} ${canonicalCoin} @ $${fmtPrice(px)})`,
              details: { side, price: px, size: sz, notionalUsd: Number(notional.toFixed(2)) },
            },
            json,
            webhookUrl,
            live,
          );
        }
      }
      return;
    }

    if (event.channel === 'activeAssetCtx') {
      const ctx = event.data.ctx;
      const mark = Number(ctx.markPx);
      const oiUsd = Number(ctx.openInterest) * mark;
      if (Number.isFinite(oiUsd) && oiUsd > 0) {
        if (lastOiUsd === null || Math.abs(oiUsd - lastOiUsd) >= Math.max(100_000, lastOiUsd * 0.0005)) {
          const delta = lastOiUsd === null ? 0 : oiUsd - lastOiUsd;
          lastOiUsd = oiUsd;
          updates += 1;
          void emitAlert(
            {
              type: 'oi_shift',
              coin: canonicalCoin,
              network,
              timestamp: now,
              summary: `Mark $${fmtPrice(mark)} | OI ${fmtUsd(oiUsd)} (delta ${delta >= 0 ? '+' : ''}${fmtUsd(delta)}) | Funding ${fmtSignedPct(Number(ctx.funding) * 100, 4)}/hr`,
              details: {
                markPrice: mark,
                openInterestUsd: Number(oiUsd.toFixed(2)),
                deltaUsd: Number(delta.toFixed(2)),
              },
            },
            json,
            webhookUrl,
            live,
          );
        }
      }
    }
  });

  if (!json) {
    ws.on('exception', (event) => {
      console.error('WebSocket notice:', JSON.stringify(event.event ?? event));
    });
  }

  try {
    await Promise.all([
      ws.subscribe({ type: 'l2Book', coin: canonicalCoin }),
      ws.subscribe({ type: 'trades', coin: canonicalCoin }),
      ws.subscribe({ type: 'activeAssetCtx', coin: canonicalCoin }),
    ]);
    await done;
  } finally {
    ws.close();
  }

  if (!json) {
    console.log(`Stream finished after ${durationSec}s (${updates} events processed).`);
  }
}
