import { and, eq, inArray, sql } from "drizzle-orm";
import type { AnyPgTable, AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import * as s from "@/db/schema";
import type { EntityKind, EntityKey } from "./model";
type Link = {
  kind: EntityKind;
  id: string | number;
  data: Record<string, unknown>;
};
type Relation = {
  table: AnyPgTable;
  parent: AnyPgColumn;
  parentField: string;
  kind: EntityKind;
  childField: string;
};
const configuration = {
  primitive: {
    table: s.primitives,
    id: s.primitives.id,
    versions: s.primitiveVersions,
    versionEntity: s.primitiveVersions.primitiveId,
    relations: [],
  },
  effect: {
    table: s.effects,
    id: s.effects.id,
    versions: s.effectVersions,
    versionEntity: s.effectVersions.effectId,
    relations: [
      {
        table: s.effectPrimitives,
        parent: s.effectPrimitives.effectId,
        parentField: "effectId",
        kind: "primitive",
        childField: "primitiveId",
      },
    ],
  },
  capability: {
    table: s.capabilities,
    id: s.capabilities.id,
    versions: s.capabilityVersions,
    versionEntity: s.capabilityVersions.capabilityId,
    relations: [
      {
        table: s.capabilityPrimitives,
        parent: s.capabilityPrimitives.capabilityId,
        parentField: "capabilityId",
        kind: "primitive",
        childField: "primitiveId",
      },
      {
        table: s.capabilityEffects,
        parent: s.capabilityEffects.capabilityId,
        parentField: "capabilityId",
        kind: "effect",
        childField: "effectId",
      },
    ],
  },
  heritage: {
    table: s.heritage,
    id: s.heritage.id,
    versions: s.heritageVersions,
    versionEntity: s.heritageVersions.templateId,
    relations: [
      {
        table: s.heritagePrimitives,
        parent: s.heritagePrimitives.templateId,
        parentField: "templateId",
        kind: "primitive",
        childField: "primitiveId",
      },
      {
        table: s.heritageCapabilities,
        parent: s.heritageCapabilities.templateId,
        parentField: "templateId",
        kind: "capability",
        childField: "capabilityId",
      },
    ],
  },
  item: {
    table: s.items,
    id: s.items.id,
    versions: s.itemVersions,
    versionEntity: s.itemVersions.itemId,
    relations: [
      {
        table: s.itemPrimitives,
        parent: s.itemPrimitives.itemId,
        parentField: "itemId",
        kind: "primitive",
        childField: "primitiveId",
      },
      {
        table: s.itemCapabilities,
        parent: s.itemCapabilities.itemId,
        parentField: "itemId",
        kind: "capability",
        childField: "capabilityId",
      },
      {
        table: s.itemEffects,
        parent: s.itemEffects.itemId,
        parentField: "itemId",
        kind: "effect",
        childField: "effectId",
      },
    ],
  },
} satisfies Record<
  EntityKind,
  {
    table: AnyPgTable;
    id: AnyPgColumn;
    versions: AnyPgTable;
    versionEntity: AnyPgColumn;
    relations: Relation[];
  }
>;
export type LoadedNode = {
  row: Record<string, unknown>;
  links: Link[];
  versions: { id: string; number: number; latest: boolean; deltaKind: string; snapshot: Record<string, unknown> }[];
};
/** Keep only within a single locked operation that leaves existing definitions unmodified. */
export type WorkspaceDefinitionCache = Map<EntityKey, LoadedNode>;

/** One batch per entity type and depth, independent of character inventory size. */
export async function loadWorkspaceNodes(
  keys: readonly EntityKey[],
  currentOnly = false,
  cache?: WorkspaceDefinitionCache,
  /** A page read may need current rows plus specific pins. Partial histories
   * must never enter or reuse a workspace's complete definition cache. */
  pagePins?: { ids: ReadonlySet<string>; live: ReadonlySet<EntityKey> },
): Promise<Map<EntityKey, LoadedNode>> {
  const output = new Map<EntityKey, LoadedNode>();
  const missing = keys.filter(key => {
    const node = pagePins ? undefined : cache?.get(key);
    if (!node) return true;
    output.set(key, currentOnly ? { ...node, versions: node.versions.filter(version => version.latest) } : node);
    return false;
  });
  await Promise.all(
    (Object.keys(configuration) as EntityKind[]).map(async (kind) => {
      const ids = missing
        .filter((k) => k.startsWith(`${kind}:`))
        .map((k) =>
          kind === "primitive" ? Number(k.slice(10)) : k.slice(kind.length + 1),
        );
      if (!ids.length) return;
      const config = configuration[kind];
      const onlyPinned = pagePins && !ids.some(id => pagePins.live.has(`${kind}:${id}`));
      const history = pagePins ? pageVersionCondition(config, pagePins.ids, !!onlyPinned) :
        currentOnly ? eq(config.versions.isLatest, true) : undefined;
      const [rows, versions, ...relations] = await Promise.all([
        onlyPinned
          ? db.select({ id: config.id, userId: config.table.userId }).from(config.table).where(inArray(config.id, ids))
          : db.select().from(config.table).where(inArray(config.id, ids)),
        db
          .select({
            entityId: config.versionEntity,
            id: config.versions.id,
            number: config.versions.versionNumber,
            latest: config.versions.isLatest,
            deltaKind: config.versions.deltaKind,
            snapshot: config.versions.snapshot,
          })
          .from(config.versions)
          .where(and(inArray(config.versionEntity, ids), history)),
        ...config.relations.map((r) => onlyPinned ? [] :
          db
            .select()
            .from(r.table)
            .where(inArray(r.parent, ids.map(String))),
        ),
      ]);
      for (const row of rows as Record<string, unknown>[]) {
        const id = String(row["id"]);
        const links = config.relations.flatMap((relation, index) =>
          (relations[index] as Record<string, unknown>[])
            .filter((r) => String(r[relation.parentField]) === id)
            .map((data) => ({
              kind: relation.kind as EntityKind,
              id: data[relation.childField] as string | number,
              data,
            })),
        );
        const key: EntityKey = `${kind}:${id}`;
        const node: LoadedNode = {
          row,
          links,
          versions: versions
            .filter((v) => String(v.entityId) === id)
            .map((v) => ({
              id: v.id,
              number: v.number,
              latest: v.latest,
              deltaKind: v.deltaKind ?? "FULL",
              snapshot: (v.snapshot ?? {}) as Record<string, unknown>,
            })),
        };
        output.set(key, node);
        if (!currentOnly && !pagePins) cache?.set(key, node);
      }
    }),
  );
  return output;
}


/** Restrict history to the live head and exact selected chains. An older
 * FULL is self-contained. DELTAs need contiguous rows back to their nearest
 * FULL, bounded by the same window as reconstructPinnedVersion. */
function pageVersionCondition(config: (typeof configuration)[EntityKind], pins: ReadonlySet<string>, onlyPinned: boolean) {
  const versions = config.versions;
  if (!pins.size) return eq(versions.isLatest, true);
  const parent = sql.identifier(config.versionEntity.name);
  return sql`(
    ${onlyPinned ? sql`false` : versions.isLatest} OR EXISTS (
      SELECT 1 FROM ${versions} selected_pin
      WHERE selected_pin.${parent} = ${config.versionEntity}
        AND selected_pin.id::text = ANY(${sql.param([...pins])}::text[])
        AND ${versions.versionNumber} BETWEEN selected_pin.version_number - 79 AND selected_pin.version_number
        AND NOT EXISTS (
          SELECT 1 FROM ${versions} newer_base
          WHERE newer_base.${parent} = selected_pin.${parent}
            AND newer_base.delta_kind = 'FULL'
            AND newer_base.version_number > ${versions.versionNumber}
            AND newer_base.version_number <= selected_pin.version_number
        )
    )
  )`;
}
