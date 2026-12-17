import { sql, type SQLWrapper } from "drizzle-orm";
import type { BestiaryFilters, BestiaryIdentity } from "./profile";

/** Match the read-time fallback in profile.ts before pagination, including
 * legacy templates whose only role was Monster. A deliberately empty role
 * list remains empty. Always combine this with the caller's visibility test. */
export function bestiaryConditions(definition: SQLWrapper, filters: BestiaryFilters) {
  const conditions = [];
  if (filters.bestiaryNature)
    conditions.push(sql`coalesce(${definition}->'profile'->>'nature', 'CREATURE') = ${filters.bestiaryNature}`);
  if (filters.bestiaryRole)
    conditions.push(sql`coalesce(${definition}->'profile'->'roles', '["MONSTER"]'::jsonb) ? ${filters.bestiaryRole}`);
  if (filters.bestiaryOperation)
    conditions.push(sql`coalesce(${definition}->'profile'->>'operation', 'INDEPENDENT') = ${filters.bestiaryOperation}`);
  return conditions;
}

/** Keep catalogue cards small. Operation notes are fetched on open only. */
export function bestiaryIdentityColumn(definition: SQLWrapper) {
  return sql<BestiaryIdentity | null>`case when ${definition}->'profile'->>'nature' is not null then
    jsonb_build_object('nature', ${definition}->'profile'->>'nature',
      'roles', ${definition}->'profile'->'roles', 'operation', ${definition}->'profile'->>'operation') end`;
}
