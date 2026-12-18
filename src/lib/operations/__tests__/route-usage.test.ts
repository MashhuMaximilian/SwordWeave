import { EventEmitter } from "node:events";
import { AsyncResource } from "node:async_hooks";
import type { IncomingMessage, ServerResponse } from "node:http";
import { it, expect } from "vitest";
import { checkReadCancelled, observeClient, observeRequest, drainUsage, readBudget, routeName } from "../route-usage";

it("keeps overlapping queries, callback and promise results scoped and anonymous", async () => {
  const client = { query: async (cb?: (error: null, value: unknown) => void) => {
    await Promise.resolve();
    const data = { rows: ["private body"] };
    return cb ? cb(null, data) : data;
  }};
  observeClient(client);
  await Promise.all(["/atelier?secret=123", "/api/mcp"].map(url => new AsyncResource("test").runInAsyncScope(async () => {
    const res = Object.assign(new EventEmitter(), { writableFinished: true, statusCode: 200 });
    observeRequest({ url, method: "GET", headers: {} } as IncomingMessage, res as unknown as ServerResponse);
    await client.query();
    if (url.includes("mcp")) await client.query(() => {});
    res.emit("close");
  })));
  const data = drainUsage();
  expect(data.find(x => x.routeStatus === "atelier/200")?.queries).toBe(1);
  expect(data.find(x => x.routeStatus === "mcp/200")?.rows).toBe(2);
  expect(JSON.stringify(data)).not.toMatch(/secret|private body|123=/);
  expect(routeName("/library/item/secret/versions?x=1")).toBe("history");
});

it("only abandons cancelled expensive reads", () => {
  for (const method of ["GET","POST"]) new AsyncResource("test").runInAsyncScope(() => {
    const res = new EventEmitter();
    observeRequest({ url: "/atelier", method, headers: {} } as IncomingMessage, res as unknown as ServerResponse);
    res.emit("close");
    if (method === "GET") expect(checkReadCancelled).toThrow();
    else expect(checkReadCancelled).not.toThrow();
  });
  expect(drainUsage()[0]?.requests).toBe(2);
});

it("isolates bursts, frees slots once and admits retries after cooldown", () => {
  const enter = readBudget();
  const burst = Array.from({length:9}, () => enter("a",0));
  expect(burst[8]?.over).toBe(true);
  expect(enter("b",0).over).toBe(false);
  burst.forEach(ticket => { ticket.release(); ticket.release(); });
  for(let i=0;i<111;i++) enter("a",1).release();
  expect(enter("a",1).over).toBe(true);
  expect(enter("a",60000).over).toBe(false);
});

it("counts the signal on each request that reached SQL, without logging its inputs", async () => {
  const client = { query: async () => ({ rows: [] }) };
  observeClient(client);
  const record = (headers: Record<string, string>, queries = 1) =>
    new AsyncResource("read").runInAsyncScope(async () => {
      const res = Object.assign(new EventEmitter(), { writableFinished: true, statusCode: 200 });
      observeRequest({ url: "/library/item/secret/versions?preview=421", method: "GET", headers } as IncomingMessage,
        res as unknown as ServerResponse);
      for (let i = 0; i < queries; i++) await client.query();
      res.emit("close");
    });
  await Promise.all([
    record({ "next-router-prefetch": "1", rsc: "1" }, 3),
    record({ "next-router-prefetch": "2" }),
    record({ "next-router-segment-prefetch": "secretSegment" }),
    record({ "sec-purpose": "prefetch;prerender", "user-agent": "TestBot" }),
    record({ "purpose": "prefetch" }),
    record({ "user-agent": "ExampleCrawler contact@private.example" }),
    record({ "sec-fetch-user": "?1", cookie: "secretCookie=value" }),
    record({ rsc: "1", authorization: "Bearer secretAuth" }),
    record({ "user-agent": "unidentified visitor" }),
    record({ "next-router-prefetch": "1" }, 0),
  ]);
  const rows = drainUsage();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    routeStatus: "history/200", requests: 10, queries: 11,
    dbRequests: { prefetch: 5, crawler: 1, navigation: 1, rsc: 1, other: 1 },
  });
  expect(JSON.stringify(rows)).not.toMatch(/secret|contact@|preview=|unidentified|ExampleCrawler/);
});
