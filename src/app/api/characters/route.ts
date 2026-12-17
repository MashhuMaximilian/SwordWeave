import { privateJson } from "@/lib/http/private-json";
import { visibilityCondition } from "@/lib/publishing/library-query";
import { creationSize } from "@/lib/heritage/lineage-size";
import { adoptCreationPurchases, creationDie, FREE_CREATION_PRIMITIVES, missingCreationAccess, selectedCreationFoundations } from "@/lib/character/creation-primitives";
import { parseBackstory } from "@/lib/character/character-backstory";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import {
  capabilityEffects,
  capabilityPrimitives,
  characterCapabilities,
  characterHeritages,
  characterItems,
  characterPrimitives,
  characters,
  effectPrimitives,
  effects,
  heritage,
  heritageCapabilities,
  heritagePrimitives,
  primitives,
  capabilities,
  items,
} from "@/db/schema";
import { validateAttributes, type Attribute } from "@/lib/engine/practices";
import { validateMirrorSet } from "@/lib/api/volatility";
import { cumulativeBuForLevel } from "@/lib/engine/bu";
import { creationBudget } from "@/lib/character/creation-budget";
import { autoPublishOnCreate } from "@/lib/publishing/auto-publish";
import { resolveUserIdByClerkId } from "@/lib/auth/author-resolver";
import {
  expandBundles,
  summarizeExpansionCost,
  type BundleExpansionInput,
  type CharacterPrimitiveSource,
} from "@/lib/engine/bundle-expander";
import {
  resolveLatestVersionId,
  resolveSlotSource,
} from "@/lib/versions/slot-source";

const VALID_SIZES = [
  "TINY",
  "SMALL",
  "MEDIUM",
  "LARGE",
  "HUGE",
  "GARGANTUAN",
] as const;
type CharacterSize = (typeof VALID_SIZES)[number];

const VALID_ATTRS: readonly Attribute[] = ["PHYSICAL", "MENTAL", "MAGICAL"];

function parseSize(value: unknown): CharacterSize {
  if (typeof value !== "string") return "MEDIUM";
  const upper = value.toUpperCase();
  if ((VALID_SIZES as readonly string[]).includes(upper)) {
    return upper as CharacterSize;
  }
  return "MEDIUM";
}

function parseAttribute(value: unknown): Attribute | null {
  if (typeof value !== "string") return null;
  const upper = value.toUpperCase();
  if ((VALID_ATTRS as readonly string[]).includes(upper)) {
    return upper as Attribute;
  }
  return null;
}

function parseIntInRange(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isInteger(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function parseStringArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((x) => Number(x))
    .filter((n) => Number.isInteger(n) && n > 0);
}

function parseUuidArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((x): x is string => typeof x === "string");
}

/**
 * GET /api/characters
 *
 * Lists characters. If authenticated, returns user's characters + public ones.
 * Optional filter: ?user=me
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const { userId } = await auth();
  const ownOnly = searchParams.get("user") === "me";
  if (ownOnly && !userId) return privateJson({error: "Unauthorized."}, {status: 401});
  const publicOnly = searchParams.get("scope") === "public";
  const viewer = publicOnly ? null : userId;
  const internalId = viewer ? await resolveUserIdByClerkId(viewer) : null;
  const own = viewer ? or(eq(characters.userId, viewer), ...(internalId ? [eq(characters.userId, internalId)] : []))! : sql`false`;
  const visible = visibilityCondition("CHARACTER", sql`${characters.id}`, sql`${characters.userId}`, viewer ?? undefined, sql`${characters.isPublic}`);
  const shared = viewer ? sql`EXISTS (SELECT 1 FROM character_shares cs JOIN users u ON u.id=cs.shared_with_user_id WHERE cs.character_id=${characters.id} AND cs.revoked_at IS NULL AND u.clerk_user_id=${viewer})` : sql`false`;
  const limit = Math.max(1, Math.min(100, Math.floor(Number(searchParams.get("limit")) || 100)));
  const offset = Math.max(0, Math.min(1000000, Math.floor(Number(searchParams.get("offset")) || 0)));
  // Rosters return metadata; complete, permission-checked graphs load on opening a sheet.
  const rows = await db.select({
    id: characters.id, userId: characters.userId, name: characters.name, size: characters.size,
    lineageName: characters.lineageName, upbringingName: characters.upbringingName, manifestName: characters.manifestName,
    level: characters.level, attrPhysical: characters.attrPhysical, attrMental: characters.attrMental, attrMagical: characters.attrMagical,
    attrProficient: characters.attrProficient, currentVitality: characters.currentVitality,
    startingBu: characters.startingBu, buSpent: characters.buSpent, dmBonusBu: characters.dmBonusBu,
    portraitUrl: characters.portraitUrl, portraitFrame: characters.portraitFrame, isPublic: characters.isPublic,
    createdAt: characters.createdAt, updatedAt: characters.updatedAt,
  }).from(characters).where(ownOnly ? own : or(visible, own, shared)).orderBy(asc(characters.level), asc(characters.name)).limit(limit + 1).offset(offset);
  return privateJson({characters: rows.slice(0, limit), limit, offset, hasMore: rows.length > limit});
}

/**
 * POST /api/characters
 *
 * Create a new character. Requires authentication.
 *
 * Body (Phase 8.1 batch 13.1 — expanded for bundle expansion):
 *   - name (required)
 *   - size (default MEDIUM)
 *   - level (>= 1, default 1, no upper cap)
 *   - attrPhysical, attrMental, attrMagical (must sum to 10, each in [-1, 5])
 *   - attrProficient (PHYSICAL | MENTAL | MAGICAL, optional)
 *   - practiceSlices (object, optional)
 *   - lineageName, lineageImageUrl, lineageDescription (optional — direct fields)
 *   - upbringingName, upbringingImageUrl, upbringingDescription (optional)
 *   - manifestName (optional)
 *   - startingBu (default 25) — canonically fixed at 25 for level mode
 *   - buBudget (optional, default null) — when set, used as the
 *     startingBu override (buBudget mode). Server validates the
 *     typed value against cumulative(level) and the debt ceiling.
 *   - buSpent — derived from selected primitive purchases, not trusted
 *     from the caller. After drawback credit it may exceed the agreed
 *     budget, but cannot exceed cumulative(level + 1) + dm_bonus_bu.
 *   - dmBonusBu (default 0)
 *   - enforceTemplateCaps (default false)
 *   - isPublic (default false)
 *   - primitiveIds, capabilityIds, itemIds (legacy flat arrays, optional)
 *     OR
 *   - primitivesBySource: { LINEAGE: [{id, isMirrored}], UPBRINGING: [...],
 *     MANIFEST: [...], PERSONAL: [...] } (preferred)
 *   - capabilitiesBySource: same shape
 *   - itemsBySource: { PERSONAL: [{id, quantity}] }
 *   - heritages: [{id, isMirrored}] (lineage/upbringing/manifest slots)
 *
 * Bundle expansion: every slotted heritage expands its bundled
 * primitives + capabilities + capability effects into
 * `character_primitives` rows. Every direct capability expands its
 * primitives + effects. Every direct effect expands its primitives.
 * Dedupe is by primitive_id (one row per primitive per character).
 *
 * Item BU is tracked SEPARATELY — items don't contribute to the
 * progression pool (see docs/phase-8/CREATION-MODAL-FLOW.md).
 */
export async function POST(request: Request) {
  try {
    const { userId } = await auth.protect();
    const body: unknown = await request.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const values = body as Record<string, unknown>;
    const name = String(values["name"] ?? "").trim();
    if (!name) {
      return NextResponse.json({ error: "Name is required." }, { status: 400 });
    }

    const quick = values["creationMode"] === "quick";
    let size = quick ? creationSize("quick", values["size"], null) : parseSize(values["size"]);
    // Phase 8.1 batch 10g: no upper level cap. Phase 8.1 batch 11
    // (Mashu 2026-07-22) made levels 1+ the only constraint; the
    // cumulative BU formula extrapolates indefinitely (L100 = 2315).
    const level = parseIntInRange(values["level"], 1, Number.MAX_SAFE_INTEGER, 1);
    const attrPhysical = parseIntInRange(values["attrPhysical"], -1, 5, 0);
    const attrMental = parseIntInRange(values["attrMental"], -1, 5, 0);
    const attrMagical = parseIntInRange(values["attrMagical"], -1, 5, 0);
    const attrProficient = parseAttribute(values["attrProficient"]);

    // Validate attributes sum to 10 and within range
    const attrCheck = validateAttributes({
      physical: attrPhysical,
      mental: attrMental,
      magical: attrMagical,
    });
    if (!attrCheck.valid) {
      return NextResponse.json(
        { error: "Invalid attributes.", details: attrCheck.errors },
        { status: 400 },
      );
    }
    if (attrPhysical + attrMental + attrMagical !== 10) {
      return NextResponse.json(
        { error: "Attributes must sum to exactly 10." },
        { status: 400 },
      );
    }

    const startingBuDefault = 25;
    // Phase 8.2 batch 12: buBudget is "provided" only when the client
    // explicitly sends a finite number. `null` (Level mode) and
    // missing key both mean "use the default startingBu". Treating
    // null as 0 used to silently cap the progression pool at the
    // canon minimum and reject any over-canon-spending build.
    const rawBuBudget = values["buBudget"];
    const buBudgetProvided =
      typeof rawBuBudget === "number" &&
      Number.isFinite(rawBuBudget) &&
      rawBuBudget >= 0 &&
      Number.isSafeInteger(rawBuBudget);
    // Phase 8.1 batch 10g: in "By BU" mode the client sends both
    // level (implied) and buBudget (typed). buBudget becomes the
    // startingBu override. In "By Level" mode buBudget is null and
    // startingBu defaults to 25.
    const startingBu = buBudgetProvided
      ? Math.floor(rawBuBudget as number)
      : parseIntInRange(values["startingBu"], 0, Number.MAX_SAFE_INTEGER, startingBuDefault);
    let buSpent = parseIntInRange(values["buSpent"], 0, Number.MAX_SAFE_INTEGER, 0);
    const dmBonusBu = parseIntInRange(values["dmBonusBu"], 0, Number.MAX_SAFE_INTEGER, 0);

    // Phase 8.1 batch 10g: progressionPool uses the canon cumulative
    // formula. Previously this was startingBu + (level-1)*5 + dmBonusBu
    // which gave 40 at L4 (canon is 59) and was wrong at every spike
    // level. Now: max(startingBu, cumulative(level)) + dmBonusBu. The
    // max() handles both "By Level" mode (startingBu=25, canon wins
    // for L>=1) and "By BU" mode (startingBu=user value, user's value
    // wins when it exceeds canon for that implied level).
    const progressionPool =
      Math.max(startingBu, cumulativeBuForLevel(level)) + dmBonusBu;
    const enforceTemplateCaps = Boolean(values["enforceTemplateCaps"]);
    const isPublic = Boolean(values["isPublic"]);
    const sourceOrigin = String(values["sourceOrigin"] ?? "").trim() || "manual";

    const practiceSlices =
      values["practiceSlices"] && typeof values["practiceSlices"] === "object"
        ? (values["practiceSlices"] as Record<string, unknown>)
        : {};

    // Phase 8.2 batch 8: read currentVitality. The modal sends this on
    // create (= vitalityMax, "full health") and on edit (= seeded
    // value, preserve across edits). Missing → null → DB default null.
    const currentVitalityRaw = values["currentVitality"];
    const currentVitality =
      currentVitalityRaw === null || currentVitalityRaw === undefined
        ? null
        : (parseIntInRange(currentVitalityRaw, 0, Number.MAX_SAFE_INTEGER, 0) as number | null);

    // Phase 8.2 batch 3: backstory freeform fields
    const rawBackstory = values["backstory"];
    const backstory = rawBackstory && typeof rawBackstory === "object" ? Object.fromEntries(Object.entries(parseBackstory(rawBackstory)).map(([key, value]) => [key, value.trim()])) : null;

    // Phase 8.2 batch 8: lineage/upbringing/manifest names start as
    // whatever the modal sent (typically null — the modal doesn't
    // send them anymore), and the heritage-derivation block below
    // overwrites them based on which heritage the user slotted.
    let lineageName = String(values["lineageName"] ?? "").trim() || null;
    let lineageImageUrl = String(values["lineageImageUrl"] ?? "").trim() || null;
    let lineageDescription = String(values["lineageDescription"] ?? "").trim() || null;
    let upbringingName = String(values["upbringingName"] ?? "").trim() || null;
    let upbringingImageUrl = String(values["upbringingImageUrl"] ?? "").trim() || null;
    let upbringingDescription = String(values["upbringingDescription"] ?? "").trim() || null;
    let manifestName = String(values["manifestName"] ?? "").trim() || null;
    const notes = String(values["notes"] ?? "").trim() || null;
    const dmNotes = String(values["dmNotes"] ?? "").trim() || null;
    const portraitUrl = String(values["portraitUrl"] ?? "").trim() || null;
    const portraitFrameValue = values["portraitFrame"];
    const portraitFrame = portraitFrameValue && typeof portraitFrameValue === "object" && !Array.isArray(portraitFrameValue)
      ? portraitFrameValue as Record<string, unknown>
      : { x: 50, y: 50, zoom: 1 };

    // Phase 8.3b: read primitiveInstances instead of primitiveIds. Each
    // entry is a separate row (multiple direct-paid copies of the same
    // primitive_id stack). The bundle-expander still produces inherited
    // rows from heritages/capabilities/effects.
    const primitiveInstances: Array<{ primitiveId: number; isMirrored: boolean }> =
      Array.isArray(values["primitiveInstances"])
        ? ((values["primitiveInstances"] as Array<Record<string, unknown>>)
            .map((entry) => {
              const pid = Number(entry["primitiveId"]);
              return {
                primitiveId: pid,
                isMirrored: Boolean(entry["isMirrored"]),
              };
            })
            .filter((e) => Number.isInteger(e.primitiveId) && e.primitiveId > 0))
        : [];

    // === Phase 8.3b: backward-compat with pre-8.3b clients that
    //     still send primitiveIds + mirroredPrimitiveIds. We fold them
    //     into primitiveInstances, then drop the legacy fields.
    //     The legacy "one primitive_id per character" constraint is
    //     gone — multiple direct copies are now allowed.
    if (Array.isArray(values["primitiveIds"])) {
      const legacyIds = parseStringArray(values["primitiveIds"]);
      const legacyMirrors = new Set(
        parseStringArray(values["mirroredPrimitiveIds"] ?? []),
      );
      for (const pid of legacyIds) {
        primitiveInstances.push({ primitiveId: pid, isMirrored: legacyMirrors.has(pid) });
      }
    }
    const capabilityIds = parseUuidArray(values["capabilityIds"]);
    const itemIds = parseUuidArray(values["itemIds"]);

    // Phase 8.1 batch 13.1: read source-keyed shapes too. Modal
    // sends primitivesBySource / capabilitiesBySource / itemsBySource
    // / heritages. If those are present, prefer them over the flat
    // arrays (they carry per-slot mirror + source info).
    const rawPrimBySource =
      (values["primitivesBySource"] as Record<string, unknown> | undefined) ??
      {};
    const rawCapsBySource =
      (values["capabilitiesBySource"] as Record<string, unknown> | undefined) ??
      {};
    const rawItemsBySource =
      (values["itemsBySource"] as Record<string, unknown> | undefined) ?? {};
    const rawHeritages = parseUuidArray(
      (values["heritages"] as unknown[] | undefined)?.map((h) =>
        typeof h === "object" && h !== null
          ? (h as Record<string, unknown>)["id"]
          : h,
      ),
    );

    // Build the BundleExpansionInput. Walk each source tab in
    // primitivesBySource / capabilitiesBySource; tag each slot with
    // its source. Items don't expand into primitives — they only
    // get written to character_items. Heritages get their bundle
    // fetched fresh from the DB.
    const expansionInput: BundleExpansionInput = {
      heritages: [], // populated below after bundle fetch
      capabilities: [],
      effects: [],
      primitives: [],
    };

    // Direct primitive slots (from primitivesBySource).
    for (const [source, list] of Object.entries(rawPrimBySource)) {
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        if (typeof entry !== "object" || entry === null) continue;
        const e = entry as Record<string, unknown>;
        const id = Number(e["id"]);
        if (!Number.isInteger(id) || id <= 0) continue;
        expansionInput.primitives.push({
          primitiveId: id,
          source: source as CharacterPrimitiveSource,
          isMirrored: Boolean(e["isMirrored"]),
        });
      }
    }
    // Phase 8.3b: also accept direct primitive instances via the new
    // shape (primitiveInstances). Each entry becomes its own expansion
    // row, allowing multiple direct-paid copies of the same primitive
    // (stacking). Source defaults to PERSONAL — the modal's per-slot
    // source isn't meaningful for direct slots in v1.
    for (const inst of primitiveInstances) {
      expansionInput.primitives.push({
        primitiveId: inst.primitiveId,
        source: "PERSONAL",
        isMirrored: inst.isMirrored,
      });
    }
    // Directly selected primitives must follow the same publication and
    // follower permissions as the library, not the legacy isPublic flag.
    const directPrimitiveIds = [...new Set(expansionInput.primitives.map((slot) => slot.primitiveId))];
    if (directPrimitiveIds.length > 0) {
      const visiblePrimitives = await db
        .select({ id: primitives.id })
        .from(primitives)
        .where(and(
          inArray(primitives.id, directPrimitiveIds),
          visibilityCondition("PRIMITIVE", sql`${primitives.id}`, sql`${primitives.userId}`, userId, sql`${primitives.isPublic}`),
        ));
      const visibleIds = new Set(visiblePrimitives.map((row) => row.id));
      if (directPrimitiveIds.some((id) => !visibleIds.has(id))) {
        return NextResponse.json({ error: "A selected starting primitive is unavailable." }, { status: 400 });
      }
    }
    // Direct capability slots (from capabilitiesBySource).
    const directCapabilityIdsBySource: Array<{
      id: string;
      source: CharacterPrimitiveSource;
    }> = [];
    for (const [source, list] of Object.entries(rawCapsBySource)) {
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        if (typeof entry !== "object" || entry === null) continue;
        const e = entry as Record<string, unknown>;
        const id = String(e["id"]);
        if (!id) continue;
        directCapabilityIdsBySource.push({
          id,
          source: source as CharacterPrimitiveSource,
        });
      }
    }

    // === Phase 8.3b: build the expansion input. primitiveInstances
    //     provides the direct + mirror slots; heritages/capabilities/effects
    //     expand into inherited rows. The bundle-expander v2 model
    //     handles the dedup + mirror-splitting. ===
    //
    // Fetch heritage bundles (kind + primitiveLinks + capabilityLinks
    // with their own primitiveLinks + effectLinks with primitiveLinks).
    // Fetch direct capability bundles the same way. Direct effect
    // bundles for effects that are slotted standalone (no path in the
    // modal today, but the schema + expander support it).

    // Heritages
    if (rawHeritages.length > 0) {
      // Phase 8.2 batch 8: include name/imageUrl/description so the
      // server can derive lineageName/lineageImageUrl/.../manifestName
      // from the slotted heritage bundle. The modal no longer sends
      // those fields itself (sending null would wipe them on every
      // save — see Phase 8.1 batch 13.6 follow-up).
      const heritageRows = await db
        .select({
          id: heritage.id,
          kind: heritage.kind,
          name: heritage.name,
          imageUrl: heritage.imageUrl,
          description: heritage.description,
          defaultSize: heritage.defaultSize,
          isPublic: heritage.isPublic,
        })
        .from(heritage)
        .where(inArray(heritage.id, rawHeritages));
      if (quick && (new Set(rawHeritages).size !== rawHeritages.length || heritageRows.length !== rawHeritages.length || heritageRows.some(row => !row.isPublic) || new Set(heritageRows.map(row => row.kind)).size !== heritageRows.length)) {
        return NextResponse.json({error:"Choose at most one public heritage of each kind."},{status:400});
      }
      if (quick || values["size"] == null) size = creationSize(quick ? "quick" : "complete", values["size"], heritageRows.find(row => row.kind === "LINEAGE")?.defaultSize);
      const primLinksByHeritage = new Map<
        string,
        Array<{ primitiveId: number; isMirrored: boolean }>
      >();
      const capLinksByHeritage = new Map<
        string,
        Array<{ capabilityId: string }>
      >();
      const hpRows = await db
        .select({
          templateId: heritagePrimitives.templateId,
          primitiveId: heritagePrimitives.primitiveId,
          isMirrored: heritagePrimitives.isMirrored,
        })
        .from(heritagePrimitives)
        .where(inArray(heritagePrimitives.templateId, rawHeritages));
      for (const r of hpRows) {
        const list = primLinksByHeritage.get(r.templateId) ?? [];
        list.push({ primitiveId: r.primitiveId, isMirrored: r.isMirrored });
        primLinksByHeritage.set(r.templateId, list);
      }
      const hcRows = await db
        .select({
          templateId: heritageCapabilities.templateId,
          capabilityId: heritageCapabilities.capabilityId,
        })
        .from(heritageCapabilities)
        .where(inArray(heritageCapabilities.templateId, rawHeritages));
      for (const r of hcRows) {
        const list = capLinksByHeritage.get(r.templateId) ?? [];
        list.push({ capabilityId: r.capabilityId });
        capLinksByHeritage.set(r.templateId, list);
      }

      // Capability bundles within heritages
      const allHeritageCapabilityIds = Array.from(
        new Set(hcRows.map((r) => r.capabilityId)),
      );
      const capPrimLinksByCap = new Map<
        string,
        Array<{ primitiveId: number; isMirrored: boolean }>
      >();
      const capEffLinksByCap = new Map<string, Array<{ effectId: string }>>();
      if (allHeritageCapabilityIds.length > 0) {
        const cpRows = await db
          .select({
            capabilityId: capabilityPrimitives.capabilityId,
            primitiveId: capabilityPrimitives.primitiveId,
            isMirrored: capabilityPrimitives.isMirrored,
          })
          .from(capabilityPrimitives)
          .where(inArray(capabilityPrimitives.capabilityId, allHeritageCapabilityIds));
        for (const r of cpRows) {
          const list = capPrimLinksByCap.get(r.capabilityId) ?? [];
          list.push({ primitiveId: r.primitiveId, isMirrored: r.isMirrored });
          capPrimLinksByCap.set(r.capabilityId, list);
        }
        const ceRows = await db
          .select({
            capabilityId: capabilityEffects.capabilityId,
            effectId: capabilityEffects.effectId,
          })
          .from(capabilityEffects)
          .where(inArray(capabilityEffects.capabilityId, allHeritageCapabilityIds));
        for (const r of ceRows) {
          const list = capEffLinksByCap.get(r.capabilityId) ?? [];
          list.push({ effectId: r.effectId });
          capEffLinksByCap.set(r.capabilityId, list);
        }
      }
      // Effect primitive links
      const allEffectIds = Array.from(
        new Set(
          Array.from(capEffLinksByCap.values()).flatMap((l) =>
            l.map((x) => x.effectId),
          ),
        ),
      );
      const effectPrimLinksByEffect = new Map<
        string,
        Array<{ primitiveId: number; isMirrored: boolean }>
      >();
      if (allEffectIds.length > 0) {
        const epRows = await db
          .select({
            effectId: effectPrimitives.effectId,
            primitiveId: effectPrimitives.primitiveId,
            isMirrored: effectPrimitives.isMirrored,
          })
          .from(effectPrimitives)
          .where(inArray(effectPrimitives.effectId, allEffectIds));
        for (const r of epRows) {
          const list = effectPrimLinksByEffect.get(r.effectId) ?? [];
          list.push({ primitiveId: r.primitiveId, isMirrored: r.isMirrored });
          effectPrimLinksByEffect.set(r.effectId, list);
        }
      }

      for (const row of heritageRows) {
        expansionInput.heritages.push({
          id: row.id,
          kind: row.kind,
          primitiveLinks: (primLinksByHeritage.get(row.id) ?? []).map((p) => ({
            primitiveId: p.primitiveId,
            isMirrored: p.isMirrored,
          })),
          capabilityLinks: (capLinksByHeritage.get(row.id) ?? []).map(
            (c) => ({
              capabilityId: c.capabilityId,
              primitiveLinks: (capPrimLinksByCap.get(c.capabilityId) ?? []).map(
                (p) => ({
                  primitiveId: p.primitiveId,
                  isMirrored: p.isMirrored,
                }),
              ),
              effectLinks: (capEffLinksByCap.get(c.capabilityId) ?? []).map(
                (e) => ({
                  effectId: e.effectId,
                  primitiveLinks: (
                    effectPrimLinksByEffect.get(e.effectId) ?? []
                  ).map((p) => ({
                    primitiveId: p.primitiveId,
                    isMirrored: p.isMirrored,
                  })),
                }),
              ),
            }),
          ),
        });
      }

      // Phase 8.2 batch 8: derive the lineage/upbringing/manifest
      // display fields from whichever heritage the user slotted in
      // that kind. If the user slots multiple heritages of the same
      // kind we just use the first match (canonical layout is one
      // each). These overwrite the empty values from the body — the
      // modal no longer sends these fields (see Phase 8.1 batch 13.6
      // follow-up, sending null was wiping them on every save).
      for (const row of heritageRows) {
        if (row.kind === "LINEAGE") {
          if (lineageName === null && row.name) lineageName = row.name;
          if (lineageImageUrl === null && row.imageUrl)
            lineageImageUrl = row.imageUrl;
          if (lineageDescription === null && row.description)
            lineageDescription = row.description;
        } else if (row.kind === "UPBRINGING") {
          if (upbringingName === null && row.name) upbringingName = row.name;
          if (upbringingImageUrl === null && row.imageUrl)
            upbringingImageUrl = row.imageUrl;
          if (upbringingDescription === null && row.description)
            upbringingDescription = row.description;
        } else if (row.kind === "MANIFEST") {
          if (manifestName === null && row.name) manifestName = row.name;
        }
      }
    }

    // Direct capability bundles (those not inside a heritage)
    const directCapsOnly = directCapabilityIdsBySource.filter(
      (c) =>
        !expansionInput.heritages.some((h) =>
          h.capabilityLinks.some((cl) => cl.capabilityId === c.id),
        ),
    );
    if (directCapsOnly.length > 0) {
      const directCapIds = directCapsOnly.map((c) => c.id);
      const cpRows = await db
        .select({
          capabilityId: capabilityPrimitives.capabilityId,
          primitiveId: capabilityPrimitives.primitiveId,
          isMirrored: capabilityPrimitives.isMirrored,
        })
        .from(capabilityPrimitives)
        .where(inArray(capabilityPrimitives.capabilityId, directCapIds));
      const directCapPrimLinks = new Map<
        string,
        Array<{ primitiveId: number; isMirrored: boolean }>
      >();
      for (const r of cpRows) {
        const list = directCapPrimLinks.get(r.capabilityId) ?? [];
        list.push({ primitiveId: r.primitiveId, isMirrored: r.isMirrored });
        directCapPrimLinks.set(r.capabilityId, list);
      }
      const ceRows = await db
        .select({
          capabilityId: capabilityEffects.capabilityId,
          effectId: capabilityEffects.effectId,
        })
        .from(capabilityEffects)
        .where(inArray(capabilityEffects.capabilityId, directCapIds));
      const directCapEffLinks = new Map<string, Array<{ effectId: string }>>();
      for (const r of ceRows) {
        const list = directCapEffLinks.get(r.capabilityId) ?? [];
        list.push({ effectId: r.effectId });
        directCapEffLinks.set(r.capabilityId, list);
      }
      const directEffectIds = Array.from(
        new Set(
          Array.from(directCapEffLinks.values()).flatMap((l) =>
            l.map((x) => x.effectId),
          ),
        ),
      );
      const directEffPrimLinks = new Map<
        string,
        Array<{ primitiveId: number; isMirrored: boolean }>
      >();
      if (directEffectIds.length > 0) {
        const epRows = await db
          .select({
            effectId: effectPrimitives.effectId,
            primitiveId: effectPrimitives.primitiveId,
            isMirrored: effectPrimitives.isMirrored,
          })
          .from(effectPrimitives)
          .where(inArray(effectPrimitives.effectId, directEffectIds));
        for (const r of epRows) {
          const list = directEffPrimLinks.get(r.effectId) ?? [];
          list.push({ primitiveId: r.primitiveId, isMirrored: r.isMirrored });
          directEffPrimLinks.set(r.effectId, list);
        }
      }
      for (const c of directCapsOnly) {
        expansionInput.capabilities.push({
          id: c.id,
          source: c.source,
          primitiveLinks: (directCapPrimLinks.get(c.id) ?? []).map((p) => ({
            primitiveId: p.primitiveId,
            isMirrored: p.isMirrored,
          })),
          effectLinks: (directCapEffLinks.get(c.id) ?? []).map((e) => ({
            effectId: e.effectId,
            primitiveLinks: (directEffPrimLinks.get(e.effectId) ?? []).map(
              (p) => ({
                primitiveId: p.primitiveId,
                isMirrored: p.isMirrored,
              }),
            ),
          })),
        });
      }
    }

    // Run the expander.
    let expansion = adoptCreationPurchases(expandBundles(expansionInput));
    const selectedIds = [...new Set(expansion.primitives.map(p => p.primitiveId))];
    const startingFields = {
      id: primitives.id, name: primitives.name, category: primitives.category, buCost: primitives.buCost,
      mirrorBuCredit: primitives.mirrorBuCredit, isPublic: primitives.isPublic, userId: primitives.userId,
      mechanicalRule: sql<unknown>`CASE WHEN ${primitives.category} = 'INTENSITY_DICE' THEN ${primitives.mechanicalRule} END`,
      mechanicalOutputText: sql<string | null>`CASE WHEN ${primitives.category} = 'INTENSITY_DICE' THEN ${primitives.mechanicalOutputText} END`,
    };
    const selectedDefinitions = selectedIds.length ? await db.select(startingFields).from(primitives).where(inArray(primitives.id, selectedIds)) : [];
    const missingAccess = missingCreationAccess(expansion, selectedDefinitions);
    if (missingAccess.length) return NextResponse.json({ error: `Choose a ${missingAccess.join(" and a ")} in starting access or a heritage before creating your character.` }, { status: 400 });

    // Touch and the minor output die are free foundations, not a compulsory
    // paid package. A selected higher tier already covers that category.
    const positiveCategories = selectedCreationFoundations(expansion, selectedDefinitions);
    const missingFree = FREE_CREATION_PRIMITIVES.filter(name => !positiveCategories.has(name === "Touch Range" ? "RANGE" : "INTENSITY_DICE"));
    const freeCandidates = missingFree.length ? await db.select({ ...startingFields, sourceOrigin: primitives.sourceOrigin }).from(primitives).where(and(inArray(primitives.name, [...missingFree]), eq(primitives.buCost, 0), eq(primitives.isPublic, true))) : [];
    const freeRows = missingFree.flatMap(name => {
      const canonicalId = name === "Touch Range" ? 32 : 19;
      const category = name === "Touch Range" ? "RANGE" : "INTENSITY_DICE";
      const candidates = freeCandidates.filter(p => p.name === name && p.category === category && p.buCost === 0 && p.isPublic &&
        (category !== "INTENSITY_DICE" || creationDie(p) === "d4"));
      // Public forks may share names; prefer the stable SRD definition instead
      // of granting arbitrary community content or failing on a duplicate.
      const canonical = candidates.find(p => p.id === canonicalId) ?? candidates.find(p => p.sourceOrigin === "SRD" || p.userId === null);
      return canonical ? [canonical] : [];
    });
    if (freeRows.length !== missingFree.length) return NextResponse.json({ error: "The free Touch Range and Minor Die Block foundations are unavailable. Please try again after the library is repaired." }, { status: 400 });
    for (const row of freeRows) expansionInput.primitives.push({ primitiveId: row.id, source: "PERSONAL", isMirrored: false });
    if (freeRows.length) expansion = adoptCreationPurchases(expandBundles(expansionInput));
    const expandedPrimitiveIds = expansion.primitives.map(
      (p) => p.primitiveId,
    );
    const expandedCapabilityIds = expansion.capabilities.map(
      (c) => c.capabilityId,
    );

    let mirrorCredit = 0;
    if (expandedPrimitiveIds.length) {
      const expandedIds = new Set(expandedPrimitiveIds);
      const costRows = [...new Map([...selectedDefinitions, ...freeRows].filter(p => expandedIds.has(p.id)).map(p => [p.id, p])).values()];
      if (new Set(expandedPrimitiveIds).size !== costRows.length) return NextResponse.json({error:"A selected starting primitive is unavailable."},{status:400});
      const costs = summarizeExpansionCost(expansion,new Map(costRows.map(p=>[p.id,p.buCost])),new Map(costRows.map(p=>[p.id,p.mirrorBuCredit])));
      buSpent = costs.positiveCost;
      mirrorCredit = costs.mirrorCredit;
    } else buSpent=0;

    const budgetStatus = creationBudget({ level, budget: progressionPool, positiveSpent: buSpent, mirrorCredit, dmBonusBu });
    if (budgetStatus.aboveNextLevel) {
      return NextResponse.json({
        error: `This build exceeds the next-level budget of ${budgetStatus.nextLevelBudget} BU after drawback credit. Reduce purchases or choose a higher level.`,
        nextLevelBudget: budgetStatus.nextLevelBudget,
        netSpent: budgetStatus.netSpent,
      }, { status: 400 });
    }

    // Validate volatility ceiling BEFORE writing (fail fast).
    // We validate against the EXPANDED primitive set so any
    // mirror-vector primitive in a bundle counts toward the ceiling.
    const volCheck = await validateMirrorSet(
      level,
      expansion.primitives.filter((p) => p.isMirrored).map((p) => p.primitiveId),
      expandedPrimitiveIds,
    );
    if (!volCheck.ok) {
      return NextResponse.json(
        {
          error: volCheck.error,
          ceiling: volCheck.ceiling,
          rating: volCheck.rating,
          bracket: volCheck.bracket,
          offendingPrimitiveId: volCheck.offendingPrimitiveId,
        },
        { status: volCheck.status },
      );
    }

    const result = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(characters)
        .values({
          userId,
          name,
          size,
          level,
          attrPhysical,
          attrMental,
          attrMagical,
          attrProficient,
          practiceSlices,
          lineageName,
          lineageImageUrl,
          lineageDescription,
          upbringingName,
          upbringingImageUrl,
          upbringingDescription,
          manifestName,
          startingBu,
          buSpent,
          dmBonusBu,
          enforceTemplateCaps,
          isPublic,
          sourceOrigin,
          notes,
          dmNotes,
          portraitUrl,
          portraitFrame,
          currentVitality,
          backstory,
        })
        .returning();

      if (!created) throw new Error("Unable to create character.");

      // === Phase 8.1 batch 13.1: write expanded primitives with origin ===
      if (expansion.primitives.length > 0) {
        // Fetch version_id + slot_source for each primitive row.
        // We need to do this even for bundle-expanded primitives
        // because they are still content-addressed at the time of
        // character creation (per Phase 5 wire-up).
        const primRows = await tx
          .select({
            id: primitives.id,
            userId: primitives.userId,
            sourceOrigin: primitives.sourceOrigin,
          })
          .from(primitives)
          .where(
            inArray(primitives.id, expansion.primitives.map((p) => p.primitiveId)),
          );
        const primMap = new Map(primRows.map((r) => [r.id, r]));
        const slotsWithVersion = await Promise.all(
          expansion.primitives.map(async (p) => {
            const prim = primMap.get(p.primitiveId);
            const versionId = await resolveLatestVersionId(
              "primitive",
              p.primitiveId,
            );
            const slotSource = prim
              ? resolveSlotSource({
                  entity: prim,
                  callerUserId: userId,
                })
              : "PINNED";
            return {
              characterId: created.id,
              primitiveId: p.primitiveId,
              source: p.source,
              acquiredAtLevel: level,
              isMirrored: p.isMirrored,
              versionId,
              slotSource,
              originHeritageId: p.originHeritageId,
              originCapabilityId: p.originCapabilityId,
              originEffectId: p.originEffectId,
              directSource: p.directSource ?? null,
            };
          }),
        );
        await tx.insert(characterPrimitives).values(slotsWithVersion);
      }

      // === Phase 8.1 batch 13.1: write expanded capabilities with origin ===
      if (expansion.capabilities.length > 0) {
        const capRows = await tx
          .select({
            id: capabilities.id,
            userId: capabilities.userId,
            sourceOrigin: capabilities.sourceOrigin,
          })
          .from(capabilities)
          .where(inArray(capabilities.id, expandedCapabilityIds));
        const capMap = new Map(capRows.map((r) => [r.id, r]));
        const slotsWithVersion = await Promise.all(
          expansion.capabilities.map(async (c) => {
            const cap = capMap.get(c.capabilityId);
            const versionId = await resolveLatestVersionId(
              "capability",
              c.capabilityId,
            );
            const slotSource = cap
              ? resolveSlotSource({
                  entity: cap,
                  callerUserId: userId,
                })
              : "PINNED";
            return {
              characterId: created.id,
              capabilityId: c.capabilityId,
              acquiredAtLevel: level,
              versionId,
              slotSource,
              // Capabilities slotted through a heritage carry the
              // heritage's id as their origin. Direct slots have
              // origin null.
              originHeritageId: c.originHeritageId,
              // Phase 8.4 v24.6 (Mashu 2026-07-29): per-tab
              // accordion routing for DIRECT caps. Heritage-
              // bundled caps leave this null. PERSONAL source
              // (legacy / no-tab picked) coerces to MANIFEST.
              slotTab:
                c.originHeritageId === null
                  ? c.source === "PERSONAL"
                    ? "MANIFEST"
                    : (c.source as "LINEAGE" | "UPBRINGING" | "MANIFEST")
                  : null,
            };
          }),
        );
        await tx.insert(characterCapabilities).values(slotsWithVersion);
      }

      // === Phase 8.1 batch 13.1: write heritages ===
      if (expansion.heritages.length > 0) {
        const heritageRowsData = await Promise.all(
          expansion.heritages.map(async (h) => {
            // heritage uses "template" as its version entity kind
            // (heritageVersions table is keyed by templateId).
            const versionId = await resolveLatestVersionId(
              "template",
              h.heritageId,
            );
            return {
              characterId: created.id,
              heritageId: h.heritageId,
              acquiredAtLevel: level,
              isMirrored: h.isMirrored,
              versionId,
              slotSource: "PINNED" as const,
            };
          }),
        );
        await tx.insert(characterHeritages).values(heritageRowsData);
      }

      // === Items: separate from primitive expansion (item BU doesn't count) ===
      // ItemsBySource shape: { PERSONAL: [{id, quantity, equipped?}] }.
      // Phase 8.4 v21 (Mashu 2026-07-29): T2 — equipped flag is
      // now part of the bundled shape so the modal can save it
      // atomically with the rest of the character.
      const expandedItemIds: Array<{
        id: string;
        quantity: number;
        equipped: boolean;
      }> = [];
      for (const [, list] of Object.entries(rawItemsBySource)) {
        if (!Array.isArray(list)) continue;
        for (const entry of list) {
          if (typeof entry !== "object" || entry === null) continue;
          const e = entry as Record<string, unknown>;
          const id = String(e["id"]);
          if (!id) continue;
          const q = Number(e["quantity"] ?? 1);
          expandedItemIds.push({
            id,
            quantity: Number.isInteger(q) && q > 0 ? q : 1,
            equipped: Boolean(e["equipped"]),
          });
        }
      }
      // Also keep legacy itemIds for back-compat
      const allItemIds = Array.from(
        new Set([...itemIds, ...expandedItemIds.map((i) => i.id)]),
      );
      const itemQtyById = new Map(
        expandedItemIds.map((i) => [i.id, i.quantity]),
      );
      const itemEquippedById = new Map(
        expandedItemIds.map((i) => [i.id, i.equipped]),
      );
      if (allItemIds.length > 0) {
        const itemRows = await tx
          .select({
            id: items.id,
            userId: items.userId,
            sourceOrigin: items.sourceOrigin,
          })
          .from(items)
          .where(inArray(items.id, allItemIds));
        const itemMap = new Map(itemRows.map((r) => [r.id, r]));
        const slotsWithVersion = await Promise.all(
          allItemIds.map(async (iid) => {
            const item = itemMap.get(iid);
            const versionId = await resolveLatestVersionId("item", iid);
            const slotSource = item
              ? resolveSlotSource({
                  entity: item,
                  callerUserId: userId,
                })
              : "PINNED";
            return {
              characterId: created.id,
              itemId: iid,
              quantity: itemQtyById.get(iid) ?? 1,
              // Phase 8.4 v21 (Mashu 2026-07-29): T2 — equipped
              // defaults to false when not in the bundled shape
              // (older callers).
              equipped: itemEquippedById.get(iid) ?? false,
              versionId,
              slotSource,
            };
          }),
        );
        await tx.insert(characterItems).values(slotsWithVersion);
      }

      return tx.query.characters.findFirst({
        where: eq(characters.id, created.id),
        with: {
          primitiveLinks: { with: { primitive: true } },
          capabilityLinks: { with: { capability: true } },
          itemLinks: { with: { item: true } },
        },
      });
    });

    // PLAN Eilxina Part A (Mashu 2026-09-09): auto-publish on save.
    // Mirrors the primitive/capability/effect/item/heritage flow —
    // if the form sent isPublic=true, ensure a publications row exists
    // immediately. Otherwise the library visibility filter (which reads
    // publications FIRST) treats the new character as private even
    // though characters.isPublic=true. Don't fail the save if this
    // fails — the user can still flip visibility via the header.
    if (isPublic) {
      try {
        const authorUuid = await resolveUserIdByClerkId(userId);
        if (authorUuid && result) {
          await autoPublishOnCreate({
            targetType: "CHARACTER",
            targetId: result.id,
            authorId: authorUuid,
            isPublic: true,
          });
        }
      } catch (err) {
        console.error(
          "[characters POST] autoPublishOnCreate failed (non-fatal):",
          err,
        );
      }
    }

    return NextResponse.json({ character: result }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error.";
    // Phase 8.2 batch 7 rev 3: surface Drizzle errors with their
    // cause so the user can see what's actually breaking (e.g.
    // FK violation vs unique constraint). Drizzle wraps the
    // underlying pg error in a `cause` property.
    const cause = error instanceof Error && "cause" in error
      ? (error as Error & { cause?: unknown }).cause
      : null;
    console.error(
      "[characters POST] failed:",
      message,
      cause ? `(cause: ${JSON.stringify(cause)})` : "",
    );
    return NextResponse.json(
      {
        error: message,
        // Phase 8.2 batch 7 rev 3: surface the unwrapped pg
        // error in the response so the toast shows it. Without
        // this the user only sees "Failed query: insert into
        // character_primitives ..." which doesn't say *which*
        // FK (or unique constraint) actually violated.
        pgError: cause ? String(cause) : null,
      },
      { status: 400 },
    );
  }
}
