import { hasDraftExecutionScope } from "./draft-scope";
import { pinnedOperationIssue } from "./pinned-versions";
import { isAuthorizedDraftExecution } from "./draft-scope";
import { validateDraftReferences } from "@/lib/character/workspace/reference-access";
import { createHash } from "node:crypto";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { db, withDatabaseTransaction } from "@/db/client";
import * as s from "@/db/schema";
import { createWorkspaceEntity } from "@/lib/character/workspace/save-entity";
import {
  executeWorkspaceCommand,
  WorkspaceConflict,
} from "@/lib/character/workspace/commands";
import { visibilityCondition } from "@/lib/publishing/library-query";
import { readWorkspace } from "@/lib/character/workspace/read";
import { materializeWorkspace } from "@/lib/character/workspace/materialize";
import { resolveSlotSource } from "@/lib/versions/slot-source";
import { recomputeBuSpent } from "@/lib/engine/recompute-bu-spent";
import type { EntityKey, WorkspaceGraph, WorkspaceNode } from "@/lib/character/workspace/model";
import type { WorkspaceDefinitionCache } from "@/lib/character/workspace/load-nodes";
export const workspaceCreateSchema = z.object({
  commandId: z.string().uuid(),
  expectedRevision: z.number().int(),
  kind: z.enum(["primitive", "effect", "capability", "heritage", "item"]),
  category: z.enum(["LINEAGE", "UPBRINGING", "MANIFEST", "ITEM"]),
  draft: z.record(z.string(), z.unknown()),
  existingId: z.string().optional(),
  expectedVersionId: z.uuid().optional(),
  mirrored: z.boolean().optional(),
  target: z.string().optional(),
  path: z.array(z.string()).optional(),
  expectedHash: z.string().nullable().optional(),
}).refine(value => !value.expectedVersionId || Boolean(value.existingId), "Select a library piece for this version.");
export async function executeWorkspaceCreate(id: string, userId: string, raw: unknown, internal?: {
  definitions: WorkspaceDefinitionCache;
  onSavedWorkspace: (graph: WorkspaceGraph) => void;
}): Promise<Record<string, unknown>> {
    const body = workspaceCreateSchema.parse(raw);
    const hash = createHash("sha256")
      .update(JSON.stringify(body))
      .digest("hex");
    return withDatabaseTransaction(async () => {
      const [character] = await db
        .select()
        .from(s.characters)
        .where(eq(s.characters.id, id))
        .for("update");
      if (!character || (character.userId !== userId && !isAuthorizedDraftExecution(id, userId)))
        throw new Error("You do not own this character.");
      if (character.mode !== "BUILD" && !isAuthorizedDraftExecution(id, userId))
        throw new Error("Switch to BUILD to author pieces.");
      const [receipt] = await db
        .select()
        .from(s.characterWorkspaceCommands)
        .where(
          and(
            eq(s.characterWorkspaceCommands.characterId, id),
            eq(s.characterWorkspaceCommands.commandId, body.commandId),
          ),
        );
      if (receipt) {
        if (receipt.requestHash !== hash)
          throw new WorkspaceConflict("Command identity reused.");
        return receipt.result;
      }
      await db.execute(
        sql`select pg_advisory_xact_lock(hashtextextended('swordweave:publishing', 0))`,
      );
      if (!body.target && (body.category === "ITEM") !== (body.kind === "item"))
        throw new Error(
          "Items belong in the Items tab. Add their contents inside an item.",
        );
      const before = await readWorkspace(id, [], internal?.definitions);
      if (before.revision !== body.expectedRevision)
        throw new WorkspaceConflict(
          "The character changed. Your composer input is retained.",
        );
      const pinIssue = pinnedOperationIssue(before, body, hasDraftExecutionScope());
      if (pinIssue) throw new WorkspaceConflict(pinIssue);
      let created;
      let candidate: WorkspaceNode | undefined;
      if (body.existingId) {
        const selected = await readWorkspace(id, [
          `${body.kind}:${body.existingId}`,
        ], internal?.definitions);
        const node = selected.nodes.find(
          (n) => n.key === `${body.kind}:${body.existingId}`,
        );
        if (!node) throw new Error("Library piece not found.");
        if (body.expectedVersionId && (node.versionId !== body.expectedVersionId || node.latestVersionId !== body.expectedVersionId || node.data["workspaceVersionIssue"])) {
          throw new WorkspaceConflict("The selected library version has changed. Review the current version before attaching it.");
        }
        candidate = node;
        const type =
          node.kind === "heritage"
            ? `${node.data["kind"]}_TEMPLATE`
            : node.kind.toUpperCase();
        const access = await db.execute(
          sql`select ${visibilityCondition(type, sql`${node.id}`, sql`${node.userId}`, userId, sql`${node.data["isPublic"] === true}`)} as allowed`,
        );
        if (
          !before.edges.some((e) => e.child === node.key) &&
          !access.rows[0]?.["allowed"]
        )
          throw new Error("This piece is private.");
        created = {
          id: node.id,
          result: {
            [body.kind]: node.data,
            dispatchOutcome: { kind: "no-op", newId: node.id },
          },
        };
      } else {
        await validateDraftReferences(id, userId, body.draft, before);
        created = await createWorkspaceEntity(body.kind, body.draft);
      }
      const child: EntityKey = `${body.kind}:${created.id}`;
      if (!candidate && (body.mirrored || !body.target)) candidate = (await readWorkspace(id, [child])).nodes.find(n => n.key === child);
      if (body.mirrored) {
        if (body.kind !== "primitive" || !candidate?.data["isMirrorable"]) throw new Error("Only mirrorable primitives can be taken as drawbacks.");
      }
      if (body.target && before.edges.some(edge => edge.parent === body.target && edge.child === child && edge.isMirrored !== Boolean(body.mirrored)))
        throw new Error("This container already uses that primitive in the opposite form. Change that occurrence or choose another container.");
      let membershipResult: Record<string, unknown> | undefined;
      if (body.target) {
        membershipResult = await executeWorkspaceCommand(id, userId, {
          commandId: crypto.randomUUID(),
          expectedRevision: before.revision,
          operation: "add-reference",
          target: body.target,
          path: body.path,
          expectedHash: body.expectedHash,
          child,
          membership: { isMirrored: Boolean(body.mirrored) },
        });
      } else if (
        !body.existingId ||
        !before.edges.some(
          (e) =>
            e.parent === null &&
            e.child === child &&
            e.category === body.category &&
            e.isMirrored === Boolean(body.mirrored),
        )
      ) {
        const node = candidate!;
        if (body.kind === "heritage" && node.data["kind"] !== body.category)
          throw new Error("Choose the category that matches this heritage.");
        const versionId = node.versionId;
        const slotSource = resolveSlotSource({
          entity: {
            userId: node.userId,
            sourceOrigin:
              typeof node.data["sourceOrigin"] === "string"
                ? node.data["sourceOrigin"]
                : null,
          },
          callerUserId: userId,
        });
        if (body.kind === "primitive") {
          const existing = body.existingId
            ? await db.query.characterPrimitives.findFirst({
                where: and(
                  eq(s.characterPrimitives.characterId, id),
                  eq(s.characterPrimitives.primitiveId, Number(created.id)),
                  eq(s.characterPrimitives.isMirrored, Boolean(body.mirrored)),
                ),
              })
            : undefined;
          const source = body.category === "ITEM" ? "PERSONAL" : body.category;
          if (
            existing &&
            (existing.originHeritageId ||
              existing.originCapabilityId ||
              existing.originEffectId ||
              existing.originItemId)
          )
            await db
              .update(s.characterPrimitives)
              .set({ directSource: source })
              .where(eq(s.characterPrimitives.instanceId, existing.instanceId));
          else if (!existing)
            await db.insert(s.characterPrimitives).values({
              characterId: id,
              primitiveId: Number(created.id),
              isMirrored: Boolean(body.mirrored),
              source,
              acquiredAtLevel: character.level,
              versionId,
              slotSource,
            });
        }
        if (body.kind === "capability")
          await db
            .insert(s.characterCapabilities)
            .values({
              characterId: id,
              capabilityId: created.id,
              acquiredAtLevel: character.level,
              slotTab: body.category === "ITEM" ? "MANIFEST" : body.category,
              versionId,
              slotSource,
            })
            .onConflictDoUpdate({
              target: [s.characterCapabilities.characterId, s.characterCapabilities.capabilityId],
              set: { originHeritageId: null, slotTab: body.category === "ITEM" ? "MANIFEST" : body.category, versionId, slotSource },
            });
        if (body.kind === "heritage")
          await db
            .insert(s.characterHeritages)
            .values({
              characterId: id,
              heritageId: created.id,
              acquiredAtLevel: character.level,
              versionId,
              slotSource,
            })
            .onConflictDoNothing();
        if (body.kind === "item")
          await db
            .insert(s.characterItems)
            .values({
              characterId: id,
              itemId: created.id,
              versionId,
              slotSource,
            })
            .onConflictDoNothing();
        if (body.kind === "effect")
          await db
            .insert(s.characterEffects)
            .values({
              characterId: id,
              effectId: created.id,
              category: body.category,
              versionId,
              slotSource,
            })
            .onConflictDoNothing();
        await materializeWorkspace(
          await readWorkspace(id, [], internal?.definitions),
          userId,
          character.level,
        );
        await recomputeBuSpent(id);
        await db
          .insert(s.characterWorkspaceState)
          .values({ characterId: id, revision: before.revision + 1 })
          .onConflictDoUpdate({
            target: s.characterWorkspaceState.characterId,
            set: { revision: before.revision + 1 },
          });
      }
      const refreshed = await readWorkspace(id, [], internal?.definitions);
      const [totals] = await db
        .select({ buSpent: s.characters.buSpent })
        .from(s.characters)
        .where(eq(s.characters.id, id));
      const savedResult = {
        ...created.result,
        ...(membershipResult?.["replacements"] ? { replacements: membershipResult["replacements"] } : {}),
        savedKey: child,
        revision: refreshed.revision,
        memberships: refreshed.edges,
        buSpent: totals?.buSpent ?? character.buSpent,
      };
      await db.insert(s.characterWorkspaceCommands).values({
        characterId: id,
        commandId: body.commandId,
        kind: "create",
        requestHash: hash,
        result: savedResult,
      });
      internal?.onSavedWorkspace(refreshed);
      return savedResult;
    });

}
