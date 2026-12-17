import type { NextConfig } from "next";
import { hostname, networkInterfaces } from "node:os";
import { existsSync } from "node:fs";
import { publicArtRedirects, publicBookRedirects } from "./src/lib/assets/public-art";

// Allow the phone preview to load development assets over the current LAN.
const localPreviewHosts = Object.values(networkInterfaces()).flatMap(addresses =>
  (addresses ?? []).filter(address => !address.internal && address.family === "IPv4").map(address => address.address),
);

const characterPdfAssets = [
  "./scripts/render-character-pdf.py",
  "./scripts/build-character-sheet-v{6,7,8,9,10,11}.py",
  "./scripts/character_pdf/*.py",
  "./assets/character-pdf/**/*",
];

const nextConfig: NextConfig = {
  output: "standalone",
  // The container checks generated route types in its own build step.
  ...(process.env["SW_CONTAINER_BUILD"] === "1" ? {
    typescript: { ignoreBuildErrors: true },
    experimental: { cpus: 2, turbopackMemoryLimit: 1536 * 1024 * 1024 },
  } : {}),
  outputFileTracingIncludes: {
    "/api/characters/\\[id\\]/pdf": characterPdfAssets,
    "/api/companion/characters/\\[id\\]/sheet-pdf": characterPdfAssets,
    "/api/companion/progression/\\[documentId\\]": [
      "./scripts/render-progression-pdf.py",
      "./scripts/character_pdf/*.py",
      "./assets/character-pdf/**/*",
    ],
    "/api/mcp": ["./src/lib/mcp/widgets/character-review.html"],
    "/api/mcp/private-test": ["./src/lib/mcp/widgets/character-review.html"],
  },
  reactStrictMode: true,
  // Local testing is commonly opened through either loopback spelling.
  // Next's dev-origin guard otherwise serves the SSR shell at 127.0.0.1
  // but blocks the client bootstrap, leaving Clerk and every client control
  // (including the FAB) visually present but inert.
  allowedDevOrigins: ["localhost", "127.0.0.1", hostname(), ...localPreviewHosts],
  images: {
    remotePatterns: [
      // Clerk user avatars (private bucket URLs)
      {
        protocol: "https",
        hostname: "img.clerk.com",
        pathname: "/**",
      },
      // Clerk fallback avatars
      {
        protocol: "https",
        hostname: "images.clerk.dev",
        pathname: "/**",
      },
      // placehold.co for placeholder content (Phase 7 seeding)
      {
        protocol: "https",
        hostname: "placehold.co",
        pathname: "/**",
      },
    ],
  },
  // The unified sandbox now lives at /atelier (formerly /sandbox/atelier,
  // and before that the per-type /sandbox/grammar + /sandbox/blueprint
  // routes). Redirect every legacy path here so bookmarks / old links
  // keep working. Next preserves the incoming query string
  // (e.g. ?build=effect) across the redirect, so the correct tab still
  // opens on /atelier.
  //
  // The bare /sandbox index was a workshops hub whose cards all pointed at
  // /atelier or the still-lived /sandbox/builds + /sandbox/characters
  // sub-routes. It is now orphaned (the FAB links straight to /atelier),
  // so we redirect the exact "/sandbox" segment to /atelier while leaving
  // its /sandbox/builds and /sandbox/characters sub-routes intact.
  async redirects() {
    return [
      // Older creator-kit image links now lead to the current companion previews.
      { source: "/press/previews/phb-first-session.jpg", destination: "/press/previews/playtest-2026-12-16/first-session-run-sheet.jpg", permanent: true },
      { source: "/press/previews/phb-worked-build.jpg", destination: "/press/previews/playtest-2026-12-16/build-with-neris.jpg", permanent: true },
      // Production artwork lives outside deployment output. Existing database
      // paths remain valid; local review galleries can still use local copies.
      ...((process.env.NODE_ENV === "development" && existsSync("public/images/lineages"))
        ? [] : publicArtRedirects(process.env["SW_PUBLIC_ART_ORIGIN"])),
      ...(process.env.NODE_ENV === "development"
        ? [] : publicBookRedirects(process.env["SW_PUBLIC_ART_ORIGIN"])),
      {
        source: "/sandbox/grammar",
        destination: "/atelier",
        permanent: false,
      },
      {
        source: "/sandbox/blueprint",
        destination: "/atelier",
        permanent: false,
      },
      {
        source: "/sandbox/atelier",
        destination: "/atelier",
        permanent: false,
      },
      {
        source: "/sandbox",
        destination: "/atelier",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
