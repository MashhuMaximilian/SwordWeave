import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import archived from '../../../../docs/publications/quick-core-release-manifest.json';
import release from '../../../../docs/publications/playtest-quick-core-manifest.json';
import { QUICK_CORE_GUIDES, quickCoreDownloadEvent } from '../quick-core';
import { validEvent, type AnalyticsEvent } from '@/lib/analytics/contract';
import { advancedCharacterMarkdown, creatingMarkdown, guideMarkdown } from '@/lib/seo/markdown';
import { GET as llms } from '@/app/llms.txt/route';

describe('compact core', () => {
  it.each(archived.pdfs)('preserves the published October $id file at its original link', pdf => {
    expect(pdf.path).toBe(`public${pdf.href}`);
    const bytes = readFileSync(resolve(process.cwd(), pdf.path));
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(bytes.length).toBe(pdf.bytes);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(pdf.sha256);
  });

  it('lists every guide in the revised set exactly once', () => {
    expect(QUICK_CORE_GUIDES.map(g => g.id)).toEqual(['play', 'run', 'create', 'create-and-publish']);
    expect(release.pdfs.map(pdf => pdf.id)).toEqual(QUICK_CORE_GUIDES.map(g => g.id));
  });

  // Release PDFs live in object storage. The offline PDF verifier checks the
  // binary payloads before generating this source-controlled manifest.
  it.each(release.pdfs)('links the verified $id revision to its source and storage key', pdf => {
    const guide = QUICK_CORE_GUIDES.find(item => item.id === pdf.id);
    expect(guide).toMatchObject({ href: pdf.href, pages: pdf.pages, bytes: pdf.bytes });
    expect(pdf.href).toBe(`/books/v0.1-alpha/playtest-${release.revisionDate}/quick-core/${pdf.id}.pdf`);
    expect(pdf.r2Key).toBe(pdf.href.replace('/books/', 'documents/swordweave/'));
    expect(pdf.path).toBe(`output/pdf/quick-core/${pdf.id}.pdf`);
    expect(createHash('sha256').update(readFileSync(pdf.source)).digest('hex')).toBe(pdf.sourceSha256);
  });

  it('keeps compact downloads distinct from full books within the consent-gated contract', () => {
    for (const guide of QUICK_CORE_GUIDES) {
      expect(validEvent(quickCoreDownloadEvent(guide.id, 'books'))).toBe(true);
      expect(quickCoreDownloadEvent(guide.id, 'books').params.edition).toBe('quick_core');
    }
    expect(validEvent({ name: 'file_download', params: { ...quickCoreDownloadEvent('play', 'rules').params, filename: 'private-title' } } as unknown as AnalyticsEvent)).toBe(false);
  });
  it('includes the matching downloads in complete Markdown guides and the public index', async () => {
    const play = QUICK_CORE_GUIDES.find(g => g.id === 'play')!;
    const create = QUICK_CORE_GUIDES.find(g => g.id === 'create')!;
    const publish = QUICK_CORE_GUIDES.find(g => g.id === 'create-and-publish')!;
    expect(guideMarkdown()).toContain(play.href);
    expect(creatingMarkdown()).toContain(publish.href);
    expect(advancedCharacterMarkdown()).toContain(create.href);
    const index = await llms().text();
    for (const guide of QUICK_CORE_GUIDES) expect(index).toContain(guide.href);
  });
});
