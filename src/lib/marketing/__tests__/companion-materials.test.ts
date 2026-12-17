import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { describe, expect, it } from 'vitest';
import { CompanionMaterials } from '@/components/marketing/companion-materials';
import { resolveGuideAnchor } from '@/components/rules/learning-guide';
import { CORE_BOOKS } from '@/lib/publications/books';
import { NERIS_COMPARISONS, NERIS_GUIDE } from '@/lib/rules/neris-example';
import { PLAY_GUIDE } from '@/lib/rules/play-guide';
import { PUBLIC_MARKDOWN_ASSETS } from '@/lib/seo/public-pages';
import release from '../../../../docs/publications/playtest-materials-manifest.json';
import materials from '../companion-content.json';
import session from '../first-session-run-sheet.json';
import { NERIS_MATERIAL, SESSION_MATERIAL } from '../material-paths';

const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

describe('first-session and Neris fillable guides', () => {
  it('presents the checked revision consistently in HTML, Markdown and both guide indexes', () => {
    const $ = load(renderToStaticMarkup(createElement(CompanionMaterials)));
    expect($('#materials article')).toHaveLength(2);
    expect(materials.map(m => m.pdf)).toEqual([`${SESSION_MATERIAL}.pdf`, `${NERIS_MATERIAL}.pdf`]);
    for (const material of materials) {
      const article = $(`article[aria-labelledby="${material.slug}"]`);
      expect(article.find('h3').text()).toBe(material.title);
      expect(article.find('details h4')).toHaveLength(material.pageCount);
      expect(article.find('a[download]').attr('href')).toBe(material.pdf);
      expect(article.find(`a[href="${material.markdown}"]`)).toHaveLength(1);
      expect(article.text()).toContain(`${material.fieldCount} fillable fields`);
      expect(PUBLIC_MARKDOWN_ASSETS.has(material.markdown)).toBe(true);
      for (const topics of [PLAY_GUIDE, NERIS_GUIDE]) {
        expect(topics.flatMap(t => t.blocks.flatMap(b => b.links?.map(l => l.url) ?? []))).toContain(material.pdf);
      }
    }
    for (const page of session.pages) {
      expect($('#materials').text()).toContain(page.purpose);
      for (const section of page.sections) expect($('#materials').text()).toContain(section.hint);
    }
    for (const line of Object.values(NERIS_COMPARISONS)) expect($('#materials').text()).toContain(line);
  });

  it.each(release.pdfs)('matches the verified blank files, text and cover for $id', pdf => {
    const material = materials.find(m => m.slug === pdf.id)!;
    expect(pdf.path).toBe('public' + material.pdf);
    expect(pdf.markdown).toBe('public' + material.markdown);
    expect(pdf.pages).toBe(material.pageCount);
    expect(pdf.textFields + pdf.checkboxes).toBe(material.fieldCount);
    expect(digest(pdf.path)).toBe(pdf.sha256);
    expect(digest(pdf.markdown)).toBe(pdf.markdownSha256);
    expect(digest(pdf.preview)).toBe(pdf.previewSha256);
    const markdown = readFileSync(pdf.markdown, 'utf8');
    for (const page of material.pages) {
      expect(markdown).toContain(`## ${page.title}`);
      for (const link of page.links) expect(markdown).toContain(link.url);
    }
  });

  it('retains the local destinations behind the handout links', () => {
    const links = materials.flatMap(m => m.pages.flatMap(p => p.links.map(l => new URL(l.url))));
    for (const url of links) {
      expect(url.origin).toBe('https://www.swordweave.quest');
      if (url.pathname === '/rules' && url.hash) expect(resolveGuideAnchor(PLAY_GUIDE, url.hash)).not.toBeNull();
      if (url.pathname === '/books/players-handbook') {
        const handbook = CORE_BOOKS.find(book => book.slug === 'players-handbook')!;
        expect(handbook.headings.map(h => h.id)).toContain(url.hash.slice(1));
      }
    }
    expect(resolveGuideAnchor(PLAY_GUIDE, '#external-bu')).not.toBeNull();
  });
});
