import { describe, expect, it } from 'vitest';
import { bookDownloadEvent, bookPdfDownloads } from './downloads';
import { validEvent } from '@/lib/analytics/contract';

describe('current GM Guide publication downloads', () => {
  const book = { slug: 'game-masters-guide', lightPdf: '/books/v0.1-alpha/game-masters-guide.pdf', darkPdf: '/books/v0.1-alpha/game-masters-guide-dark.pdf' };
  it('offers reading and full-resolution organic PDFs and includes the current screen edition', () => {
    const downloads = bookPdfDownloads(book);
    expect(downloads.map(pdf => pdf.href)).toEqual([book.lightPdf, '/books/v0.1-alpha/game-masters-guide-full.pdf', book.darkPdf]);
    expect(downloads.map(pdf => pdf.label)).toEqual(['Illustrated PDF (76.7 MB)', 'High-resolution PDF (315.3 MB)', 'Dark PDF (60.3 MB)']);
    expect(downloads[0]?.detail).toContain('280 pages');
  });
  it('reports actual release editions rather than light/dark or PHB editions', () => {
    const events = bookPdfDownloads(book).map(pdf => bookDownloadEvent(book.slug, pdf.href, 'books'));
    expect(events.map(event => event.params.edition)).toEqual(['gm_organic', 'gm_organic_full', 'dark']);
    expect(events.every(event => event.params.book_id === 'gm_guide' && validEvent(event))).toBe(true);
  });
  it('shows the byte counts of the new illustrated and screen Handbook files', () => {
    const books = bookPdfDownloads({ slug: 'players-handbook', lightPdf: 'light', darkPdf: 'dark' });
    expect(books.map(pdf => pdf.label)).toEqual([
      'Illustrated PDF (27.2 MB)', 'High-resolution PDF (208.9 MB)', 'Dark PDF (52.7 MB)',
    ]);
    expect(books[1]?.href).toBe('/books/v0.1-alpha/players-handbook-full.pdf');
  });
  it('preserves the existing PHB and distinguishes the current SRD screen edition', () => {
    expect(bookDownloadEvent('players-handbook', '/books/v0.1-alpha/players-handbook.pdf', 'reader').params.edition).toBe('interwoven');
    expect(bookDownloadEvent('srd', '/books/v0.1-alpha/srd-dark.pdf', 'books').params.edition).toBe('dark');
  });
});

describe('current SRD reference publication', () => {
  const book = { slug: 'srd', lightPdf: '/books/v0.1-alpha/srd.pdf', darkPdf: '/books/v0.1-alpha/srd-dark.pdf' };
  it('offers the standalone reference with its size/page count and includes a current dark file', () => {
    expect(bookPdfDownloads(book)).toEqual([
      { href: book.lightPdf, label: 'Reference PDF (16.0 MB)', detail: '90 pages · Reference edition' },
      { href: book.darkPdf, label: 'Dark PDF (3.8 MB)', detail: '126 pages · Screen edition' },
    ]);
  });
  it('sends the actual reference edition through the existing closed consented event contract', () => {
    const event = bookDownloadEvent(book.slug, book.lightPdf, 'reader');
    expect(event.params).toEqual({ book_id: 'srd', edition: 'srd_reference', release_version: 'v0.1-alpha', placement: 'reader' });
    expect(validEvent(event)).toBe(true);
  });
});
