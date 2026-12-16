import { readableMonsterComponents } from "@/lib/monsters/visibility";
import type { EntityKey } from "@/lib/character/workspace/model";

type Payload = Record<string, unknown>;
const definitions = ["primitive", "effect", "capability", "item", "heritage"] as const;
const isRecord = (value: unknown): value is Payload => !!value && typeof value === "object" && !Array.isArray(value);

/** Snapshot pins fix mechanics, never permissions. Check current visibility in
 * one batch for all requested versions, including older junction formats.
 * Return a copy and leave the original restore input untouched. */
export async function redactHistoricalPayloads(
  targetType: string,
  payloads: readonly Payload[],
  viewer: string | null,
  isOwner: boolean,
): Promise<Payload[]> {
  const keys = new Set<EntityKey>();
  const character = targetType === "CHARACTER";
  function visit(value: Payload, allowed?: Set<EntityKey>): Payload {
    const clean = { ...value };
    if (!isOwner) {
      delete clean["userId"];
      delete clean["ownerId"];
      if (character) {
        for (const field of ["notes", "backstory", "slotSource", "instanceId", "source", "privateNotes"]) delete clean[field];
      }
    }
    function visible(kind: string, id: unknown) {
      if (!definitions.includes(kind as typeof definitions[number]) ||
        (typeof id !== "number" && typeof id !== "string")) return false;
      const key = `${kind}:${id}` as EntityKey;
      keys.add(key);
      return !allowed || allowed.has(key);
    }
    if (Array.isArray(clean["dependencyPins"])) {
      clean["dependencyPins"] = clean["dependencyPins"].filter(pin =>
        isRecord(pin) && visible(String(pin["kind"]), pin["id"])).map(pin => visit(pin, allowed));
    }
    for (const kind of definitions) {
      const ids = clean[`${kind}Ids`];
      if (Array.isArray(ids)) clean[`${kind}Ids`] = ids.filter(id => visible(kind, id));
      for (const field of [`${kind}Links`, `${kind}Slots`]) {
        const links = clean[field];
        if (!Array.isArray(links)) continue;
        clean[field] = links.filter(link => isRecord(link) &&
          visible(kind, link[`${kind}Id`] ?? (isRecord(link[kind]) ? link[kind]["id"] : undefined)))
          .map(link => visit(link, allowed));
      }
      if (isRecord(clean[kind])) clean[kind] = visit(clean[kind], allowed);
    }
    if (isRecord(clean["data"])) clean["data"] = visit(clean["data"], allowed);
    return clean;
  }
  const collected = payloads.map(value => visit(value));
  if (!keys.size) return collected;
  if (keys.size > 5000) throw new Error("Too many historical dependencies.");
  const allowed = await readableMonsterComponents([...keys], viewer);
  return collected.map(value => visit(value, allowed));
}
