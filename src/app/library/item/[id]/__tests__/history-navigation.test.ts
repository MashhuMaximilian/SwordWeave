import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { VersionHistoryResult } from "@/lib/versions/version-history";
import History from "../versions/page";
import Compare from "../versions/compare/page";

const getHistory = vi.hoisted(() => vi.fn());
const links = vi.hoisted(() => vi.fn());
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: null }) }));
vi.mock("@/lib/versions/version-history", () => ({ getVersionHistory: getHistory }));
vi.mock("@/db/client", () => ({ db: {} }));
vi.mock("@/lib/publishing/library-query", () => ({ visibilityCondition: vi.fn() }));
vi.mock("@/components/library/restore-button", () => ({ RestoreButton: () => null }));
vi.mock("@/components/library/version-preview-button", () => ({ VersionPreviewButton: () => null }));
vi.mock("next/link", () => ({
  default: ({ children, href, prefetch, rel }: {
    children: ReactNode; href: string; prefetch?: boolean; rel?: string;
  }) => {
    links({ href, prefetch, rel });
    return createElement("a", { href, rel }, children);
  },
}));

function history(loaded: boolean): VersionHistoryResult {
  return {
    targetType: "PRIMITIVE", targetId: "7", targetName: "Example", owner: false,
    targetIcon: { iconSource: null, iconKey: null, iconUrl: null, iconColor: "#ffffff" },
    versions: [1, 2].map(versionNumber => ({
      id: String(versionNumber), versionNumber, deltaKind: "FULL", publishedAt: new Date(0),
      publishedByUserId: null, publishedByUsername: null, publishedByDisplayName: null,
      loaded, payload: loaded ? { name: "Example", buCost: versionNumber } : {},
      changeStats: { added: 0, modified: 0, removed: 0 },
    })),
  };
}

it("preserves direct URLs but never preloads comparisons, previews, editors or the return trip", async () => {
  const params = Promise.resolve({ id: "PRIMITIVE:7" });
  const root = "/library/item/PRIMITIVE:7";
  getHistory.mockResolvedValueOnce(history(false)).mockResolvedValueOnce(history(true));
  const html = renderToStaticMarkup(await History({ params, searchParams: Promise.resolve({}) }));
  expect(getHistory).toHaveBeenNthCalledWith(1, "PRIMITIVE", "7", null, undefined);
  expect(html).toContain("Preview v1");
  expect(html).toContain("Compare latest two versions");
  expect(html).toContain("Slot into build");
  const diff = { from: "1", to: "2" };
  renderToStaticMarkup(await Compare({ params, searchParams: Promise.resolve(diff) }));
  expect(getHistory).toHaveBeenNthCalledWith(2, "PRIMITIVE", "7", null, diff);
  for (const href of [
    root + "/versions", root + "/versions?preview=1#v1",
    root + "/versions/compare?from=1&to=2", "/atelier?build=primitive&edit=7&version=2",
  ]) expect(links).toHaveBeenCalledWith({ href, prefetch: false, rel: "nofollow" });
  expect(links).toHaveBeenCalledWith({ href: root, prefetch: false, rel: undefined });
});
