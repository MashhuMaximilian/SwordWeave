import { NERIS_MATERIAL, SESSION_MATERIAL } from '@/lib/marketing/material-paths';
import pages from './pages.json';
import catalogue from '@/lib/publications/catalogue.json';

export const SITE_URL = 'https://www.swordweave.quest';
// Markdown syntax and .md URLs are retained. Some live search readers reject
// text/markdown, so use the broadly supported plain-text transport for exports.
export const PUBLIC_MARKDOWN_MEDIA_TYPE = 'text/plain';
export type PublicPage = { title: string; description: string; group: string };
export const PUBLIC_PAGES: Record<string, PublicPage> = {
  ...pages,
  ...Object.fromEntries(catalogue.map(book => [`/books/${book.slug}`, {
    title: `${book.title} · SwordWeave v0.1 alpha`, description: book.description, group: 'books',
  }])),
};
export const markdownPath = (path: string) => path === '/' ? '/index.md' : `${path}.md`;
// Deliberately public files in the downloadable kit are assets, not extra pages.
export const PUBLIC_MARKDOWN_ASSETS = new Set([
  '/press/README.md', '/press/fact-sheet.md', '/press/captions.md', '/press/asset-notices.md',
  `${SESSION_MATERIAL}.md`, `${NERIS_MATERIAL}.md`,
  '/press/materials/swordweave-first-session-run-sheet.md', '/press/materials/swordweave-build-with-neris.md',
]);
export function isPublicPage(path: string) { return Object.hasOwn(PUBLIC_PAGES, path); }
