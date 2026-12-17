/** Single-record release for the public SRD entry. Never seed or re-pin a build here. */
import { createHash } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, withDatabaseTransaction } from "../../src/db/client";
import { primitives, primitiveMarketClassifications, primitiveVersions, publications } from "../../src/db/schema";
import { CANONICAL_EXPRESSIONS } from "../../src/lib/primitives/canonical-market";
import { buildCanonicalPrimitivePayload, canonicalJsonStringify, hashPrimitiveContent } from "../../src/lib/publishing/hash-content";
import { recordVersion } from "../../src/lib/versions/auto-snapshot";
import { resolveContentVersionId } from "../../src/lib/versions/content-hash";

const id = 37;
const oldPin = "a608cce0-3eef-4272-92e2-9a28ecdd6560";
const oldHash = "8543acecdbc2345bf5a3f62631cad4e839ef11593cf425797f6a9fe169df9601";
const previous = {
  mechanicalOutputText: "Set maximum range to Extreme (240 ft–3 miles).",
  mechanicalRule: { family: "RANGE", bindings: { range: "Extreme (240 ft–3 miles)" } },
  narrativeRule: "The capability can operate from 240 feet out to roughly 3 miles when its targeting method can still identify the target. This supports scene-wide and near-remote influence.",
};
function check(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new Error("Extreme Range release stopped. Recheck " + detail + ".");
}

const same = (a: unknown, b: unknown) => canonicalJsonStringify(a) === canonicalJsonStringify(b);

function wording(row: Record<string, unknown>) {
  const { mechanicalOutputText, mechanicalRule, narrativeRule } = row;
  return { mechanicalOutputText, mechanicalRule, narrativeRule };
}

async function inspect(lock: boolean) {
  const query = db.select().from(primitives).where(eq(primitives.id, id));
  const [row] = await (lock ? query.for("update") : query);
  check(row?.name === "Extreme Range" && row.category === "RANGE" && row.buCost === 24 &&
    row.userId === null && row.isPublic && row.sourceOrigin === "SRD" && row.definitionKind === "EXPRESSION" &&
    row.templatePrimitiveId === null && !row.mechanicalTemplateText && same(row.bindings, {}) && same(row.bindingSchema, {}) &&
    !row.isMirrorable && !row.consequenceBehavior && same(row.hardModifiers, []), "the system identity, scope and pricing");

  const pub = db.select().from(publications).where(and(eq(publications.targetType, "PRIMITIVE"),
    eq(publications.targetId, String(id)), isNull(publications.unpublishedAt)));
  const active = await (lock ? pub.for("update") : pub);
  check(active.length === 1 && active[0]?.visibility === "PUBLIC" && active[0].authorId === null &&
    active[0].versionNumber === 1, "the existing publication");
  const market = db.select().from(primitiveMarketClassifications).where(eq(primitiveMarketClassifications.primitiveId, id));
  const [classification] = await (lock ? market.for("update") : market);
  check(classification?.familyKey === "RANGE_SCALING" && classification.tier === 5 &&
    classification.status === "CLASSIFIED" && classification.source === "CATALOG", "market classification");

  const versions = db.select().from(primitiveVersions)
    .where(eq(primitiveVersions.primitiveId, id)).orderBy(primitiveVersions.versionNumber);
  const history = await (lock ? versions.for("update") : versions);
  const current = history.at(-1);
  check(current?.isLatest && history.filter(v => v.isLatest).length === 1 &&
    history.every((v, i) => v.versionNumber === i + 1) && current.deltaKind === "FULL" &&
    current.publishedByUserId === null && current.snapshot["contentHash"] === row.contentHash &&
    same(wording(current.snapshot), wording(row)), "version history and current snapshot");
  check(history[6]?.id === oldPin && same(wording(history[6].snapshot), previous), "the v7 pin");

  const source = CANONICAL_EXPRESSIONS.find(entry => entry.key === "range-extreme");
  check(source?.rule?.family === "RANGE" && source.buCost === row.buCost && source.name === row.name,
    "the canonical expression");
  const next = {
    mechanicalRule: { ...source.rule },
    mechanicalOutputText: source.mechanicalText,
    narrativeRule: source.verboseDescription,
  };
  const proposal = buildCanonicalPrimitivePayload({ ...row, ...next });
  const hash = await hashPrimitiveContent(proposal);
  const pin = resolveContentVersionId("primitive", id, hash);
  const updated = current.versionNumber === 8 && current.id === pin && row.contentHash === hash && same(wording(row), next);
  if (!updated) {
    check(current.id === oldPin && row.contentHash === oldHash && same(wording(row), previous), "v7 content");
    check(!history.some(v => v.id === pin), "a previously stored version with the proposed identity");
  }

  // Include non-content fields and dates as well. A change between previews invalidates approval.
  const baseline = JSON.stringify({ row, history, active, classification });
  const digest = createHash("sha256").update(canonicalJsonStringify({ baseline: JSON.parse(baseline), next, hash })).digest("hex");
  return { updated, next, hash, pin, digest, history, current, row };
}

/** Omit expectedDigest for a database-enforced read-only transaction. */
export async function reviseExtremeRange(expectedDigest?: string) {
  const apply = expectedDigest !== undefined;
  return withDatabaseTransaction(async tx => {
    await tx.execute(apply ? sql`set transaction isolation level serializable` :
      sql`set transaction isolation level repeatable read, read only`);
    if (apply) {
      await tx.execute(sql`set local lock_timeout = '4s'`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('primitive:37'))`);
    }
    const before = await inspect(apply);
    const { pin, digest, next, hash, updated, row } = before;
    const plan = { id, buCost: row.buCost, oldPin, pin, before: wording(row), after: next, digest };
    if (updated || !apply) return { ...plan, status: updated ? "current" : "preview" };
    check(expectedDigest === digest, "the approved preview digest");

    const [saved] = await tx.update(primitives).set({ ...next, contentHash: hash, updatedAt: new Date() })
      .where(and(eq(primitives.id, id), eq(primitives.contentHash, oldHash), eq(primitives.isPublic, true),
        isNull(primitives.userId))).returning();
    check(saved, "the concurrent change guard");
    const result = await recordVersion({ entityKind: "primitive", entityId: id, contentHash: hash,
      snapshot: { ...saved }, publishedByUserId: null });
    check(result.versionId === pin && result.versionNumber === 8, "the new version identity");
    const after = await inspect(false);
    check(after.updated && before.history.every((v, i) =>
      v.id === after.history[i]?.id && same(v.snapshot, after.history[i]?.snapshot)), "history after the change");
    return { ...plan, status: "updated" };
  });
}
