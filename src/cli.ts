#!/usr/bin/env node
import { getBool, parseArgs } from './args.js';
import { runExportCommand } from './commands/export.js';
import { runHeatmapCommand } from './commands/heatmap.js';
import { runOiCommand } from './commands/oi.js';
import { runOrderbookCommand } from './commands/orderbook.js';
import { runStreamCommand } from './commands/stream.js';
import { runWalletsCommand } from './commands/wallets.js';

const HELP = `hl-heatmap - Hyperliquid Liquidation Heatmap & L2 Order Book CLI

Usage:
  hl-heatmap <command> [options]

Commands:
  heatmap     Build a liquidation heatmap and L2 liquidity wall map for a perpetual
  orderbook   Analyse L2 order book depth, liquidity walls, imbalance, and slippage
  oi          Rank perpetuals by open interest, 24h volume, funding rate, and OI cap
  wallets     Scan on-chain wallet positions and aggregate exact liquidation prices
  stream      Stream live WebSocket L2 walls, trades, and OI updates (dry-run webhooks)
  export      Export liquidation heatmap and order book snapshot to JSON or CSV

Common options:
  --coin <SYM>        Perpetual symbol, e.g. BTC, ETH, SOL, HYPE (default: BTC)
  --range <PCT>       Price range +/- % around mark price (default: 8)
  --buckets <N>       Number of heatmap price bands (default: 20)
  --top <N>           Number of rows for oi command (default: 15)
  --sort <KEY>        oi | volume | funding | ratio (default: oi)
  --wallets <LIST>    Comma-separated 0x addresses for wallets command
  --leaderboard <N>   Scan top N mainnet leaderboard wallets (default: 15)
  --duration <SEC>    Duration in seconds for stream command (default: 15)
  --wall-usd <USD>    Minimum L2 wall USD threshold for stream alerts (default: 250000)
  --webhook <URL>     Webhook URL for stream alerts (dry-run unless --live is set)
  --live              Enable live HTTP POST delivery to --webhook
  --leverages <LIST>  Leverage tiers for heatmap, optionally weighted (e.g. 5,10,25,50 or 5:1,10:3,25:2,50:1)
  --html <PATH>       Write a self-contained dark-theme HTML heatmap (heatmap command)
  --format <FMT>      Export format: json | csv (default: json, or csv when --out ends in .csv)
  --out <PATH>        Output file path for export command, or liquidation cluster export for heatmap
  --testnet           Connect to Hyperliquid testnet
  --json              Output structured JSON (or NDJSON for stream)
  --help              Show this help text

Docs: https://docs.siebly.com/hyperliquid/
`;

async function main(): Promise<void> {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const command = positionals[0]?.toLowerCase();

  if (!command || command === 'help' || getBool(flags, 'help', 'h')) {
    console.log(HELP);
    return;
  }

  switch (command) {
    case 'heatmap':
      await runHeatmapCommand(flags);
      break;
    case 'orderbook':
      await runOrderbookCommand(flags);
      break;
    case 'oi':
      await runOiCommand(flags);
      break;
    case 'wallets':
      await runWalletsCommand(flags);
      break;
    case 'stream':
      await runStreamCommand(flags);
      break;
    case 'export':
      await runExportCommand(flags);
      break;
    default:
      throw new Error(`Unknown command "${command}". Run "hl-heatmap --help" for usage.`);
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  process.exit(1);
});
