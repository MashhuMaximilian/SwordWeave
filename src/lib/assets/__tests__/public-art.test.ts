import { describe, expect, it } from "vitest";
import { publicArtRedirects, publicBookRedirects } from "../public-art";

describe("public catalog migration", () => {
  it("preserves existing catalog paths at the CDN", () => {
    expect(publicArtRedirects()).toEqual([
      { source: "/images/characters/:path*", destination: "https://swordweave-public-art.ionmariusc97.workers.dev/images/characters/:path*", permanent: false },
      { source: "/images/lineages/:path*", destination: "https://swordweave-public-art.ionmariusc97.workers.dev/images/lineages/:path*", permanent: false },
      { source: "/images/heritages/:path*", destination: "https://swordweave-public-art.ionmariusc97.workers.dev/images/heritages/:path*", permanent: false },
      { source: "/images/monsters/:path*", destination: "https://swordweave-public-art.ionmariusc97.workers.dev/images/monsters/:path*", permanent: false },
      { source: "/art/monsters/:path*", destination: "https://swordweave-public-art.ionmariusc97.workers.dev/images/monsters/:path*", permanent: false },
    ]);
  });
  it("does not redirect private uploads or icon APIs", () => {
    expect(publicArtRedirects().map(rule => rule.source)).not.toContain("/api/icons/blob/:path*");
    expect(publicArtRedirects().filter(rule=>!rule.source.startsWith("/images/")).map(rule=>rule.source)).toEqual(["/art/monsters/:path*"]);
  });
  it("allows a replacement CDN without committing a permanent redirect", () => {
    expect(publicArtRedirects("https://other.example")[0]?.destination).toBe("https://other.example/images/characters/:path*");
  });
  it("rejects malformed origins before deployment", () => {
    for (const origin of ["http://assets.example", "https://user:password@assets.example", "https://assets.example/private", "https://assets.example?key=value"]) {
      expect(() => publicArtRedirects(origin)).toThrow("HTTPS origin");
    }
  });
});

describe("verified book release delivery", () => {
  it("keeps historical book links current and pins the exact playtest edition", () => {
    const rules = publicBookRedirects();
    expect(rules).toHaveLength(35);
    expect(new Set(rules.map(rule => rule.source)).size).toBe(rules.length);
    const books = ["players-handbook", "game-masters-guide", "srd"];
    const files = [
      ...books.flatMap(book => [`${book}.pdf`, `${book}-dark.pdf`]),
      "players-handbook-full.pdf", "game-masters-guide-full.pdf",
      ...["play", "run", "create", "create-and-publish"].map(name => `quick-core/${name}.pdf`),
    ];
    for (const file of files) {
      const current = "playtest-2026-12-16/";
      for (const prefix of file.startsWith("quick-core/") ? [current] : [current, ""]) {
        expect(rules).toContainEqual({
          source: `/books/v0.1-alpha/${prefix}${file}`,
          destination: `https://swordweave-public-art.ionmariusc97.workers.dev/documents/swordweave/v0.1-alpha/${current}${file}`,
          permanent: false,
        });
      }
    }
    expect(rules.find(rule => rule.source === "/books/art/tools.webp")?.destination).toBe("https://swordweave-public-art.ionmariusc97.workers.dev/images/books/v0.1-alpha/tools.webp");
    expect(rules.find(rule => rule.source === "/books/art/phb-cover.webp")?.destination).toBe("https://swordweave-public-art.ionmariusc97.workers.dev/images/books/v0.1-alpha/print-r2/phb-cover.webp");
    expect(rules.every(rule => !rule.source.includes(":path"))).toBe(true);
  });
  it("validates a replacement origin for books too", () => {
    expect(publicBookRedirects("https://assets.example")[0]?.destination).toBe("https://assets.example/documents/swordweave/v0.1-alpha/playtest-2026-12-16/players-handbook.pdf");
    expect(() => publicBookRedirects("https://assets.example/private")).toThrow("HTTPS origin");
  });
});
