import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { directVisibilityCondition } from "./access";
import type { Visibility } from "@/lib/publishing/visibility";
import { addBudgetLine, emptySubtotal, sideBudget, type BudgetRole, type ExternalTotals, type SideBudget } from "./budget";

export type EncounterDirectoryEntry = {
  id: string;
  ownerId: string;
  name: string;
  revision: number;
  visibility: Visibility;
  isOwner: boolean;
  authorUsername?: string | null;
  authorDisplayName?: string | null;
  authorIsAdmin?: boolean;
  note: string;
  updatedAt: string;
  partyBu: number | null;
  partyItemBu: number | null;
  partySize: number | null;
  party?: SideBudget;
  opposition?: SideBudget;
  enemyBu: number;
  enemyItemBu: number | null;
  creatureCount: number;
  templateCount: number;
  creatures: {
    name: string;
    quantity: number;
    budget: number;
    budgetRole?: BudgetRole;
    independent?: boolean;
    role?: string;
    environment?: string;
  }[];
  unavailable: boolean;
  runCount: number;
  latestRunId: string | null;
};
export async function listEncounterDirectory(
  viewer: string | null,
  options: {
    ownOnly?: boolean;
    search?: string;
    offset?: number;
    limit?: number;
    ids?: string[];
    author?: string;
    visibility?: Visibility;
  } = {},
) {
  const limit = Math.max(1, Math.min(options.limit ?? 24, 100));
  const offset = Math.max(0, options.offset ?? 0);
  const access = directVisibilityCondition(
    sql`e.owner_id`,
    sql`e.visibility`,
    viewer,
  );
  const conditions = [access];
  if (options.ownOnly) conditions.push(sql`e.owner_id=${viewer}`);
  if (options.search)
    conditions.push(
      sql`(e.name ILIKE ${`%${options.search}%`} OR e.definition->>'note' ILIKE ${`%${options.search}%`})`,
    );
  if (options.ids) {
    if (!options.ids.length) return [];
    conditions.push(
      sql`e.id::text IN (${sql.join(
        options.ids.map((id) => sql`${id}`),
        sql`,`,
      )})`,
    );
  }
  if (options.author) conditions.push(sql`e.owner_id=${options.author}`);
  if (options.visibility)
    conditions.push(sql`e.visibility=${options.visibility}`);
  // Collection membership is applied by the common Library query, using its readable collection gate.
  const monsterAccess = directVisibilityCondition(
    sql`m.user_id`,
    sql`m.visibility`,
    viewer,
  );
  // Limit encounters first. A version can be pinned by several cards, so
  // calculate its item cost once, on the database side. As in monsterCost,
  // the first occurrence of a dependency wins even when it isn't an item.
  const result = await db.execute(sql`
    WITH page AS MATERIALIZED (
      SELECT e.id,e.name,e.owner_id,e.revision,e.visibility,e.updated_at,
        e.definition->>'note' AS note, e.definition->>'partyBu' AS party_bu,
        e.definition->>'partyItemBu' AS party_item_bu, e.definition->>'partySize' AS party_size,
        e.definition->'oppositionRoles' AS assignments,
        e.definition->'pinnedItemBu' AS inventory,
        (SELECT jsonb_object_agg(side, amounts)
         FROM (
           SELECT r->>'side' AS side, jsonb_build_object(
             'baseBu', coalesce(sum((r->>'budget')::numeric) FILTER (WHERE r->>'role'='primary'),0),
             'companionBu', coalesce(sum((r->>'budget')::numeric) FILTER (WHERE r->>'role'='companion'),0),
             'vehicleBu', coalesce(sum((r->>'budget')::numeric) FILTER (WHERE r->>'role'='vehicle'),0),
             'otherBu', coalesce(sum((r->>'budget')::numeric) FILTER (WHERE r->>'role'='other'),0),
             'itemBu', sum((r->>'itemBu')::numeric),
             'actors', count(*) FILTER (WHERE (r->>'independent')::boolean)
           ) AS amounts FROM jsonb_array_elements(e.definition->'participants') r GROUP BY r->>'side'
         ) extras) AS extra
      FROM encounters e WHERE ${sql.join(conditions, sql` AND `)}
      ORDER BY e.updated_at DESC, e.id LIMIT ${limit} OFFSET ${offset}
    ), pins AS MATERIALIZED (
      SELECT x.encounter_id,x.template_id,x.version_id,x.quantity,x.id,
        (page.inventory->>x.version_id::text)::numeric AS saved_item_bu,
        page.assignments->>(x.template_id::text || ':' || x.version::text) AS assigned_role
      FROM encounter_entries x JOIN page ON page.id=x.encounter_id
    ), versions AS MATERIALIZED (
      SELECT v.id, v.monster_id, v.definition->>'name' AS name, (v.definition->>'budget')::numeric AS budget,
        v.definition#>>'{catalogue,role}' AS role,
        v.definition#>>'{catalogue,environment}' AS environment,
        CASE WHEN v.definition#>>'{profile,nature}'='VEHICLE' THEN 'vehicle' ELSE 'primary' END AS budget_role,
        CASE WHEN v.definition#>>'{profile,operation}'='CREWED' THEN false
          WHEN v.definition#>>'{profile,operation}'='MIXED' OR v.definition#>>'{profile,nature}'='VEHICLE'
          THEN length(trim(coalesce(v.definition#>>'{profile,autonomy}','')))>0 ELSE true END AS independent,
        CASE WHEN jsonb_typeof(v.definition->'resolvedSlots')='array'
          AND slots.instances <= 10000 THEN slots.item_bu
          WHEN v.definition->'resolvedSlots' IS NULL AND v.definition->'references'='[]'::jsonb THEN 0 END AS item_bu
      FROM (SELECT DISTINCT template_id,version_id FROM pins) p
      JOIN monster_versions v ON v.id=p.version_id AND v.monster_id=p.template_id
      JOIN monsters m ON m.id=v.monster_id AND ${monsterAccess}
      CROSS JOIN LATERAL (
        SELECT COALESCE(sum((slot->>'quantity')::int),0) AS instances,
          COALESCE(sum(greatest(0,(slot->>'buCost')::numeric)*(slot->>'quantity')::int)
            FILTER (WHERE occurrence=1 AND (slot->>'item')::boolean
              AND (slot->>'isMirrored')::boolean IS NOT TRUE),0) AS item_bu
        FROM (
          SELECT slot, row_number() OVER (PARTITION BY slot->>'dependencyKey' ORDER BY ord) AS occurrence
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v.definition->'resolvedSlots')='array'
            THEN v.definition->'resolvedSlots' ELSE '[]'::jsonb END) WITH ORDINALITY AS s(slot,ord)
        ) ranked
      ) slots
    ), totals AS (
      SELECT p.encounter_id, count(*)::int AS templates, sum(p.quantity) AS creatures,
        bool_or(v.id IS NULL) AS unavailable,
        sum(v.budget*p.quantity) AS enemy_bu,
        CASE WHEN bool_and(v.id IS NOT NULL AND coalesce(p.saved_item_bu,v.item_bu) IS NOT NULL)
          THEN sum(coalesce(p.saved_item_bu,v.item_bu)*p.quantity) END AS item_bu,
        jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name',v.name,'quantity',p.quantity,
          'budgetRole',coalesce(p.assigned_role,v.budget_role),'independent',v.independent,
          'budget',v.budget,'role',nullif(v.role,''),'environment',nullif(v.environment,'')))
          ORDER BY p.id) FILTER (WHERE v.id IS NOT NULL) AS roster
      FROM pins p LEFT JOIN versions v ON v.id=p.version_id AND v.monster_id=p.template_id
      GROUP BY p.encounter_id
    )
    SELECT e.id,e.name,e.owner_id,e.revision,e.visibility,e.updated_at,e.note,e.party_bu,e.party_item_bu,e.party_size,e.extra,
      t.templates,t.creatures,t.unavailable,t.enemy_bu,t.item_bu,t.roster,
      CASE WHEN u.is_anonymized THEN NULL ELSE u.username END AS author_username,
      CASE WHEN u.is_anonymized THEN NULL ELSE u.display_name END AS author_display_name,
      u.is_admin AS author_is_admin,
      (SELECT count(*)::int FROM encounter_runs r WHERE r.encounter_id=e.id AND r.owner_id=${viewer}) AS run_count,
      (SELECT r.id FROM encounter_runs r WHERE r.encounter_id=e.id AND r.owner_id=${viewer} ORDER BY r.created_at DESC LIMIT 1) AS latest_run_id
    FROM page e LEFT JOIN totals t ON t.encounter_id=e.id
    LEFT JOIN users u ON u.clerk_user_id=e.owner_id ORDER BY e.updated_at DESC,e.id`);
  return result.rows.map((row) => {
    const templateCount = Number(row["templates"] ?? 0);
    const partySize = row["party_size"] == null ? null : Number(row["party_size"]);
    const extra = row["extra"] as Partial<ExternalTotals> | null;
    const party = sideBudget(
      row["party_bu"] == null ? null : Number(row["party_bu"]),
      row["party_item_bu"] == null ? null : Number(row["party_item_bu"]),
      partySize, extra?.party ?? emptySubtotal(),
    );
    const creatures = (row["roster"] ?? []) as EncounterDirectoryEntry["creatures"];
    const roster = { ...(extra?.opposition ?? emptySubtotal()) };
    for (const creature of creatures) {
      addBudgetLine(roster, {
        role: creature.budgetRole ?? "primary", budget: creature.budget,
        itemBu: 0, independent: creature.independent ?? true,
      }, creature.quantity);
    }
    const opposition = sideBudget(
      creatures.length ? 0 : Number(row["enemy_bu"] ?? 0),
      templateCount && row["item_bu"] == null ? null : Number(row["item_bu"] ?? 0),
      row["unavailable"] ? null : 0, roster,
    );
    return {
      id: String(row["id"]),
      ownerId: String(row["owner_id"]),
      name: String(row["name"]),
      revision: Number(row["revision"]),
      visibility: row["visibility"] as Visibility,
      isOwner: row["owner_id"] === viewer,
      authorUsername: row["author_username"] as string | null,
      authorDisplayName:
        (row["author_display_name"] as string | null) ??
        (String(row["owner_id"]).startsWith("system:") ? "System" : null),
      authorIsAdmin: !!row["author_is_admin"],
      note: String(row["note"] ?? ""),
      updatedAt: new Date(row["updated_at"] as string).toISOString(),
      party, opposition, partySize,
      partyBu: party.baseBu,
      partyItemBu: party.itemBu,
      enemyBu: opposition.baseBu!,
      enemyItemBu: opposition.itemBu,
      creatureCount: Number(row["creatures"] ?? 0),
      templateCount,
      creatures,
      unavailable: Boolean(row["unavailable"]),
      runCount: Number(row["run_count"]),
      latestRunId: row["latest_run_id"] as string | null,
    } satisfies EncounterDirectoryEntry;
  });
}
