import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { load } from 'cheerio';
import { describe, expect, it, vi } from 'vitest';
import { PublicNav } from '../public-nav';
import BooksPage from '@/app/books/page';
import ChatGptGuidePage from '@/app/chatgpt/page';
import { CHATGPT_LISTING_URL } from '@/lib/chatgpt-listing';
import EncountersPage from '@/app/encounters/page';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
vi.mock('@/components/encounters/encounter-archive', () => ({
  EncounterArchive: ({ discovery }: { discovery?: boolean }) => createElement('section', { 'data-discovery': String(discovery) }),
}));
vi.mock('@/components/encounters/encounter-workspace', () => ({
  EncounterWorkspace: ({ startNew }: { startNew?: boolean }) => createElement('section', { 'data-new-workspace': String(startNew) }),
}));

describe('SwordWeave on itch.io', () => {
  it('offers the project alongside the direct downloads', () => {
    const $ = load(renderToStaticMarkup(createElement(BooksPage)));
    const link = $('.sw-download-index a[href="https://mashhul.itch.io/swordweave"]');
    expect(link).toHaveLength(1);
    expect(link.text().trim()).toBe('Download on itch.io');
    expect($('a[href$=".pdf"]').length).toBeGreaterThan(0);
    expect(link.attr('target')).toBe('_blank');
    expect(link.attr('rel')?.split(' ')).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
  });
});

describe('public SwordWeave Companion listing', () => {
  it('uses the published plugin for the shared shortcut and guide', () => {
    const listing = 'https://chatgpt.com/plugins/plugin_asdk_app_6b0858acd2088191b6d795b5d6a8a719';
    expect(CHATGPT_LISTING_URL).toBe(listing);
    const $ = load(renderToStaticMarkup(createElement(ChatGptGuidePage)));
    const install = $('.sw-chatgpt-guide__hero .sw-cta-primary');
    expect(install.attr('href')).toBe(listing);
    expect(install.attr('target')).toBe('_blank');
    expect(install.attr('rel')?.split(' ')).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
    expect($('.sw-chatgpt-guide__status')).toHaveLength(0);
    expect($('#connect a').attr('href')).toBe(listing);
  });
});

describe('public Library discovery without an account provider', () => {
  it('includes Browse library, Monsters and Encounters in the public menu', () => {
    const $ = load(renderToStaticMarkup(createElement(PublicNav)));
    expect($('ul[aria-label="Library"] a').map((_, element) => [[$(element).text(), $(element).attr('href')]]).get()).toEqual([
      ['Browse library', '/library/browse'],
      ['Monsters', '/monsters'],
      ['Encounters', '/encounters'],
    ]);
  });

  it('keeps the character guide and exposes the original-concept guide in Create', () => {
    const $ = load(renderToStaticMarkup(createElement(PublicNav)));
    const entries = $('ul[aria-label="Create"] a').map((_, element) => $(element).attr('href')).get();
    expect(entries).toContain('/character');
    expect(entries).toContain('/creating-a-character');
    expect(entries).toContain('/characters/new');
  });

  it('opens the visibility-filtered public encounter directory rather than the owner-only archive', async () => {
    const $ = load(renderToStaticMarkup(await EncountersPage({ searchParams: Promise.resolve({}) })));
    expect($('[data-discovery="true"]')).toHaveLength(1);
    expect($('[data-new-workspace]')).toHaveLength(0);
  });

  it('retains the existing authenticated creation workspace path', async () => {
    const $ = load(renderToStaticMarkup(await EncountersPage({ searchParams: Promise.resolve({ new: '1' }) })));
    expect($('[data-new-workspace="true"]')).toHaveLength(1);
    expect($('[data-discovery]')).toHaveLength(0);
  });
});
