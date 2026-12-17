/** Only the public, versioned catalog moves to the asset CDN. User uploads do not. */
export const PUBLIC_ART_ORIGIN = "https://swordweave-public-art.ionmariusc97.workers.dev";
export const PUBLIC_ART_ROOTS = ["characters", "lineages", "heritages", "monsters"] as const;

function publicOrigin(origin: string) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("SW_PUBLIC_ART_ORIGIN must be an HTTPS origin without credentials or a path");
  }
  return url.origin;
}

export function publicArtRedirects(origin: string = PUBLIC_ART_ORIGIN) {
  const assetOrigin = publicOrigin(origin);
  return [...PUBLIC_ART_ROOTS.map(root => ({
    source: `/images/${root}/:path*`,
    destination: `${assetOrigin}/images/${root}/:path*`,
    // Keep the migration reversible; versioned CDN object URLs can be cached.
    permanent: false,
  })), {
    source: "/art/monsters/:path*",
    destination: `${assetOrigin}/images/monsters/:path*`,
    permanent: false,
  }];
}

const BOOK_REVISION = "playtest-2026-12-16";

/** Stable book links resolve to the verified R2 release, without copying large PDFs into each deployment. */
export function publicBookRedirects(origin: string = PUBLIC_ART_ORIGIN) {
  const assetOrigin = publicOrigin(origin);
  const books = ["players-handbook", "game-masters-guide", "srd"];
  const files = [
    ...books.flatMap(book => [`${book}.pdf`, `${book}-dark.pdf`]),
    "players-handbook-full.pdf",
    "game-masters-guide-full.pdf",
  ];
  const quickCore = ["play", "run", "create", "create-and-publish"].map(name => `quick-core/${name}.pdf`);
  const artwork = ["bridge", "workshop", "camp", "tools", "watcher", "grazer", "custodian"];
  // Stable links from printed QR codes, reviewed tools and existing bookmarks
  // follow the current edition. Versioned links retain an exact release.
  const link = (file: string, versioned: boolean) => ({
    source: `/books/v0.1-alpha/${versioned ? BOOK_REVISION + "/" : ""}${file}`,
    destination: `${assetOrigin}/documents/swordweave/v0.1-alpha/${BOOK_REVISION}/${file}`,
    permanent: false,
  });
  return [
    ...files.map(file => link(file, false)),
    ...[...files, ...quickCore].map(file => link(file, true)),
    ...artwork.map(name => ({
      source: `/books/art/${name}.webp`,
      destination: `${assetOrigin}/images/books/v0.1-alpha/${name}.webp`,
      permanent: false,
    })),
    ...["phb-cover", "gm-cover", "party-cutout", "custodian-cutout", "skyborn-cutout", "surgeon-cutout", "guardian-cutout", "artificer-cutout"].map(name => ({
      source: `/books/art/${name}.webp`,
      destination: `${assetOrigin}/images/books/v0.1-alpha/print-r2/${name}.webp`,
      permanent: false,
    })),
  ];
}
