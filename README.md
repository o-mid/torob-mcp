# Torob MCP

![Torob MCP](assets/banner.png)

Read-only MCP server for [Torob](https://torob.com/). Search, cheapest price in Toman, online shops, in-store stock, specs, variants, and the price chart. No API key. Nothing is written back to Torob.

This project is not affiliated with Torob.

The framework version of this work is [mcp-connector-kit](https://github.com/o-mid/mcp-connector-kit).

## Quickstart

Needs Node 18 or newer. There are no npm dependencies.

```bash
git clone https://github.com/o-mid/torob-mcp.git
cd torob-mcp
npm test
node src/index.js --http 8787
```

`npm test` replays recorded Torob responses and does not call the network. I ran it on Node 24.24.0: 15 tests, 15 passed.

In another terminal:

```bash
curl -sS http://127.0.0.1:8787/health
curl -sS -X POST http://127.0.0.1:8787/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"quickstart","version":"0"}}}'
```

Health returned `{"ok":true,"name":"torob-mcp","version":"0.2.0"}`. Initialize returned serverInfo `torob-mcp` `0.2.0`. A live `search_torob` call for `هدفون بی سیم` returned two cards, the first priced `2990000` Toman.

Stdio is the default when `--http` is omitted:

```bash
node src/index.js
```

Point a local MCP client at that command. Example config: [examples/mcp.json](examples/mcp.json). For HTTP, use `http://127.0.0.1:8787/mcp` and Streamable HTTP if the client asks for a transport.

The URL `https://torob-mcp-production.up.railway.app/mcp` returned HTTP 404 `Application not found` when checked for this README. Run the server locally.

## Tools

| Tool | What it answers |
|---|---|
| `torob_suggest` | Vague wording to real search phrases |
| `search_torob` | Cards: cheapest Toman price, shop count, URL. Needs `query` or `category_id`. Optional `brand_id` with a category |
| `browse_category` | One category, plus child categories |
| `search_filters` | Category ids and the price span for a query |
| `product_details` | Price range, category, brand, key specs |
| `product_sellers` | Online shops, city, score, order notes, unreliable-price flag, min/median/max |
| `product_guide` | Torob's written guide for the product. Not buyer reviews |
| `product_stores` | Physical shops: address, hours, open/closed, price |
| `shop_profile` | Shop name, domain, city, enamad, score |
| `product_variants` | Storage / RAM / region siblings and their prices |
| `product_price_chart` | Average and minimum series |
| `product_url` | UUID to a torob.com link |
| `get_products_batch` | Up to 10 cards |
| `compare_products` | 2–5 products, only specs that differ |
| `find_best_value` | Under a Toman budget, ranked by how many shops list it |
| `similar_products` | Torob's similar list |

Product ids are UUIDs (`random_key`). The price on a card is the cheapest shop Torob is showing, in Toman. Some shop rows are flagged `price_unreliable`; `product_sellers` hides those unless you ask for them. `total_items_estimate` is Torob's count and often stops at 1200 (`estimate_capped`).

Price bounds apply to the page that was fetched. Budget questions belong on `find_best_value`.

Search sets `low_confidence` when none of the returned titles contain the query words, and lists those words in `unmatched_terms`.

Torob does not publish buyer reviews (score, date, likes, pros and cons) or a product Q&A. `product_guide` is the write-up on the product page. Shop trust is `buyer_notes` on `product_sellers`: recent order volume and how many buyers followed up an order.

## How fresh the data is

![How a question reaches Torob](assets/how-it-works.png)

Nothing is stored as a product database. Each call reads Torob's public API at `https://api.torob.com`. A response is kept in memory for 3 minutes so a follow-up question does not hit Torob again immediately. After that, the next call reads Torob again. The in-memory cache holds at most 200 URLs. Prices, stock, and shop lists change on Torob's side whenever they change there.

## Known limits

- Read-only. The process listens on `0.0.0.0` in HTTP mode and has no login.
- Outbound HTTP is limited to `https://api.torob.com`. Redirects off that host are rejected.
- Each Torob request times out after 10 seconds. HTTP request bodies over 64 KiB are rejected. Torob responses over 2,000,000 bytes are rejected.
- Query strings are capped at 200 characters. `get_products_batch` accepts at most 10 ids.
- `npm test` is offline. `node scripts/verify.mjs` needs a running local server and a live Torob response.
- GitHub Actions runs that live check every hour against a local server started in the job. It does not refresh prices on a schedule.
- Torob can answer with a captcha HTML page. The server then returns the HTTP status and a short text snippet.
- This repository has no LICENSE file.

## Check

```bash
npm test
node src/index.js --http 8787
node scripts/verify.mjs
```

I ran `scripts/verify.mjs` against the local server after the live search above. Handshake, 16 tools, search, details, sellers, shop profile, and the bad-id check passed.

Examples: [examples/sample-calls.md](examples/sample-calls.md).
