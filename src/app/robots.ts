import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo/public-pages';
import { isDiscoveryProduction } from '@/lib/seo/discovery-policy';
import { connection } from 'next/server';

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  // Keep current catalogue entries and the guides discoverable. Each entry can
  // fan out into many history, diff and edit URLs. Crawlers need none of those
  // to read the current rule. These hints never replace visibility checks.
  const disallow = ['/api/', '/library/item/*/versions', '/atelier?*edit='];
  return {
    rules: isDiscoveryProduction()
      ? [{ userAgent: '*', allow: '/', disallow }]
      : [{ userAgent: '*', disallow: '/' }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
