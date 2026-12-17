import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { describe, expect, it, vi } from 'vitest';
import { BookReader } from '@/components/publications/book-reader';
import { publicBookRedirects } from '@/lib/assets/public-art';
import { GUIDE_BOOK_REFERENCES } from '../book-links';
import { CORE_BOOKS } from '../books';
import { bookPdfDownloads } from '../downloads';
import { currentSection, readerIndex } from '../reader-index';

vi.mock('@/components/layout/global-controls', () => ({ useGlobalControls: () => ({ dark: false, toggleDark: vi.fn() }) }));
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => createElement('a', props) }));

describe('digital reading editions', () => {
  it.each(CORE_BOOKS)('keeps every $slug section, permalink and PDF target in the reader', book => {
    const $ = load(renderToStaticMarkup(createElement(BookReader, { book })));
    const ids = $('h2[id],h3[id]').toArray().map(node => $(node).attr('id'));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(book.headings.map(h => h.id));
    expect($('h1')).toHaveLength(1);
    expect($('.sw-book-contents-body nav:not(.sw-book-switch) a')).toHaveLength(ids.length);
    expect($('.sw-book-topic-index a')).toHaveLength(ids.length - 1);
    expect($('h2[id] > a,h3[id] > a').toArray().map(node => $(node).attr('href'))).toEqual(ids.map(id => '#' + id));
    const targets = new Set($('[id]').toArray().map(node => $(node).attr('id')));
    expect($('a[href^="#"]').toArray().filter(node => !targets.has($(node).attr('href')?.slice(1)))).toEqual([]);
    const downloads = bookPdfDownloads(book).map(pdf => pdf.href);
    for (const selector of ['.sw-book-editions a', '.sw-book-pdf-menu a']) {
      expect($(selector).toArray().map(node => $(node).attr('href'))).toEqual(downloads);
    }
    const assets = publicBookRedirects().map(asset => asset.source);
    expect(assets).toEqual(expect.arrayContaining(downloads));
    expect($('.sw-book-figure:not(.sw-book-map) .sw-book-figure-visual[tabindex="0"]')).toHaveLength(book.blocks.filter(b => b.type === 'figure').length);
    expect($('.sw-book-table-wrap[tabindex="0"]')).toHaveLength(book.blocks.filter(b => b.type === 'table').length);
    expect($('.sw-book-sheet')).toHaveLength(book.blocks.filter(b => b.type === 'worksheet').length);
  });

  it('preserves the published rules and resource landing sections', () => {
    const references = [
      ...Object.values(GUIDE_BOOK_REFERENCES),
      ...['lesson-a-custom-resource-needs-a-real-procedure', 'agree-consequences-as-part-of-the-working', 'push-the-limits']
        .map(anchor => ({ slug: 'players-handbook', anchor })),
    ];
    for (const { slug, anchor } of references) {
      expect(CORE_BOOKS.find(b => b.slug === slug)?.headings.some(h => h.id === anchor), slug + '#' + anchor).toBe(true);
    }
  });

  it.each(CORE_BOOKS)('indexes visible $slug paragraphs, tables, figure labels and section titles without link URLs', book => {
    const { chapters, sections, search } = readerIndex(book);
    expect(search('   ')).toEqual(book.headings);
    expect(search('  ONE INTENT, SIX    CHECKS, FOUR HITS ')).toHaveLength(1);
    expect(search('Scaling Multiattack').length).toBeGreaterThan(0);
    expect(search('no such rule here')).toEqual([]);
    expect(search('#push-the-limits')).toEqual([]);
    expect(sections.map(s => s.heading)).toEqual(book.headings);
    let chapter = '';
    for (const section of sections) {
      if (section.heading.level === 2) chapter = section.heading.id;
      expect(chapters[section.chapter]?.id).toBe(chapter);
    }
  });

  it('finds supplementary material from the actual heading that contains it', () => {
    const handbook = readerIndex(CORE_BOOKS.find(b => b.slug === 'players-handbook')!);
    expect(handbook.search('Ordinary d6 hit').length).toBeGreaterThan(0);
    for (const book of CORE_BOOKS.filter(b => b.slug !== 'srd')) {
      expect(readerIndex(book).search('linked workings or gear').map(h => h.id)).toContain('table-sheet-track-a-named-resource');
    }
    const guide = readerIndex(CORE_BOOKS.find(b => b.slug === 'game-masters-guide')!);
    expect(guide.search('wet passage').map(h => h.id)).toContain('adventure-the-gate-that-will-not-open');
  });

  it('tracks a jump into a long section in either direction and resets at the title', () => {
    const tops = [470, 650, 3100, 3400];
    const visible = (line: number) => currentSection(tops.length, i => (tops[i] ?? Infinity) <= line);
    expect([0, 470, 3100, 3500, 2700, 649, 0].map(visible)).toEqual([-1, 0, 2, 3, 1, 0, -1]);
    expect(currentSection(0, () => true)).toBe(-1);
  });
});
