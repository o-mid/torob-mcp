import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createHttpServer } from "../src/index.js";
import { callTool, tools } from "../src/server.js";
import { assertId, clamp, clearCache, torobGet } from "../src/torob.js";
import { ids, installFixtureFetch, wiki } from "./fixtures.js";

process.env.TOROB_GAP_MS = "0";

function parseTool(result) {
  return JSON.parse(result.content[0].text);
}

describe("offline fixtures", () => {
  let restore;

  before(() => {
    restore = installFixtureFetch();
  });

  after(() => {
    restore();
  });

  beforeEach(() => {
    clearCache();
  });

  it("lists 16 read-only tools", () => {
    assert.equal(tools.length, 16);
    assert.equal(tools.every((t) => t.annotations?.readOnlyHint === true), true);
  });

  it("search_torob returns recorded cards", async () => {
    const result = await callTool("search_torob", { query: ids.query, limit: 3 });
    assert.equal(result.isError, undefined);
    const body = parseTool(result);
    assert.equal(body.items.length > 0, true);
    assert.equal(body.items[0].id, ids.product);
    assert.equal(typeof body.items[0].price_toman, "number");
    assert.equal(body.items[0].url.includes("torob.com"), true);
  });

  it("product_details and product_sellers read the recorded product", async () => {
    const details = parseTool(await callTool("product_details", { id: ids.product }));
    assert.equal(details.title.length > 0, true);
    const sellers = parseTool(await callTool("product_sellers", { id: ids.product, limit: 3 }));
    assert.equal(Array.isArray(sellers.sellers), true);
    assert.equal(sellers.sellers.length > 0, true);
    assert.equal(Array.isArray(sellers.sellers[0].buyer_notes), true);
  });

  it("shop_profile, chart, similar, variants, and compare use fixtures", async () => {
    const shop = parseTool(await callTool("shop_profile", { shop_id: ids.shop_id }));
    assert.equal(shop.name.length > 0, true);
    const chart = parseTool(await callTool("product_price_chart", { id: ids.product }));
    assert.equal(chart.series.length > 0, true);
    const similar = parseTool(await callTool("similar_products", { id: ids.product, limit: 3 }));
    assert.equal(similar.items.length > 0, true);
    const variants = parseTool(await callTool("product_variants", { id: ids.product }));
    assert.equal(Array.isArray(variants.variants), true);
    const compared = parseTool(await callTool("compare_products", { ids: [ids.product, ids.product2] }));
    assert.equal(compared.products.length, 2);
  });

  it("product_guide returns the recorded write-up and the empty 404 case", async () => {
    const present = parseTool(await callTool("product_guide", { id: wiki.id }));
    assert.equal(present.has_guide, true);
    assert.equal(present.text.length > 0, true);
    const missing = parseTool(await callTool("product_guide", { id: ids.product }));
    assert.equal(missing.has_guide, false);
  });

  it("rejects a bad product id", async () => {
    const result = await callTool("product_details", { id: "nope" });
    assert.equal(result.isError, true);
  });
});

describe("regressions", () => {
  let restore;

  before(() => {
    restore = installFixtureFetch();
  });

  after(() => {
    restore();
  });

  beforeEach(() => {
    clearCache();
  });

  it("search_torob requires a query or category_id", async () => {
    const result = await callTool("search_torob", {});
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /query or category_id is required/);
  });

  it("rejects a query longer than 200 characters before calling Torob", async () => {
    const result = await callTool("search_torob", { query: "a".repeat(201) });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /at most 200 characters/);
  });

  it("rejects more than 10 batch ids", async () => {
    const many = Array.from({ length: 11 }, (_, i) => `6134fe32-c6a2-4adc-82ff-c20f201a22${String(i).padStart(2, "0")}`);
    const result = await callTool("get_products_batch", { ids: many });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /at most 10/);
  });

  it("assertId accepts a UUID and rejects a 16-character hex string", () => {
    assert.doesNotThrow(() => assertId(ids.product));
    assert.throws(() => assertId("1234567890abcdef"), /UUID/);
  });

  it("clamp treats an empty string as missing", () => {
    assert.equal(clamp("", 10, 1, 24), 10);
    assert.equal(clamp(true, 10, 1, 24), 1);
  });

  it("torobGet refuses hosts other than api.torob.com", async () => {
    await assert.rejects(() => torobGet("http://127.0.0.1:9/secret"), /api\.torob\.com/);
    await assert.rejects(() => torobGet("https://example.com/secret"), /api\.torob\.com/);
  });

  it("torobGet times out a hung response", async () => {
    const previousTimeout = process.env.TOROB_TIMEOUT_MS;
    process.env.TOROB_TIMEOUT_MS = "40";
    const hanging = globalThis.fetch;
    globalThis.fetch = (_url, opts) =>
      new Promise((_, reject) => {
        opts.signal.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    try {
      const started = Date.now();
      await assert.rejects(
        () => torobGet("/v4/base-product/search/", { q: "timeout-check" }),
        /timed out/
      );
      assert.equal(Date.now() - started < 2000, true);
    } finally {
      globalThis.fetch = hanging;
      if (previousTimeout == null) delete process.env.TOROB_TIMEOUT_MS;
      else process.env.TOROB_TIMEOUT_MS = previousTimeout;
    }
  });
});

describe("http transport", () => {
  let server;
  let port;
  let restore;

  before(async () => {
    restore = installFixtureFetch();
    server = createHttpServer();
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
  });

  after(async () => {
    restore();
    await new Promise((resolve) => server.close(resolve));
  });

  async function post(body) {
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, text };
  }

  it("answers initialize and stays up after a null body", async () => {
    const init = await post({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "0" } },
    });
    assert.equal(init.status, 200);
    assert.match(init.text, /torob-mcp/);

    const bad = await post("null");
    assert.equal(bad.status, 200);
    assert.match(bad.text, /Invalid Request/);

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
  });

  it("rejects a request body over 64 KiB", async () => {
    const res = await post({ jsonrpc: "2.0", id: 1, method: "ping", pad: "x".repeat(70_000) });
    assert.equal(res.status, 413);
  });
});
