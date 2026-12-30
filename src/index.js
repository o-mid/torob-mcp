#!/usr/bin/env node
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callTool, tools } from "./server.js";

const SERVER = { name: "torob-mcp", version: "0.2.0" };
const MAX_BODY_BYTES = 64 * 1024;

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

export async function handle(msg) {
  if (msg == null || typeof msg !== "object" || Array.isArray(msg)) {
    return rpcError(null, -32600, "Invalid Request");
  }
  const { id, method, params } = msg;
  if (typeof method !== "string") {
    return rpcError(id, -32600, "Invalid Request");
  }
  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: SERVER,
    });
  }
  if (method === "notifications/initialized" || method === "ping") {
    return id == null ? null : rpcResult(id, {});
  }
  if (method === "tools/list") {
    return rpcResult(id, { tools });
  }
  if (method === "tools/call") {
    const result = await callTool(params?.name, params?.arguments ?? {});
    return rpcResult(id, result);
  }
  if (id == null) return null;
  return rpcError(id, -32601, `Method not found: ${method}`);
}

function writeStdio(response) {
  const json = JSON.stringify(response);
  const payload = Buffer.from(json, "utf8");
  process.stdout.write(`Content-Length: ${payload.length}\r\n\r\n`);
  process.stdout.write(payload);
}

function startStdio() {
  let buf = Buffer.alloc(0);
  process.stdin.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    if (buf.length > MAX_BODY_BYTES * 4) {
      buf = Buffer.alloc(0);
      writeStdio(rpcError(null, -32600, "Request too large"));
      return;
    }
    for (;;) {
      const headerEnd = buf.indexOf("\r\n\r\n");
      if (headerEnd === -1) {
        const lineEnd = buf.indexOf("\n");
        if (lineEnd === -1) return;
        const line = buf.slice(0, lineEnd).toString("utf8").trim();
        buf = buf.slice(lineEnd + 1);
        if (!line.startsWith("{") && !line.startsWith("[") && line !== "null") continue;
        void dispatch(line);
        continue;
      }
      const header = buf.slice(0, headerEnd).toString("utf8");
      const match = /content-length:\s*(\d+)/i.exec(header);
      if (!match) {
        buf = buf.slice(headerEnd + 4);
        continue;
      }
      const len = Number(match[1]);
      if (!Number.isFinite(len) || len < 0 || len > MAX_BODY_BYTES) {
        buf = Buffer.alloc(0);
        writeStdio(rpcError(null, -32600, "Request too large"));
        return;
      }
      const start = headerEnd + 4;
      if (buf.length < start + len) return;
      const body = buf.slice(start, start + len).toString("utf8");
      buf = buf.slice(start + len);
      void dispatch(body);
    }
  });
}

async function dispatch(body) {
  let msg;
  try {
    msg = JSON.parse(body);
  } catch {
    writeStdio(rpcError(null, -32700, "Parse error"));
    return;
  }
  try {
    const response = await handle(msg);
    if (!response) return;
    writeStdio(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    writeStdio(rpcError(msg?.id, -32603, message));
  }
}

async function readRequestBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const err = new Error("Request too large");
      err.code = "BODY_TOO_LARGE";
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createHttpServer() {
  return createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, ...SERVER }));
        return;
      }
      if (req.method === "OPTIONS" && req.url?.startsWith("/mcp")) {
        res.writeHead(204, {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers": "content-type, accept",
        });
        res.end();
        return;
      }
      if (req.method !== "POST" || !req.url?.startsWith("/mcp")) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }
      let raw;
      try {
        raw = await readRequestBody(req);
      } catch (err) {
        if (err && err.code === "BODY_TOO_LARGE") {
          res.writeHead(413, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "request too large" }));
          return;
        }
        throw err;
      }
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify(rpcError(null, -32700, "Parse error")));
        return;
      }
      const response = await handle(msg);
      const body = JSON.stringify(response ?? { jsonrpc: "2.0", result: {} });
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "access-control-allow-origin": "*",
        "cache-control": "no-cache",
      });
      res.end(`data: ${body}\n\n`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify(rpcError(null, -32603, message)));
      } else {
        res.end();
      }
    }
  });
}

function startHttp(port) {
  const server = createHttpServer();
  server.listen(port, "0.0.0.0", () => {
    process.stderr.write(`torob-mcp listening on http://0.0.0.0:${port}/mcp\n`);
  });
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const httpFlag = process.argv.indexOf("--http");
  if (httpFlag !== -1) {
    const port = Number(process.argv[httpFlag + 1] || process.env.PORT) || 8787;
    startHttp(port);
  } else {
    startStdio();
  }
}
