import { consequenceJson } from "@/lib/character/consequences/json";
import { z } from "zod";
import { isResourceField, resourceValueSchema } from "./resources";
export type SubjectKind = "CHARACTER" | "MONSTER_PLAY_COPY" | "ENCOUNTER_RUN";
export type PlayOverrides = Record<string, unknown>;
export type PlayState = { revision: number; overrides: PlayOverrides; fieldRevisions: Record<string, number> };
export const emptyPlayState = (): PlayState => ({ revision: 0, overrides: {}, fieldRevisions: {} });

/** Project the legacy gameplay fields onto the session clocks without writing a row. */
export function projectCanonicalPlayState(stored: PlayState, canonical: Record<string, unknown>): PlayState {
  const changes = Object.entries(canonical).filter(([field, value]) =>
    JSON.stringify(stored.overrides[field] ?? null) !== JSON.stringify(value));
  if (!changes.length) return stored;
  const next: PlayState = { revision: stored.revision + 1, overrides: { ...stored.overrides }, fieldRevisions: { ...stored.fieldRevisions } };
  for (const [field, value] of changes) {
    if (value === null) delete next.overrides[field];
    else next.overrides[field] = value;
    next.fieldRevisions[field] = next.revision;
  }
  return next;
}
const field = z.string().max(240).regex(/^(currentVitality|baselineVitality|shortRestRecoveryUsed|(?:cap|eff|consequence|resource):[a-zA-Z0-9_-]{1,200}|itemcap:[a-zA-Z0-9_-]{1,100}:[a-zA-Z0-9_-]{1,100})$/);
const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;
export const playMutationSchema = z.object({
  opId: z.uuid(), source: z.enum(["manual", "long_rest", "short_rest"]).optional(), baseRevision: z.number().int().min(0).max(2147483646),
  changes: z.array(z.object({ field, value: z.unknown().nullable() }).strict()).min(1).max(64),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.changes.map(c => c.field)).size !== value.changes.length) ctx.addIssue({ code: "custom", message: "Duplicate fields." });
  if (jsonBytes(value) > 131072) ctx.addIssue({ code: "custom", message: "Session operation exceeds 128KB." });
  for (const c of value.changes) {
    if (isResourceField(c.field)) {
      if (value.source && value.source !== "manual") ctx.addIssue({ code: "custom", message: "Custom resources only change manually." });
      if (!z.uuid().safeParse(c.field.slice("resource:".length)).success || (c.value !== null && !resourceValueSchema.safeParse(c.value).success)) {
        ctx.addIssue({ code: "custom", message: "Invalid resource. Check its name, whole-number limits and links." });
      }
    }
    if ((c.field === "currentVitality" || c.field === "baselineVitality" || c.field === "shortRestRecoveryUsed") && c.value !== null && !(typeof c.value === "number" && Number.isSafeInteger(c.value) && c.value >= 0)) ctx.addIssue({ code: "custom", message: "Invalid vitality or recovery allowance." });
    if (/^(cap|eff|itemcap):/.test(c.field) && c.value !== null && c.value !== true) ctx.addIssue({ code: "custom", message: "Toggle overrides must be true or cleared." });
  }
});
export type PlayMutation = z.infer<typeof playMutationSchema>;
/** A backup containing several Markdown notes can reach the HTTP limit before 64 fields. */
export function splitPlayChanges(changes: PlayMutation["changes"]) {
  const batches: PlayMutation["changes"][] = [];
  let batch: PlayMutation["changes"] = [], bytes = 0;
  for (const change of changes) {
    const size = jsonBytes(change) + 1;
    if (batch.length && (batch.length === 64 || bytes + size > 131072 - 256)) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(change);
    bytes += size;
  }
  if (batch.length) batches.push(batch);
  return batches;
}
export class PlayConflict extends Error {
  readonly status = 409;
  constructor(readonly state: PlayState, readonly fields: string[]) { super("Session fields changed on another device."); }
}
export function applyPlayMutation(state: PlayState, mutation: PlayMutation): PlayState {
  if (mutation.baseRevision > state.revision) throw new PlayConflict(state, mutation.changes.map(c => c.field));
  const conflicts = mutation.changes.filter(c => (state.fieldRevisions[c.field] ?? 0) > mutation.baseRevision).map(c => c.field);
  if (conflicts.length) throw new PlayConflict(state, conflicts);
  const changes = mutation.changes.filter(c => consequenceJson(state.overrides[c.field]) !== consequenceJson(c.value));
  if (!changes.length) return state;
  const next: PlayState = { revision: state.revision + 1, overrides: { ...state.overrides }, fieldRevisions: { ...state.fieldRevisions } };
  for (const { field, value } of changes) {
    if (value === null) delete next.overrides[field]; else next.overrides[field] = value;
    next.fieldRevisions[field] = next.revision;
  }
  if (JSON.stringify(next).length > 1048576 || Object.keys(next.fieldRevisions).length > 10000) throw new Error("Session state limit reached. Remove unused session entries.");
  return next;
}
export function sessionBackup(subjectKind: SubjectKind, subjectId: string, buildRefs: string[], state: PlayState) {
  return { format: "swordweave-session", version: 1, subjectKind, subjectId, buildRefs: [...buildRefs].sort(), overrides: state.overrides };
}
export function previewSessionBackup(raw: unknown, kind: SubjectKind, id: string, refs: string[]): PlayOverrides {
  const backup = z.object({ format: z.literal("swordweave-session"), version: z.literal(1), subjectKind: z.enum(["CHARACTER", "MONSTER_PLAY_COPY"]), subjectId: z.uuid(), buildRefs: z.array(z.string()).max(10000), overrides: z.record(z.string(), z.unknown()) }).strict().parse(raw);
  if (backup.subjectKind !== kind || backup.subjectId !== id || JSON.stringify([...backup.buildRefs].sort()) !== JSON.stringify([...refs].sort())) throw new Error("This backup belongs to a different sheet or build. Open the matching sheet before restoring.");
  const changes = Object.entries(backup.overrides).map(([field, value]) => ({ field, value }));
  if (changes.length > 10000 || JSON.stringify(backup.overrides).length > 1048576) throw new Error("Session backup exceeds the play state limit.");
  for (const batch of splitPlayChanges(changes)) playMutationSchema.parse({ opId: "00000000-0000-4000-8000-000000000000", baseRevision: 0, changes: batch });
  return backup.overrides;
}
