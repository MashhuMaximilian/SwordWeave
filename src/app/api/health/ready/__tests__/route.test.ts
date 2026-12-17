import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../route";

// Exercise the actual readiness route with the packaged PDF assets. Only the
// external services, deployment settings and Python probe are stand-ins.
vi.mock("@neondatabase/serverless", () => ({ neon: () => async () => [] }));
vi.mock("@/lib/assets/private-upload-store", () => ({ checkPrivateUploadStore: vi.fn() }));
vi.mock("@/lib/runtime/deployment", () => ({ deploymentMode: vi.fn(), verifiedUploadAliases: vi.fn() }));
vi.mock("node:child_process", () => ({
  execFile: (_bin: string, _args: string[], _options: object, done: (err: null) => void) => done(null),
}));
const source = vi.hoisted(() => ({ override: "" }));
vi.mock("node:fs/promises", async original => {
  const { readFile } = await original<typeof import("node:fs/promises")>();
  return {
    readFile: (path: string, options: object) =>
      path === "assets/character-pdf/manifest.json" && source.override
        ? Promise.resolve(source.override)
        : readFile(path, options),
  };
});

const key = "readiness-test-only".repeat(2);
const request = () => new Request("http://localhost/api/health/ready", {
  headers: { "X-SwordWeave-Readiness-Key": key },
});

describe("Hetzner release readiness", () => {
  beforeEach(() => {
    vi.stubEnv("SW_READINESS_SECRET", key);
    vi.stubEnv("SW_HOSTING", "hetzner");
    vi.stubEnv("SW_UPLOAD_BACKEND", "r2");
    vi.stubEnv("SWORDWEAVE_PDF_PYTHON", "/test/renderer");
    vi.stubEnv("DATABASE_URL", "postgresql://localhost/test");
  });
  afterEach(() => {
    source.override = "";
    vi.unstubAllEnvs();
  });

  it("keeps the readiness report private", async () => {
    const response = await GET(new Request("http://localhost/api/health/ready"));
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  it("verifies the real legacy and folio fonts and all twelve designs", async () => {
    const response = await GET(request());
    expect(await response.json()).toMatchObject({ status: "ready", checks: { assets: "pass" } });
    expect(response.status).toBe(200);
  });

  it.each(["missing", "duplicate", "wrong hash", "unexpected path"])("rejects a %s font", async problem => {
    const manifest = JSON.parse(readFileSync("assets/character-pdf/manifest.json", "utf8"));
    const index = manifest.fonts.findIndex((font: { path: string }) => font.path.endsWith("/Tinos-Italic.ttf"));
    expect(index).toBeGreaterThan(0);
    if (problem === "missing") manifest.fonts.splice(index, 1);
    if (problem === "duplicate") manifest.fonts[index] = manifest.fonts[0];
    if (problem === "wrong hash") manifest.fonts[index].sha256 = "0".repeat(64);
    if (problem === "unexpected path") manifest.fonts[index].path = "assets/character-pdf/fonts/../fonts/Tinos-Italic.ttf";
    source.override = JSON.stringify(manifest);
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ status: "not_ready", checks: { assets: "fail" } });
  });
});
