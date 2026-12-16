import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import {
  capabilities, characters, primitives, heritage, effects, items, users,
  capabilityVersions, characterVersions, primitiveVersions, heritageVersions, effectVersions, itemVersions,
} from "@/db/schema";
import { isUuid } from "@/lib/engagement/version-helpers";
import { visibilityCondition } from "@/lib/publishing/library-query";
import { applySelfDescribingDelta, type SelfDescribingDelta } from "./delta";
import { redactHistoricalPayloads } from "./redact-historical-payloads";

export type VersionTargetType =
  | "PRIMITIVE"
  | "CAPABILITY"
  | "CHARACTER"
  | "EFFECT"
  | "ITEM"
  | "LINEAGE_TEMPLATE"
  | "UPBRINGING_TEMPLATE"
  | "MANIFEST_TEMPLATE";

export interface VersionEntry {
  id: string;
  versionNumber: number;
  deltaKind: "FULL" | "DELTA";
  /** When this version was published */
  publishedAt: Date;
  /** Who published it */
  publishedByUserId: string | null;
  publishedByUsername: string | null;
  publishedByDisplayName: string | null;
  /** Metadata rows omit the snapshot until explicitly opened. */
  loaded?: boolean;
  buCost?: number | null;
  latest?: boolean;
  payload: Record<string, unknown>;
  /** Change stats — only meaningful for DELTA versions */
  changeStats: {
    added: number;
    modified: number;
    removed: number;
  };
}

export interface VersionHistoryResult {
  versions: VersionEntry[];
  owner: boolean;
  targetType: VersionTargetType;
  targetId: string;
  targetName: string;
  // Phase 8: per-entity iconography for the version-history header.
  // Same shape as the row-level resolver: nullable source, nullable
  // key/url, hex color (defaults to #ffffff on the DB column).
  targetIcon: {
    iconSource: "GAME_ICONS" | "UPLOAD" | null;
    iconKey: string | null;
    iconUrl: string | null;
    iconColor: string;
  };
}

type HistoryRow = Pick<VersionEntry, "versionNumber" | "deltaKind">;
type Payload = Record<string, unknown>;

/** Allow overlapping comparisons to share their base and every intermediate
 * row. A discontinuity must never silently show a different version. */
export function requiredVersionNumbers(metadata: HistoryRow[], wanted: Set<number>) {
  const required = new Set<number>();
  for (let i = metadata.length - 1; i >= 0; i--) {
    const row = metadata[i]!;
    if (!wanted.has(row.versionNumber) && !required.has(row.versionNumber)) continue;
    required.add(row.versionNumber);
    if (row.deltaKind === "FULL") continue;
    if (metadata[i-1]?.versionNumber !== row.versionNumber - 1) return null;
    required.add(row.versionNumber - 1);
  }
  return required;
}

export function reconstructHistory(rows: (HistoryRow & { snapshot: Payload })[], wanted: Set<number>) {
  const selected = new Map<number, Payload>();
  let current: Payload | undefined;
  let previous: number | undefined;
  for (const { versionNumber, deltaKind, snapshot } of rows) {
    if (!snapshot || Array.isArray(snapshot) || typeof snapshot !== "object") return null;
    if (deltaKind === "FULL") current = snapshot;
    else {
      if (!current || previous !== versionNumber - 1 || Object.entries(snapshot).some(([field, entry]) =>
        ["__proto__", "prototype", "constructor"].includes(field) || !entry || typeof entry !== "object" ||
        (!("value" in entry) && !("__deleted" in entry && entry.__deleted === true)))) return null;
      current = applySelfDescribingDelta(current, snapshot as SelfDescribingDelta);
    }
    previous = versionNumber;
    if (!wanted.has(versionNumber)) continue;
    const data = current["data"];
    selected.set(versionNumber, "id" in current && data && typeof data === "object" && !Array.isArray(data) ? data as Payload : current);
  }
  return selected.size === wanted.size ? selected : null;
}

function sourceFor(type: VersionTargetType) {
  switch (type) {
    case "PRIMITIVE": return { source: primitives, versions: primitiveVersions, parent: primitiveVersions.primitiveId };
    case "CAPABILITY": return { source: capabilities, versions: capabilityVersions, parent: capabilityVersions.capabilityId };
    case "EFFECT": return { source: effects, versions: effectVersions, parent: effectVersions.effectId };
    case "ITEM": return { source: items, versions: itemVersions, parent: itemVersions.itemId };
    case "CHARACTER": return { source: characters, versions: characterVersions, parent: characterVersions.characterId };
    default: return { source: heritage, versions: heritageVersions, parent: heritageVersions.templateId };
  }
}

/** Read the live permission gate first, then a metadata list. Only a
 * deliberate preview or comparison transfers historical JSON. */
export async function getVersionHistory(
  targetType: VersionTargetType,
  targetId: string,
  viewer: string | null,
  selection?: { preview: number } | { from?: string | undefined; to?: string | undefined },
): Promise<VersionHistoryResult | null> {
  const { source, versions: table, parent } = sourceFor(targetType);
  const id = targetType === "PRIMITIVE" ? Number(targetId) : targetId;
  if (typeof id === "number" ? (!Number.isInteger(id) || id < 1 || id > 2147483647) : !isUuid(id)) return null;
  const ownerId = targetType === "CHARACTER"
    ? sql`coalesce((select u.clerk_user_id from users u where u.id::text = ${source.userId}), ${source.userId})`
    : sql`${source.userId}`;
  const access = visibilityCondition(targetType, sql`${source.id}`, ownerId, viewer ?? undefined, sql`${source.isPublic}`);
  const [target] = await db.select({
    name: source.name,
    owner: viewer ? sql<boolean>`coalesce(${ownerId} = ${viewer}, false)` : sql<boolean>`false`,
    ...("iconSource" in source ? {
      iconSource: source.iconSource, iconKey: source.iconKey, iconUrl: source.iconUrl, iconColor: source.iconColor,
    } : { iconSource: sql<null>`null`, iconKey: sql<null>`null`, iconUrl: sql<null>`null`, iconColor: sql<string>`'#ffffff'` }),
  }).from(source).where(and(eq(source.id, id), access,
    source === heritage ? eq(heritage.kind, targetType.replace("_TEMPLATE", "") as "LINEAGE" | "MANIFEST" | "UPBRINGING") : undefined)).limit(1);
  if (!target) return null;
  const rows = await db.select({
    id: table.id, versionNumber: table.versionNumber, deltaKind: table.deltaKind, latest: table.isLatest,
    publishedAt: table.publishedAt, publishedByUserId: table.publishedByUserId,
    publisherUsername: users.username, publisherDisplayName: users.displayName,
    publisherIsAnonymized: users.isAnonymized, publisherDeletedAt: users.deletedAt, publisherIsAdmin: users.isAdmin,
    changeStats: sql<VersionEntry["changeStats"] | null>`
      CASE WHEN ${table.deltaKind} = 'DELTA' AND jsonb_typeof(${table.snapshot}) = 'object'
      THEN (SELECT jsonb_build_object(
        'added', count(*) FILTER (WHERE NOT (value ? '__prev') AND NOT (value ? '__deleted')),
        'modified', count(*) FILTER (WHERE (value ? '__prev') AND NOT (value ? '__deleted')),
        'removed', count(*) FILTER (WHERE value->>'__deleted' = 'true')
      ) FROM jsonb_each(${table.snapshot}) WHERE key NOT IN
        ('notes','backstory','dependencyPins','primitiveSlots','capabilitySlots','itemSlots','heritageSlots','effectSlots'))
      END`,
    buCost: sql<unknown>`case when ${table.deltaKind} = 'FULL' then ${table.snapshot}->'buCost' end`,
  }).from(table).leftJoin(users, eq(users.id, table.publishedByUserId))
    .where(eq(parent, id)).orderBy(asc(table.versionNumber));

  const wanted = new Set<number>();
  if (selection && rows.length) {
    const first = rows[0]!.versionNumber, last = rows.at(-1)!.versionNumber;
    if ("preview" in selection) wanted.add(selection.preview);
    else {
      wanted.add(Number.parseInt(selection.from ?? "", 10) || first);
      wanted.add(Number.parseInt(selection.to ?? "", 10) || last);
    }
  }
  const numbers = requiredVersionNumbers(rows, wanted);
  if (!numbers || [...wanted].some(number => !numbers.has(number))) return null;
  const snapshots = numbers.size ? await db.select({
    versionNumber: table.versionNumber, deltaKind: table.deltaKind, snapshot: table.snapshot,
  }).from(table).where(and(eq(parent, id), inArray(table.versionNumber, [...numbers])))
    .orderBy(asc(table.versionNumber)) : [];
  const selected = reconstructHistory(snapshots, wanted);
  if (!selected) return null;
  const redacted = await redactHistoricalPayloads(targetType, [...selected.values()], viewer, target.owner);
  const payloads = new Map([...selected.keys()].map((key, index) => [key, redacted[index]!]));
  const versions: VersionEntry[] = rows.map(r => {
    const showPublisher = !r.publisherIsAnonymized && !r.publisherDeletedAt && !r.publisherIsAdmin;
    return {
      id: r.id, versionNumber: r.versionNumber, deltaKind: r.deltaKind, latest: r.latest,
      publishedAt: r.publishedAt, publishedByUserId: r.publishedByUserId,
      publishedByUsername: showPublisher ? r.publisherUsername : null,
      publishedByDisplayName: showPublisher ? r.publisherDisplayName : null,
      payload: payloads.get(r.versionNumber) ?? {}, loaded: payloads.has(r.versionNumber),
      buCost: typeof r.buCost === "number" ? r.buCost : null,
      changeStats: r.changeStats ?? { added: 0, modified: 0, removed: 0 },
    };
  });
  return { versions, owner: target.owner, targetType, targetId, targetName: target.name,
    targetIcon: { iconSource: target.iconSource, iconKey: target.iconKey, iconUrl: target.iconUrl, iconColor: target.iconColor ?? "#ffffff" } };
}
