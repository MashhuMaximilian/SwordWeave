import { AsyncLocalStorage } from "node:async_hooks";
import { channel } from "node:diagnostics_channel";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";

// Never use visitor-supplied path segments, query strings, SQL or values as labels.
const templates = [
  ["atelier", /^\/atelier(?:\/|$)/],
  ["history", /^\/library\/item\/[^/]+\/versions(?:\/|$)/],
  ["entry", /^\/library\/item\//],
  ["library", /^\/library(?:\/|$)/],
  ["bestiary", /^\/monsters(?:\/|$)/],
  ["characters", /^\/characters(?:\/|$)/],
  ["encounters", /^\/encounters(?:\/|$)/],
  ["archive", /^\/creations(?:\/|$)/],
  ["picker", /^\/api\/(?:atelier|primitives\/options|library|versions\/list)(?:\/|$)/],
  ["search", /^\/api\/search(?:\/|$)/],
  ["play", /^\/api\/(?:encounters|monsters)(?:\/|$)/],
  ["pdf", /^\/api\/.*pdf(?:\/|$)/],
  ["character-api", /^\/api\/characters(?:\/|$)/],
  ["mcp", /^\/api\/mcp(?:\/|$)/],
  ["purge", /^\/api\/cron(?:\/|$)/],
  ["ready", /^\/api\/health\/ready\/?$/],
  ["live", /^\/api\/health\/live\/?$/],
  ["other-api", /^\/api\//],
  ["home", /^\/$/],
] as const;
export function routeName(url: string) {
  const path = url.split("?", 1)[0]!;
  return templates.find(([, pattern]) => pattern.test(path))?.[0] ?? "other";
}
const expensive = new Set(["atelier", "history", "picker", "search", "bestiary", "library", "entry"]);
const latencyBuckets = [25, 50, 100, 250, 500, 1000, 2000, 5000, 10000, Infinity];
function counters() {
  return { queries: 0, rows: 0, resultBytes: 0, dbErrors: 0, hits: 0, misses: 0, coalesced: 0 };
}
type Trace = ReturnType<typeof counters> & { read: boolean; cancelled: boolean; over: boolean; };
// Hints for diagnosis only. A client can omit or forge any of these headers.
// Count each request which actually reached SQL once, regardless of query count.
function dbRequestCounts() {
  return { prefetch: 0, crawler: 0, navigation: 0, rsc: 0, other: 0 };
}
function requestHint(headers: IncomingMessage["headers"]): keyof ReturnType<typeof dbRequestCounts> {
  if (headers["next-router-prefetch"] === "1" || headers["next-router-prefetch"] === "2" ||
      headers["next-router-segment-prefetch"] !== undefined ||
      /\bprefetch\b/i.test(String(headers["sec-purpose"] ?? "")) ||
      /\bprefetch\b/i.test(String(headers["purpose"] ?? ""))) return "prefetch";
  if (/(?:bot\b|crawler|spider|slurp|facebookexternalhit|headlesschrome)/i.test(headers["user-agent"] ?? "")) return "crawler";
  if (headers["sec-fetch-user"] === "?1") return "navigation";
  if (headers["rsc"] === "1") return "rsc";
  return "other";
}
type Total = ReturnType<typeof counters> & {
  requests: number; elapsedMs: number; overLimit: number; latency: number[];
  dbRequests: ReturnType<typeof dbRequestCounts>;
};
const scope = new AsyncLocalStorage<Trace>();
const totals = new Map<string, Total>();

// Next may bundle instrumentation and server components separately in one worker.
const key = Symbol.for("swordweave.route-usage.v1");
const globals = globalThis as typeof globalThis & { [key]?: { scope: typeof scope; totals: typeof totals; installed: boolean } };
const state = globals[key] ??= { scope, totals, installed: false };
export const currentUsage = () => state.scope.getStore();
export function recordCache(kind: "hits" | "misses" | "coalesced") {
  const trace = currentUsage();
  if (trace) trace[kind]++;
}
export function checkReadCancelled() {
  const trace = currentUsage();
  if (trace?.read && trace.cancelled) throw new DOMException("Read cancelled", "AbortError");
}

// Wrap physical clients, not both the pool and the clients. Drizzle uses promise
// queries inside transactions and the pool uses callback queries internally.
export function observeClient(client: { query: (...args: never[]) => unknown }) {
  client.query = new Proxy(client.query, {
    apply(query, self, args: unknown[]) {
      const t = currentUsage();
      if (!t) return Reflect.apply(query, self, args);
      t.queries++;
      const record = (err: unknown, result?: { rows?: unknown[] }) => {
        if (err) { t.dbErrors++; return; }
        if (!Array.isArray(result?.rows)) return;
        t.rows += result.rows.length;
        // Byte estimate at the driver boundary. Do not retain serialized data.
        try { t.resultBytes += Buffer.byteLength(JSON.stringify(result.rows)); } catch { /* non-JSON value */ }
      };
      const callback = args.at(-1);
      if (typeof callback === "function") {
        args[args.length - 1] = function (this: unknown, ...values: Parameters<typeof record>) {
          record(...values);
          return callback.apply(this, values);
        };
      }
      try {
        const response = Reflect.apply(query, self, args);
        if (typeof callback !== "function" && response instanceof Promise) {
          return response.then(result => { record(null, result); return result; }, err => { record(err); throw err; });
        }
        return response;
      } catch (err) { record(err); throw err; }
    },
  });
}

export function readBudget() {
  const active = new Map<string, { started: number; requests: number; active: number }>();
  let total = 0;
  return (key: string, now: number) => {
    if (active.size >= 4096 && !active.has(key)) {
      for (const [k,v] of active) if (!v.active && now - v.started >= 60000) active.delete(k);
      if (active.size >= 4096) key = "overflow";
    }
    const bucket = active.get(key) ?? { started: now, requests: 0, active: 0 };
    if (now - bucket.started >= 60000) { bucket.started = now; bucket.requests = 0; }
    active.set(key, bucket);
    bucket.active++; total++; bucket.requests++;
    let released = false;
    return {
      over: total > 48 || bucket.active > 8 || bucket.requests > 120,
      release() { if (!released) { released = true; total--; bucket.active--; } },
    };
  };
}
const reserve = readBudget();
const salt = randomBytes(32);
export function observeRequest(request: IncomingMessage, response: ServerResponse) {
  const route = routeName(request.url ?? "");
  const hint = requestHint(request.headers);
  const read = request.method === "GET" && expensive.has(route);
  const started = Date.now();
  // Only trust the last hop on the loopback-only Hetzner service behind Caddy.
  const forwarded = request.headers["x-forwarded-for"];
  const address = process.env["SW_HOSTING"] === "hetzner" && typeof forwarded === "string"
    ? forwarded.split(",").at(-1)?.trim() : undefined;
  const ticket = read && !request.headers.cookie && !request.headers.authorization && address && isIP(address)
    ? reserve(createHmac("sha256", salt).update(address).digest("hex"), started) : undefined;
  const trace = { ...counters(), read, cancelled: false, over: !!ticket?.over };
  state.scope.enterWith(trace);
  response.once("close", () => {
    ticket?.release();
    trace.cancelled = !response.writableFinished;
    const status = trace.cancelled ? "aborted" : String(response.statusCode);
    const label = route + "/" + status;
    const elapsed = Math.max(0, Date.now() - started);
    const current: Total = state.totals.get(label) ?? {
      ...counters(), requests: 0, elapsedMs: 0, overLimit: 0, latency: latencyBuckets.map(() => 0),
      dbRequests: dbRequestCounts(),
    };
    if (trace.queries > 0) current.dbRequests[hint]++;
    current.requests++; current.elapsedMs += elapsed;
    current.overLimit += Number(trace.over);
    const i = latencyBuckets.findIndex(bucket => elapsed <= bucket);
    current.latency[i] = (current.latency[i] ?? 0) + 1;
    for (const field of Object.keys(counters()) as (keyof ReturnType<typeof counters>)[]) current[field] += trace[field];
    state.totals.set(label, current);
  });
}
export function drainUsage() {
  const rows = [...state.totals].map(([routeStatus, counts]) => ({ routeStatus, ...counts }));
  state.totals.clear();
  return rows;
}
export function installUsage() {
  if (state.installed) return;
  state.installed = true;
  channel("http.server.request.start").subscribe(message => {
    const { request, response } = message as { request: IncomingMessage; response: ServerResponse };
    observeRequest(request, response);
  });
  setInterval(() => {
    for (const row of drainUsage()) console.info(JSON.stringify({ kind: "sw-route-minute", ...row }));
  }, 60000).unref();
}
