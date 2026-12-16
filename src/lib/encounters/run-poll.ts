import { sql } from "drizzle-orm";
import { db } from "@/db/client";

/** A private change marker, never an access grant. The full response still
 * resolves each party link through canResolveCharacter. Include removed
 * members, changed consequences and revoked shares. A legacy copy without a
 * pinned version can change upstream, so never short-circuit that roster. */
export async function rosterRevision(owner: string, id: string) {
  const result = await db.execute(sql`
    SELECT CASE WHEN roster.pinned IS NOT FALSE THEN
      md5(jsonb_build_array(r.id,r.name,r.encounter_id,r.updated_at,roster.members,party.links)::text)
      END AS stamp
    FROM encounter_runs r
    CROSS JOIN LATERAL (
      SELECT bool_and(c.id IS NULL OR c.template_version_id IS NOT NULL) AS pinned,
        jsonb_agg(jsonb_build_array(m.id,m.name,m.position,m.copy_id,c.id,c.current_vitality,
          c.template_version_id,c.updated_at,s.revision) ORDER BY m.id) AS members
      FROM encounter_run_copies m
      LEFT JOIN monster_copies c ON c.id=m.copy_id AND c.user_id=r.owner_id
      LEFT JOIN play_states s ON s.subject_id=c.id AND s.subject_kind='MONSTER_PLAY_COPY'
      WHERE m.run_id=r.id
    ) roster
    CROSS JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_array(ch.id,ch.name) ORDER BY ch.id) AS links
      FROM jsonb_array_elements_text(r.party->'characterIds') cid(value)
      JOIN characters ch ON ch.id=cid.value::uuid
      LEFT JOIN users u ON u.clerk_user_id=r.owner_id
      WHERE ch.user_id=r.owner_id OR ch.user_id=u.id::text OR EXISTS (
        SELECT 1 FROM character_shares sh WHERE sh.character_id=ch.id
          AND sh.shared_with_user_id=u.id AND sh.revoked_at IS NULL)
    ) party
    WHERE r.id=${id} AND r.owner_id=${owner}`);
  const row = result.rows[0];
  return row ? row["stamp"] as string | null : undefined;
}
