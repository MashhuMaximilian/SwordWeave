import type { EntityKey, WorkspaceGraph, WorkspaceNode, WorkspaceEdge } from "./model";

/** A historical rule may have two versions on the same actor. A specific
 * membership can still identify one saved rule without promoting either. */
export function primitiveForMembership(node: WorkspaceNode, edge?: Pick<WorkspaceEdge, "versionId">): WorkspaceNode {
  if (node.kind !== "primitive") return node;
  const pin = edge?.versionId;
  if (!node.data["workspaceVersionIssue"] && (!pin || pin === node.versionId)) return node;
  const variants = node.data["workspaceRuleVariants"];
  const selected: Record<string, unknown> | undefined = pin && Array.isArray(variants)
    ? variants.find(variant => variant.versionId === pin) : undefined;
  if (!selected) {
    const message = "Check the missing or incomplete pinned rule before use.";
    return { ...node, description: message, data: {
      id: Number(node.id), name: node.name, category: node.data["category"], mechanicalOutputText: message,
      workspaceVersionIssue: message, workspaceVersionNumber: null,
    } };
  }
  return { ...node, versionId: pin!, data: selected, name: String(selected["name"]),
    description: String(selected["narrativeRule"] ?? ""), bu: Number(selected["buCost"] ?? node.bu) };
}

/** Forms and previews use the same graph, including nested containers. */
export function compositionRow(graph: WorkspaceGraph, node: WorkspaceNode, seen: EntityKey[] = []): Record<string, unknown> {
  const row: Record<string, unknown> = {
    ...node.data, id: node.kind === "primitive" ? Number(node.id) : node.id,
    name: node.name, buCost: node.bu, tags: node.data["tags"] ?? [],
    primitiveLinks: [], effectLinks: [], capabilityLinks: [],
  };
  if (seen.includes(node.key)) return row;
  for (const kind of ["primitive", "effect", "capability"] as const) {
    row[`${kind}Links`] = graph.edges.filter(e => e.parent === node.key && e.child.startsWith(`${kind}:`))
      .sort((a, b) => a.order - b.order).flatMap(edge => {
        const base = graph.nodes.find(n => n.key === edge.child);
        if (!base) return [];
        const child = primitiveForMembership(base, edge);
        return [{
          ...edge.data, [`${kind}Id`]: kind === "primitive" ? Number(child.id) : child.id,
          [kind]: compositionRow(graph, child, [...seen, node.key]), quantity: edge.data?.["quantity"] ?? 1,
          isMirrored: edge.isMirrored, versionId: edge.versionId ?? child.versionId, versionNumber: child.data["workspaceVersionNumber"] ?? null,
        }];
      });
  }
  return row;
}
