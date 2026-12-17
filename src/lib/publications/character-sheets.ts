import type { AnalyticsEvent } from '@/lib/analytics/contract';

/** Gold/teal static files are the default; a separate ZIP offers monochrome printing. */
export const CHARACTER_SHEET_DEFAULT_EDITION = 'gold_teal' as const;
export const CHARACTER_SHEET_PACK = {
  "filename": "swordweave-aegis-character-sheets-v0.1-alpha.zip",
  "bytes": 15354195,
  "sha256": "88f68dc00abea5a43be3e304e59a8c28d22807f5cee982f7e11aff4bd7ce3578",
  "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/swordweave-aegis-character-sheets-v0.1-alpha.zip",
  "color": true,
  "pages": 46
} as const;

export const CHARACTER_SHEET_MONOCHROME_PACK = {
  "filename": "swordweave-aegis-character-sheets-v0.1-alpha-monochrome.zip",
  "bytes": 12295785,
  "sha256": "d9f68f53dcf280fe4b931c8c30d3875794082f412e17757e0eb9891241bbb10c",
  "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/swordweave-aegis-character-sheets-v0.1-alpha-monochrome.zip",
  "color": false,
  "pages": 46
} as const;

export const CHARACTER_SHEET_FILES = [
  {
    "id": "aegis-blank-portrait-normal",
    "label": "Portrait - Normal",
    "group": "blank-front",
    "pages": 1,
    "bytes": 2219752,
    "sha256": "95d081dc6481acd0e0b4f0fafdca50db7cc1660fc49feaaec17b5404faa4f962",
    "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/aegis-blank-portrait-normal.pdf",
    "edition": "aegis_portrait_normal",
    "description": "Five spacious rule cards beside your owned access, with space for conditions and resources."
  },
  {
    "id": "aegis-blank-portrait-dense",
    "label": "Portrait - Dense",
    "group": "blank-front",
    "pages": 1,
    "bytes": 2221071,
    "sha256": "dfa4584a072a8a7fea63f1ed50ab7901daef7a247ad6c1eb0049c6b9d6973abf",
    "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/aegis-blank-portrait-dense.pdf",
    "edition": "aegis_portrait_dense",
    "description": "Fourteen quick rules in two columns, plus owned access and session trackers."
  },
  {
    "id": "aegis-blank-landscape-normal",
    "label": "Landscape - Normal",
    "group": "blank-front",
    "pages": 1,
    "bytes": 2221103,
    "sha256": "3ad3d202e649d33d55b7106afab9662e5cc9a37d721fc3db34eae353df59e60c",
    "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/aegis-blank-landscape-normal.pdf",
    "edition": "aegis_landscape_normal",
    "description": "Fold between the character panel and twelve rule cards in two columns."
  },
  {
    "id": "aegis-blank-landscape-dense",
    "label": "Landscape - Dense",
    "group": "blank-front",
    "pages": 1,
    "bytes": 2221450,
    "sha256": "20719d89b83969001f683c9d1dbd5d0692c1c030a0201031042a081aa2341dae",
    "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/aegis-blank-landscape-dense.pdf",
    "edition": "aegis_landscape_dense",
    "description": "Fold between the character panel and sixteen quick rules in two compact columns."
  },
  {
    "id": "aegis-blank-supporting-portrait",
    "label": "Blank supporting pages - portrait",
    "group": "blank-support",
    "pages": 13,
    "bytes": 2297398,
    "sha256": "fae337243c3c17e17262753b4c91e1de1e23402b82e9b09b701c3e72cc0a2bb3",
    "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/aegis-blank-supporting-portrait.pdf",
    "edition": "aegis_supporting_portrait",
    "description": "Print single pages for a binder. Page 6 tracks one companion or vehicle. Page 8 separates character and External BU."
  },
  {
    "id": "aegis-blank-supporting-landscape",
    "label": "Blank supporting pages - landscape",
    "group": "blank-support",
    "pages": 13,
    "bytes": 2293408,
    "sha256": "b4489e7168a4a240ca46f9744068ca112efd855a55e00792f0798e3453fe4a7e",
    "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/aegis-blank-supporting-landscape.pdf",
    "edition": "aegis_supporting_landscape",
    "description": "Two facing panels per sheet. Print page 7 for resources, or page 11 for consequences and recovery."
  },
  {
    "id": "aegis-example-tarn",
    "label": "Tarn Emberpost - level 1 example",
    "group": "example",
    "pages": 7,
    "bytes": 2712497,
    "sha256": "9476eef19d617449e34afc2f55fc2efd0460ab478af54c16f55bcf7274d42c04",
    "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/aegis-example-tarn.pdf",
    "edition": "aegis_example_tarn",
    "description": "Level 1 in portrait. Follow Tarn’s Tier I action from the guide to its full rule and the blade that supplies the die."
  },
  {
    "id": "aegis-example-orren",
    "label": "Orren Vaultwright - level 16 example",
    "group": "example",
    "pages": 9,
    "bytes": 2966782,
    "sha256": "1e181eae70ce9e7d307e2ab1ec5c4b0c5f0efc66003edcf8c0163c5e1926aa79",
    "href": "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/aegis-example-orren.pdf",
    "edition": "aegis_example_orren",
    "description": "Level 16 in dense landscape. Trace Orren’s purchased tiers, item rules, conditional bonuses and totals."
  }
] as const;

export const CHARACTER_SHEET_PREVIEW = "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/aegis-four-formats.webp";
export const CHARACTER_SHEET_README = "/character-sheets/aegis-v0.1-alpha-2026-12-16-r4/READ-ME.txt";

export function characterSheetDownloadEvent(id: typeof CHARACTER_SHEET_FILES[number]['id'] | 'pack' | 'monochrome-pack', placement: 'books' | 'press'): AnalyticsEvent {
  if (id === 'monochrome-pack') return { name: 'file_download', params: { book_id: 'character_sheet_pack', edition: 'aegis_pack_monochrome', release_version: 'v0.1-alpha', placement } };
  if (id === 'pack') return { name: 'file_download', params: { book_id: 'character_sheet_pack', edition: 'aegis_pack', release_version: 'v0.1-alpha', placement } };
  const file = CHARACTER_SHEET_FILES.find(file => file.id === id);
  if (!file) throw new Error('Unknown character-sheet download');
  const book_id = file.group === 'blank-front' ? 'character_sheet_front' : file.group === 'blank-support' ? 'character_sheet_support' : 'character_sheet_example';
  return { name: 'file_download', params: { book_id, edition: file.edition, release_version: 'v0.1-alpha', placement } };
}
