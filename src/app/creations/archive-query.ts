import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { bestiaryFilterSchema } from "@/lib/monsters/profile";
import { bestiaryConditions } from "@/lib/monsters/profile-filters";
import { collectionMembershipCondition } from "@/lib/publishing/library-query";

const sources = {
  primitive: ["primitives", "PRIMITIVE"],
  effect: ["effects", "EFFECT"],
  capability: ["capabilities", "CAPABILITY"],
  item: ["items", "ITEM"],
  template: ["heritage", "HERITAGE"],
  character: ["characters", "CHARACTER"],
  build: ["builds", "BUILD_TEMPLATE"],
  monster: ["monsters", "MONSTER"],
} as const;
type Source = keyof typeof sources;
export const archiveTabs = {
  mechanics: ["primitive", "effect", "capability", "item"],
  heritages: ["template"],
  characters: ["character", "build"],
  monsters: ["monster"],
  encounters: [],
  collections: [],
} satisfies Record<string, Source[]>;

export const archiveFilters = bestiaryFilterSchema.extend({
  tab: z.enum(["mechanics", "heritages", "characters", "monsters", "encounters", "collections"]),
  type: z.enum(["all", "primitive", "effect", "capability", "template", "item", "character", "build", "monster"]),
  status: z.enum(["draft", "all"]),
  visibility: z.enum(["all", "private", "followers", "public"]),
  kind: z.enum(["all", "creation", "fork"]),
  heritageKind: z.enum(["all", "LINEAGE_TEMPLATE", "UPBRINGING_TEMPLATE", "MANIFEST_TEMPLATE"]),
  search: z.string().trim().max(512),
  collectionFilter: z.union([z.literal(""), z.uuid()]),
  page: z.number().int().positive().max(10000000),
}).strict();
export type ArchiveFilters = z.infer<typeof archiveFilters>;

export function initialArchiveFilters(type?: string, status?: string): ArchiveFilters {
  const match = Object.keys(archiveTabs).find(tab =>
    (archiveTabs[tab as keyof typeof archiveTabs] as string[]).includes(type ?? ""));
  return archiveFilters.parse({
    tab: match ?? (type === "encounter" ? "encounters" : type === "collection" ? "collections" : "mechanics"),
    type: match ? type : "all", status: status === "draft" ? status : "all",
    visibility: "all", kind: "all", heritageKind: "all", search: "", collectionFilter: "", page: 1,
  });
}

export async function archiveCounts(owner: string) {
  const queries = (Object.keys(sources) as Source[]).map(key =>
    sql`SELECT ${key}::text AS kind, count(*)::int AS total FROM ${sql.identifier(sources[key][0])} WHERE user_id=${owner}`);
  const result = await db.execute(sql.join(queries, sql` UNION ALL `));
  return Object.fromEntries(result.rows.map(row => [row["kind"], Number(row["total"])])) as Record<Source, number>;
}

const pageSize = 24;
export type ArchiveRef = {
  kind: Source;
  target: string;
  id: string;
  visibility: "PRIVATE" | "PUBLIC" | "FOLLOWERS_ONLY";
};

/** Fetch just the page of matching keys and permission badges before
 * hydrating compositions. Never trust a client-provided table or owner. */
export async function archivePageKeys(owner: string, f: ArchiveFilters) {
  const kinds = archiveTabs[f.tab].filter(k => f.type === "all" || k === f.type);
  if (!kinds.length) return { refs: [] as ArchiveRef[], total: 0, page: 1, pages: 1 };
  const queries = kinds.map((kind, order) => {
    const [table, type] = sources[kind];
    const target = kind === "template" ? sql`t.kind::text || '_TEMPLATE'` : sql`${type}::text`;
    const origin = kind === "monster" ? sql`CASE WHEN t.forked_from_id IS NOT NULL THEN 'fork:' END` : sql`t.source_origin`;
    const conditions = [sql`t.user_id=${owner}`];
    if (kind === "monster") conditions.push(...bestiaryConditions(sql`t.definition`, f));
    if (f.search) conditions.push(sql`strpos(lower(t.name), lower(${f.search})) > 0`);
    if (kind === "template" && f.heritageKind !== "all") conditions.push(sql`(${target})=${f.heritageKind}`);
    if (f.kind !== "all") conditions.push(sql`coalesce(${origin} LIKE 'fork:%',false)=${f.kind === "fork"}`);
    if (f.collectionFilter) conditions.push(collectionMembershipCondition(
      { viewerClerkId: owner, collectionId: f.collectionFilter }, target, sql`t.id`, sql`t.user_id`, origin));
    const visibility = kind === "monster" ? sql`t.visibility` : sql`coalesce((
      SELECT CASE WHEN p.unpublished_at IS NULL THEN p.visibility::text ELSE 'PRIVATE' END
      FROM publications p WHERE p.target_id=t.id::text AND p.target_type=(${target})::publish_target_type
      ORDER BY p.unpublished_at NULLS FIRST, p.published_at DESC, p.id DESC LIMIT 1
    ),CASE WHEN t.is_public THEN 'PUBLIC' ELSE 'PRIVATE' END)`;
    const level = kind === "character" || kind === "build" ? sql`t.level` : sql`0`;
    const category = kind === "template" ? sql`array_position(enum_range(NULL::heritage_kind), t.kind)` : sql`0`;
    return sql`SELECT ${order}::int AS bucket, ${kind}::text AS kind, ${target} AS target,
      t.id::text AS id, t.name, ${level} AS level, ${category} AS category, ${visibility} AS visibility
      FROM ${sql.identifier(table)} t WHERE ${sql.join(conditions, sql` AND `)}`;
  });
  const visibility = f.visibility === "followers" ? "FOLLOWERS_ONLY" : f.visibility.toUpperCase();
  const result = await db.execute(sql`
    WITH authorized AS (${sql.join(queries, sql` UNION ALL `)}),
    matches AS MATERIALIZED (SELECT * FROM authorized WHERE
      ${f.status === "draft" ? sql`visibility='PRIVATE'` : sql`true`}
      AND ${f.visibility === "all" ? sql`true` : sql`visibility=${visibility}`}),
    summary AS (SELECT count(*)::int AS total FROM matches),
    page AS (SELECT kind,target,id,visibility,row_number() OVER (ORDER BY bucket,category,level DESC,name,id) AS position
      FROM matches ORDER BY bucket,category,level DESC,name,id LIMIT ${pageSize}
      OFFSET (SELECT least(${f.page - 1}::int,greatest(total-1,0)/${pageSize}::int)*${pageSize}::int FROM summary))
    SELECT total, kind,target,id,visibility FROM summary LEFT JOIN page ON true ORDER BY position`);
  const total = Number(result.rows[0]?.["total"] ?? 0);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return { refs: result.rows.filter(row => row["id"]) as ArchiveRef[], total, pages, page: Math.min(f.page, pages) };
}
