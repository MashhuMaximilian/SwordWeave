import { auth } from "@clerk/nextjs/server";
import { AtelierExperimentProvider } from "@/components/sandbox/atelier-experiment";
import { AtelierSandboxClient } from "@/components/sandbox/atelier-sandbox-client";
import { resolveAuthorByClerkId, resolveUserIdByClerkId } from "@/lib/auth/author-resolver";
import { listPrimitiveCategories } from "@/lib/publishing/library-query";
import { parseSaveIntent } from "@/lib/publishing/save-intent";
import { entryKinds, readAtelierEntry, type AtelierEntry } from "@/lib/sandbox/atelier-entry";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

function editingRow(entry:AtelierEntry, id:string) {
  const primitive = entry.primitives.find(row=>String(row.id) === id);
  if (primitive) return {kind:"primitive",row:primitive} as const;
  const effect = entry.effects.find(row=>row.id === id);
  if (effect) return {kind:"effect",row:effect} as const;
  const capability = entry.capabilities.find(row=>row.id === id);
  if (capability) return {kind:"capability",row:capability} as const;
  const heritage = entry.heritage.find(row=>row.id === id);
  if (heritage) return {kind:"heritage",row:heritage} as const;
  const item = entry.items.find(row=>row.id === id);
  return item ? {kind:"item",row:item} as const : null;
}

type Params = Partial<Record<"build"|"kind"|"edit"|"version"|"intent"|"new"|"category",string>>;
export default async function AtelierSandboxPage({ searchParams }: {searchParams: Promise<Params>}) {
  const [params, {userId}] = await Promise.all([searchParams, auth()]);
  const raw = params.build;
  const build = raw === "heritage" || raw === "item" || raw === "monster" ? raw : "mechanics";
  const kind = typeof params.kind === "string" ? params.kind.toUpperCase() : "";
  const id = typeof params.edit === "string" ? params.edit : "";
  const target = entryKinds.find(type=>type === raw) ?? "mechanics";
  // A crawler requesting a historical URL never causes five full catalogue
  // reads. Only a mounted Library pane requests its filtered summary page.
  const [entry, categories, author, internalId] = await Promise.all([
    readAtelierEntry(target, build === "monster" ? "" : id, userId, Number(params.version)),
    listPrimitiveCategories(),
    userId ? resolveAuthorByClerkId(userId) : null,
    userId ? resolveUserIdByClerkId(userId) : null,
  ]);
  const editing = editingRow(entry,id);
  const mechanics = editing?.kind ?? raw;
  return <AtelierExperimentProvider initialSignedIn={Boolean(userId)}>
    <AtelierSandboxClient
      key={userId ?? "guest"}
      initialBuild={build}
      initialKind={kind === "LINEAGE" || kind === "MANIFEST" || kind === "UPBRINGING" ? kind : undefined}
      initialEditing={editing}
      initialIntent={parseSaveIntent(params.intent)}
      initialSourceId={editing || build === "monster" ? id || null : null}
      initialMechanicsKind={mechanics === "effect" || mechanics === "capability" ? mechanics : "primitive"}
      initialNew={params.new === "1" && raw === "primitive"}
      initialCategory={params.category ?? null}
      initialEntry={entry}
      primitiveCategories={categories}
      currentUserInternalId={internalId}
      currentUser={author ? {username:author.username,displayName:author.displayName,avatarUrl:author.avatarUrl} : null}
    />
  </AtelierExperimentProvider>;
}
