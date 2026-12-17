import {
  supplyPaths,
  type WorkspaceGraph,
} from "@/lib/character/workspace/model";
import { primitiveForMembership } from "@/lib/character/workspace/composition-row";
import { isDieRule, playNote } from "@/lib/engine/attack-output";

/** Read owned, pinned rule grants; mirrored restrictions are not owned permissions. */
export function partyMechanics(graph: WorkspaceGraph, pb?: number) {
  const result = {
    domains: [] as string[],
    verbTiers: [] as string[],
    ranges: [] as string[],
    diceTypes: [] as string[],
  };
  const byKey = new Map(graph.nodes.map(node => [node.key, node]));
  for (const base of graph.nodes) {
    if (base.kind !== "primitive") continue;
    // The party directory lists owned rules, including unequipped sources.
    // Two memberships can legitimately point to different historical dice.
    const seen = new Set<string | null>();
    for (const path of supplyPaths(graph, base.key)) {
      if (path.edges.some(edge => edge.isMirrored) ||
        path.nodes.slice(0, -1).some(key => byKey.get(key)?.data["workspaceVersionIssue"])) continue;
      const node = primitiveForMembership(base, path.edges.at(-1));
      if (seen.has(node.versionId) || node.data["workspaceVersionIssue"]) continue;
      seen.add(node.versionId);
      const rule = node.data["mechanicalRule"] as Record<string, unknown> | undefined;
      const family = String(rule?.["family"] ?? "").toUpperCase();
      const category = String(node.data["category"] ?? "").toUpperCase();
      let list: string[];
      if (family === "DOMAIN_ACCESS") list = result.domains;
      else if (family === "VERB_ACCESS") list = result.verbTiers;
      else if (family === "RANGE" || category === "RANGE") list = result.ranges;
      else if (isDieRule(category, rule)) list = result.diceTypes;
      else continue;
      const detail = String(node.data["mechanicalOutputText"] ?? rule?.["text"] ?? "").trim();
      const guidance = playNote({ category: list === result.ranges ? "RANGE" : category,
        name: node.name, mechanicalRule: rule, mechanicalOutputText: detail }, pb);
      const text = [node.name, detail, guidance].filter(Boolean).join(" — ");
      if (!list.includes(text)) list.push(text);
    }
  }
  return result;
}
