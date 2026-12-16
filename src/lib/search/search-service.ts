// =============================================================================
// Search service — Phase 6.5 #16
//
// Powers /search?q=... page. Uses ILIKE across name + body-text columns
// across all library content types. Returns a flat list of hits sorted
// by a weighted relevance score (name match > body match).
//
// NOTE: This is the ILIKE implementation. Future enhancement: Postgres
// pg_trgm for fuzzy + tsvector for full-text. The score field and sort
// layer here are designed to swap to FTS ranking without API changes.
// =============================================================================

import { and, ilike, inArray, or, sql, type SQLWrapper } from "drizzle-orm";
import { db } from "@/db/client";
import { visibilityCondition } from "@/lib/publishing/library-query";
import {
  capabilities,
  characters,
  effects,
  items,
  primitives,
  heritage,
} from "@/db/schema";

export type SearchTargetType =
  | "PRIMITIVE"
  | "CAPABILITY"
  | "EFFECT"
  | "CHARACTER"
  | "ITEM"
  | "LINEAGE_TEMPLATE"
  | "UPBRINGING_TEMPLATE"
  | "MANIFEST_TEMPLATE";

export interface SearchHit {
  id: string;
  targetType: SearchTargetType;
  name: string;
  description: string | null;
  imageUrl: string | null;
  authorUsername: string | null;
  /** 0..1, name-match-heavy weighted score */
  score: number;
}

export interface SearchResult {
  hits: SearchHit[];
  total: number;
  query: string;
}

interface SearchOptions {
  query: string;
  targetType?: SearchTargetType;
  limit?: number;
  offset?: number;
}

const DEFAULT_LIMIT = 30;

// Global search is a public discovery surface. Apply the Library's public
// gate before ranking, paging or deriving snippets, even for signed-in users.
export async function searchLibrary({
  query,
  targetType,
  limit = DEFAULT_LIMIT,
  offset = 0,
}: SearchOptions): Promise<SearchResult> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return { hits: [], total: 0, query: "" };
  }

  // ILIKE pattern; escape % and _ so user input doesn't act as wildcards.
  const escaped = trimmed.replace(/[\\%_]/g, (c) => `\\${c}`);
  const pattern = `%${escaped}%`;
  const startsPattern = `${escaped}%`;

  // Build a per-call relevance expression that captures the user's query.
  function scoreExpr(nameCol: SQLWrapper, bodyCol: SQLWrapper) {
    return sql<number>`CASE
      WHEN LOWER(${nameCol}) LIKE LOWER(${trimmed}) || '%' THEN 1.0
      WHEN LOWER(${nameCol}) LIKE '%' || LOWER(${trimmed}) || '%' THEN 0.8
      WHEN ${bodyCol} IS NOT NULL AND LOWER(${bodyCol}) LIKE '%' || LOWER(${trimmed}) || '%' THEN 0.5
      ELSE 0.3
    END`.as("score");
  }

  // Decide which tables to query based on optional type filter.
  const wants = (t: SearchTargetType): boolean =>
    !targetType || targetType === t;

  // For multi-type search we run one query per table and merge.
  const perTypeLimit = targetType ? limit : Math.ceil(limit / 7) + 5;

  const hits: SearchHit[] = [];

  if (wants("PRIMITIVE")) {
    const nameOrBody = or(
      ilike(primitives.name, pattern),
      ilike(primitives.name, startsPattern),
      ilike(primitives.mechanicalOutputText, pattern),
      ilike(primitives.narrativeRule, pattern),
    );
    const rows = await db
      .select({
        id: primitives.id,
        name: primitives.name,
        body: primitives.mechanicalOutputText,
        imageUrl: sql<string | null>`NULL`,
        authorUsername: sql<string | null>`NULL`,
        score: scoreExpr(primitives.name, primitives.mechanicalOutputText),
      })
      .from(primitives)
      .where(
        and(
          visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, undefined, sql`${primitives.isPublic}`),
          nameOrBody,
        ),
      )
      .orderBy(sql`score DESC`, sql`${primitives.name} ASC`)
      .limit(perTypeLimit)
      .offset(offset);
    for (const r of rows) {
      hits.push({
        id: String(r.id),
        targetType: "PRIMITIVE",
        name: r.name,
        description: r.body ?? null,
        imageUrl: r.imageUrl,
        authorUsername: r.authorUsername,
        score: Number(r.score ?? 0),
      });
    }
  }

  if (wants("CAPABILITY")) {
    const nameOrBody = or(
      ilike(capabilities.name, pattern),
      ilike(capabilities.verboseDescription, pattern),
    );
    const rows = await db
      .select({
        id: capabilities.id,
        name: capabilities.name,
        body: capabilities.verboseDescription,
        authorUsername: sql<string | null>`NULL`,
        score: scoreExpr(capabilities.name, capabilities.verboseDescription),
      })
      .from(capabilities)
      .where(
        and(
          visibilityCondition("CAPABILITY", sql`${capabilities.id}`, sql`${capabilities.userId}`, undefined, sql`${capabilities.isPublic}`),
          nameOrBody,
        ),
      )
      .orderBy(sql`score DESC`, sql`${capabilities.name} ASC`)
      .limit(perTypeLimit)
      .offset(offset);
    for (const r of rows) {
      hits.push({
        id: String(r.id),
        targetType: "CAPABILITY",
        name: r.name,
        description: r.body,
        imageUrl: null,
        authorUsername: r.authorUsername,
        score: Number(r.score ?? 0),
      });
    }
  }

  if (wants("EFFECT")) {
    const nameOrBody = or(
      ilike(effects.name, pattern),
      ilike(effects.narrativeDescription, pattern),
    );
    const rows = await db
      .select({
        id: effects.id,
        name: effects.name,
        body: effects.narrativeDescription,
        authorUsername: sql<string | null>`NULL`,
        score: scoreExpr(effects.name, effects.narrativeDescription),
      })
      .from(effects)
      .where(and(visibilityCondition("EFFECT", sql`${effects.id}`, sql`${effects.userId}`, undefined, sql`${effects.isPublic}`), nameOrBody))
      .orderBy(sql`score DESC`, sql`${effects.name} ASC`)
      .limit(perTypeLimit)
      .offset(offset);
    for (const r of rows) {
      hits.push({
        id: String(r.id),
        targetType: "EFFECT",
        name: r.name,
        description: r.body,
        imageUrl: null,
        authorUsername: r.authorUsername,
        score: Number(r.score ?? 0),
      });
    }
  }

  if (wants("ITEM")) {
    const nameOrBody = or(
      ilike(items.name, pattern),
      ilike(items.description, pattern),
    );
    const rows = await db
      .select({
        id: items.id,
        name: items.name,
        body: items.description,
        authorUsername: sql<string | null>`NULL`,
        score: scoreExpr(items.name, items.description),
      })
      .from(items)
      .where(and(visibilityCondition("ITEM", sql`${items.id}`, sql`${items.userId}`, undefined, sql`${items.isPublic}`), nameOrBody))
      .orderBy(sql`score DESC`, sql`${items.name} ASC`)
      .limit(perTypeLimit)
      .offset(offset);
    for (const r of rows) {
      hits.push({
        id: String(r.id),
        targetType: "ITEM",
        name: r.name,
        description: r.body,
        imageUrl: null,
        authorUsername: r.authorUsername,
        score: Number(r.score ?? 0),
      });
    }
  }

  if (
    wants("LINEAGE_TEMPLATE") ||
    wants("UPBRINGING_TEMPLATE") ||
    wants("MANIFEST_TEMPLATE")
  ) {
    const wantedKinds: string[] = [];
    if (wants("LINEAGE_TEMPLATE")) wantedKinds.push("LINEAGE");
    if (wants("UPBRINGING_TEMPLATE")) wantedKinds.push("UPBRINGING");
    if (wants("MANIFEST_TEMPLATE")) wantedKinds.push("MANIFEST");
    const nameOrBody = or(
      ilike(heritage.name, pattern),
      ilike(heritage.description, pattern),
    );
    const rows = await db
      .select({
        id: heritage.id,
        kind: heritage.kind,
        name: heritage.name,
        body: heritage.description,
        authorUsername: sql<string | null>`NULL`,
        score: scoreExpr(heritage.name, heritage.description),
      })
      .from(heritage)
      .where(
        and(
          visibilityCondition(sql`(${heritage.kind}::text || '_TEMPLATE')::publish_target_type`, sql`${heritage.id}`, sql`${heritage.userId}`, undefined, sql`${heritage.isPublic}`),
          inArray(heritage.kind, wantedKinds as never),
          nameOrBody,
        ),
      )
      .orderBy(sql`score DESC`, sql`${heritage.name} ASC`)
      .limit(perTypeLimit)
      .offset(offset);
    for (const r of rows) {
      hits.push({
        id: String(r.id),
        targetType: `${r.kind}_TEMPLATE` as SearchTargetType,
        name: r.name,
        description: r.body,
        imageUrl: null,
        authorUsername: r.authorUsername,
        score: Number(r.score ?? 0),
      });
    }
  }

  if (wants("CHARACTER")) {
    // A public character sheet hides its notes. Do not match or rank on them.
    const nameMatch = ilike(characters.name, pattern);
    const rows = await db
      .select({
        id: characters.id,
        name: characters.name,
        body: sql<null>`NULL`,
        authorUsername: sql<string | null>`NULL`,
        score: scoreExpr(characters.name, sql`NULL::text`),
      })
      .from(characters)
      .where(
        and(
          visibilityCondition("CHARACTER", sql`${characters.id}`, sql`${characters.userId}`, undefined, sql`${characters.isPublic}`),
          nameMatch,
        ),
      )
      .orderBy(sql`score DESC`, sql`${characters.name} ASC`)
      .limit(perTypeLimit)
      .offset(offset);
    for (const r of rows) {
      hits.push({
        id: String(r.id),
        targetType: "CHARACTER",
        name: r.name,
        description: r.body,
        imageUrl: null,
        authorUsername: r.authorUsername,
        score: Number(r.score ?? 0),
      });
    }
  }

  // Sort all hits by score desc, then name asc
  hits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.name.localeCompare(b.name);
  });

  return {
    hits: hits.slice(0, limit),
    total: hits.length,
    query: trimmed,
  };
}

/**
 * Find which positions in `text` match `query` (case-insensitive).
 * Used to wrap matches in <mark> for highlight rendering.
 */
export function findMatchRanges(
  text: string,
  query: string,
): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  if (!query) return ranges;
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  let idx = lower.indexOf(q);
  while (idx !== -1) {
    ranges.push({ start: idx, end: idx + q.length });
    idx = lower.indexOf(q, idx + q.length);
  }
  return ranges;
}