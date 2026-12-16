import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";
const reads = vi.hoisted(() => ({ live: vi.fn(), admin: vi.fn(), version: vi.fn(), allowed: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ auth: { protect: async () => ({ userId: "author" }) } }));
vi.mock("@/lib/publishing/save-transaction", () => ({ withPublishingResponse: (f: () => unknown) => f() }));
vi.mock("@/lib/auth/author-resolver", () => ({ getCallerIsAdmin: reads.admin }));
vi.mock("@/lib/versions/selected-version", () => ({ selectedVersion: reads.version }));
vi.mock("@/lib/versions/auto-snapshot", () => ({ recordVersion: vi.fn() }));
vi.mock("@/lib/versions/redact-historical-payloads", () => ({ redactHistoricalPayloads: reads.allowed }));
vi.mock("@/db/client", () => ({ db: { select: () => ({ from: () => ({ where: () => ({ for: reads.live }) }) }) } }));
const restore = () => POST(new Request("http://localhost/api/versions/restore", {
  method: "POST", body: JSON.stringify({ type: "PRIMITIVE", id: 8, versionNumber: 1 }),
}));
beforeEach(() => vi.resetAllMocks());
it("rejects another owner's row and requires admin for system content before loading history", async () => {
  reads.live.mockResolvedValueOnce([{ userId: "another" }]).mockResolvedValue([{ userId: null }]);
  reads.admin.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  expect((await restore()).status).toBe(403);
  expect((await restore()).status).toBe(403);
  expect(reads.version).not.toHaveBeenCalled();
  expect((await restore()).status).toBe(404);
  expect(reads.version).toHaveBeenCalledOnce();
});
it("refuses a partial restore when a linked component was revoked", async () => {
  reads.live.mockResolvedValue([{ userId: "author" }]);
  reads.version.mockResolvedValue({ payload: { primitiveIds: [4] } });
  reads.allowed.mockResolvedValue([{ primitiveIds: [] }]);
  expect((await restore()).status).toBe(409);
});
