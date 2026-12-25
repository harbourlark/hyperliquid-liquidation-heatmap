# hyperliquid-liquidation-heatmap

Zero-API-key TypeScript CLI and library for **Hyperliquid liquidation heatmaps**, **L2 order book liquidity walls**, **open interest analytics**, **on-chain wallet liquidation scans**, and **real-time WebSocket depth alerts**.

Built on [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api) (the leading community maintained open-source SDK from [Siebly](https://siebly.com) / [siebly.io](https://siebly.io)). See the [Hyperliquid SDK documentation](https://docs.siebly.com/hyperliquid/) for full REST and WebSocket reference guides.

![Hyperliquid Liquidation Heatmap terminal demo](https://raw.githubusercontent.com/harbourlark/hyperliquid-liquidation-heatmap/main/assets/demo.gif)

## Features

- **Liquidation heatmap (`heatmap`)**: Combines live Hyperliquid open interest, funding skew, recent 1-hour candle volume anchors, Hyperliquid maintenance margin tiers, and live L2 order book walls into an aligned price-band heatmap.
- **L2 order book liquidity analyser (`orderbook`)**: Measures bid/ask depth across +/-0.1%, +/-0.5%, +/-1.0%, and +/-2.0% bands, detects resting liquidity walls, calculates book imbalance, and simulates market order slippage for $10k to $1M fills.
- **Open interest & funding leaderboard (`oi`)**: Ranks Hyperliquid perpetual markets by open interest, 24h volume, funding rate, or OI-to-volume ratio, highlighting contracts currently at their open interest cap.
- **On-chain wallet liquidation scanner (`wallets`)**: Queries live Hyperliquid clearinghouse positions across custom `0x` addresses or top public mainnet leaderboard accounts and lists exact on-chain liquidation prices and distance from mark price.
- **Real-time WebSocket depth & OI stream (`stream`)**: Subscribes to `l2Book`, `trades`, and `activeAssetCtx` via `WebsocketClient` to stream large liquidity walls, market sweeps, and open interest shifts as terminal output or NDJSON, with dry-run webhook alerts by default (`--live` opt-in).
- **JSON & CSV export (`export`)**: Exports full heatmap buckets and order book analytics for downstream dashboards, scripts, or research workflows.
- **Custom leverage tier weighting (`--leverages`)**: Model your own leverage distribution, either as a plain tier list (`--leverages 5,10,25,50`) or with explicit weights (`--leverages 5:1,10:3,25:2,50:1`). Tiers above the market maximum leverage are skipped with a clear note.
- **Structured cluster export (`--out`, `--format json|csv`)**: Write computed liquidation clusters from the `heatmap` command to JSON or RFC 4180 CSV, with price bucket, long and short notional USD, cumulative open interest exposure from the mark price, and distance from mark in percent and basis points.
- **Self-contained HTML heatmap (`--html`)**: Generate a zero-dependency, dark-theme interactive HTML file with liquidation bars around the mark price, hover details, long/short toggles, top magnet levels, the leverage distribution, and a live open interest and funding summary that opens directly in any browser.
- **Mainnet & testnet support**: Works out of the box with zero API keys on mainnet and supports `--testnet` on every command.

## Quick start

Requires Node.js 20 or newer.

```bash
git clone https://github.com/harbourlark/hyperliquid-liquidation-heatmap.git
cd hyperliquid-liquidation-heatmap
npm install
npm run build
```

Run any command directly with `node dist/cli.js` (or link `hl-heatmap` globally with `npm link`):

```bash
# Build a BTC liquidation heatmap with +/-6% range and aggregated L2 walls
node dist/cli.js heatmap --coin BTC --range 6 --buckets 16 --sig-figs 4

# Analyse live L2 order book depth, walls, and market order slippage
node dist/cli.js orderbook --coin BTC

# Rank top Hyperliquid perpetuals by Open Interest
node dist/cli.js oi --top 15 --sort oi

# Scan exact on-chain liquidation prices across top leaderboard wallets
node dist/cli.js wallets --coin BTC --leaderboard 20

# Stream live L2 walls, sweeps, and OI deltas (dry-run webhook mode by default)
node dist/cli.js stream --coin BTC --duration 15 --wall-usd 250000 --webhook https://example.com/hook

# Export a SOL heatmap to CSV
node dist/cli.js export --coin SOL --format csv --out sol-heatmap.csv

# Model a custom weighted leverage distribution and export clusters plus an HTML heatmap
node dist/cli.js heatmap --coin BTC --leverages 5:1,10:3,25:2 --out btc-clusters.csv --html btc-heatmap.html

# Export ETH liquidation clusters as JSON
node dist/cli.js heatmap --coin ETH --leverages 5,10,25 --out eth-clusters.json --format json

# Run against Hyperliquid testnet
node dist/cli.js heatmap --coin ETH --range 6 --buckets 10 --testnet
```

## Example output

### `hl-heatmap heatmap --coin BTC --range 6 --buckets 16 --sig-figs 4`

```text
Hyperliquid Liquidation Heatmap: BTC (mainnet) | Mark: $47204.0 | OI: $2.27B | 24h Vol: $1.53B
Funding: +0.0013%/hr (+10.9% APR) | Max Lev: 40x | Range: +/- 6%
Price Band (USD)       Dist%    Side   Est. Liq USD   L2 Wall USD  Heatmap Density
----------------------------------------------------------------------------------------------
  49682.2-50036.2     +5.63%  SHORT       $39.76M             -  [#######.................]
  49328.2-49682.2     +4.88%  SHORT       $30.14M             -  [#####...................]
  48974.2-49328.2     +4.13%  SHORT       $26.25M             -  [####....................]
  48620.1-48974.2     +3.38%  SHORT      $111.48M             -  [###################.....]
  48266.1-48620.1     +2.63%  SHORT      $101.60M             -  [#################.......]
  47912.1-48266.1     +1.87%  SHORT       $82.76M             -  [##############..........]
  47558.0-47912.1     +1.12%  SHORT       $77.54M             -  [#############...........]
  47204.0-47558.0     +0.37%  SHORT       $82.40M       $54.38M  [##############..........]
--- MARK PRICE: $47204.0 (Oracle: $47227.0) --------------------------------------------------
  46850.0-47204.0     -0.37%    -           $0.00       $54.76M  [........................]
  46495.9-46850.0     -1.12%   LONG       $21.20M             -  [====....................]
  46141.9-46495.9     -1.88%   LONG       $46.56M             -  [========................]
  45787.9-46141.9     -2.63%   LONG       $42.80M             -  [=======.................]
  45433.8-45787.9     -3.38%   LONG       $95.10M             -  [================........]
  45079.8-45433.8     -4.13%   LONG      $142.00M             -  [========================]
  44725.8-45079.8     -4.88%   LONG       $61.80M             -  [==========..............]
  44371.8-44725.8     -5.63%   LONG       $69.88M             -  [============............]
----------------------------------------------------------------------------------------------
Top short liq cluster: $48797.1 (+3.38%, $111.48M)
Top long liq cluster:  $45256.8 (-4.13%, $142.00M)
```

### `hl-heatmap orderbook --coin BTC`

```text
Hyperliquid L2 Order Book: BTC (mainnet) | Mid: $47227.5 | Spread: $1.0000 (0.21 bps)
Visible Depth: Bids $5.94M | Asks $2.54M | Imbalance: +40.0%

Depth Bands:
Band      Bid Liquidity   Ask Liquidity   Imbalance
------------------------------------------------------
+/- 0.1%         $5.94M          $2.54M      +40.0%
+/- 0.5%         $5.94M          $2.54M      +40.0%
+/- 1.0%         $5.94M          $2.54M      +40.0%
+/- 2.0%         $5.94M          $2.54M      +40.0%

Simulated Market Order Slippage:
Order USD     Buy Avg Px    Buy Slip    Sell Avg Px   Sell Slip
------------------------------------------------------------------
$10.0K           47228.0   0.11 bps      47227.0   0.11 bps
$100.0K          47228.8   0.28 bps      47227.0   0.11 bps
$500.0K          47231.4   0.83 bps      47226.1   0.29 bps
$1.00M           47233.4   1.24 bps      47225.6   0.41 bps
```

## Leverage weighting, cluster export, and HTML heatmaps

By default the heatmap spreads open interest across the leverage tiers 5x, 10x, 20x, 25x, 40x, and 50x using built-in tier weights. Pass `--leverages` to choose your own tiers, and add `:<weight>` to each tier to set its share of the modelled open interest:

```bash
node dist/cli.js heatmap --coin BTC --leverages 5,10,25,50
node dist/cli.js heatmap --coin BTC --leverages 5:1,10:3,25:2,50:1
```

Weights are relative and normalised to 100%. Give either every tier a weight or none. Invalid, duplicate, or non-positive entries stop the command with a descriptive error.

On the `heatmap` command, `--out <path>` writes the computed liquidation clusters. The format is chosen by `--format json|csv`, or inferred from a `.csv` extension, and defaults to JSON. Each cluster row contains:

| Field | Description |
| --- | --- |
| `price_low`, `price_high`, `price_mid` | Price bucket bounds and midpoint |
| `distance_pct`, `distance_bps` | Distance of the bucket midpoint from the mark price |
| `side` | `long`, `short`, `mixed`, or `none` |
| `long_notional_usd`, `short_notional_usd`, `total_notional_usd` | Estimated liquidation notional in the bucket |
| `cumulative_oi_exposure_usd`, `cumulative_oi_exposure_pct` | Cumulative estimated liquidation notional from the mark price out to the bucket, in USD and as a percentage of open interest |
| `book_bid_usd`, `book_ask_usd`, `intensity` | Resting L2 depth in the bucket and relative heatmap intensity |

CSV output follows RFC 4180 with CRLF line endings and quoted fields where needed. JSON output also includes the market summary, the normalised leverage distribution, and the top magnet levels.

`--html <path>` writes a single HTML file with inline styles and scripts, so it can be opened or shared without a server. Hover over any band to see its liquidation notional, cumulative exposure, and L2 depth.

## Programmatic usage

You can also import the heatmap, order book, and open interest helpers directly in your own TypeScript or Node.js projects:

```ts
import {
  analyseOrderbook,
  buildLiquidationHeatmap,
  createRestClient,
  fetchRecentCandles,
  findMarket,
  loadPerpMarkets,
  parseOrderBookLevels,
} from 'hyperliquid-liquidation-heatmap';

const client = createRestClient(false);
const markets = await loadPerpMarkets(client);
const btc = findMarket(markets, 'BTC');

const [candles, book] = await Promise.all([
  fetchRecentCandles(client, 'BTC', 48),
  client.getOrderBook({ coin: 'BTC', nSigFigs: 4 }),
]);

const { bids, asks } = book ? parseOrderBookLevels(book) : { bids: [], asks: [] };
const heatmap = buildLiquidationHeatmap({ market: btc, network: 'mainnet', candles, bids, asks });
const depth = analyseOrderbook('BTC', 'mainnet', bids, asks);

console.log({
  markPrice: heatmap.markPrice,
  topShortCluster: heatmap.topShortMagnet?.midPrice,
  topLongCluster: heatmap.topLongMagnet?.midPrice,
  spreadBps: depth.spreadBps,
});
```

## Commands and flags

| Command | Description | Key flags |
| --- | --- | --- |
| `heatmap` | Build liquidation heatmap and L2 wall map | `--coin`, `--range`, `--buckets`, `--leverages`, `--sig-figs`, `--out`, `--format json\|csv`, `--html`, `--testnet`, `--json` |
| `orderbook` | L2 order book depth, walls, imbalance, slippage | `--coin`, `--sig-figs`, `--testnet`, `--json` |
| `oi` | Open interest, volume, funding, and OI cap table | `--top`, `--sort oi\|volume\|funding\|ratio`, `--testnet`, `--json` |
| `wallets` | Exact on-chain liquidation levels for wallets | `--coin`, `--wallets 0x...`, `--leaderboard`, `--buckets`, `--testnet`, `--json` |
| `stream` | Live WebSocket L2 walls, sweeps, and OI deltas | `--coin`, `--duration`, `--wall-usd`, `--trade-usd`, `--webhook`, `--live`, `--testnet`, `--json` |
| `export` | Export heatmap and order book snapshot | `--coin`, `--format json\|csv`, `--out`, `--range`, `--buckets`, `--testnet` |

## Frequently raised questions

### Does this tool need a private key or API key?

No. Every command reads public Hyperliquid REST and WebSocket endpoints through `@siebly/hyperliquid-api`. No wallet key, seed phrase, or API credential is required.

### How are liquidation clusters estimated in `heatmap` versus `wallets`?

`heatmap` combines live perpetual open interest, recent 1-hour candle volume anchors, funding bias, and Hyperliquid's maintenance margin formula (`1 / (2 * maxLeverage)`) across standard leverage tiers, then overlays live resting L2 order book depth. `wallets` queries exact on-chain clearinghouse positions via `getPerpAccountSummary` to show real liquidation prices for specific `0x` addresses or top public leaderboard traders.

### How does `--webhook` stay safe during development?

When `--webhook <URL>` is passed to `stream`, the CLI runs in dry-run mode by default and prints what would be sent without making outbound HTTP requests. Pass `--live` explicitly when you want to deliver JSON POST payloads to your webhook endpoint.

### Where can I read more about the underlying Hyperliquid TypeScript SDK?

Read the [Hyperliquid SDK documentation](https://docs.siebly.com/hyperliquid/) or visit [Siebly](https://siebly.com) ([siebly.io](https://siebly.io)) for full REST, WebSocket, and TypeScript examples.

Video walkthrough: [Hyperliquid Liquidation Tracker in TypeScript: SDK Tutorial](https://youtu.be/EtzTi3uSBk0)

## Development

```bash
npm run typecheck
npm test
npm run build
```

## Licence

MIT
