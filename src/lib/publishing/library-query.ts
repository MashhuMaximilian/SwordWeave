import { checkReadCancelled } from "@/lib/operations/route-usage";
import { publicSummary } from "./public-summary-cache";
import { collections } from "@/db/schema/collections";
import { bestiaryConditions } from "@/lib/monsters/profile-filters";
import type { BestiaryFilters } from "@/lib/monsters/profile";
import { monsters } from "@/db/schema/monsters";
import {
  monsterLibraryColumns,
  monsterLibraryPublication,
  monsterRowsToLibraryItems,
} from "./monster-library-item";
import {
  canonicalLibraryCategory,
  libraryCategoryMembers,
  libraryOrigin,
  libraryTier,
  primitiveGroupKey,
} from "./library-classification";
// =============================================================================
// Library query service — Phase 5 Commit B + C
//
// Powers /library and /library/browse pages with sort + filter + pagination.
//
// Sources:
// - PRIMITIVE: primitives WHERE is_public = true OR user_id IS NULL
// - CAPABILITY: capabilities WHERE is_public = true
// - RACE/BACKGROUND/MANIFEST_TEMPLATE: heritage WHERE is_public = true
// - CHARACTER: characters (user-owned or public)
//
// Engagement metrics are joined from reaction_aggregates / fork_aggregates
// using a synthetic target_id = "<type>:<id>" key (matches the composite
// LibraryItem.id format).
//
// Sort modes:
// - LIKES (default): by likes_count
// - RECENT: by created_at DESC
// - FORKS: by fork_count DESC
// - ALPHABETICAL: by LOWER(name) ASC
//
// Filters:
// - targetType: PRIMITIVE | CAPABILITY | LINEAGE_TEMPLATE | UPBRINGING_TEMPLATE
//              | MANIFEST_TEMPLATE | CHARACTER | ITEM
// - category: primitive category (PRIMITIVE type only)
// - search: ILIKE on name (across all types)
// - authorUsername: filter by user.username (CHARACTER, TEMPLATE only —
//                   primitives are mostly system-authored)
// - minLikes, hasForks: engagement filters
//
// Pagination: limit (default 24, max 100), offset
// =============================================================================

import { and, asc, desc, eq, ilike, inArray, isNull, like, notLike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import {
  builds,
  capabilities,
  capabilityEffects,
  capabilityPrimitives,
  characters,
  effectPrimitives,
  effects,
  follows,
  items,
  itemCapabilities,
  itemEffects,
  itemPrimitives,
  lexiconFamilies,
  primitives,
  primitiveMarketClassifications,
  publications,
  heritage,
  heritageCapabilities,
  heritagePrimitives,
} from "@/db/schema";
import { listEncounterDirectory } from "@/lib/encounters/directory";
import { encounters } from "@/db/schema/encounters";
import { directVisibilityCondition } from "@/lib/encounters/access";
import { mechanicalDescriptionFromModifiers } from "@/lib/primitives/mechanical-rule";
import { resolveEngagementMap as sharedResolveEngagementMap } from "@/lib/engagement/engagement-aggregates";
import { CANONICAL_EXPRESSIONS, MARKET_FAMILIES, MARKET_TEMPLATES } from "@/lib/primitives/canonical-market";
import { isMirrorableOperation, readMirrorMeta } from "@/lib/engine/mirror";
import { loadLibraryFlagCounts } from "@/lib/engagement/library-flag-counts";
import { primitiveMechanicFacets } from "./primitive-discovery-facets";
import { sortLibraryItems } from "./sort-library-items";
import type { HardModifier } from "@/types/swordweave";
import { computeTransitiveBu } from "@/lib/engine/transitive-bu";

export type LibrarySort =
  | "LIKES"
  | "ENGAGEMENT"
  | "RECENT"
  | "FORKS"
  | "ALPHABETICAL"
  | "BU"
  | "BU_DESC"
  | "ALPHABETICAL_DESC";
export type LibraryTargetType =
  | "MONSTER"
  | "ENCOUNTER"
  | "COLLECTION"
  | "PRIMITIVE"
  | "CAPABILITY"
  | "EFFECT"
  | "CHARACTER"
  | "ITEM"
  | "LINEAGE_TEMPLATE"
  | "UPBRINGING_TEMPLATE"
  | "MANIFEST_TEMPLATE"
  // Mashu 2026-07-09: builds now browse-able in the public library.
  // Matches the engagement enum (`publishTargetTypeEnum.BUILD_TEMPLATE`)
  // so reactions + forks join cleanly via the standard composite-id
  // pattern. Display label is normalised to "Build" in the toolbar.
  | "BUILD_TEMPLATE";

export interface LibraryQuery extends BestiaryFilters {
  atelierGroup?: "mechanics" | "heritages" | "all";
  collectionId?: string;
  origin?: "all" | "system" | "community";
  tier?: number;
  targetType?: LibraryTargetType;
  category?: string;
  search?: string;
  authorUsername?: string;
  /**
   * Phase 9 follow-up: filter by the author's Clerk user ID. When
   * set, the query returns rows where the entity's `user_id`
   * (Clerk ID text) matches. Combined with `kind: "fork"` /
   * `kind: "creation"` to slice a profile page into forks vs
   * authored-from-scratch. Mutually compatible with `authorUsername`
   * — when both are set, both filters apply.
   */
  authorClerkId?: string;
  /**
   * Phase 9 follow-up: filter by provenance. "fork" = sourceOrigin
   * starts with "fork:"; "creation" = sourceOrigin is null OR starts
   * with anything else (user:<id>, system:<seed>, etc.). When unset,
   * no filter is applied.
   */
  kind?: "fork" | "creation";
  /**
   * Phase 9 follow-up: filter by visibility tier. The publications
   * table stores `PRIVATE | FOLLOWERS_ONLY | PUBLIC` per
   * (target_type, target_id). The query joins it and applies the
   * right rule:
   *   - PUBLIC: visible to everyone
   *   - FOLLOWERS_ONLY: visible to author + followers of author
   *   - PRIVATE: visible to author only
   *
   * Requires `viewerClerkId` so the followers check can resolve
   * "is the viewer following this author?" — without it, FOLLOWERS_ONLY
   * rows are silently skipped (the safer default).
   */
  visibility?: "PRIVATE" | "FOLLOWERS_ONLY" | "PUBLIC";
  /**
   * Phase 9 follow-up: the Clerk user ID of the viewer making the
   * request. Combined with `visibility` to enforce the visibility
   * tier. When the viewer is the author, all their rows are visible
   * regardless of tier (they always see their own profile).
   */
  viewerClerkId?: string;
  minBu?: number | undefined;
  maxBu?: number | undefined;
  minForks?: number | undefined;
  fromDate?: string | undefined;
  toDate?: string | undefined;
  definitionKind?: "TEMPLATE" | "EXPRESSION" | undefined;
  mirrorableOnly?: boolean;
  recipient?: string | undefined;
  conditionMode?: "conditional" | "always" | undefined;
  mechanicTarget?: string | undefined;
  magnitude?: number | undefined;
  minMagnitude?: number | undefined;
  maxMagnitude?: number | undefined;
  minLikes?: number;
  hasForks?: boolean;
  /**
   * Tag filter — only honoured when `targetType === "ITEM"`. Items
   * store tags as a text[] column. The filter matches items whose
   * tags array contains ALL the values in this list (AND-match,
   * "every listed tag must be present"). Empty array = no filter.
   *
   * The match uses Postgres's `&&` array-overlap operator — true
   * when arrays have at least one element in common — combined
   * with a cardinality check so we get the AND match the user
   * expects. (Plain `&&` would be OR-overlap.)
   */
  tags?: string[];
  sort?: LibrarySort;
  limit?: number;
  offset?: number;
}

export interface LibraryItem {
  encounter?: import("@/lib/encounters/directory").EncounterDirectoryEntry;
  /** Presentation-only artwork for heritage rows. */
  imageUrl?: string | null;
  costTier?: string | null;
  groupKey?: string;
  /** Composite ID: `<type>:<id>` for routing */
  id: string;
  targetType: LibraryTargetType;
  targetId: string;
  name: string;
  description: string | null;
  /** Complete rendered mechanic. For templates this is the placeholder sentence. */
  mechanicalDescription?: string | null;
  mechanicalTemplate?: string | null;
  verboseDescription?: string | null;
  definitionKind?: "TEMPLATE" | "EXPRESSION" | undefined;
  mirrorable?: boolean;
  /** Only included for the weakness picker; uses the existing permission-filtered query. */
  mirrorRules?: { mirrorBuCredit:number; hardModifiers: unknown[]; mirrorVector: string | null; isMirrorable: boolean };
  mechanicTargets?: string[];
  recipients?: string[];
  conditional?: boolean;
  magnitudes?: number[];
  versionNumber?: number | null;
  bindings?: Record<string, unknown>;
  familyKey?: string | null;
  familyLabel?: string | null;
  classificationStatus?: "CLASSIFIED" | "NEEDS_REVIEW" | null;
  directForkCount?: number;
  descendantCount?: number;
  compositionPaths?: LibraryCompositionPath[];
  /** Compact, generated inventory of the record's nested mechanics. */
  compositionSummary?: string | null;
  category: string | null;
  /** BU cost (for primitives), or computed total (for capabilities) */
  buCost: number | null;
  authorId: string | null;
  authorUsername: string | null;
  authorDisplayName: string | null;
  authorAvatarUrl: string | null;
  publishedAt: Date | null;
  likesCount: number;
  dislikesCount: number;
  forkCount: number;
  flagCount?: number;
  viewerReaction?: "LIKE" | "DISLIKE" | null;
  viewerFollowing?: boolean;
  tags: string[];
  /**
   * Phase 9 follow-up: whether this row's author is a Clerk admin.
   * When true, the UI masks `authorUsername` and `authorDisplayName`
   * to null and renders "by System" everywhere — same rule as the
   * OwnerBar's existing "no author" branch. Admins are swordweave
   * staff acting on behalf of the corpus; personal forks from an
   * admin still belong to "system" for attribution purposes (the
   * row's actual author is preserved in `authorId` for audit).
   * `null` when the author is unknown / system-attributed.
   */
  authorIsAdmin: boolean | null;
  /**
   * Visibility tier:
   *   - "PRIVATE"        — author only, no publication row
   *   - "FOLLOWERS_ONLY" — author + their followers
   *   - "PUBLIC"         — everyone
   * Defaults to "PUBLIC" for rows that came through the public library
   * query (the WHERE clause already filters by isPublic = true).
   */
  visibility?: "PRIVATE" | "FOLLOWERS_ONLY" | "PUBLIC";
  /**
   * Phase 9 follow-up: provenance marker — "user:<clerkId>" for
   * authored-from-scratch, "fork:<sourceId>" for forks of someone
   * else's entity, "system:<seed>" for system-attributed rows, or
   * null. The My Creations "Kind" filter chip ("Forks only" vs
   * "Creations only") slices on `sourceOrigin?.startsWith("fork:")`.
   * Profile pages render it as the "SOURCE: <origin>" pill.
   */
  sourceOrigin: string | null;
  // Phase 8: per-entity iconography. All 4 are nullable on the row —
  // iconSource null = no icon set, iconColor defaults to "#ffffff" in DB.
  iconSource: "GAME_ICONS" | "UPLOAD" | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string;
}

export interface LibraryCompositionPath {
  primitiveId: number;
  primitiveName: string;
  mechanicalDescription: string;
  path: string[];
  buCost: number;
  quantity: number;
  containers: Array<{ targetType: "CAPABILITY" | "EFFECT"; targetId: string; name: string }>;
}

/**
 * Resolve the effective icon for a row that was selected from the DB
 * with BOTH the live icon_* columns and the proposed icon_proposed_*
 * columns. The proposed columns are populated by the backfill script
 * (scripts/backfill-icon-proposals.mts) which writes a heuristic guess
 * for every entity. The live columns stay null until the user explicitly
 * accepts a proposal or picks an icon from the form.
 *
 * Why fall back to proposed at the read layer instead of a separate
 * "promote" migration:
 *  - The user asked for cards to show icons. They didn't ask to commit
 *    proposals. A read-time fallback ships the visible result without
 *    a destructive write that the user can't undo.
 *  - A future "Accept proposal" button can still copy proposed_* into
 *    icon_* if the user wants to commit permanently. Until then, the
 *    proposal is just the visible default.
 *  - The DB-level fallback (COALESCE in the SELECT) would be more
 *    efficient but Drizzle's typed select shape makes it awkward to
 *    widen two nullable columns into one "effective" value across five
 *    fetch functions. A tiny helper here keeps the call sites tidy.
 */
export function resolveIcon(row: {
  iconSource: string | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string | null;
  iconProposedSource: string | null;
  iconProposedKey: string | null;
  iconProposedUrl: string | null;
  iconProposedColor: string | null;
}): {
  iconSource: "GAME_ICONS" | "UPLOAD" | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string;
} {
  if (row.iconSource) {
    return {
      iconSource: row.iconSource as "GAME_ICONS" | "UPLOAD",
      iconKey: row.iconKey,
      iconUrl: row.iconUrl,
      iconColor: row.iconColor ?? "#ffffff",
    };
  }
  if (row.iconProposedSource) {
    return {
      iconSource: row.iconProposedSource as "GAME_ICONS" | "UPLOAD",
      iconKey: row.iconProposedKey,
      iconUrl: row.iconProposedUrl,
      iconColor: row.iconProposedColor ?? "#ffffff",
    };
  }
  return {
    iconSource: null,
    iconKey: null,
    iconUrl: null,
    iconColor: row.iconColor ?? "#ffffff",
  };
}

export interface LibraryResult {
  items: LibraryItem[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Query the public library: union of public primitives + capabilities +
 * heritage + characters, with engagement metrics and sort/filter/pagination.
 */
export async function queryLibrary(q: LibraryQuery): Promise<LibraryResult> {
  return publicSummary("cards", q, () => queryLibraryResult(q, false));
}

/** Internal discovery surfaces need the complete authorized corpus, not a UI page.
 * Reuse the same visibility/classification pipeline without repeating every DB
 * query once per page. Public HTTP browsing remains capped at 100 entries. */
export async function queryCompleteLibrary(q: LibraryQuery): Promise<LibraryItem[]> {
  return (await queryLibraryResult(q, true)).items;
}

/** Character suggestions rank by mechanics, not social metrics.
 * Preserve all eligible bundles and the admin classification used by origin filters. */
export async function queryDiscoveryLibrary(targetType: LibraryTargetType, viewerClerkId: string): Promise<LibraryItem[]> {
  const items = await fetchLibraryBranches({ targetType, viewerClerkId, complete: true });
  const authors = await resolveAuthorMap(items.map(item => item.authorId));
  for (const item of items) item.authorIsAdmin = item.authorId ? authors.get(item.authorId)?.isAdmin ?? false : false;
  return items;
}

type LibraryFetchQuery = LibraryQuery & { searchWords?: string[]; complete?: boolean; metadataOnly?: boolean; pageIds?: string[]; candidateBudget?:{remaining:number} };
const LIBRARY_CANDIDATE_LIMIT = 5000;
export class LibraryQueryBudgetError extends Error { constructor(){super("Library query exceeds 5,000 candidates. Choose a type, collection, author or narrower search.");this.name="LibraryQueryBudgetError";} }
/** Rendered mechanics, transitive BU and mechanic search require the full candidate
 * graph. Normal browsing sorts only metadata and hydrates the selected page. */
function canStageLibrary(q:LibraryQuery):boolean {
 const usesBudget = q.sort === "BU" || q.sort === "BU_DESC" || q.minBu !== undefined || q.maxBu !== undefined;
 return (!q.search?.trim() || q.targetType === "PRIMITIVE") && (!usesBudget || q.targetType === "MONSTER" || q.targetType === "PRIMITIVE")
  && !q.tier && !q.definitionKind
  && !q.mirrorableOnly && !q.recipient && !q.conditionMode && !q.mechanicTarget
  && q.magnitude===undefined && q.minMagnitude===undefined && q.maxMagnitude===undefined && !q.tags?.length;
}
function libraryProjection<T extends Record<string,unknown>>(q:LibraryFetchQuery,columns:T):T {
 if(!q.metadataOnly)return columns;
 const keep=new Set(["id","name","userId","createdAt","sourceOrigin","kind","visibility","forkedFromId"]);
 if (q.targetType === "PRIMITIVE") keep.add("buCost");
 return Object.fromEntries(Object.entries(columns).filter(([key])=>keep.has(key))) as T;
}
function candidateCondition(q:LibraryFetchQuery,targetType:LibraryTargetType|"HERITAGE",id:SQL):SQL {
 if(!q.pageIds)return sql`true`;
 const ids=q.pageIds.filter(key=>targetType==="HERITAGE"?/_TEMPLATE:/.test(key)&&!key.startsWith("BUILD_TEMPLATE:"):key.startsWith(`${targetType}:`)).map(key=>key.slice(key.indexOf(":")+1));
 return ids.length?sql`${id}::text IN (${sql.join(ids.map(value=>sql`${value}`),sql`,`)})`:sql`false`;
}
function metadataItems(rows:Record<string,unknown>[],type:LibraryTargetType|"HERITAGE"):LibraryItem[]{
 return rows.map(row=>{
  const targetType=type==="HERITAGE"?`${row["kind"]}_TEMPLATE` as LibraryTargetType:type;
  const targetId=String(row["id"]);
  return {id:`${targetType}:${targetId}`,targetType,targetId,name:String(row["name"]),description:null,category:null,buCost:typeof row["buCost"] === "number" ? row["buCost"] : null,iconSource:null,iconKey:null,iconUrl:null,iconColor:"#ffffff",authorId:row["userId"] as string|null,authorUsername:null,authorDisplayName:null,authorAvatarUrl:null,authorIsAdmin:false,publishedAt:row["createdAt"] as Date|null,likesCount:0,dislikesCount:0,forkCount:0,tags:[],sourceOrigin:row["sourceOrigin"] as string|null};
 });
}
/** Hard request budget with explicit failure; never return truncated totals. */
async function readLibraryCandidates<T>(query:PromiseLike<T[]> & {limit?:(limit:number)=>PromiseLike<T[]>},q:LibraryFetchQuery):Promise<T[]> {
 const rows=await(!q.complete && query.limit?query.limit(q.pageIds?Math.min(q.pageIds.length,100):LIBRARY_CANDIDATE_LIMIT+1):query);
 if(!q.complete&&rows.length>LIBRARY_CANDIDATE_LIMIT)throw new LibraryQueryBudgetError();
 if(q.candidateBudget){q.candidateBudget.remaining-=rows.length;if(q.candidateBudget.remaining<0)throw new LibraryQueryBudgetError();}
 return rows;
}

/** Common Library and Bestiary pages rank and count inside PostgreSQL.
 * Send back every tied row at the page boundary so JavaScript can keep the
 * site's exact localeCompare ordering independently of DB collation. */
async function rankedCataloguePage(q: LibraryQuery, limit: number, offset: number): Promise<LibraryResult | null> {
  const type = q.targetType;
  if ((type !== "PRIMITIVE" && type !== "MONSTER") || !q.sort || q.search?.trim() ||
      !["ENGAGEMENT", "LIKES", "FORKS"].includes(q.sort) ||
      (q.origin && q.origin !== "all") || !canStageLibrary({ ...q, minBu: undefined, maxBu: undefined })) return null;
  const monster = type === "MONSTER";
  const table = monster ? monsters : primitives;
  const conditions = monster ? monsterConditions(q) : primitiveConditions(q);
  const budget = monster ? monsterLibraryColumns.budget : primitives.buCost;
  const published = monster ? sql`case when ${monsters.visibility} <> 'PRIVATE' then ${monsters.createdAt} end` : sql`${primitives.createdAt}`;
  if (q.minBu !== undefined) conditions.push(sql`${budget} >= ${q.minBu}`);
  if (q.maxBu !== undefined) conditions.push(sql`${budget} <= ${q.maxBu}`);
  if (q.fromDate || q.toDate) {
    const start = Date.parse(q.fromDate + "T00:00:00Z");
    const end = Date.parse(q.toDate + "T00:00:00Z") + 86400000;
    if (q.fromDate && Number.isFinite(start)) conditions.push(sql`${published} >= ${new Date(start).toISOString()}::timestamptz`);
    if (q.toDate && Number.isFinite(end)) conditions.push(sql`${published} < ${new Date(end).toISOString()}::timestamptz`);
  }
  const rank = q.sort === "FORKS" ? sql`forks DESC, likes DESC` :
    q.sort === "LIKES" ? sql`likes DESC, published DESC` :
    sql`(likes * 2 + forks * 3) DESC, likes DESC, published DESC`;
  type Score = [id: string, name: string, first: number, likes: number, dislikes: number, forks: number];
  const page = await db.execute<{ total: number; entries: Score[] }>(sql`
    WITH eligible AS (
      SELECT ${table.id}::text AS id, ${table.name} AS name,
        coalesce(date_trunc('milliseconds', ${published}), 'epoch'::timestamptz) AS published
      FROM ${table}
      ${monster ? sql`` : sql`LEFT JOIN ${primitiveMarketClassifications} ON ${primitiveMarketClassifications.primitiveId} = ${primitives.id}`}
      WHERE ${and(...conditions)}
    ), scored AS (
      SELECT eligible.*, coalesce(reactions.likes, 0)::int AS likes,
        coalesce(reactions.dislikes, 0)::int AS dislikes, coalesce(forked.forks, 0)::int AS forks
      FROM eligible
      LEFT JOIN (
        SELECT target_id, sum(likes_count) likes, sum(dislikes_count) dislikes
        FROM reaction_aggregates WHERE target_type = ${type} GROUP BY target_id
      ) reactions ON reactions.target_id = eligible.id
      LEFT JOIN (
        ${monster ? sql`SELECT source_target_id, sum(fork_count) forks
          FROM fork_aggregates WHERE source_target_type = ${type} GROUP BY source_target_id`
          : sql`SELECT source_target_id, count(*) forks FROM (${visiblePrimitiveForks(q.viewerClerkId)}) visible GROUP BY source_target_id`}
      ) forked ON forked.source_target_id = eligible.id
    ), ranked AS (
      SELECT *, rank() OVER (ORDER BY ${rank})::int AS first_position,
        count(*) OVER (ORDER BY ${rank} RANGE UNBOUNDED PRECEDING)::int AS last_position
      FROM scored
      WHERE likes >= ${Number.isFinite(q.minLikes) ? q.minLikes : 0}
        AND forks >= ${Math.max(q.hasForks ? 1 : 0, q.minForks || 0)}
    )
    SELECT total, coalesce(jsonb_agg(jsonb_build_array(ranked.id, name, first_position, likes, dislikes, forks))
      FILTER (WHERE ranked.id IS NOT NULL), '[]'::jsonb) AS entries
    FROM (SELECT count(*)::int AS total FROM ranked) AS counts
    LEFT JOIN ranked ON first_position <= ${offset + limit} AND last_position > ${offset}
      AND total <= ${LIBRARY_CANDIDATE_LIMIT}
    GROUP BY total
  `);
  const total = Number(page.rows[0]?.total ?? 0);
  if (total > LIBRARY_CANDIDATE_LIMIT) throw new LibraryQueryBudgetError();
  const ties = (page.rows[0]?.entries ?? []).map(([id, name, first, likes, dislikes, forks]) =>
    ({ id, name, first, likes, dislikes, forks })).sort((a, b) =>
      a.first - b.first || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const start = offset + 1 - (ties[0]?.first ?? 1);
  const selected = ties.slice(start, start + limit);
  if (!selected.length) return { items: [], total, limit, offset };
  // Hydration repeats the normal access gate. Never trust a stale page ID.
  checkReadCancelled();
  const cards = await fetchLibraryBranches({ ...q, pageIds: selected.map(row => `${type}:${row.id}`) });
  const [authors, flags] = await Promise.all([resolveAuthorMap(cards.map(row => row.authorId)), loadLibraryFlagCounts(cards)]);
  const byId = new Map(cards.map(item => [item.targetId, item]));
  const items = selected.flatMap(row => {
    const card = byId.get(row.id);
    if (!card) return [];
    const author = card.authorId ? authors.get(card.authorId) : undefined;
    return [{ ...card, likesCount: row.likes, dislikesCount: row.dislikes, forkCount: row.forks,
      flagCount: flags.get(card.id) ?? 0, authorUsername: author?.username ?? null,
      authorDisplayName: author?.displayName ?? null, authorAvatarUrl: author?.avatarUrl ?? null,
      authorIsAdmin: author?.isAdmin ?? false }];
  });
  return { items, total, limit, offset };
}

async function queryLibraryResult(q: LibraryQuery, complete: boolean): Promise<LibraryResult> {
  if (/^(system|srd)$/i.test(q.authorUsername?.trim() ?? "")) {
    const { authorUsername: _author, ...rest } = q;
    q = { ...rest, origin: "system" };
  }
  const limit = Math.max(1, Math.min(q.limit ?? 24, 100));
  const offset = Math.max(0, q.offset ?? 0);
  const sort = q.sort ?? "LIKES";
  if (!complete) {
    const ranked = await rankedCataloguePage(q, limit, offset);
    if (ranked) return ranked;
  }

  // Read authorized entity branches in parallel, then batch shared author and
  // engagement enrichment across the union below.
  const fetchQuery = { ...q, ...(q.search?.trim() ? {search: q.search.trim().split(/\s+/)[0]!} : {}), complete };
  const staged=!complete&&canStageLibrary(q);
  const stagedSearch = staged && q.targetType === "PRIMITIVE" && !!q.search?.trim();
  const items=await fetchLibraryBranches({...fetchQuery,metadataOnly:staged,
    ...(stagedSearch ? { searchWords: q.search!.trim().toLowerCase().split(/\s+/) } : {})});
  if(!complete&&items.length>LIBRARY_CANDIDATE_LIMIT)throw new LibraryQueryBudgetError();

  // Enrich the authorized union once, rather than re-reading the same authors
  // and aggregate tables for every entity type. Keep this request-scoped:
  // private/follower visibility and changing reactions must never leak through
  // a shared viewer-independent cache. Enrichment precedes sort/origin filters.
  checkReadCancelled();
  const [authorMap, engagementMap] = await Promise.all([
    resolveAuthorMap(items.map((item) => item.authorId)),
    resolveEngagementMap(items.map((item) => item.id)),
  ]);
  // Aggregate counters include private forks. Use only visible direct
  // children for primitive ordering and filtering, including metadata pages.
  if (staged && items.some(item => item.targetType === "PRIMITIVE")) {
    const ids = items.filter(item => item.targetType === "PRIMITIVE").map(item => item.targetId);
    const counts = await db.execute<{ source_target_id: string; count: number }>(sql`
      SELECT source_target_id, count(*)::int AS count FROM (${visiblePrimitiveForks(q.viewerClerkId)}) visible
      WHERE source_target_id = ANY(${sql.param(ids)}::text[]) GROUP BY source_target_id`);
    const visible = new Map(counts.rows.map(row => [row.source_target_id, row.count]));
    for (const item of items) if (item.targetType === "PRIMITIVE") item.directForkCount = visible.get(item.targetId) ?? 0;
  }
  for (const item of items) {
    const author = item.authorId ? authorMap.get(item.authorId) : null;
    const engagement = engagementMap.get(item.id);
    item.authorUsername = author?.username ?? null;
    item.authorDisplayName = author?.displayName ?? null;
    item.authorAvatarUrl = author?.avatarUrl ?? null;
    item.authorIsAdmin = author?.isAdmin ?? false;
    item.likesCount = engagement?.likes ?? 0;
    item.dislikesCount = engagement?.dislikes ?? 0;
    item.forkCount = item.targetType === "PRIMITIVE" ? item.directForkCount ?? 0 : engagement?.forks ?? 0;
  }


  // Sort the merged list (since each fetch already applies some ordering)
  const sorted = sortLibraryItems(items, sort);

  // Apply post-fetch engagement filters (uses joined aggregates)
  const filtered = sorted.filter((it) => {
    if (q.minBu !== undefined && (it.buCost === null || it.buCost < q.minBu)) return false;
    if (q.maxBu !== undefined && (it.buCost === null || it.buCost > q.maxBu)) return false;
    if (q.minForks !== undefined && it.forkCount < q.minForks) return false;
    if (q.definitionKind && it.definitionKind !== q.definitionKind) return false;
    if (q.mirrorableOnly && (!it.mirrorable || (it.mirrorRules?.mirrorBuCredit ?? 0) <= 0)) return false;
    if (q.recipient && !it.recipients?.includes(q.recipient.toUpperCase())) return false;
    if (q.conditionMode && it.conditional !== (q.conditionMode === "conditional")) return false;
    if (q.mechanicTarget && !it.mechanicTargets?.some(target => target.toLowerCase().includes(q.mechanicTarget!.toLowerCase()))) return false;
    if (q.magnitude !== undefined && !it.magnitudes?.includes(q.magnitude)) return false;
    if ((q.minMagnitude !== undefined || q.maxMagnitude !== undefined) && !it.magnitudes?.some(value => (q.minMagnitude === undefined || value >= q.minMagnitude) && (q.maxMagnitude === undefined || value <= q.maxMagnitude))) return false;
    if (q.fromDate && (!it.publishedAt || it.publishedAt.getTime() < Date.parse(q.fromDate + "T00:00:00Z"))) return false;
    if (q.toDate && (!it.publishedAt || it.publishedAt.getTime() >= Date.parse(q.toDate + "T00:00:00Z") + 86400000)) return false;
    if (q.tags?.length && !q.tags.every(tag => it.tags.some(value => value.toLowerCase() === tag.toLowerCase()))) return false;
    if (!stagedSearch && q.search?.trim()) {
      const text = [it.name, it.description, it.mechanicalDescription, it.mechanicalTemplate, it.verboseDescription, it.compositionSummary, it.category, it.familyKey, it.familyLabel, ...(it.mechanicTargets ?? []), ...(it.recipients ?? []), ...it.tags, ...(it.compositionPaths ?? []).map(path => `${path.primitiveName} ${path.mechanicalDescription}`)].join("\n").toLowerCase();
      if (!q.search.trim().toLowerCase().split(/\s+/).every(word => text.includes(word))) return false;
    }
    if (q.origin && q.origin !== "all" && libraryOrigin(it) !== q.origin) return false;
    if (q.tier && libraryTier(it) !== q.tier) return false;
    if (q.minLikes !== undefined && it.likesCount < q.minLikes) return false;
    if (q.hasForks && it.forkCount === 0) return false;
    return true;
  });

  const total = filtered.length;
  let paged = complete ? filtered : filtered.slice(offset, offset + limit);
  if(staged&&paged.length){
    const selected=paged;
    const hydrated=await fetchLibraryBranches({...fetchQuery,pageIds:selected.map(item=>item.id),metadataOnly:false});
    const map=new Map(hydrated.map(item=>[item.id,item]));
    paged=selected.flatMap(metadata=>{const item=map.get(metadata.id);if(!item)return [];return [{...item,authorUsername:metadata.authorUsername,authorDisplayName:metadata.authorDisplayName,authorAvatarUrl:metadata.authorAvatarUrl,authorIsAdmin:metadata.authorIsAdmin,likesCount:metadata.likesCount,dislikesCount:metadata.dislikesCount,forkCount:metadata.forkCount}];});
  }

  const flagCounts = await loadLibraryFlagCounts(paged);
  for (const item of paged) item.flagCount = flagCounts.get(item.id) ?? 0;
  return { items: paged, total, limit, offset };
}

async function fetchLibraryBranches(q:LibraryFetchQuery):Promise<LibraryItem[]>{
  q={...q,...(!q.complete?{candidateBudget:{remaining:LIBRARY_CANDIDATE_LIMIT}}:{})};
  const wantAll = !q.targetType;
  const mechanics = wantAll && q.atelierGroup !== "heritages";
  const templates = wantAll && q.atelierGroup !== "mechanics";
  const catalogue = wantAll && !q.atelierGroup;
  const fetchJobs: Promise<LibraryItem[]>[] = [];
  if (mechanics || q.targetType === "PRIMITIVE") {
    fetchJobs.push(fetchPrimitives(q));
  }
  if (mechanics || q.targetType === "CAPABILITY") {
    fetchJobs.push(fetchCapabilities(q));
  }
  if (mechanics || q.targetType === "EFFECT") {
    fetchJobs.push(fetchEffects(q));
  }
  if ((catalogue || (wantAll && q.atelierGroup === "all")) || q.targetType === "ITEM") {
    fetchJobs.push(fetchItems(q));
  }
  if (
    templates ||
    q.targetType === "LINEAGE_TEMPLATE" ||
    q.targetType === "UPBRINGING_TEMPLATE" ||
    q.targetType === "MANIFEST_TEMPLATE"
  ) {
    fetchJobs.push(fetchTemplates(q));
  }
  if (catalogue || q.targetType === "BUILD_TEMPLATE") {
    fetchJobs.push(fetchBuilds(q));
  }
  // PLAN Eilxina Part A (Mashu 2026-09-09): surface CHARACTER rows
  // in the library codex. The type was already in LibraryTargetType
  // but no fetch branch existed — the dispatch union was lying. With
  // this addition, /library?targetType=CHARACTER + the browse page
  // finally return published characters.
  if (catalogue || q.targetType === "CHARACTER") {
    fetchJobs.push(fetchCharacters(q));
  }
  if(catalogue||q.targetType==="MONSTER")fetchJobs.push(fetchMonsters(q));
  if(catalogue || q.targetType === "ENCOUNTER") fetchJobs.push(fetchEncounters(q));
  if(q.targetType === "COLLECTION" || (catalogue && q.collectionId)) fetchJobs.push(fetchCollections(q));
  const branches = await Promise.all(fetchJobs);
  return branches.flat();

}

function compactComposition(parts: Array<string | null | undefined>): string | null {
  const values = [...new Set(parts.map((part) => part?.trim()).filter((part): part is string => Boolean(part)))];
  return values.length > 0 ? values.join(" · ") : null;
}

function withoutCompositionLead(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value
    .replace(/^\s*\*\*Composition:\*\*\s*[^.]+\.\s*/i, "")
    .replace(/^\s*Composition:\s*[^.]+\.\s*/i, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || value;
}

function addCompositionPart(map: Map<string, string[]>, id: string, value: string) {
  const current = map.get(id) ?? [];
  if (!current.includes(value)) current.push(value);
  map.set(id, current);
}

type CompositionRoot = "CAPABILITY" | "EFFECT" | "ITEM" | "HERITAGE";
type CompositionSqlRow = {
  owner_id: string;
  primitive_id: number;
  primitive_name: string;
  mechanical_description: string | null;
  hard_modifiers: unknown;
  bu_cost: number;
  quantity: number;
  path: string[];
  container_types: string[];
  container_ids: string[];
  container_names: string[];
};

/** Load primitive leaves with their full containment breadcrumb in one query. */
export async function loadCompositionPaths(root: CompositionRoot, ids: string[], viewer?: string | null) {
  const result = new Map<string, LibraryCompositionPath[]>();
  if (!ids.length) return result;
  const idList = sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `);
  const canReadPrimitive = visibilityCondition("PRIMITIVE", sql`p.id`, sql`p.user_id`, viewer ?? undefined, sql`p.is_public`);
  const canReadEffect = visibilityCondition("EFFECT", sql`e.id`, sql`e.user_id`, viewer ?? undefined, sql`e.is_public`);
  const canReadCapability = visibilityCondition("CAPABILITY", sql`c.id`, sql`c.user_id`, viewer ?? undefined, sql`c.is_public`);
  let query: SQL;
  if (root === "EFFECT") {
    query = sql`SELECT ep.effect_id::text owner_id, p.id primitive_id, p.name primitive_name,
      COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule) mechanical_description, p.hard_modifiers,
      p.bu_cost, ep.quantity, ARRAY['Effect', e.name, 'Primitive', p.name]::text[] path,
      ARRAY[]::text[] container_types, ARRAY[]::text[] container_ids, ARRAY[]::text[] container_names
      FROM effect_primitives ep JOIN effects e ON e.id=ep.effect_id JOIN primitives p ON p.id=ep.primitive_id AND ${canReadPrimitive}
      WHERE ep.effect_id IN (${idList})`;
  } else if (root === "CAPABILITY") {
    query = sql`
      SELECT cp.capability_id::text owner_id, p.id primitive_id, p.name primitive_name,
        COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule) mechanical_description, p.hard_modifiers,
        p.bu_cost, cp.quantity, ARRAY['Capability',c.name,'Primitive',p.name]::text[] path,
        ARRAY[]::text[] container_types, ARRAY[]::text[] container_ids, ARRAY[]::text[] container_names
      FROM capability_primitives cp JOIN capabilities c ON c.id=cp.capability_id JOIN primitives p ON p.id=cp.primitive_id AND ${canReadPrimitive}
      WHERE cp.capability_id IN (${idList})
      UNION ALL
      SELECT ce.capability_id::text, p.id, p.name,
        COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule),p.hard_modifiers,p.bu_cost,ep.quantity,
        ARRAY['Capability',c.name,'Effect',e.name,'Primitive',p.name]::text[],
        ARRAY['EFFECT']::text[], ARRAY[e.id::text]::text[], ARRAY[e.name]::text[]
      FROM capability_effects ce JOIN capabilities c ON c.id=ce.capability_id JOIN effects e ON e.id=ce.effect_id AND ${canReadEffect}
      JOIN effect_primitives ep ON ep.effect_id=e.id JOIN primitives p ON p.id=ep.primitive_id AND ${canReadPrimitive}
      WHERE ce.capability_id IN (${idList})`;
  } else if (root === "ITEM") {
    query = sql`
      SELECT ip.item_id::text owner_id,p.id primitive_id,p.name primitive_name,
        COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule) mechanical_description,p.hard_modifiers,
        p.bu_cost,1 quantity,ARRAY['Item',i.name,'Primitive',p.name]::text[] path,
        ARRAY[]::text[] container_types, ARRAY[]::text[] container_ids, ARRAY[]::text[] container_names
      FROM item_primitives ip JOIN items i ON i.id=ip.item_id JOIN primitives p ON p.id=ip.primitive_id AND ${canReadPrimitive} WHERE ip.item_id IN (${idList})
      UNION ALL
      SELECT ie.item_id::text,p.id,p.name,COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule),p.hard_modifiers,p.bu_cost,ep.quantity,
        ARRAY['Item',i.name,'Effect',e.name,'Primitive',p.name]::text[],
        ARRAY['EFFECT']::text[], ARRAY[e.id::text]::text[], ARRAY[e.name]::text[]
      FROM item_effects ie JOIN items i ON i.id=ie.item_id JOIN effects e ON e.id=ie.effect_id AND ${canReadEffect} JOIN effect_primitives ep ON ep.effect_id=e.id JOIN primitives p ON p.id=ep.primitive_id AND ${canReadPrimitive} WHERE ie.item_id IN (${idList})
      UNION ALL
      SELECT ic.item_id::text,p.id,p.name,COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule),p.hard_modifiers,p.bu_cost,cp.quantity,
        ARRAY['Item',i.name,'Capability',c.name,'Primitive',p.name]::text[],
        ARRAY['CAPABILITY']::text[], ARRAY[c.id::text]::text[], ARRAY[c.name]::text[]
      FROM item_capabilities ic JOIN items i ON i.id=ic.item_id JOIN capabilities c ON c.id=ic.capability_id AND ${canReadCapability} JOIN capability_primitives cp ON cp.capability_id=c.id JOIN primitives p ON p.id=cp.primitive_id AND ${canReadPrimitive} WHERE ic.item_id IN (${idList})
      UNION ALL
      SELECT ic.item_id::text,p.id,p.name,COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule),p.hard_modifiers,p.bu_cost,ep.quantity,
        ARRAY['Item',i.name,'Capability',c.name,'Effect',e.name,'Primitive',p.name]::text[],
        ARRAY['CAPABILITY','EFFECT']::text[], ARRAY[c.id::text,e.id::text]::text[], ARRAY[c.name,e.name]::text[]
      FROM item_capabilities ic JOIN items i ON i.id=ic.item_id JOIN capabilities c ON c.id=ic.capability_id AND ${canReadCapability} JOIN capability_effects ce ON ce.capability_id=c.id JOIN effects e ON e.id=ce.effect_id AND ${canReadEffect} JOIN effect_primitives ep ON ep.effect_id=e.id JOIN primitives p ON p.id=ep.primitive_id AND ${canReadPrimitive} WHERE ic.item_id IN (${idList})`;
  } else {
    query = sql`
      SELECT hp.template_id::text owner_id,p.id primitive_id,p.name primitive_name,
        COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule) mechanical_description,p.hard_modifiers,
        p.bu_cost,1 quantity,ARRAY['Heritage',h.name,'Primitive',p.name]::text[] path,
        ARRAY[]::text[] container_types, ARRAY[]::text[] container_ids, ARRAY[]::text[] container_names
      FROM heritage_primitives hp JOIN heritage h ON h.id=hp.template_id JOIN primitives p ON p.id=hp.primitive_id AND ${canReadPrimitive} WHERE hp.template_id IN (${idList})
      UNION ALL
      SELECT hc.template_id::text,p.id,p.name,COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule),p.hard_modifiers,p.bu_cost,cp.quantity,
        ARRAY['Heritage',h.name,'Capability',c.name,'Primitive',p.name]::text[],
        ARRAY['CAPABILITY']::text[], ARRAY[c.id::text]::text[], ARRAY[c.name]::text[]
      FROM heritage_capabilities hc JOIN heritage h ON h.id=hc.template_id JOIN capabilities c ON c.id=hc.capability_id AND ${canReadCapability} JOIN capability_primitives cp ON cp.capability_id=c.id JOIN primitives p ON p.id=cp.primitive_id AND ${canReadPrimitive} WHERE hc.template_id IN (${idList})
      UNION ALL
      SELECT hc.template_id::text,p.id,p.name,COALESCE(NULLIF(p.mechanical_output_text,''),NULLIF(p.mechanical_template_text,''),p.narrative_rule),p.hard_modifiers,p.bu_cost,ep.quantity,
        ARRAY['Heritage',h.name,'Capability',c.name,'Effect',e.name,'Primitive',p.name]::text[],
        ARRAY['CAPABILITY','EFFECT']::text[], ARRAY[c.id::text,e.id::text]::text[], ARRAY[c.name,e.name]::text[]
      FROM heritage_capabilities hc JOIN heritage h ON h.id=hc.template_id JOIN capabilities c ON c.id=hc.capability_id AND ${canReadCapability} JOIN capability_effects ce ON ce.capability_id=c.id JOIN effects e ON e.id=ce.effect_id AND ${canReadEffect} JOIN effect_primitives ep ON ep.effect_id=e.id JOIN primitives p ON p.id=ep.primitive_id AND ${canReadPrimitive} WHERE hc.template_id IN (${idList})`;
  }
  const executed = await db.execute<CompositionSqlRow>(query);
  const rows = (executed as unknown as { rows: CompositionSqlRow[] }).rows ?? executed;
  for (const row of rows) {
    const value: LibraryCompositionPath = {
      primitiveId: Number(row.primitive_id), primitiveName: row.primitive_name,
      mechanicalDescription: mechanicalDescriptionFromModifiers(row.hard_modifiers as HardModifier[]) || row.mechanical_description || "No mechanical description.",
      buCost: Number(row.bu_cost), quantity: Number(row.quantity), path: row.path,
      containers: (row.container_ids ?? []).map((targetId,index)=>({
        targetType: row.container_types[index] as "CAPABILITY" | "EFFECT",
        targetId,
        name: row.container_names[index] ?? targetId,
      })),
    };
    result.set(row.owner_id, [...(result.get(row.owner_id) ?? []), value]);
  }
  return result;
}

/** Bundles purchase each referenced primitive identity once, even when the
 * same primitive appears through several capabilities/effects or quantities. */
function uniquePrimitiveBu(paths: LibraryCompositionPath[]) {
  const unique = new Map<number, number>();
  for (const path of paths) if (!unique.has(path.primitiveId)) unique.set(path.primitiveId, Math.abs(path.buCost));
  return [...unique.values()].reduce((total, cost) => total + cost, 0);
}

/**
 * Phase 9 follow-up: enforce visibility tier at the DB level so
 * PRIVATE rows of OTHER users don't leak into the library browse
 * or profile pages. The previous implementation skipped the isPublic
 * gate entirely when `authorClerkId` was set (so the author's own
 * profile showed everything they owned) — which also meant anyone
 * visiting their profile saw their PRIVATE drafts. This filter
 * restores the boundary.
 *
 * The rule is:
 *   - Row is owned by the viewer → always visible
 *   - Row has a publications row (target_type, target_id) where
 *     unpublished_at IS NULL AND visibility = PUBLIC → visible
 *   - Row has a publications row with visibility = FOLLOWERS_ONLY
 *     AND viewer follows the author → visible
 *   - No publication record and current is_public=true → legacy public
 *   - Otherwise → not visible (PRIVATE or FOLLOWERS_ONLY without
 *     a follow)
 *
 * Built as a WHERE-clause SQL fragment using correlated EXISTS
 * subqueries. Postgres handles these efficiently thanks to the
 * `publications_target_idx (target_type, target_id)` index. When
 * `viewerClerkId` is undefined, the conservative default applies:
 * the only visible rows are ones the viewer already happens to own
 * (matched via entityUserId = NULL, i.e. never — since
 * viewerClerkId is unknown, no entity's user_id can equal it).
 *
 * Parameters:
 *   - targetType: the publications.target_type literal (e.g. "PRIMITIVE")
 *   - entityIdExpr: SQL expr for the entity's primary key — usually
 *     `sql\`${primitives.id}\`` for primitives, etc. Must cast to text.
 *   - entityUserIdExpr: SQL expr for the entity's Clerk user_id
 *     column (primitives.userId, capabilities.userId, etc.)
 *   - viewerClerkId: the Clerk user ID of the viewer, or undefined
 *     for "anonymous viewer" (e.g. unauthenticated browse).
 */
/** Collections filter live references; entry visibility remains enforced by each branch. */
export function collectionMembershipCondition(q:LibraryQuery,type:string|SQL,id:SQL,owner:SQL,origin:SQL):SQL {
 if(!q.collectionId)return sql`true`;
 const viewer=q.viewerClerkId??null;
 return sql`EXISTS(SELECT 1 FROM collections c WHERE c.id::text=${q.collectionId} AND
 (c.owner_id=${viewer} OR c.visibility='PUBLIC' OR (c.visibility='FOLLOWERS_ONLY' AND EXISTS(SELECT 1 FROM follows f JOIN users a ON a.id=f.following_id JOIN users v ON v.id=f.follower_id WHERE a.clerk_user_id=c.owner_id AND v.clerk_user_id=${viewer}))) AND
 ((c.system_kind='ORIGINAL' AND c.owner_id=${owner} AND (${origin} IS NULL OR ${origin} NOT LIKE 'fork:%')) OR
 (c.system_kind='FORKS' AND c.owner_id=${owner} AND ${origin} LIKE 'fork:%') OR
 ((c.system_kind IS NULL OR c.system_kind='FAVORITES') AND EXISTS(SELECT 1 FROM collection_entries ce WHERE ce.collection_id=c.id AND ce.target_type=CAST(${type} AS text) AND ce.target_id=CAST(${id} AS text)))))`;
}

export function visibilityCondition(
  targetType: string | SQL,
  entityIdExpr: SQL,
  entityUserIdExpr: SQL,
  viewerClerkId: string | undefined,
  legacyPublicExpr?: SQL,
): SQL {
  // Owner case: row.user_id = viewer's clerk ID. Direct equality —
  // both sides are Clerk IDs (text). If viewerClerkId is undefined,
  // isOwner is always false (no entity's user_id can match an
  // unknown string).
  const isOwner = viewerClerkId
    ? sql`COALESCE(${entityUserIdExpr} = ${viewerClerkId}, false)`
    : sql`false`;

  // Public case: a publications row exists for this (type, id) with
  // visibility=PUBLIC and no unpublished_at.
  const isPublic = sql`EXISTS (
    SELECT 1 FROM publications
    WHERE target_type = ${targetType}
      AND target_id = CAST(${entityIdExpr} AS text)
      AND visibility = 'PUBLIC'
      AND unpublished_at IS NULL
  )`;

  // Followers-only case: requires BOTH a publications row with
  // visibility=FOLLOWERS_ONLY AND a `follows` row matching
  // (viewer-clerk-id → author-clerk-id). We resolve the internal
  // user uuids via subqueries on the `users` table because that's
  // the schema's primary key (`follows.follower_id` /
  // `follows.following_id` are both `users.id` uuids).
  const isFollowersOnlyVisible = viewerClerkId
    ? sql`EXISTS (
        SELECT 1 FROM publications
        WHERE target_type = ${targetType}
          AND target_id = CAST(${entityIdExpr} AS text)
          AND visibility = 'FOLLOWERS_ONLY'
          AND unpublished_at IS NULL
      )
      AND EXISTS (
        SELECT 1 FROM follows f
        JOIN users author_user ON author_user.clerk_user_id = ${entityUserIdExpr}
        JOIN users viewer_user ON viewer_user.clerk_user_id = ${viewerClerkId}
        WHERE f.following_id = author_user.id
          AND f.follower_id = viewer_user.id
      )`
    : sql`false`;

  // Compatibility with established explicitly public legacy definitions.
  // Look up the current row, never trust a client or historical snapshot flag.
  // Any publication record (including PRIVATE or unpublished) overrides this.
  const legacyTables: Record<string, string> = { PRIMITIVE: "primitives", CAPABILITY: "capabilities", EFFECT: "effects", ITEM: "items", CHARACTER: "characters", LINEAGE_TEMPLATE: "heritage", UPBRINGING_TEMPLATE: "heritage", MANIFEST_TEMPLATE: "heritage", BUILD_TEMPLATE: "builds" };
  const legacyTable = typeof targetType === "string" ? legacyTables[targetType] : undefined;
  const explicitLegacyPublic = legacyPublicExpr ?? (legacyTable
    ? sql`EXISTS (SELECT 1 FROM ${sql.identifier(legacyTable)} legacy_entity WHERE CAST(legacy_entity.id AS text) = CAST(${entityIdExpr} AS text) AND legacy_entity.is_public = true)`
    : sql`false`);
  const legacyPublic = sql`(${explicitLegacyPublic}) AND NOT EXISTS (
    SELECT 1 FROM publications WHERE target_type = ${targetType} AND target_id = CAST(${entityIdExpr} AS text)
  )`;
  return or(isOwner, isPublic, isFollowersOnlyVisible, legacyPublic)!;
}

/** A visibility filter narrows the authorized union; it never substitutes for its access gate. */
export function publicationVisibilityFilter(target:string|SQL,id:SQL,legacyPublic:SQL,tier:NonNullable<LibraryQuery["visibility"]>) {
  const effective=sql`COALESCE((SELECT p.visibility::text FROM publications p WHERE p.target_type=${target} AND p.target_id=${id}::text AND p.unpublished_at IS NULL LIMIT 1), CASE WHEN EXISTS(SELECT 1 FROM publications p WHERE p.target_type=${target} AND p.target_id=${id}::text) THEN 'PRIVATE' WHEN ${legacyPublic} THEN 'PUBLIC' ELSE 'PRIVATE' END)`;
  return sql`${effective}=${tier}`;
}

function characterLibraryAccess(viewer?: string) {
  return visibilityCondition("CHARACTER", sql`${characters.id}`, sql`${characters.userId}`, viewer, sql`${characters.isPublic}`);
}

function monsterLibraryAccess(viewer: string | null) {
  return directVisibilityCondition(sql`${monsters.userId}`, sql`${monsters.visibility}`, viewer);
}

function encounterLibraryAccess(viewer: string | null) {
  return directVisibilityCondition(sql`${encounters.ownerId}`, sql`${encounters.visibility}`, viewer);
}

/** Counts for the unfiltered Library shelves, using the same access gates as browsing. */
export async function countLibraryShelves(viewer?: string) {
  const [charactersCount, monstersCount, encountersCount] = await Promise.all([
    db.$count(characters, characterLibraryAccess(viewer)),
    db.$count(monsters, monsterLibraryAccess(viewer ?? null)),
    db.$count(encounters, encounterLibraryAccess(viewer ?? null)),
  ]);
  return { charactersCount, monstersCount, encountersCount };
}

async function fetchCollections(q: LibraryFetchQuery): Promise<LibraryItem[]> {
  const gates:SQL[]=[candidateCondition(q,"COLLECTION",sql`${collections.id}`),directVisibilityCondition(sql`${collections.ownerId}`,sql`${collections.visibility}`,q.viewerClerkId??null)];
  if(q.collectionId) gates.push(collectionMembershipCondition(q,"COLLECTION",sql`${collections.id}`,sql`${collections.ownerId}`,sql`'collection'::text`),sql`EXISTS(SELECT 1 FROM collections container WHERE container.id::text=${q.collectionId} AND (container.system_kind IS NULL OR container.system_kind='FAVORITES'))`);
  if(q.authorClerkId) gates.push(eq(collections.ownerId,q.authorClerkId));
  if(q.authorUsername) gates.push(sql`EXISTS(SELECT 1 FROM users u WHERE u.clerk_user_id=${collections.ownerId} AND u.username=${q.authorUsername})`);
  if(q.visibility) gates.push(eq(collections.visibility,q.visibility));
  if(q.search) gates.push(ilike(collections.name,`%${q.search}%`));
  if(q.kind === "fork") gates.push(sql`false`);
  const rows=await readLibraryCandidates(db.select().from(collections).where(and(...gates)),q);
  return rows.map(row=>({id:`COLLECTION:${row.id}`,targetType:"COLLECTION",targetId:row.id,name:row.name,description:"A curated collection. Open the preview to explore its accessible entries.",category:"Collection",buCost:null,authorId:row.ownerId,authorUsername:null,authorDisplayName:null,authorAvatarUrl:null,authorIsAdmin:false,publishedAt:row.createdAt,visibility:row.visibility,likesCount:0,dislikesCount:0,forkCount:0,tags:[],sourceOrigin:"collection",iconSource:"GAME_ICONS",iconKey:"delapouite/bookshelf",iconUrl:null,iconColor:"#ffffff"}));
}

async function fetchEncounters(q: LibraryFetchQuery): Promise<LibraryItem[]> {
  if(q.pageIds && !q.pageIds.some(id=>id.startsWith("ENCOUNTER:")))return [];
  const gates:SQL[]=[candidateCondition(q,"ENCOUNTER",sql`${encounters.id}`),encounterLibraryAccess(q.viewerClerkId ?? null)];
  if(q.collectionId)gates.push(collectionMembershipCondition(q,"ENCOUNTER",sql`${encounters.id}`,sql`${encounters.ownerId}`,sql`NULL::text`));
  if(q.authorClerkId)gates.push(eq(encounters.ownerId,q.authorClerkId));
  if(q.authorUsername)gates.push(sql`EXISTS(SELECT 1 FROM users u WHERE u.clerk_user_id=${encounters.ownerId} AND u.username=${q.authorUsername})`);
  if(q.visibility)gates.push(eq(encounters.visibility,q.visibility));
  if(q.kind==="fork")gates.push(sql`false`);
  if(q.search)gates.push(ilike(encounters.name,`%${q.search}%`));
  if (q.metadataOnly) {
    const rows = await readLibraryCandidates(
      db.select({
        id: encounters.id,
        name: encounters.name,
        userId: encounters.ownerId,
        createdAt: encounters.updatedAt,
      }).from(encounters).where(and(...gates)),
      q,
    );
    return metadataItems(rows.map(row => ({ ...row, sourceOrigin: null })), "ENCOUNTER");
  }
  const ids=await readLibraryCandidates(db.select({id:encounters.id}).from(encounters).where(and(...gates)),q);
  const entries=[];
  for(let offset=0;offset<ids.length;offset+=100)entries.push(...await listEncounterDirectory(q.viewerClerkId??null,{ids:ids.slice(offset,offset+100).map(row=>row.id),limit:100}));
  return entries.map(row => {
    // Older encounter cards carry just the equipment total. Preserve an
    // unknown subtotal, which is distinct from a known zero.
    const extra = row.opposition ? row.opposition.externalBu : row.enemyItemBu;
    const count = row.creatureCount === 1 ? "1 entry" : `${row.creatureCount} entries`;
    const cost = [`${row.enemyBu} base BU`, extra == null ? null : `${extra} External BU`].filter(Boolean).join(" + ");
    return {
      id: `ENCOUNTER:${row.id}`, targetType: "ENCOUNTER", targetId: row.id, name: row.name,
      description: row.note, mechanicalDescription: `${count} · ${cost}`, category: "Encounter",
      buCost: row.enemyBu, authorId: row.ownerId, authorUsername: null, authorDisplayName: null,
      authorAvatarUrl: null, authorIsAdmin: false, publishedAt: new Date(row.updatedAt),
      visibility: row.visibility, likesCount: 0, dislikesCount: 0, forkCount: 0, tags: [], sourceOrigin: null,
      iconSource: "GAME_ICONS", iconKey: "lorc/crossed-swords", iconUrl: null, iconColor: "#ffffff", encounter: row,
    };
  });
}

function monsterConditions(q: LibraryFetchQuery) {
 const viewer = q.viewerClerkId ?? null;
 const conditions = [
  candidateCondition(q, "MONSTER", sql`${monsters.id}`),
  monsterLibraryAccess(viewer),
  ...bestiaryConditions(monsters.definition, q),
 ];
 if(q.collectionId)conditions.push(collectionMembershipCondition(q,"MONSTER",sql`${monsters.id}`,sql`${monsters.userId}`,sql`CASE WHEN ${monsters.forkedFromId} IS NOT NULL THEN 'fork:' || ${monsters.forkedFromId}::text ELSE NULL END`));
 if(q.authorClerkId)conditions.push(eq(monsters.userId,q.authorClerkId));
 if(q.authorUsername)conditions.push(sql`EXISTS(SELECT 1 FROM users u WHERE u.clerk_user_id=${monsters.userId} AND u.username=${q.authorUsername})`);
 if(q.search)conditions.push(ilike(monsters.name,`%${q.search}%`));
 if(q.visibility)conditions.push(eq(monsters.visibility,q.visibility));
 if(q.kind==="fork")conditions.push(sql`${monsters.forkedFromId} IS NOT NULL`);
 if(q.kind==="creation")conditions.push(isNull(monsters.forkedFromId));
 return conditions;
}

async function fetchMonsters(q:LibraryFetchQuery):Promise<LibraryItem[]> {
 const viewer=q.viewerClerkId??null;
 if(q.pageIds&&!q.pageIds.some(key=>key.startsWith("MONSTER:")))return [];
 const conditions = monsterConditions(q);
 if (q.metadataOnly) {
   const { id, userId, name, createdAt, visibility, forkedFromId, budget } = monsterLibraryColumns;
   const rows = await readLibraryCandidates(
     db.select({ id, userId, name, createdAt, visibility, forkedFromId, budget })
       .from(monsters).where(and(...conditions)),
     q,
   );
   return metadataItems(rows, "MONSTER").map((item, index) => {
     const row = rows[index]!;
     return { ...item, ...monsterLibraryPublication(row), buCost: row.budget };
   });
 }
 const rows=await readLibraryCandidates(db.select(monsterLibraryColumns).from(monsters).where(and(...conditions)),q);
 return monsterRowsToLibraryItems(rows,viewer);
}

/** A name, narrative, template or tag hit already proves a word is in the
 * rendered search string. Send expensive rule inputs only for uncertain
 * candidates and run the same mechanical renderer as the full card. */
async function primitiveSearchMetadata(q: LibraryFetchQuery, conditions: SQL[], words: string[]) {
  const ordinary = sql`translate(concat_ws(chr(10), ${primitives.name}, ${primitives.narrativeRule},
    ${primitives.mechanicalTemplateText}, ${primitives.category}::text, ${primitiveMarketClassifications.familyKey},
    ${lexiconFamilies.label}, array_to_string(${primitives.tags}, chr(10))),
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')`;
  // ASCII-only folding is intentionally conservative. Unicode searches and
  // ambiguous mechanical matches fall through to JavaScript's toLowerCase().
  const proven = words.length <= 16 && words.every(word => /^[\x20-\x7e]+$/.test(word))
    ? and(...words.map(word => sql`position(${word} in ${ordinary}) > 0`))! : sql`false`;
  type Inputs = [string, string, string, string, string, string, string[], HardModifier[], string];
  const query = db.select({
    id: primitives.id, userId: primitives.userId, name: primitives.name, createdAt: primitives.createdAt,
    sourceOrigin: primitives.sourceOrigin, buCost: primitives.buCost,
    uncertain: sql<Inputs | null>`case when ${proven} then null else jsonb_build_array(
      ${primitives.narrativeRule}, ${primitives.mechanicalTemplateText}, ${primitives.category},
      ${primitiveMarketClassifications.familyKey}, ${lexiconFamilies.label}, ${primitives.mechanicalOutputText},
      ${primitives.tags}, ${primitives.hardModifiers}, ${primitives.mechanicalRule}->>'family') end`,
  }).from(primitives)
    .leftJoin(primitiveMarketClassifications, eq(primitiveMarketClassifications.primitiveId, primitives.id))
    .leftJoin(lexiconFamilies, eq(lexiconFamilies.key, primitiveMarketClassifications.familyKey))
    .where(and(...conditions));
  const candidates = await readLibraryCandidates(query, q);
  const hits = candidates.filter(row => {
    if (!row.uncertain) return true;
    const [narrative, template, category, family, label, output, tags, modifiers, rule] = row.uncertain;
    const mechanics = rule === "DESCRIPTIVE" ? "" : mechanicalDescriptionFromModifiers(modifiers) || output || template || "";
    const facets = primitiveMechanicFacets(modifiers);
    const text = [row.name, narrative, mechanics, template, category, family, label, ...facets.mechanicTargets,
      ...facets.recipients, ...(tags ?? [])].join("\n").toLowerCase();
    return words.every(word => text.includes(word));
  });
  return metadataItems(hits, "PRIMITIVE");
}

function visiblePrimitiveForks(viewer?: string) {
  return sql`
    SELECT f.source_target_id, f.forked_target_id
    FROM forks f JOIN primitives child ON child.id::text = f.forked_target_id
    WHERE f.source_target_type = 'PRIMITIVE' AND f.forked_target_type = 'PRIMITIVE'
      AND ${visibilityCondition("PRIMITIVE", sql`child.id`, sql`child.user_id`, viewer, sql`child.is_public`)}
  `;
}

function primitiveConditions(q: LibraryFetchQuery) {
  const conditions: SQL[] = [candidateCondition(q,"PRIMITIVE",sql`${primitives.id}`)];
  if(q.collectionId)conditions.push(collectionMembershipCondition(q,"PRIMITIVE",sql`${primitives.id}`,sql`${primitives.userId}`,sql`${primitives.sourceOrigin}`));
  // Templates live in the canonical ladder; exact-entry results contain only
  // complete, executable expressions.
  if (q.definitionKind) conditions.push(eq(primitives.definitionKind, q.definitionKind));
  if (q.authorClerkId) {
    conditions.push(eq(primitives.userId, q.authorClerkId));
    conditions.push(
      visibilityCondition(
        "PRIMITIVE",
        sql`${primitives.id}`,
        sql`${primitives.userId}`,
        q.viewerClerkId,
      ),
    );
  } else {
    conditions.push(
      visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, q.viewerClerkId, sql`${primitives.isPublic}`),
    );
    // Explicit public-only browsing remains public-only.
  }
  if(q.visibility) conditions.push(publicationVisibilityFilter("PRIMITIVE",sql`${primitives.id}`,sql`${primitives.isPublic}`,q.visibility));
  if (q.kind === "fork") conditions.push(like(primitives.sourceOrigin, "fork:%"));
  if (q.kind === "creation") conditions.push(or(isNull(primitives.sourceOrigin), notLike(primitives.sourceOrigin, "fork:%"))!);

  if (q.category) {
    const catalogFamily=MARKET_FAMILIES.find((family)=>family.key===q.category);
    conditions.push(catalogFamily
      ? eq(primitiveMarketClassifications.familyKey,catalogFamily.key)
      : inArray(primitives.category, libraryCategoryMembers(q.category) as never[]));
  }
  if (q.search) {
    // Phase 9.5 follow-up (Mashu 2026-09-07): search must
    // cover everything mechanical — the user types "knock
    // prone" expecting to find "Knockdown" primitive whose
    // hard_modifiers set prone, NOT just the name string.
    // Capabilities and effects already include their
    // verbose description; primitives lagged behind because
    // their narrativeRule field is the closest analog and
    // it wasn't wired. We OR across (a) name, (b)
    // narrativeRule (the prose rule), (c) hard_modifiers
    // JSONB serialised as text (so a user typing "prone"
    // matches the modifiers[] payload too). JSONB→text is
    // expensive but the library is small enough that this
    // stays under the 1s ceiling.
    conditions.push(
      or(
        ilike(primitives.name, `%${q.search}%`),
        ilike(primitives.mechanicalOutputText, `%${q.search}%`),
        ilike(primitives.narrativeRule, `%${q.search}%`),
        sql`${primitives.tags}::text ILIKE ${`%${q.search}%`}`,
        sql`${primitives.hardModifiers}::text ILIKE ${`%${q.search}%`}`,
      )!,
    );
  }

  return conditions;
}

async function fetchPrimitives(q: LibraryFetchQuery): Promise<LibraryItem[]> {
  // Phase 9 follow-up: when filtering by authorClerkId (profile page),
  // surface only the rows the viewer is allowed to see — owner sees
  // everything; others see PUBLIC + FOLLOWERS_ONLY (the latter only
  // when they follow the author). The visibility condition is the
  // canonical privacy gate; the kind filter (fork/creation) further
  // slices by sourceOrigin.
  //
  // Every browsing surface uses the same publication/owner/follower gate
  // as adding a Library entry to a character. Legacy explicit public flags
  // apply only when no publication record has ever overridden them.
  if(q.pageIds&&!q.pageIds.some(key=>key.startsWith("PRIMITIVE:")))return [];
  const conditions = primitiveConditions(q);
  if (q.searchWords) return primitiveSearchMetadata(q, conditions, q.searchWords);
  const entityQuery = db
    .select(libraryProjection(q,{
      id: primitives.id,
      name: primitives.name,
      category: primitives.category,
      buCost: primitives.buCost,
      costTier: primitives.costTier,
      hardModifiers: primitives.hardModifiers,
      mirrorBuCredit: primitives.mirrorBuCredit,
      isMirrorable: primitives.isMirrorable,
      mirrorVector: primitives.mirrorVector,
      mechanicalOutputText: primitives.mechanicalOutputText,
      mechanicalTemplateText: primitives.mechanicalTemplateText,
      definitionKind: primitives.definitionKind,
      bindings: primitives.bindings,
      mechanicalRule: primitives.mechanicalRule,
      narrativeRule: primitives.narrativeRule,
      tags: primitives.tags,
      userId: primitives.userId,
      createdAt: primitives.createdAt,
      // Phase 9 follow-up: needed for My Creations "Kind" filter.
      sourceOrigin: primitives.sourceOrigin,
      // Phase 8: per-entity iconography (live + proposed for resolveIcon)
      iconSource: primitives.iconSource,
      iconKey: primitives.iconKey,
      iconUrl: primitives.iconUrl,
      iconColor: primitives.iconColor,
      iconProposedSource: primitives.iconProposedSource,
      iconProposedKey: primitives.iconProposedKey,
      iconProposedUrl: primitives.iconProposedUrl,
      iconProposedColor: primitives.iconProposedColor,
      familyKey: primitiveMarketClassifications.familyKey,
      familyLabel: lexiconFamilies.label,
      classifiedTier: primitiveMarketClassifications.tier,
      expressionKey: primitiveMarketClassifications.expressionKey,
      classificationStatus: primitiveMarketClassifications.status,
      versionNumber: sql<number | null>`(
        SELECT pv.version_number FROM primitive_versions pv
        WHERE pv.primitive_id = ${primitives.id}
        ORDER BY pv.version_number DESC LIMIT 1
      )`,
    }))
    .from(primitives)
    .leftJoin(
      primitiveMarketClassifications,
      eq(primitiveMarketClassifications.primitiveId, primitives.id),
    )
    .leftJoin(
      lexiconFamilies,
      eq(lexiconFamilies.key, primitiveMarketClassifications.familyKey),
    )
    .where(and(...conditions));
  const rows = await readLibraryCandidates(entityQuery,q);
  if(q.metadataOnly)return metadataItems(rows,"PRIMITIVE");

  const lineageCounts = new Map<string, { direct: number; descendants: number }>();
  if (rows.length) {
    const roots = sql.join(rows.map(row => sql`${String(row.id)}`), sql`, `);
    const result = await db.execute<{ root_id: string; direct_count: number; descendant_count: number }>(sql`
      WITH RECURSIVE readable AS (${visiblePrimitiveForks(q.viewerClerkId)}),
      lineage(root_id, descendant_id) AS (
        SELECT source_target_id, forked_target_id FROM readable WHERE source_target_id IN (${roots})
        UNION
        SELECT lineage.root_id, readable.forked_target_id
        FROM lineage JOIN readable ON readable.source_target_id = lineage.descendant_id
      ), direct AS (
        SELECT source_target_id root_id, count(*)::int direct_count
        FROM readable WHERE source_target_id IN (${roots})
        GROUP BY source_target_id
      )
      SELECT lineage.root_id, coalesce(direct.direct_count, 0)::int direct_count,
        count(distinct lineage.descendant_id)::int descendant_count
      FROM lineage LEFT JOIN direct USING (root_id)
      GROUP BY lineage.root_id, direct.direct_count
    `);
    const countRows = (result as unknown as { rows: Array<{ root_id: string; direct_count: number; descendant_count: number }> }).rows ?? result;
    for (const count of countRows) lineageCounts.set(count.root_id, { direct: Number(count.direct_count), descendants: Number(count.descendant_count) });
  }


  return rows.map((r) => {
    const icon = resolveIcon(r);
    const isDescriptiveOnly = (r.mechanicalRule as { family?: string } | null)?.family === "DESCRIPTIVE";
    const mechanicalDescription = isDescriptiveOnly
      ? ""
      : mechanicalDescriptionFromModifiers(r.hardModifiers) || r.mechanicalOutputText || r.mechanicalTemplateText || "";
    return {
      id: `PRIMITIVE:${r.id}`,
      targetType: "PRIMITIVE" as const,
      targetId: String(r.id),
      name: r.name,
      description: r.narrativeRule || null,
      mechanicalDescription,
      mechanicalTemplate: r.mechanicalTemplateText,
      verboseDescription: r.narrativeRule,
      definitionKind: r.definitionKind,
      ...primitiveMechanicFacets(r.hardModifiers),
      mirrorable: r.isMirrorable && r.mirrorVector !== "STANDARD_ONLY" && Array.isArray(r.hardModifiers) && r.hardModifiers.some((modifier: HardModifier) => (r.mirrorVector === "STRUCTURAL_FAULT" || r.mirrorVector === "COST_INSTABILITY" || isMirrorableOperation(modifier.operation)) && !readMirrorMeta(modifier)?.optedOut),
      ...(q.mirrorableOnly ? { mirrorRules: { mirrorBuCredit:r.mirrorBuCredit, hardModifiers: Array.isArray(r.hardModifiers) ? r.hardModifiers : [], mirrorVector: r.mirrorVector, isMirrorable: r.isMirrorable } } : {}),
      versionNumber: r.versionNumber,
      bindings: r.bindings ?? {},
      familyKey: r.familyKey,
      familyLabel: r.familyLabel,
      classificationStatus: r.classificationStatus,
      directForkCount: lineageCounts.get(String(r.id))?.direct ?? 0,
      descendantCount: lineageCounts.get(String(r.id))?.descendants ?? 0,
      costTier: r.costTier,
      groupKey: r.expressionKey ?? primitiveGroupKey(r.category, r.hardModifiers, r.name, r.sourceOrigin),
      category: r.category,
      buCost: r.buCost,
      authorId: r.userId ?? null,
      authorUsername: null,
      authorDisplayName: null,
      authorAvatarUrl: null,
      // Phase 9 follow-up: hoist isAdmin so the OwnerBar + source page
      // can render "by System" instead of "@xeun" for admin-authored
      // rows (personal forks from an admin still attribute to system).
      authorIsAdmin: false,
      publishedAt: r.createdAt,
      likesCount: 0,
      dislikesCount: 0,
      forkCount: 0,
      tags: r.tags ?? [],
      sourceOrigin: r.sourceOrigin ?? null,
      // Phase 8: per-entity iconography. resolveIcon picks the live
      // columns when set, otherwise falls back to the backfill
      // proposal (icon_proposed_*) so the user sees the heuristic
      // pick until they choose their own.
      iconSource: icon.iconSource,
      iconKey: icon.iconKey,
      iconUrl: icon.iconUrl,
      iconColor: icon.iconColor,
    };
  });
}

async function fetchCapabilities(q: LibraryFetchQuery): Promise<LibraryItem[]> {
  if(q.pageIds&&!q.pageIds.some(key=>key.startsWith("CAPABILITY:")))return [];
  const conditions: SQL[] = [candidateCondition(q,"CAPABILITY",sql`${capabilities.id}`)];
  if(q.collectionId)conditions.push(collectionMembershipCondition(q,"CAPABILITY",sql`${capabilities.id}`,sql`${capabilities.userId}`,sql`${capabilities.sourceOrigin}`));
  if (q.authorClerkId) {
    conditions.push(eq(capabilities.userId, q.authorClerkId));
    conditions.push(
      visibilityCondition(
        "CAPABILITY",
        sql`${capabilities.id}`,
        sql`${capabilities.userId}`,
        q.viewerClerkId,
      ),
    );
  } else {
    conditions.push(
      visibilityCondition("CAPABILITY", sql`${capabilities.id}`, sql`${capabilities.userId}`, q.viewerClerkId, sql`${capabilities.isPublic}`),
    );
  }
  if(q.visibility) conditions.push(publicationVisibilityFilter("CAPABILITY",sql`${capabilities.id}`,sql`${capabilities.isPublic}`,q.visibility));
  if (q.kind === "fork") conditions.push(like(capabilities.sourceOrigin, "fork:%"));
  if (q.kind === "creation") conditions.push(or(isNull(capabilities.sourceOrigin), notLike(capabilities.sourceOrigin, "fork:%"))!);

  if (q.search) {
    const pattern = `%${q.search}%`;
    conditions.push(
      or(
        ilike(capabilities.name, pattern),
        ilike(capabilities.verboseDescription, pattern),
        sql`${capabilities.tags}::text ILIKE ${pattern}`,
        sql`EXISTS (
          SELECT 1 FROM capability_primitives cp
          JOIN primitives p ON p.id = cp.primitive_id
          WHERE cp.capability_id = ${capabilities.id}
            AND (p.name ILIKE ${pattern} OR p.mechanical_output_text ILIKE ${pattern}
              OR p.narrative_rule ILIKE ${pattern} OR p.tags::text ILIKE ${pattern}
              OR p.hard_modifiers::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM capability_effects ce
          JOIN effects e ON e.id = ce.effect_id
          WHERE ce.capability_id = ${capabilities.id}
            AND (e.name ILIKE ${pattern} OR e.narrative_description ILIKE ${pattern}
              OR e.tags::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM capability_effects ce
          JOIN effect_primitives ep ON ep.effect_id = ce.effect_id
          JOIN primitives p ON p.id = ep.primitive_id
          WHERE ce.capability_id = ${capabilities.id}
            AND (p.name ILIKE ${pattern} OR p.mechanical_output_text ILIKE ${pattern}
              OR p.narrative_rule ILIKE ${pattern} OR p.tags::text ILIKE ${pattern}
              OR p.hard_modifiers::text ILIKE ${pattern})
        )`,
      )!,
    );
  }

  const entityQuery = db
    .select(libraryProjection(q,{
      id: capabilities.id,
      name: capabilities.name,
      type: capabilities.type,
      sourceType: capabilities.sourceType,
      verboseDescription: capabilities.verboseDescription,
      tags: capabilities.tags,
      userId: capabilities.userId,
      createdAt: capabilities.createdAt,
      // Phase 9 follow-up: needed for My Creations "Kind" filter.
      sourceOrigin: capabilities.sourceOrigin,
      // Phase 8: per-entity iconography (live + proposed for resolveIcon)
      iconSource: capabilities.iconSource,
      iconKey: capabilities.iconKey,
      iconUrl: capabilities.iconUrl,
      iconColor: capabilities.iconColor,
      iconProposedSource: capabilities.iconProposedSource,
      iconProposedKey: capabilities.iconProposedKey,
      iconProposedUrl: capabilities.iconProposedUrl,
      iconProposedColor: capabilities.iconProposedColor,
    }))
    .from(capabilities)
    .where(and(...conditions));
  const rows = await readLibraryCandidates(entityQuery,q);
  if(q.metadataOnly)return metadataItems(rows,"CAPABILITY");

  // Compute BU totals by joining primitive_links + primitives
  const capabilityIds = rows.map((r) => r.id);
  let buMap = new Map<string, number>();
  const compositionMap = new Map<string, string[]>();
  if (capabilityIds.length > 0) {
    const links = await db
      .select({
        capabilityId: capabilityPrimitives.capabilityId,
        primitiveId: capabilityPrimitives.primitiveId,
        quantity: capabilityPrimitives.quantity,
        buCost: primitives.buCost,
        primitiveName: primitives.name,
      })
      .from(capabilityPrimitives)
      .innerJoin(
        primitives,
        eq(capabilityPrimitives.primitiveId, primitives.id),
      )
      .where(and(inArray(capabilityPrimitives.capabilityId, capabilityIds), visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, q.viewerClerkId, sql`${primitives.isPublic}`)));
    for (const link of links) {
      buMap.set(
        link.capabilityId,
        (buMap.get(link.capabilityId) ?? 0) + Math.abs(link.buCost * link.quantity),
      );
      addCompositionPart(compositionMap, link.capabilityId, link.primitiveName);
    }

    const effectLinks = await db
      .select({
        capabilityId: capabilityEffects.capabilityId,
        effectId: capabilityEffects.effectId,
        effectName: effects.name,
      })
      .from(capabilityEffects)
      .innerJoin(effects, eq(capabilityEffects.effectId, effects.id))
      .where(and(inArray(capabilityEffects.capabilityId, capabilityIds), visibilityCondition("EFFECT", sql`${effects.id}`, sql`${effects.userId}`, q.viewerClerkId, sql`${effects.isPublic}`)));
    for (const link of effectLinks) {
      addCompositionPart(compositionMap, link.capabilityId, `via ${link.effectName}`);
    }
  }

  const compositionPaths = await loadCompositionPaths("CAPABILITY", capabilityIds, q.viewerClerkId);

  return rows.map((r) => {
    const icon = resolveIcon(r);
    return {
      id: `CAPABILITY:${r.id}`,
      targetType: "CAPABILITY" as const,
      targetId: r.id,
      name: r.name,
      description: withoutCompositionLead(r.verboseDescription),
      compositionSummary: compactComposition(compositionMap.get(r.id) ?? []),
      compositionPaths: compositionPaths.get(r.id) ?? [],
      verboseDescription: withoutCompositionLead(r.verboseDescription),
      category: r.type,
      buCost: buMap.get(r.id) ?? 0,
      authorId: r.userId ?? null,
      authorUsername: null,
      authorDisplayName: null,
      authorAvatarUrl: null,
      // Phase 9 follow-up: hoist isAdmin so the OwnerBar + source page
      // can render "by System" instead of "@xeun" for admin-authored
      // rows (personal forks from an admin still attribute to system).
      authorIsAdmin: false,
      publishedAt: r.createdAt,
      likesCount: 0,
      dislikesCount: 0,
      forkCount: 0,
      tags: r.tags,
      sourceOrigin: r.sourceOrigin ?? null,
      // Phase 8: per-entity iconography (resolved — live or proposed)
      iconSource: icon.iconSource,
      iconKey: icon.iconKey,
      iconUrl: icon.iconUrl,
      iconColor: icon.iconColor,
    };
  });
}

// =============================================================================
// fetchCharacters — PLAN Eilxina Part A (Mashu 2026-09-09).
//
// Mirrors fetchPrimitives / fetchCapabilities but reads from the
// `characters` table. Visibility is publications-driven (the legacy
// `isPublic` boolean is sync'd via syncIsPublic in
// /api/creations/visibility — see the CHARACTER case added in Part A).
// =============================================================================
async function fetchCharacters(q: LibraryFetchQuery): Promise<LibraryItem[]> {
  if(q.pageIds&&!q.pageIds.some(key=>key.startsWith("CHARACTER:")))return [];
  const conditions: SQL[] = [candidateCondition(q,"CHARACTER",sql`${characters.id}`)];
  if(q.collectionId)conditions.push(collectionMembershipCondition(q,"CHARACTER",sql`${characters.id}`,sql`${characters.userId}`,sql`${characters.sourceOrigin}`));
  if (q.authorClerkId) {
    conditions.push(eq(characters.userId, q.authorClerkId));
    conditions.push(
      visibilityCondition(
        "CHARACTER",
        sql`${characters.id}::text`,
        sql`${characters.userId}`,
        q.viewerClerkId,
      ),
    );
  } else {
    const visible = characterLibraryAccess(q.viewerClerkId);
    conditions.push(q.collectionId && q.viewerClerkId ? sql`(${visible} OR EXISTS(SELECT 1 FROM character_shares cs JOIN users u ON u.id=cs.shared_with_user_id WHERE cs.character_id=${characters.id} AND cs.revoked_at IS NULL AND u.clerk_user_id=${q.viewerClerkId}))` : visible);
  }
  if(q.visibility) conditions.push(publicationVisibilityFilter("CHARACTER",sql`${characters.id}`,sql`${characters.isPublic}`,q.visibility));
  if (q.search) {
    conditions.push(ilike(characters.name, `%${q.search}%`));
  }
  if (q.authorUsername) {
    conditions.push(sql`EXISTS(SELECT 1 FROM users u WHERE u.clerk_user_id=${characters.userId} AND u.username=${q.authorUsername})`);
  }

  const entityQuery = db
    .select(libraryProjection(q,{
      id: characters.id,
      name: characters.name,
      level: characters.level,
      size: characters.size,
      attrPhysical: characters.attrPhysical,
      attrMental: characters.attrMental,
      attrMagical: characters.attrMagical,
      attrProficient: characters.attrProficient,
      lineageName: characters.lineageName,
      upbringingName: characters.upbringingName,
      manifestName: characters.manifestName,
      portraitUrl: characters.portraitUrl,
      userId: characters.userId,
      createdAt: characters.createdAt,
      sourceOrigin: characters.sourceOrigin,
    }))
    .from(characters)
    .where(and(...conditions));
  const rows = await readLibraryCandidates(entityQuery,q);
  if(q.metadataOnly)return metadataItems(rows,"CHARACTER");


  return rows.map((r) => {
    // Phase 9.5-style description: level + size + attributes. Same
    // shape as the sandbox character mapper so the cards render
    // identically. No verboseDescription field on characters — we
    // synthesise it from the structured fields.
    const description = `L${r.level} ${r.size} · P${r.attrPhysical} M${r.attrMental} Mg${r.attrMagical}${
      r.attrProficient ? ` (+${r.attrProficient})` : ""
    }`;
    return {
      id: `CHARACTER:${r.id}`,
      targetType: "CHARACTER" as const,
      targetId: r.id,
      name: r.name,
      description,
      category: r.size,
      buCost: null, // characters don't carry a single BU number
      authorId: r.userId ?? null,
      authorUsername: null,
      authorDisplayName: null,
      authorAvatarUrl: null,
      authorIsAdmin: false,
      publishedAt: r.createdAt,
      likesCount: 0,
      dislikesCount: 0,
      forkCount: 0,
      tags: [],
      sourceOrigin: r.sourceOrigin ?? null,
      // Characters don't carry icon columns. portraitUrl would be the
      // analog but EntityPreview doesn't render portraits as icons.
      iconSource: null,
      iconKey: null,
      iconUrl: null,
      iconColor: "#ffffff",
    };
  });
}

async function fetchEffects(q: LibraryFetchQuery): Promise<LibraryItem[]> {
  if(q.pageIds&&!q.pageIds.some(key=>key.startsWith("EFFECT:")))return [];
  const conditions: SQL[] = [candidateCondition(q,"EFFECT",sql`${effects.id}`)];
  if(q.collectionId)conditions.push(collectionMembershipCondition(q,"EFFECT",sql`${effects.id}`,sql`${effects.userId}`,sql`${effects.sourceOrigin}`));
  if (q.authorClerkId) {
    conditions.push(eq(effects.userId, q.authorClerkId));
    conditions.push(
      visibilityCondition(
        "EFFECT",
        sql`${effects.id}`,
        sql`${effects.userId}`,
        q.viewerClerkId,
      ),
    );
  } else {
    conditions.push(
      visibilityCondition("EFFECT", sql`${effects.id}`, sql`${effects.userId}`, q.viewerClerkId, sql`${effects.isPublic}`),
    );
  }
  if(q.visibility) conditions.push(publicationVisibilityFilter("EFFECT",sql`${effects.id}`,sql`${effects.isPublic}`,q.visibility));
  if (q.kind === "fork") conditions.push(like(effects.sourceOrigin, "fork:%"));
  if (q.kind === "creation") conditions.push(or(isNull(effects.sourceOrigin), notLike(effects.sourceOrigin, "fork:%"))!);

  if (q.search) {
    const pattern = `%${q.search}%`;
    conditions.push(
      or(
        ilike(effects.name, pattern),
        ilike(effects.narrativeDescription, pattern),
        sql`${effects.tags}::text ILIKE ${pattern}`,
        sql`EXISTS (
          SELECT 1 FROM effect_primitives ep
          JOIN primitives p ON p.id = ep.primitive_id
          WHERE ep.effect_id = ${effects.id}
            AND (p.name ILIKE ${pattern} OR p.mechanical_output_text ILIKE ${pattern}
              OR p.narrative_rule ILIKE ${pattern} OR p.tags::text ILIKE ${pattern}
              OR p.hard_modifiers::text ILIKE ${pattern})
        )`,
      )!,
    );
  }
  if (q.authorUsername) {
    // Effects use text userId (Clerk ID format); we can't easily filter by
    // username at the SQL level without a join. Skip for now.
  }

  const entityQuery = db
    .select(libraryProjection(q,{
      id: effects.id,
      name: effects.name,
      narrativeDescription: effects.narrativeDescription,
      tags: effects.tags,
      userId: effects.userId,
      createdAt: effects.createdAt,
      // Phase 9 follow-up: needed for My Creations "Kind" filter.
      sourceOrigin: effects.sourceOrigin,
      // Phase 8: per-entity iconography (live + proposed for resolveIcon)
      iconSource: effects.iconSource,
      iconKey: effects.iconKey,
      iconUrl: effects.iconUrl,
      iconColor: effects.iconColor,
      iconProposedSource: effects.iconProposedSource,
      iconProposedKey: effects.iconProposedKey,
      iconProposedUrl: effects.iconProposedUrl,
      iconProposedColor: effects.iconProposedColor,
    }))
    .from(effects)
    .where(and(...conditions));
  const rows = await readLibraryCandidates(entityQuery,q);
  if(q.metadataOnly)return metadataItems(rows,"EFFECT");


  // Compute BU total via primitive_links (uses buCost × quantity)
  const effectIds = rows.map((r) => r.id);
  let buMap = new Map<string, number>();
  const compositionMap = new Map<string, string[]>();
  if (effectIds.length > 0) {
    const links = await db
      .select({
        effectId: effectPrimitives.effectId,
        primitiveId: effectPrimitives.primitiveId,
        quantity: effectPrimitives.quantity,
        buCost: primitives.buCost,
        primitiveName: primitives.name,
      })
      .from(effectPrimitives)
      .innerJoin(primitives, eq(effectPrimitives.primitiveId, primitives.id))
      .where(and(inArray(effectPrimitives.effectId, effectIds), visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, q.viewerClerkId, sql`${primitives.isPublic}`)));
    for (const link of links) {
      buMap.set(
        link.effectId,
        (buMap.get(link.effectId) ?? 0) + Math.abs(link.buCost * link.quantity),
      );
      addCompositionPart(compositionMap, link.effectId, link.primitiveName);
    }
  }
  const compositionPaths = await loadCompositionPaths("EFFECT", effectIds, q.viewerClerkId);

  return rows.map((r) => {
    const icon = resolveIcon(r);
    return {
      id: `EFFECT:${r.id}`,
      targetType: "EFFECT" as const,
      targetId: r.id,
      name: r.name,
      description: r.narrativeDescription || null,
      compositionSummary: compactComposition(compositionMap.get(r.id) ?? []),
      compositionPaths: compositionPaths.get(r.id) ?? [],
      verboseDescription: r.narrativeDescription || null,
      category: null,
      buCost: buMap.get(r.id) ?? 0,
      authorId: r.userId ?? null,
      authorUsername: null,
      authorDisplayName: null,
      authorAvatarUrl: null,
      // Phase 9 follow-up: hoist isAdmin so the OwnerBar + source page
      // can render "by System" instead of "@xeun" for admin-authored
      // rows (personal forks from an admin still attribute to system).
      authorIsAdmin: false,
      publishedAt: r.createdAt,
      likesCount: 0,
      dislikesCount: 0,
      forkCount: 0,
      tags: r.tags ?? [],
      sourceOrigin: r.sourceOrigin ?? null,
      // Phase 8: per-entity iconography (resolved — live or proposed)
      iconSource: icon.iconSource,
      iconKey: icon.iconKey,
      iconUrl: icon.iconUrl,
      iconColor: icon.iconColor,
    };
  });
}

async function fetchItems(q: LibraryFetchQuery): Promise<LibraryItem[]> {
  if(q.pageIds&&!q.pageIds.some(key=>key.startsWith("ITEM:")))return [];
  const conditions: SQL[] = [candidateCondition(q,"ITEM",sql`${items.id}`)];
  if(q.collectionId)conditions.push(collectionMembershipCondition(q,"ITEM",sql`${items.id}`,sql`${items.userId}`,sql`${items.sourceOrigin}`));
  if (q.authorClerkId) {
    conditions.push(eq(items.userId, q.authorClerkId));
    conditions.push(
      visibilityCondition(
        "ITEM",
        sql`${items.id}`,
        sql`${items.userId}`,
        q.viewerClerkId,
      ),
    );
  } else {
    conditions.push(
      visibilityCondition("ITEM", sql`${items.id}`, sql`${items.userId}`, q.viewerClerkId, sql`${items.isPublic}`),
    );
  }
  if(q.visibility) conditions.push(publicationVisibilityFilter("ITEM",sql`${items.id}`,sql`${items.isPublic}`,q.visibility));
  if (q.kind === "fork") conditions.push(like(items.sourceOrigin, "fork:%"));
  if (q.kind === "creation") conditions.push(or(isNull(items.sourceOrigin), notLike(items.sourceOrigin, "fork:%"))!);

  if (q.search) {
    const pattern = `%${q.search}%`;
    conditions.push(
      or(
        ilike(items.name, pattern),
        ilike(items.description, pattern),
        sql`${items.tags}::text ILIKE ${pattern}`,
        sql`EXISTS (
          SELECT 1 FROM item_primitives ip
          JOIN primitives p ON p.id = ip.primitive_id
          WHERE ip.item_id = ${items.id}
            AND (p.name ILIKE ${pattern} OR p.mechanical_output_text ILIKE ${pattern}
              OR p.narrative_rule ILIKE ${pattern} OR p.tags::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM item_effects ie JOIN effects e ON e.id = ie.effect_id
          WHERE ie.item_id = ${items.id}
            AND (e.name ILIKE ${pattern} OR e.narrative_description ILIKE ${pattern}
              OR e.tags::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM item_effects ie
          JOIN effect_primitives ep ON ep.effect_id = ie.effect_id
          JOIN primitives p ON p.id = ep.primitive_id
          WHERE ie.item_id = ${items.id}
            AND (p.name ILIKE ${pattern} OR p.mechanical_output_text ILIKE ${pattern}
              OR p.narrative_rule ILIKE ${pattern} OR p.tags::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM item_capabilities ic JOIN capabilities c ON c.id = ic.capability_id
          WHERE ic.item_id = ${items.id}
            AND (c.name ILIKE ${pattern} OR c.verbose_description ILIKE ${pattern}
              OR c.tags::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM item_capabilities ic
          JOIN capability_primitives cp ON cp.capability_id = ic.capability_id
          JOIN primitives p ON p.id = cp.primitive_id
          WHERE ic.item_id = ${items.id}
            AND (p.name ILIKE ${pattern} OR p.mechanical_output_text ILIKE ${pattern}
              OR p.narrative_rule ILIKE ${pattern} OR p.tags::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM item_capabilities ic
          JOIN capability_effects ce ON ce.capability_id = ic.capability_id
          JOIN effects e ON e.id = ce.effect_id
          LEFT JOIN effect_primitives ep ON ep.effect_id = e.id
          LEFT JOIN primitives p ON p.id = ep.primitive_id
          WHERE ic.item_id = ${items.id}
            AND (e.name ILIKE ${pattern} OR e.narrative_description ILIKE ${pattern}
              OR e.tags::text ILIKE ${pattern} OR p.name ILIKE ${pattern}
              OR p.mechanical_output_text ILIKE ${pattern} OR p.narrative_rule ILIKE ${pattern}
              OR p.tags::text ILIKE ${pattern})
        )`,
      )!,
    );
  }
  if (q.authorUsername) {
    // Items store Clerk ID in user_id; SQL-level username filter needs a
    // join. Skip — filter in caller.
  }
  const entityQuery = db
    .select(libraryProjection(q,{
      id: items.id,
      name: items.name,
      itemType: items.itemType,
      rarity: items.rarity,
      buCost: items.buCost,
      description: items.description,
      tags: items.tags,
      userId: items.userId,
      createdAt: items.createdAt,
      // Phase 9 follow-up: needed for My Creations "Kind" filter.
      sourceOrigin: items.sourceOrigin,
      // Phase 8: per-entity iconography (live + proposed for resolveIcon)
      iconSource: items.iconSource,
      iconKey: items.iconKey,
      iconUrl: items.iconUrl,
      iconColor: items.iconColor,
      iconProposedSource: items.iconProposedSource,
      iconProposedKey: items.iconProposedKey,
      iconProposedUrl: items.iconProposedUrl,
      iconProposedColor: items.iconProposedColor,
    }))
    .from(items)
    .where(and(...conditions));
  const rows = await readLibraryCandidates(entityQuery,q);
  if(q.metadataOnly)return metadataItems(rows,"ITEM");

  const compositionMap = new Map<string, string[]>();
  const itemIds = rows.map((row) => row.id);
  if (itemIds.length > 0) {
    const [primitiveLinks, effectLinks, capabilityLinks] = await Promise.all([
      db.select({ itemId: itemPrimitives.itemId, name: primitives.name })
        .from(itemPrimitives)
        .innerJoin(primitives, eq(itemPrimitives.primitiveId, primitives.id))
        .where(and(inArray(itemPrimitives.itemId, itemIds), visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, q.viewerClerkId, sql`${primitives.isPublic}`))),
      db.select({ itemId: itemEffects.itemId, name: effects.name })
        .from(itemEffects)
        .innerJoin(effects, eq(itemEffects.effectId, effects.id))
        .where(and(inArray(itemEffects.itemId, itemIds), visibilityCondition("EFFECT", sql`${effects.id}`, sql`${effects.userId}`, q.viewerClerkId, sql`${effects.isPublic}`))),
      db.select({ itemId: itemCapabilities.itemId, name: capabilities.name })
        .from(itemCapabilities)
        .innerJoin(capabilities, eq(itemCapabilities.capabilityId, capabilities.id))
        .where(and(inArray(itemCapabilities.itemId, itemIds), visibilityCondition("CAPABILITY", sql`${capabilities.id}`, sql`${capabilities.userId}`, q.viewerClerkId, sql`${capabilities.isPublic}`))),
    ]);
    for (const link of primitiveLinks) addCompositionPart(compositionMap, link.itemId, link.name);
    for (const link of effectLinks) addCompositionPart(compositionMap, link.itemId, `via ${link.name}`);
    for (const link of capabilityLinks) addCompositionPart(compositionMap, link.itemId, `via ${link.name}`);
  }
  const compositionPaths = await loadCompositionPaths("ITEM", itemIds, q.viewerClerkId);


  return rows.map((r) => {
    const icon = resolveIcon(r);
    // Match ItemBody: direct primitives, capabilities and their effects,
    // then direct effects. The stored item cost is the additional cost.
    const pathRank = (path: LibraryCompositionPath) => path.containers.length === 0 ? 0
      : path.containers[0]?.targetType === "CAPABILITY" ? path.containers.length : 3;
    const itemComposition = computeTransitiveBu({ primitiveLinks:
      [...(compositionPaths.get(r.id) ?? [])].sort((a, b) => pathRank(a) - pathRank(b))
        .map(path => ({ primitiveId: path.primitiveId, quantity: path.quantity,
          primitive: { id: path.primitiveId, buCost: path.buCost } })) });
    return {
      id: `ITEM:${r.id}`,
      targetType: "ITEM" as const,
      targetId: r.id,
      name: r.name,
      description: r.description || null,
      compositionSummary: compactComposition(compositionMap.get(r.id) ?? []),
      compositionPaths: compositionPaths.get(r.id) ?? [],
      verboseDescription: r.description || null,
      category: r.itemType,
      buCost: r.buCost + Math.abs(itemComposition.transitiveBu),
      authorId: r.userId ?? null,
      authorUsername: null,
      authorDisplayName: null,
      authorAvatarUrl: null,
      // Phase 9 follow-up: hoist isAdmin so the OwnerBar + source page
      // can render "by System" instead of "@xeun" for admin-authored
      // rows (personal forks from an admin still attribute to system).
      authorIsAdmin: false,
      publishedAt: r.createdAt,
      likesCount: 0,
      dislikesCount: 0,
      forkCount: 0,
      tags: r.tags ?? [],
      sourceOrigin: r.sourceOrigin ?? null,
      // Phase 8: per-entity iconography (resolved — live or proposed)
      iconSource: icon.iconSource,
      iconKey: icon.iconKey,
      iconUrl: icon.iconUrl,
      iconColor: icon.iconColor,
    };
  });
}

async function fetchTemplates(q: LibraryFetchQuery): Promise<LibraryItem[]> {
  if(q.pageIds&&!q.pageIds.some(key=>/^(LINEAGE|UPBRINGING|MANIFEST)_TEMPLATE:/.test(key)))return [];
  const conditions: SQL[] = [candidateCondition(q,"HERITAGE",sql`${heritage.id}`)];
  const publicationType = sql`CASE ${heritage.kind} WHEN 'LINEAGE' THEN 'LINEAGE_TEMPLATE' WHEN 'UPBRINGING' THEN 'UPBRINGING_TEMPLATE' ELSE 'MANIFEST_TEMPLATE' END::publish_target_type`;
  if(q.collectionId)conditions.push(collectionMembershipCondition(q,publicationType,sql`${heritage.id}`,sql`${heritage.userId}`,sql`${heritage.sourceOrigin}`));
  if (q.authorClerkId) {
    conditions.push(eq(heritage.userId, q.authorClerkId));
    conditions.push(
      visibilityCondition(
        publicationType,
        sql`${heritage.id}`,
        sql`${heritage.userId}`,
        q.viewerClerkId,
        sql`${heritage.isPublic}`,
      ),
    );
  } else {
    conditions.push(
      visibilityCondition(publicationType, sql`${heritage.id}`, sql`${heritage.userId}`, q.viewerClerkId, sql`${heritage.isPublic}`),
    );
  }
  if(q.visibility) conditions.push(publicationVisibilityFilter(publicationType,sql`${heritage.id}`,sql`${heritage.isPublic}`,q.visibility));
  if (q.kind === "fork") conditions.push(like(heritage.sourceOrigin, "fork:%"));
  if (q.kind === "creation") conditions.push(or(isNull(heritage.sourceOrigin), notLike(heritage.sourceOrigin, "fork:%"))!);

  if (q.targetType === "LINEAGE_TEMPLATE") {
    conditions.push(eq(heritage.kind, "LINEAGE"));
  } else if (q.targetType === "UPBRINGING_TEMPLATE") {
    conditions.push(eq(heritage.kind, "UPBRINGING"));
  } else if (q.targetType === "MANIFEST_TEMPLATE") {
    conditions.push(eq(heritage.kind, "MANIFEST"));
  }

  if (q.search) {
    const pattern = `%${q.search}%`;
    conditions.push(
      or(
        ilike(heritage.name, pattern),
        ilike(heritage.description, pattern),
        ilike(heritage.suggestedTraits, pattern),
        sql`${heritage.tags}::text ILIKE ${pattern}`,
        sql`EXISTS (
          SELECT 1 FROM heritage_primitives hp
          JOIN primitives p ON p.id = hp.primitive_id
          WHERE hp.template_id = ${heritage.id}
            AND (p.name ILIKE ${pattern} OR p.mechanical_output_text ILIKE ${pattern}
              OR p.narrative_rule ILIKE ${pattern} OR p.tags::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM heritage_capabilities hc JOIN capabilities c ON c.id = hc.capability_id
          WHERE hc.template_id = ${heritage.id}
            AND (c.name ILIKE ${pattern} OR c.verbose_description ILIKE ${pattern}
              OR c.tags::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM heritage_capabilities hc
          JOIN capability_primitives cp ON cp.capability_id = hc.capability_id
          JOIN primitives p ON p.id = cp.primitive_id
          WHERE hc.template_id = ${heritage.id}
            AND (p.name ILIKE ${pattern} OR p.mechanical_output_text ILIKE ${pattern}
              OR p.narrative_rule ILIKE ${pattern} OR p.tags::text ILIKE ${pattern})
        )`,
        sql`EXISTS (
          SELECT 1 FROM heritage_capabilities hc
          JOIN capability_effects ce ON ce.capability_id = hc.capability_id
          JOIN effects e ON e.id = ce.effect_id
          LEFT JOIN effect_primitives ep ON ep.effect_id = e.id
          LEFT JOIN primitives p ON p.id = ep.primitive_id
          WHERE hc.template_id = ${heritage.id}
            AND (e.name ILIKE ${pattern} OR e.narrative_description ILIKE ${pattern}
              OR e.tags::text ILIKE ${pattern} OR p.name ILIKE ${pattern}
              OR p.mechanical_output_text ILIKE ${pattern} OR p.narrative_rule ILIKE ${pattern}
              OR p.tags::text ILIKE ${pattern})
        )`,
      )!,
    );
  }
  if (q.authorUsername) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM users
        WHERE users.id::text = ${heritage.userId}
          AND LOWER(users.username) = LOWER(${q.authorUsername})
      )`,
    );
  }

  const entityQuery = db
    .select(libraryProjection(q,{
      id: heritage.id,
      name: heritage.name,
      kind: heritage.kind,
      description: heritage.description,
      imageUrl: heritage.imageUrl,
      userId: heritage.userId,
      createdAt: heritage.createdAt,
      // Phase 9 follow-up: needed for My Creations "Kind" filter.
      sourceOrigin: heritage.sourceOrigin,
      // Phase 8 rev 10: heritage parity — every entity kind carries
      // `tags` now; surface it so the unified Library preview shows
      // the tag chips (matches items/capabilities/effects at this
      // same code shape).
      tags: heritage.tags,
      // Phase 8: per-entity iconography (live + proposed for resolveIcon)
      iconSource: heritage.iconSource,
      iconKey: heritage.iconKey,
      iconUrl: heritage.iconUrl,
      iconColor: heritage.iconColor,
      iconProposedSource: heritage.iconProposedSource,
      iconProposedKey: heritage.iconProposedKey,
      iconProposedUrl: heritage.iconProposedUrl,
      iconProposedColor: heritage.iconProposedColor,
    }))
    .from(heritage)
    .where(and(...conditions));
  const rows = await readLibraryCandidates(entityQuery,q);
  if(q.metadataOnly)return metadataItems(rows,"HERITAGE");

  const compositionMap = new Map<string, string[]>();
  const templateIds = rows.map((row) => row.id);
  if (templateIds.length > 0) {
    const [primitiveLinks, capabilityLinks] = await Promise.all([
      db.select({ templateId: heritagePrimitives.templateId, name: primitives.name })
        .from(heritagePrimitives)
        .innerJoin(primitives, eq(heritagePrimitives.primitiveId, primitives.id))
        .where(and(inArray(heritagePrimitives.templateId, templateIds), visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, q.viewerClerkId, sql`${primitives.isPublic}`))),
      db.select({ templateId: heritageCapabilities.templateId, name: capabilities.name })
        .from(heritageCapabilities)
        .innerJoin(capabilities, eq(heritageCapabilities.capabilityId, capabilities.id))
        .where(and(inArray(heritageCapabilities.templateId, templateIds), visibilityCondition("CAPABILITY", sql`${capabilities.id}`, sql`${capabilities.userId}`, q.viewerClerkId, sql`${capabilities.isPublic}`))),
    ]);
    for (const link of primitiveLinks) addCompositionPart(compositionMap, link.templateId, link.name);
    for (const link of capabilityLinks) addCompositionPart(compositionMap, link.templateId, `via ${link.name}`);
  }
  const compositionPaths = await loadCompositionPaths("HERITAGE", templateIds, q.viewerClerkId);


  return rows.map((r) => {
    const targetType = (() => {
      switch (r.kind) {
        case "LINEAGE":
          return "LINEAGE_TEMPLATE" as const;
        case "UPBRINGING":
          return "UPBRINGING_TEMPLATE" as const;
        case "MANIFEST":
          return "MANIFEST_TEMPLATE" as const;
        default:
          return "LINEAGE_TEMPLATE" as const;
      }
    })();
    const compositeId = `${targetType}:${r.id}`;
    const icon = resolveIcon(r);
    return {
      id: compositeId,
      targetType,
      targetId: r.id,
      name: r.name,
      description: r.description,
      compositionSummary: compactComposition(compositionMap.get(r.id) ?? []),
      compositionPaths: compositionPaths.get(r.id) ?? [],
      verboseDescription: r.description,
      category: r.kind,
      buCost: uniquePrimitiveBu(compositionPaths.get(r.id) ?? []),
      authorId: r.userId ?? null,
      authorUsername: null,
      authorDisplayName: null,
      authorAvatarUrl: null,
      // Phase 9 follow-up: hoist isAdmin so the OwnerBar + source page
      // can render "by System" instead of "@xeun" for admin-authored
      // rows (personal forks from an admin still attribute to system).
      authorIsAdmin: false,
      publishedAt: r.createdAt,
      likesCount: 0,
      dislikesCount: 0,
      forkCount: 0,
      // Phase 8 rev 10: heritage parity — was hardcoded to []. Now
      // surfaces the real tags from the DB (added in migration 0038).
      // Same pattern as the items/capabilities/effects fetchers above.
      tags: r.tags ?? [],
      sourceOrigin: r.sourceOrigin ?? null,
      imageUrl: r.imageUrl ?? null,
      // Phase 8: per-entity iconography (resolved — live or proposed)
      iconSource: icon.iconSource,
      iconKey: icon.iconKey,
      iconUrl: icon.iconUrl,
      iconColor: icon.iconColor,
    };
  });
}

// =============================================================================
// Builds — character snapshots + archetype heritage.
//
// Mashu 2026-07-09: builds were previously only visible on the owner's
// Creations page. Surfacing them in the public library gives the corpus
// a "what people actually made" showcase. Filter: `is_public = true`
// (matches the visibility convention used by every other entity —
// private / followers-only builds stay private).
//
// Engagement is keyed via the `BUILD_TEMPLATE:<id>` composite id, which
// matches `publishTargetTypeEnum.BUILD_TEMPLATE` and the existing
// visibility API + fork-target helpers. The display category is
// "Archetype" or "Build" depending on `is_archetype_template`, so the
// card chip tells the user which kind of build they're looking at.
//
// BU cost: builds don't have a single canonical buCost — they compose
// race + background + capabilities + items. We surface `startingBu`
// (the level-1 budget the build was created with) as the chip value
// so cards remain comparable in the grid.
// =============================================================================

async function fetchBuilds(q: LibraryFetchQuery): Promise<LibraryItem[]> {
  if(q.pageIds&&!q.pageIds.some(key=>key.startsWith("BUILD_TEMPLATE:")))return [];
  const conditions: SQL[] = [candidateCondition(q,"BUILD_TEMPLATE",sql`${builds.id}`)];
  if(q.collectionId)conditions.push(collectionMembershipCondition(q,"BUILD_TEMPLATE",sql`${builds.id}`,sql`${builds.userId}`,sql`${builds.sourceOrigin}`));
  if (q.authorClerkId) {
    conditions.push(eq(builds.userId, q.authorClerkId));
    conditions.push(
      visibilityCondition(
        "BUILD_TEMPLATE",
        sql`${builds.id}`,
        sql`${builds.userId}`,
        q.viewerClerkId,
      ),
    );
  } else {
    conditions.push(
      visibilityCondition("BUILD_TEMPLATE", sql`${builds.id}`, sql`${builds.userId}`, q.viewerClerkId, sql`${builds.isPublic}`),
    );
  }
  if(q.visibility) conditions.push(publicationVisibilityFilter("BUILD_TEMPLATE",sql`${builds.id}`,sql`${builds.isPublic}`,q.visibility));
  if (q.kind === "fork") conditions.push(like(builds.sourceOrigin, "fork:%"));
  if (q.kind === "creation") conditions.push(or(isNull(builds.sourceOrigin), notLike(builds.sourceOrigin, "fork:%"))!);

  if (q.search) {
    conditions.push(
      or(
        ilike(builds.name, `%${q.search}%`),
        ilike(builds.description, `%${q.search}%`),
        ilike(builds.lineageName, `%${q.search}%`),
        ilike(builds.upbringingName, `%${q.search}%`),
      )!,
    );
  }
  if (q.authorUsername) {
    // Builds store Clerk user id in user_id; SQL-level username filter
    // needs a join. Skip — filter in caller (handled in queryLibrary).
  }

  const entityQuery = db
    .select(libraryProjection(q,{
      id: builds.id,
      name: builds.name,
      description: builds.description,
      level: builds.level,
      startingBu: builds.startingBu,
      isManifestTemplate: builds.isManifestTemplate,
      userId: builds.userId,
      createdAt: builds.createdAt,
      // Phase 8: per-entity iconography (live + proposed for resolveIcon)
      iconSource: builds.iconSource,
      iconKey: builds.iconKey,
      iconUrl: builds.iconUrl,
      iconColor: builds.iconColor,
      iconProposedSource: builds.iconProposedSource,
      iconProposedKey: builds.iconProposedKey,
      iconProposedUrl: builds.iconProposedUrl,
      iconProposedColor: builds.iconProposedColor,
      // Phase 9 follow-up: needed for the My Creations "Kind" filter
      // (Forks only / Creations only) — fork rows have sourceOrigin
      // starting with "fork:", creations are everything else.
      sourceOrigin: builds.sourceOrigin,
    }))
    .from(builds)
    .where(and(...conditions));
  const rows = await readLibraryCandidates(entityQuery,q);
  if(q.metadataOnly)return metadataItems(rows,"BUILD_TEMPLATE");


  return rows.map((r) => {
    // Phase 8: builds now have the same icon columns as the other
    // entity tables. resolveIcon picks live (icon_*) if set, otherwise
    // falls back to the backfill proposal (icon_proposed_*), otherwise
    // null. portraitUrl is still the free-form hero art field — it
    // does NOT affect the card's system icon.
    const icon = resolveIcon(r);
    return {
      id: `BUILD_TEMPLATE:${r.id}`,
      targetType: "BUILD_TEMPLATE" as const,
      targetId: r.id,
      name: r.name,
      // Surface level + archetype as the chip suffix so the card reads
      // "L1 · Archetype" / "L3 · Build" — distinguishes archetype
      // heritage from character snapshots at a glance.
      description: r.description || null,
      category: r.isManifestTemplate ? "Archetype" : `Level ${r.level}`,
      buCost: r.startingBu,
      authorId: r.userId ?? null,
      authorUsername: null,
      authorDisplayName: null,
      authorAvatarUrl: null,
      // Phase 9 follow-up: hoist isAdmin so the OwnerBar + source page
      // can render "by System" instead of "@xeun" for admin-authored
      // rows (personal forks from an admin still attribute to system).
      authorIsAdmin: false,
      publishedAt: r.createdAt,
      likesCount: 0,
      dislikesCount: 0,
      forkCount: 0,
      tags: [],
      sourceOrigin: r.sourceOrigin ?? null,
      iconSource: icon.iconSource,
      iconKey: icon.iconKey,
      iconUrl: icon.iconUrl,
      iconColor: icon.iconColor,
    };
  });
}

export async function resolveAuthorMap(
  clerkUserIds: (string | null)[],
): Promise<
  Map<
    string,
    {
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
      // Phase 9 follow-up: hoisted isAdmin so callers can mask
      // admin authors to "by System" in the OwnerBar + source page
      // without a second DB round-trip.
      isAdmin: boolean;
    }
  >
> {
  const map = new Map<
    string,
    {
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
      isAdmin: boolean;
    }
  >();
  const unique = Array.from(
    new Set(clerkUserIds.filter((id): id is string => Boolean(id))),
  );
  if (unique.length === 0) return map;
  // Content tables store the Clerk user ID (text), not the internal UUID.
  // Users table exposes it as `clerkUserId` — match on that.
  const rows = await db.query.users.findMany({
    where: (table, { inArray }) => inArray(table.clerkUserId, unique),
    columns: {
      clerkUserId: true,
      username: true,
      displayName: true,
      avatarUrl: true,
      isAnonymized: true,
      deletedAt: true,
      isAdmin: true,
    },
  });
  for (const r of rows) {
    // Don't surface anonymized/deleted users — their content remains in the
    // library (so ownership lineage is preserved) but the UI should not
    // show the deterministic hash handle or display name.
    if (r.isAnonymized || r.deletedAt) continue;
    if (!r.clerkUserId) continue;
    map.set(r.clerkUserId, {
      username: r.username,
      displayName: r.displayName,
      avatarUrl: r.avatarUrl,
      isAdmin: r.isAdmin,
    });
  }
  return map;
}

/**
 * Resolve engagement metrics for a list of items.
 *
 * Returns a Map keyed by the composite ID (`<TYPE>:<id>`).
 * Joins reaction_aggregates + fork_aggregates across all versions of an item,
 * grouping by the composite ID and summing across versions.
 *
 * Re-exported from `@/lib/engagement/engagement-aggregates` so callers can
 * keep using the library-query import path. See that module for the full
 * implementation; this wrapper exists for backwards compatibility with
 * the original library-query API surface.
 */
export const resolveEngagementMap = sharedResolveEngagementMap;

/**
 * List all distinct primitive categories (for the filter dropdown).
 */
export async function listPrimitiveCategories(): Promise<
  { value: string; label: string; count: number }[]
> {
  return publicSummary("categories", "", () => loadPrimitiveCategories());
}

async function loadPrimitiveCategories(): Promise<
  { value: string; label: string; count: number }[]
> {
  const rows = await db
    .select({
      familyKey: primitiveMarketClassifications.familyKey,
      count: sql<number>`COUNT(*)::int`,
    })
    .from(primitives)
    .innerJoin(primitiveMarketClassifications,eq(primitiveMarketClassifications.primitiveId,primitives.id))
    .where(visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, undefined, sql`${primitives.isPublic}`))
    .groupBy(primitiveMarketClassifications.familyKey)
    .orderBy(asc(primitiveMarketClassifications.familyKey));

  const merged = new Map<string, number>();
  for (const row of rows) {
    const value = row.familyKey;
    merged.set(value, (merged.get(value) ?? 0) + Number(row.count));
  }
  for (const family of MARKET_FAMILIES) if (!merged.has(family.key)) merged.set(family.key,0);
  return MARKET_FAMILIES.map((family) => ({ value:family.key,label:family.label,count:merged.get(family.key) ?? 0 }));
}

export interface PrimitiveFamilyTier {
  id: number;
  name: string;
  tier: number | null;
  buCost: number;
  description: string;
}

export async function listPrimitiveFamilyTiers(
  category: string,
): Promise<PrimitiveFamilyTier[]> {
  return publicSummary("tiers", category, () => loadPrimitiveFamilyTiers(category));
}

async function loadPrimitiveFamilyTiers(
  category: string,
): Promise<PrimitiveFamilyTier[]> {
  if (!category) return [];
  const catalogFamily=MARKET_FAMILIES.find((family)=>family.key===category);
  const rows = await db
    .select({
      id: primitives.id,
      name: primitives.name,
      costTier: primitives.costTier,
      buCost: primitives.buCost,
      mechanicalOutputText: primitives.mechanicalOutputText,
      mechanicalTemplateText: primitives.mechanicalTemplateText,
      narrativeRule: primitives.narrativeRule,
      hardModifiers: primitives.hardModifiers,
      definitionKind: primitives.definitionKind,
    })
    .from(primitives)
    .leftJoin(primitiveMarketClassifications,eq(primitiveMarketClassifications.primitiveId,primitives.id))
    .where(
      and(
        catalogFamily
          ? eq(primitiveMarketClassifications.familyKey,catalogFamily.key)
          : inArray(primitives.category,libraryCategoryMembers(category) as never[]),
        or(eq(primitives.definitionKind, "TEMPLATE"), isNull(primitives.userId))!,
        visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, undefined, sql`${primitives.isPublic}`),
      ),
    )
    .orderBy(asc(primitives.buCost), asc(primitives.name));

  const byTier = new Map<string, PrimitiveFamilyTier>();
  // The ladder represents market roots. Prefer a template over a system
  // expression with the same tier/cost, regardless of alphabetical order.
  const ordered = [...rows].sort((a,b) => Number(b.definitionKind === "TEMPLATE") - Number(a.definitionKind === "TEMPLATE") || a.buCost-b.buCost || a.name.localeCompare(b.name));
  for (const row of ordered) {
    const tier = libraryTier({ costTier: row.costTier });
    const key = `${tier ?? "none"}:${row.buCost}`;
    const catalogDescription = MARKET_TEMPLATES.find(template=>template.name===row.name)?.verboseDescription
      ?? CANONICAL_EXPRESSIONS.find(expression=>expression.name===row.name)?.verboseDescription;
    if (!byTier.has(key)) {
      byTier.set(key, {
        id: row.id,
        name: row.name,
        tier,
        buCost: row.buCost,
        description: catalogDescription || mechanicalDescriptionFromModifiers(row.hardModifiers) || row.mechanicalTemplateText || row.mechanicalOutputText || row.narrativeRule,
      });
    }
  }
  return [...byTier.values()];
}

/**
 * List all distinct tags across published items. Items store tags as
 * text[] on the items row. We unnest() the array server-side and group
 * by tag value. The public library uses this for the tag chip filter
 * (per the user's "no tag filter for items" report).
 *
 * Only public items contribute (matches the library's public-only
 * scope). Sorted by count desc, then label asc.
 */
export async function listItemTags(): Promise<
  { value: string; label: string; count: number }[]
> {
  return publicSummary("tags", "", () => loadItemTags());
}

async function loadItemTags(): Promise<
  { value: string; label: string; count: number }[]
> {
  // Drizzle's sql tag is used to write the unnest() — it's the
  // standard Postgres way to flatten an array column into rows.
  const rows = await db.execute<{
    tag: string;
    count: number;
  }>(sql`
    SELECT tag, COUNT(*)::int AS count
    FROM items, unnest(items.tags) AS tag
    WHERE ${visibilityCondition("ITEM", sql`${items.id}`, sql`${items.userId}`, undefined, sql`${items.isPublic}`)}
    GROUP BY tag
    ORDER BY count DESC, tag ASC
  `);
  const list = (rows as unknown as { rows: { tag: string; count: number }[] })
    .rows ?? rows;
  return list
    .filter((r) => r.tag && r.tag.trim().length > 0)
    .map((r) => ({
      value: r.tag,
      label: r.tag,
      count: Number(r.count),
    }));
}
