import { expect, it, vi } from "vitest";
import { publicSummary, summaryCache } from "../public-summary-cache";
const mocks = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("@/db/client", () => ({ db: mocks, inTransaction: () => false }));

it("coalesces reads, isolates caller mutations and follows committed changes", async () => {
  let version = "1:2:";
  const cached = summaryCache(async () => version, 2);
  const load = vi.fn(async () => [{ label: "public" }]);
  const [a, b] = await Promise.all([cached("x",load), cached("x",load)]);
  a[0]!.label = "personalized";
  expect(b[0]!.label).toBe("public");
  expect(await cached("x",load)).toEqual(b);
  expect(load).toHaveBeenCalledTimes(1);
  version = "2:3:";
  expect(await cached("x",async () => [])).toEqual([]);
  await cached("y",load);
  await cached("z",load);
  await cached("x",load);
  expect(load).toHaveBeenCalledTimes(4);
});

it("drops failures and never reuses a result across a concurrent write", async () => {
  let stamp = "A";
  const cache = summaryCache(async () => stamp);
  await expect(cache("x",async () => { throw Error("offline"); })).rejects.toThrow("offline");
  await cache("x",async () => { stamp = "B"; return "old"; });
  expect(await cache("x",async () => "new")).toBe("new");
});

it("excludes personalized, permission-sensitive and search requests", async () => {
  vi.stubEnv("SW_HOSTING","hetzner");
  try {
    for (const q of [{ viewerClerkId:"follower" }, { collectionId:"private" }, { search:"name" }, { visibility:"FOLLOWERS_ONLY" as const }]) {
      await publicSummary("cards", { targetType:"PRIMITIVE", ...q }, async () => []);
    }
    expect(mocks.execute).not.toHaveBeenCalled();
  } finally { vi.unstubAllEnvs(); }
});
