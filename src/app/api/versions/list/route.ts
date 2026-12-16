import { type NextRequest } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { and, desc, eq, lt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { primitives, effects, capabilities, items, characters, heritage } from "@/db/schema";
import { privateJson } from "@/lib/http/private-json";
import { versionSource, selectedVersion } from "@/lib/versions/selected-version";
import { redactHistoricalPayloads } from "@/lib/versions/redact-historical-payloads";
import { checkVisibility } from "@/lib/publishing/visibility";

const querySchema = z.object({
  targetType: z.enum(["PRIMITIVE", "EFFECT", "CAPABILITY", "ITEM", "CHARACTER", "LINEAGE_TEMPLATE", "UPBRINGING_TEMPLATE", "MANIFEST_TEMPLATE"]),
  targetId: z.string().min(1).max(128),
  version: z.coerce.number().int().positive().optional(),
  before: z.coerce.number().int().positive().optional(),
});

/** Graph lists fetch bounded metadata; explicit version selection reconstructs only its required chain. */
export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return privateJson({ error: "Invalid version query." }, { status: 400 });
  const { targetType, before, version } = parsed.data;
  const targetId = parsed.data.targetId.toLowerCase();
  if (targetType === "PRIMITIVE" ? (!/^[1-9]\d{0,9}$/.test(targetId) || Number(targetId)>2147483647) : !z.string().uuid().safeParse(targetId).success) return privateJson({ error: "Invalid target ID." }, { status: 400 });
  const source = targetType === "PRIMITIVE" ? primitives : targetType === "EFFECT" ? effects
    : targetType === "CAPABILITY" ? capabilities : targetType === "ITEM" ? items
    : targetType === "CHARACTER" ? characters : heritage;
  const config = versionSource(targetType, targetId);
  const [row] = await db.select({ userId: source.userId, isPublic: source.isPublic }).from(source).where(and(eq(source.id, config.id), targetType.endsWith("_TEMPLATE") ? eq(heritage.kind, targetType.replace("_TEMPLATE", "") as "LINEAGE" | "UPBRINGING" | "MANIFEST") : undefined)).limit(1);
  if (!row) return privateJson({ error: "Entry not found." }, { status: 404 });
  const { userId } = await auth();
  const access = await checkVisibility({ targetType, targetId, ownerId: row.userId, isPublic: row.isPublic, viewerId: userId });
  if (!access.allowed) return privateJson({ error: "Entry not found." }, { status: 404 });
  const table = config.table;
  if (version) {
    try {
      const selected = await selectedVersion(targetType, targetId, version);
      if (!selected) return privateJson({ error: "Version not found." }, { status: 404 });
      const [payload] = await redactHistoricalPayloads(targetType, [selected.payload], userId, !!userId && userId === row.userId);
      return privateJson({ version: { ...selected, payload } });
    } catch {
      return privateJson({error:"The stored version chain cannot be previewed."},{status:409});
    }
  }
  const rows = await db.select({ id: table.id, versionNumber: table.versionNumber, publishedAt: table.publishedAt }).from(table)
    .where(and(eq(config.parent, config.id), before ? lt(table.versionNumber, before) : undefined))
    .orderBy(desc(table.versionNumber)).limit(21);
  const versions = rows.slice(0, 20);
  return privateJson({ versions, nextBefore: rows.length > 20 ? versions.at(-1)!.versionNumber : null });
}
