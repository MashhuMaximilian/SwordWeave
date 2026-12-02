import { LibraryHeader } from "@/components/library/library-header";
import { asc, count, desc, sql } from "drizzle-orm";
import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import {
  ArrowRight,
  CircuitBoard,
  Crown,
  Library,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  Wand2,
} from "lucide-react";
import { db } from "@/db/client";
import {
  capabilities,
  capabilityPrimitives,
  effects,
  primitives,
  heritage,
} from "@/db/schema";
import { queryLibrary, visibilityCondition } from "@/lib/publishing/library-query";

export const dynamic = "force-dynamic";

export default async function LibraryHubPage() {
  const {userId:viewer}=await auth();
  const [primitiveCounts, capabilityCount, effectCount, templateCounts, recentCapabilities] =
    await Promise.all([
      db.select({ category: primitives.category, count: count() })
        .from(primitives)
        .where(visibilityCondition("PRIMITIVE",sql`${primitives.id}`,sql`${primitives.userId}`,viewer??undefined,sql`${primitives.isPublic}`))
        .groupBy(primitives.category)
        .orderBy(asc(primitives.category)),
      db.$count(capabilities, visibilityCondition("CAPABILITY",sql`${capabilities.id}`,sql`${capabilities.userId}`,viewer??undefined,sql`${capabilities.isPublic}`)),
      db.$count(effects, visibilityCondition("EFFECT",sql`${effects.id}`,sql`${effects.userId}`,viewer??undefined,sql`${effects.isPublic}`)),
      db.select({ kind: heritage.kind, count: count() })
        .from(heritage)
        .where(visibilityCondition(sql`(${heritage.kind}::text || '_TEMPLATE')::publish_target_type`,sql`${heritage.id}`,sql`${heritage.userId}`,viewer??undefined,sql`${heritage.isPublic}`))
        .groupBy(heritage.kind),
      db.select({
        id: capabilities.id,
        name: capabilities.name,
        type: capabilities.type,
        sourceType: capabilities.sourceType,
        verboseDescription: capabilities.verboseDescription,
        primitiveCount: sql<number>`(
          select count(*)::int from ${capabilityPrimitives}
          where ${capabilityPrimitives.capabilityId} = ${capabilities.id}
        )`,
      })
        .from(capabilities)
        .where(visibilityCondition("CAPABILITY",sql`${capabilities.id}`,sql`${capabilities.userId}`,viewer??undefined,sql`${capabilities.isPublic}`))
        .orderBy(desc(capabilities.createdAt), asc(capabilities.name))
        .limit(6),
    ]);

  const primitiveCount = primitiveCounts.reduce((total, row) => total + row.count, 0);
  const templateCount = new Map(templateCounts.map(row => [row.kind, row.count]));

  // PLAN Eilxina (Mashu 2026-09-09): /library hub CHARACTER tile.
  // Uses the same queryLibrary() dispatch the browse page uses,
  // filtered to targetType=CHARACTER + sort by recency. Limit is
  // generous (we only need the count + top row for the preview).
  const [characterLibrary,monsterLibrary,encounterLibrary] = await Promise.all([queryLibrary({targetType:"CHARACTER",sort:"RECENT",limit:1,...(viewer?{viewerClerkId:viewer}:{})}),queryLibrary({targetType:"MONSTER",sort:"RECENT",limit:1,...(viewer?{viewerClerkId:viewer}:{})}),queryLibrary({targetType:"ENCOUNTER",sort:"RECENT",limit:1,...(viewer?{viewerClerkId:viewer}:{})})]);
  const characterCount=characterLibrary.total;

  const collections = [
    { name: "Primitives", type: "PRIMITIVE", icon: CircuitBoard, tone: "gold", count: primitiveCount, caption: "Individual rules", description: "Reusable access, bonuses, movement and fictional permissions your character can own." },
    { name: "Effects", type: "EFFECT", icon: Sparkles, tone: "copper", count: effectCount, caption: "Reusable combinations", description: "Keep related primitives together, ready to use inside capabilities and items." },
    { name: "Capabilities", type: "CAPABILITY", icon: Library, tone: "teal", count: capabilityCount, caption: "Actions & talents", description: "Saved ideas for quick access, assembled from primitives you can also reuse in new actions." },
  ];
  const shelves = [
    { name: "Lineages", type: "LINEAGE_TEMPLATE", icon: Shield, count: templateCount.get("LINEAGE") ?? 0, description: "Their species, ancestry and inherited qualities." },
    { name: "Upbringings", type: "UPBRINGING_TEMPLATE", icon: ScrollText, count: templateCount.get("UPBRINGING") ?? 0, description: "Their background, work, learning and early training." },
    { name: "Manifests", type: "MANIFEST_TEMPLATE", icon: Wand2, count: templateCount.get("MANIFEST") ?? 0, description: "Their main role and developing build." },
    { name: "Builds", type: "BUILD_TEMPLATE", icon: Crown, count: null, description: "Foundations shared by the community." },
    { name: "Monsters & NPCs", type: "MONSTER", icon: Shield, count: monsterLibrary.total, description: "Find creatures for your world and independent sheets for your table." },
    { name: "Encounters", type: "ENCOUNTER", icon: Swords, count: encounterLibrary.total, description: "Inspect prepared scenes and start your own private run." },
    { name: "Characters", type: "CHARACTER", icon: Swords, count: characterCount, description: "Meet a character. Make your own version." },
  ];
  return (
    <div className="sw-library-landing">
      <LibraryHeader active="HUB"/>

      <section className="sw-library-section" aria-labelledby="collections-title"><div className="sw-library-section-head"><div><p className="sw-library-eyebrow">Curated by the community & SwordWeave</p><h2 id="collections-title">Explore public collections.</h2></div><Link href="/library/collections">Discover collections <ArrowRight aria-hidden="true" /></Link></div><p>Find groups of rules, heritages, equipment, and creatures collected for a theme, campaign, or way of playing.</p></section>
      <section aria-labelledby="mechanics-title" className="sw-library-section"><div className="sw-library-section-head"><div><p className="sw-library-eyebrow">01 / The mechanical pieces</p><h2 id="mechanics-title">Start small. Put it together.</h2></div><Link href="/atelier">Compose in the Atelier <ArrowRight aria-hidden="true" /></Link></div>
        <div className="sw-library-collections">{collections.map(entry=><Link key={entry.type} href={`/library/browse?type=${entry.type}`} className="sw-library-collection" data-tone={entry.tone}><header><span className="sw-library-medallion"><entry.icon aria-hidden="true" /></span><span className="sw-library-count">{entry.count}<small>accessible entries</small></span></header><p className="sw-library-eyebrow">{entry.caption}</p><h3>{entry.name}</h3><p>{entry.description}</p><span className="sw-library-collection__action">Browse {entry.name.toLowerCase()} <ArrowRight aria-hidden="true" /></span></Link>)}</div>
        <div className="sw-library-categories"><span>Inside primitives</span>{primitiveCounts.sort((a,b)=>b.count-a.count).slice(0,5).map(({category,count})=><span key={category}>{category.replace(/_/g," ").toLowerCase()} <strong>{count}</strong></span>)}</div>
      </section>
      <section aria-labelledby="stories-title" className="sw-library-section"><div className="sw-library-section-head"><div><p className="sw-library-eyebrow">02 / Give the rules a life</p><h2 id="stories-title">Heritages, builds, and people.</h2></div></div><div className="sw-library-shelves">{shelves.map(entry=><Link className="sw-library-shelf" key={entry.type} href={`/library/browse?type=${entry.type}`}><entry.icon aria-hidden="true" /><div><h3>{entry.name}</h3><p>{entry.description}</p></div><span>{entry.count !== null && <strong>{entry.count}</strong>}<ArrowRight aria-hidden="true" /></span></Link>)}</div></section>
      {recentCapabilities.length > 0 && <section className="sw-library-section" aria-labelledby="recent-title"><div className="sw-library-section-head"><div><p className="sw-library-eyebrow">03 / Recently added</p><h2 id="recent-title">A few ideas to follow.</h2></div><Link href="/library/browse?type=CAPABILITY">All capabilities <ArrowRight aria-hidden="true" /></Link></div><div className="sw-library-recent">{recentCapabilities.map(cap=><article key={cap.id}><header><h3>{cap.name}</h3><Link href={`/library/browse?type=CAPABILITY&q=${encodeURIComponent(cap.name)}`} aria-label={`Find ${cap.name} in the Library`}><ArrowRight aria-hidden="true" /></Link></header><p className="sw-library-recent__meta">{cap.type.toLowerCase()} · {cap.sourceType.toLowerCase()}</p><p>{cap.verboseDescription}</p><span>{cap.primitiveCount} linked primitives</span></article>)}</div></section>}
      <footer className="sw-library-footer"><div><h2>Make something worth sharing.</h2><p>Use the Atelier to put your own rules and combinations into words.</p></div><Link className="sw-library-primary" href="/atelier">Open the Atelier <ArrowRight aria-hidden="true" /></Link></footer>
    </div>
  );
}
