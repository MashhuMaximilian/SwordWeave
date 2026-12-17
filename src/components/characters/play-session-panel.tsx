"use client";
import "./play-session-panel.css";
import { useContext, useState } from "react";
import { LinkedResourceContext } from "./linked-resources";
import { getEffectivePlayState, getPlaySessionAccountId, getPlaySessionComparison, queuePlayChanges, resolvePlayConflict, retryPlaySync } from "@/lib/play-state/client-sync";
import { consequenceJson } from "@/lib/character/consequences/json";
import { usePlaySession } from "@/lib/hooks/use-play-session";
import { sessionBackup, previewSessionBackup, type PlayOverrides, type SubjectKind } from "@/lib/play-state/model";
import { isResourceField, parseResource, resourceAmount } from "@/lib/play-state/resources";
export function PlaySessionPanel({ subjectKind = "CHARACTER", subjectId, endpoint, buildRefs, method }: { subjectKind?: SubjectKind; subjectId: string; endpoint?: string; buildRefs?: string[]; method?: "POST" | "PATCH" }) {
  const { session, accountId, isLoaded } = usePlaySession(subjectKind, subjectId, endpoint, buildRefs, method ? { method } : {});
  const [preview, setPreview] = useState<PlayOverrides | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refs = session.buildRefs ?? buildRefs ?? [];
  const scope = JSON.stringify([accountId, subjectKind, subjectId, session.ready, [...refs].sort()]);
  const [previewScope, setPreviewScope] = useState(scope);
  if (previewScope !== scope) { setPreviewScope(scope); setPreview(null); setError(null); }
  function download() {
    const state = getEffectivePlayState(subjectKind, subjectId);
    const blob = new Blob([JSON.stringify(sessionBackup(subjectKind, subjectId, session?.buildRefs ?? buildRefs ?? [], state))], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `swordweave-session-${subjectId}.json`;
    document.body.appendChild(a);
    a.click(); a.remove();
    // Allow the browser to start reading the download before releasing its URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function resolve(choice: "local" | "server") { const resolvingAccount = accountId; try { await resolvePlayConflict(subjectKind, subjectId, choice); if (getPlaySessionAccountId() === resolvingAccount) setError(null); } catch (e) { if (getPlaySessionAccountId() === resolvingAccount) setError(e instanceof Error ? e.message : "Session choice failed."); } }
  const comparison = session.ready && accountId === getPlaySessionAccountId() ? getPlaySessionComparison(subjectKind, subjectId) : [];
  const canRestore = session.ready && !["legacy", "conflict", "loading", "error"].includes(session.status);
  const currentOverrides = getEffectivePlayState(subjectKind, subjectId).overrides;
  const backupChanges = preview ? [...new Set([...Object.keys(currentOverrides), ...Object.keys(preview)])]
    .filter(field => consequenceJson(currentOverrides[field]) !== consequenceJson(preview[field]))
    .map(field => ({ field, local: currentOverrides[field], saved: preview[field] })) : [];
  const resourceCount = backupChanges.filter(change => isResourceField(change.field)).length;
  const removalCount = backupChanges.filter(change => change.saved === undefined).length;
  const backupSummary = [
    `${backupChanges.length} session ${backupChanges.length === 1 ? "change" : "changes"}`,
    resourceCount && `${resourceCount} custom ${resourceCount === 1 ? "resource" : "resources"}`,
    removalCount && `${removalCount} ${removalCount === 1 ? "removal" : "removals"}`,
  ].filter(Boolean).join(" · ");
  function restore() {
    if (!canRestore || !preview || accountId !== getPlaySessionAccountId()) return;
    try {
      const current = getEffectivePlayState(subjectKind, subjectId).overrides;
      if (consequenceJson(current) !== consequenceJson(currentOverrides)) {
        setError("The session changed while you were reviewing the backup. Check the latest values first.");
        return;
      }
      const changes = backupChanges.map(({ field, saved }) => ({ field, value: saved ?? null }));
      if (changes.length) queuePlayChanges(subjectKind, subjectId, changes, "manual");
      setPreview(null);
      setError(null);
    } catch (issue) { setError(issue instanceof Error ? issue.message : "Restore failed."); }
  }
  const labels = { loading: "Loading session…", saved: "Session saved", pending: "Saving session…", offline: "Offline · session edits stay on this device", conflict: "Session conflict · choose which changes to keep", legacy: "Browser session differs from saved session", error: "Session needs attention" };
  return <section className="v12-session-controls rounded-lg border border-border bg-card px-3 py-3 text-sm" aria-label="Session synchronization">
    <div className="flex flex-wrap items-center gap-3"><span role="status">{!accountId ? isLoaded ? "Sign in to continue your session" : "Loading account…" : labels[session.status]}{session?.pending ? ` · ${session.pending} queued` : ""}</span>
      <button type="button" disabled={!session.ready} onClick={download} className="v12-session-action">Save session</button>
      <label className="v12-session-action cursor-pointer">Load session<input key={scope} disabled={!canRestore} type="file" accept="application/json,.json" className="sr-only" onChange={async event => {
        const input = event.currentTarget;
        const file = input.files?.[0]; if (!file) return;
        // A delayed file read must never arrive on the next play copy or build.
        const current = () => input.isConnected && input.files?.[0] === file && getPlaySessionAccountId() === accountId;
        setPreview(null);
        // Multi-byte notes and build references can exceed the serialized state length.
        // previewSessionBackup separately enforces the play-state limit.
        try {
          if (file.size > 4194304) throw new Error("Session backup exceeds 4MB.");
          const data = JSON.parse(await file.text());
          if (!current()) return;
          setPreview(previewSessionBackup(data, subjectKind, subjectId, refs));
          setError(null);
        } catch (e) {
          if (current()) setError(e instanceof Error ? e.message : "Invalid session backup.");
        } finally {
          if (current()) input.value = "";
        }
      }} /></label>
      {session?.status === "error" && <button type="button" className="v12-session-action" onClick={() => retryPlaySync(subjectKind, subjectId)}>Retry</button>}
    </div>
    {(session?.status === "legacy" || session?.status === "conflict") && <div className="mt-2 flex flex-wrap items-center gap-3">
      <span>{session.status === "legacy" ? "Continue with this device's browser session or the saved session. A recovery copy is retained." : `Conflicting fields: ${session.conflicts.map(field => parseResource(field, currentOverrides[field] ?? session.state.overrides[field])?.name ?? field).join(", ") || "session fields"}.`}</span>
      <button type="button" onClick={() => void resolve("local")} className="v12-session-action">Keep local changes</button><button type="button" onClick={() => void resolve("server")} className="v12-session-action">Use saved session</button>
    </div>}
    {comparison.length > 0 && <SessionValues rows={comparison} first="This device" second="Saved session" caption="Session differences" />}
    {session.ready && preview && <div className="mt-2">
      {backupChanges.length ? <>
        <p>Backup matches this sheet and its build.</p><p>{backupSummary}</p>
        <SessionValues rows={backupChanges} first="Current session" second="Backup" caption="Backup changes" />
        <button type="button" className="v12-session-action mr-3" disabled={!canRestore} onClick={restore}>Load these changes</button>
      </> : <p>The current session already matches this backup.</p>}
      <button type="button" className="v12-session-action" onClick={() => { setPreview(null); setError(null); }}>
        {backupChanges.length ? "Cancel" : "Close"}
      </button></div>}
    {(error || session?.error) && <p className="mt-2 text-destructive" role="alert">{error ?? session?.error}</p>}
  </section>;
}

function SessionValues({ rows, first, second, caption }: { rows: { field: string; local: unknown; saved: unknown }[]; first: string; second: string; caption: string }) {
  const resources = useContext(LinkedResourceContext);
  const value = (field: string, entry: unknown) => {
    if (isResourceField(field)) {
      const pool = parseResource(field, entry);
      if (!pool) return "Resource absent";
      const links = pool.links.map(link => resources?.label(link) ?? "Unavailable link");
      return [pool.name, resourceAmount(pool), pool.source, pool.note, ...links].filter(Boolean).join("\n");
    }
    return entry === undefined ? "Default (override removed)" : JSON.stringify(entry, null, 2);
  };
  return <div className="mt-2 max-h-64 overflow-auto"><table className="w-full text-left">
    <caption className="text-left font-medium">{caption}</caption>
    <thead><tr><th scope="col" className="p-1">Field</th><th scope="col" className="p-1">{first}</th><th scope="col" className="p-1">{second}</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.field}><th scope="row" className="p-1 align-top">{isResourceField(row.field) ? "Resource" : row.field}</th><td className="p-1 align-top"><pre className="whitespace-pre-wrap break-all">{value(row.field, row.local)}</pre></td><td className="p-1 align-top"><pre className="whitespace-pre-wrap break-all">{value(row.field, row.saved)}</pre></td></tr>)}</tbody>
  </table></div>;
}
