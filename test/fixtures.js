import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

export function loadFixture(name) {
  return JSON.parse(readFileSync(path.join(dir, name), "utf8"));
}

export const ids = loadFixture("ids.json");
export const wiki = loadFixture("wiki-id.json");

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function installFixtureFetch() {
  const search = loadFixture("search-headphones.json");
  const details = loadFixture("details-headphones.json");
  const details2 = loadFixture("details-headphones-2.json");
  const detailsWiki = loadFixture("details-wiki.json");
  const suggest = loadFixture("suggest-headphone.json");
  const chart = loadFixture("chart-headphones.json");
  const similar = loadFixture("similar-headphones.json");
  const shop = loadFixture("shop-profile.json");
  const wikiBody = loadFixture("wiki-product.json");
  const wikiMissing = loadFixture("wiki-missing.json");

  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname !== "api.torob.com") {
      return original(input, init);
    }
    const pathName = url.pathname;
    const prk = url.searchParams.get("prk");
    if (pathName === "/v4/base-product/search/") return jsonResponse(search);
    if (pathName === "/suggestion2/") return jsonResponse(suggest);
    if (pathName === "/v4/base-product/details/") {
      if (prk === details.random_key) return jsonResponse(details);
      if (prk === details2.random_key) return jsonResponse(details2);
      if (prk === detailsWiki.random_key) return jsonResponse(detailsWiki);
      return jsonResponse({ error: "missing" }, 404);
    }
    if (pathName === "/v4/base-product/wiki/") {
      if (prk === wiki.id) return jsonResponse(wikiBody);
      return jsonResponse(wikiMissing, 404);
    }
    if (pathName === "/v4/base-product/price-chart/") return jsonResponse(chart);
    if (pathName === "/v4/base-product/similar-base-product/") return jsonResponse(similar);
    if (pathName === "/v4/internet-shop/details/") return jsonResponse(shop);
    return jsonResponse({ error: `no fixture for ${pathName}` }, 404);
  };
  return () => {
    globalThis.fetch = original;
  };
}
