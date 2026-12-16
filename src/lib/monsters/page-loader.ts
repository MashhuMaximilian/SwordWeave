import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { effectEffects } from "@/db/schema/engine";
import { loadWorkspaceNodes, type LoadedNode } from "@/lib/character/workspace/load-nodes";
import type { EntityKey } from "@/lib/character/workspace/model";
import type { MonsterReference } from "./model";
import { readableMonsterComponents } from "./visibility";

const entity = (ref: MonsterReference) => `${ref.kind.toLowerCase()}:${ref.id}` as EntityKey;

/** One instance per result page and viewer. Sibling graph walks enqueue a
 * frontier together. Keep graph paths, quantities and mutable slots local
 * to each monster, sharing only the verified definition inputs. */
export function createMonsterPageLoader(viewer?: string | null) {
  const nodes = new Map<EntityKey, LoadedNode>();
  const nested = new Map<string, LoadedNode["links"]>();
  const checked = new Set<string>();
  const pending = new Map<string, MonsterReference>();
  let running: Promise<void> | undefined;

  async function flush() {
    while (pending.size) {
      const requests = [...pending];
      pending.clear();
      const keys = [...new Set(requests.map(([, ref]) => entity(ref)))];
      // Never use the play-copy exemption on public discovery or draft search.
      const readable = await readableMonsterComponents(keys, viewer);
      const pins = new Set(requests.flatMap(([, ref]) => ref.versionId ? [ref.versionId] : []));
      const live = new Set(requests.flatMap(([, ref]) => ref.versionId ? [] : [entity(ref)]));
      const effectIds = [...readable].filter(key => key.startsWith("effect:") && live.has(key)).map(key => key.slice(7));
      const [loaded, links] = await Promise.all([
        loadWorkspaceNodes([...readable], false, undefined, { ids: pins, live }),
        effectIds.length ? db.select({ parent: effectEffects.parentEffectId, child: effectEffects.childEffectId })
          .from(effectEffects).where(inArray(effectEffects.parentEffectId, effectIds)) : [],
      ]);
      for (const key of keys) {
        const node = loaded.get(key);
        if (!node) { nodes.delete(key); continue; }
        const previous = nodes.get(key);
        if (previous) {
          const versions = new Map(previous.versions.map(v => [v.id, v]));
          for (const v of node.versions) versions.set(v.id, v);
          node.versions = [...versions.values()];
          if (!live.has(key) && checked.has(`${key}:latest`)) {
            node.links = previous.links;
            node.row = previous.row;
          }
        }
        nodes.set(key, node);
      }
      for (const { parent, child } of links) {
        const children = nested.get(parent) ?? [];
        children.push({ kind: "effect", id: child, data: {} });
        nested.set(parent, children);
      }
      for (const [token] of requests) checked.add(token);
    }
  }

  return async (frontier: readonly MonsterReference[]) => {
    for (const ref of frontier) {
      const key = entity(ref);
      const token = `${key}:${ref.versionId ?? "latest"}`;
      if (checked.has(token)) continue;
      const node = nodes.get(key);
      if (ref.versionId && node?.versions.some(v => v.id === ref.versionId)) continue;
      pending.set(token, ref);
    }
    while (pending.size || running) {
      running ??= Promise.resolve().then(flush).finally(() => { running = undefined; });
      await running;
    }
    return { nodes, nested };
  };
}
