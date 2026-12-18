import { describe, expect, it, vi } from 'vitest';
import { PUBLIC_PAGES, PUBLIC_MARKDOWN_ASSETS, markdownPath } from '../public-pages';
import { bookMarkdown, guideMarkdown, publicHtmlMarkdown, CORE_BOOKS } from '../markdown';
import { publicPageMetadata } from '../metadata';
import sitemap from '@/app/sitemap';
import robots from '@/app/robots';

vi.mock('next/server', async importOriginal => ({
  ...await importOriginal<typeof import('next/server')>(),
  connection: async () => {},
}));

describe('public discovery', () => {
  it('maps only curated public pages to distinct canonical URLs and formats', async () => {
    expect(Object.keys(PUBLIC_PAGES)).toHaveLength(17);
    expect(await sitemap()).toHaveLength(17);
    expect(PUBLIC_PAGES['/press']).toBeDefined();
    expect(PUBLIC_PAGES['/creating-a-character']).toBeDefined();
    expect(PUBLIC_PAGES['/tutorials/create-a-primitive']).toBeDefined();
    expect(PUBLIC_MARKDOWN_ASSETS.has('/press/fact-sheet.md')).toBe(true);
    expect(PUBLIC_MARKDOWN_ASSETS.has('/characters/private.md')).toBe(false);
    for (const path of Object.keys(PUBLIC_PAGES)) {
      expect(publicPageMetadata(path).alternates?.canonical).toBe(`https://www.swordweave.quest${path === '/' ? '' : path}`);
      expect(publicPageMetadata(path).alternates?.types).toEqual({ 'text/plain': `https://www.swordweave.quest${markdownPath(path)}` });
      expect(markdownPath(path)).toMatch(/\.md$/);
    }
    expect((await robots()).rules).toEqual([{
      userAgent: '*', allow: '/',
      disallow: ['/api/', '/library/item/*/versions', '/atelier?*edit='],
    }]);
    expect(publicPageMetadata('/characters/private').robots).toEqual({ index: false, follow: true });
  });
  it('keeps preview and restore deployments entirely outside discovery', async () => {
    try {
      for (const mode of ['preview', 'restore']) {
        vi.stubEnv('SW_DEPLOYMENT_MODE', mode);
        expect((await robots()).rules).toEqual([{ userAgent: '*', disallow: '/' }]);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('exports the actual complete book source, including table, rules and edition warning', () => {
    for (const book of CORE_BOOKS) {
      const text = bookMarkdown(book);
      for (const block of book.blocks) if (block.type === 'paragraph' || block.type === 'heading') expect(text).toContain(block.text);
      expect(text).toContain('Revised downloadable PDF editions may differ');
      expect(text.length).toBeGreaterThan(10000);
    }
    expect(guideMarkdown()).toContain('Your first game');
  });
  it('converts public rendered content without scripts, navigation, form fields or auth state', () => {
    const md = publicHtmlMarkdown('<div class="sw-public-site"><nav>Private menu</nav><h1>Test</h1><p>Public text <a href="/rules">Rules</a></p><script>secret-auth</script><form><input value="secret-email"/></form><table><tr><th>Rule</th><th>Cost</th></tr><tr><td>Touch</td><td>0</td></tr></table></div>', '/start');
    expect(md).toContain('[Rules](https://www.swordweave.quest/rules)');
    expect(md).toContain('| Touch | 0 |');
    expect(md).not.toMatch(/secret|Private menu/);
    expect(() => publicHtmlMarkdown('<h1>Missing scope</h1>', '/start')).toThrow();
  });
  it('preserves complete headings and table qualifications, links and line breaks', () => {
    const md = publicHtmlMarkdown('<div class="sw-public-site"><h1>Bring someone<br><em>only you could imagine.</em></h1><h2>The budget grows.<br>The person changes.</h2><table><caption>Selected progression levels, continuing beyond 20</caption><tr><th>Level</th><th>Reference</th></tr><tr><th>21</th><td><a href="/rules#growth">Growth rules</a><br>Agree scope | cost</td></tr></table></div>', '/character');
    expect(md).toContain('# Bring someone _only you could imagine._\n');
    expect(md).toContain('## The budget grows. The person changes.\n');
    expect(md).toContain('Selected progression levels, continuing beyond 20\n\n| Level | Reference |');
    expect(md).toContain('[Growth rules](https://www.swordweave.quest/rules#growth)');
    expect(md).toContain('<br>Agree scope \\| cost');
    expect(md).toContain('| 21 |');
  });
});
