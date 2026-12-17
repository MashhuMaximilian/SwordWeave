"use client";

import { Check, Minus, Pencil, Plus, X } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Markdown } from "@/components/ui/markdown";
import { consequenceJson } from "@/lib/character/consequences/json";
import { usePlaySession } from "@/lib/hooks/use-play-session";
import {
  getEffectivePlayState, getPlaySession, getPlaySessionAccountId, queuePlayChanges,
  type PlaySessionSnapshot,
} from "@/lib/play-state/client-sync";
import { resolveResourceLink, type ResourceTarget } from "@/lib/play-state/resource-links";
import {
  parseResource, readResources, resourceAmount, resourceChange, resourceControl, resourceField, type PlayResource,
} from "@/lib/play-state/resources";
import { ResourceEditor } from "./resource-editor";
import { ResourceHelp } from "./resource-help";
import { LinkedResourceContext, LinkedResources } from "./linked-resources";
import "./resource-tracker.css";

type Tracker = {
  resources: PlayResource[];
  targets: Map<string, ResourceTarget>;
  linked: Map<string, { resource: PlayResource; units: number[] }[]>;
  edit: (resource: PlayResource | null) => void;
  adjust: (resource: PlayResource, current: number) => string | null;
  disabled: boolean;
};
const Context = createContext<Tracker | null>(null);
const canChange = (session: PlaySessionSnapshot) =>
  session.ready && !["conflict", "legacy", "error", "loading"].includes(session.status);

export function CharacterResources({ id, enabled, children }: { id: string; enabled: boolean; children: ReactNode }) {
  const { session, accountId } = usePlaySession("CHARACTER", id, undefined, undefined, { enabled });
  return <ResourceScope kind="CHARACTER" id={id} session={session} accountId={accountId}>{children}</ResourceScope>;
}

/** One pool per local UUID on this play copy. All links point here, including
 * repeated supply paths. A sheet's active, authoritative session owns every edit. */
export function ResourceScope({ kind, id, accountId, session, targets = session.resourceTargets ?? [], children }: {
  kind: "CHARACTER" | "MONSTER_PLAY_COPY"; id: string; accountId: string | null;
  session: PlaySessionSnapshot; targets?: ResourceTarget[]; children: ReactNode;
}) {
  const scope = `${accountId}:${kind}:${id}`;
  const [editor, setEditor] = useState<{ scope: string; resource: PlayResource | null } | null>(null);
  const ready = !!accountId && accountId === getPlaySessionAccountId() && session.ready;
  const resources = ready ? readResources(getEffectivePlayState(kind, id).overrides) : [];
  const available = new Map(targets.map(target => [target.key, target]));
  const linked: Tracker["linked"] = new Map();
  for (const resource of resources) {
    for (const link of resource.links) {
      const match = resolveResourceLink(available, link);
      if (!match) continue;
      const list = linked.get(match.key) ?? [];
      let entry = list.find(existing => existing.resource.id === resource.id);
      if (!entry) {
        entry = { resource, units: [] };
        list.push(entry);
        linked.set(match.key, list);
      }
      if (match.unit) entry.units.push(match.unit);
    }
  }
  function change(previous: PlayResource | null, next: PlayResource | null): string | null {
    if (!accountId || getPlaySessionAccountId() !== accountId || !canChange(getPlaySession(kind, id))) {
      return "Check your signed-in account and saved session before editing.";
    }
    const field = resourceField((previous ?? next)!.id);
    const latest = parseResource(field, getEffectivePlayState(kind, id).overrides[field]);
    if (consequenceJson(previous) !== consequenceJson(latest)) {
      return "This resource changed while you were editing. Check its latest value before trying again.";
    }
    try {
      queuePlayChanges(kind, id, [next ? resourceChange(next) : { field, value: null }], "manual");
      return null;
    } catch (issue) {
      return issue instanceof Error ? issue.message : "The resource could not be saved.";
    }
  }
  const disabled = !canChange(session);
  const tracker: Tracker | null = ready ? {
    resources, targets: available, linked, disabled,
    edit: resource => setEditor({ scope, resource }),
    adjust: (resource, current) => change(resource, { ...resource, current }),
  } : null;
  return <Context.Provider value={tracker}>
    <LinkedResourceContext.Provider value={tracker ? {
      label: link => resolveResourceLink(available, link)?.label,
      render: (targetKey, adjustOnly) => linked.has(targetKey)
        ? <Shortcuts targetKey={targetKey} tracker={tracker} adjustOnly={!!adjustOnly} /> : null,
      // The global modal stack lives outside the sheet tree. Subscribe to the
      // same scoped session there, never copy the resource value into a preview.
      preview: targetKey => kind === "CHARACTER" && linked.has(targetKey)
        ? <CharacterResources id={id} enabled><LinkedResources targetKey={targetKey} adjustOnly /></CharacterResources> : null,
    } : null}>
      {children}
    </LinkedResourceContext.Provider>
    {ready && editor?.scope === scope && <ResourceEditor initial={editor.resource} targets={available}
      onClose={() => setEditor(null)} change={change} disabled={disabled} />}
  </Context.Provider>;
}

function Stepper({ resource, tracker, compact = false, label = resource.name, adjustOnly = false }: {
  resource: PlayResource; tracker: Tracker; compact?: boolean; label?: string; adjustOnly?: boolean;
}) {
  const [draft, setDraft] = useState<{ original: PlayResource; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { current, maximum } = resource;
  const limit = maximum ?? Number.MAX_SAFE_INTEGER;
  const disabled = tracker.disabled;
  const set = (next: number) => {
    const problem = tracker.adjust(draft?.original ?? resource, next);
    setError(problem);
    if (!problem) setDraft(null);
  };
  const cancel = () => { setDraft(null); setError(null); };
  const style = compact ? "number" : resourceControl(maximum);
  const value = <span className="sw-resource-count" aria-live="polite" aria-atomic="true">{resourceAmount(resource)}</span>;
  return <div className="sw-resource-controls" role="group" aria-label={`${label} remaining${maximum !== undefined ? ` out of ${maximum}` : ""}`}>
    {style === "checkbox" ? <>
      <label className="sw-resource-checkbox"><input type="checkbox" checked={current === 1} disabled={disabled}
        aria-label={`${label} available`} onChange={event => set(event.target.checked ? 1 : 0)} />{value}</label>
    </> : style === "circles" ? <>
      <div className="sw-resource-circles">
        {Array.from({ length: maximum! }, (_, index) => {
          const n = index + 1;
          const next = n === current ? n - 1 : n;
          return <button type="button" key={n} aria-label={`Set ${label} to ${next} of ${maximum}`}
            title={`Set to ${next}`} aria-pressed={n <= current} disabled={disabled} onClick={() => set(next)}>
            <span aria-hidden="true" />
          </button>;
        })}
      </div>
      {value}
    </> : <>
      {!draft && <button className="v12-metal-button sw-resource-icon" type="button" disabled={disabled || current === 0}
        aria-label={`Spend one ${label}`} onClick={() => set(current - 1)}><Minus size={15} aria-hidden="true" /></button>}
      {adjustOnly ? <span>{label} {value}</span> : compact ?
        <button type="button" className="sw-resource-name" disabled={disabled} onClick={() => tracker.edit(resource)}>
          {label} {value}
        </button>
        : <form className="sw-resource-number" onSubmit={event => { event.preventDefault(); if (draft) set(Number(draft.text)); }}>
          <input type="number" inputMode="numeric" min={0} max={limit} step={1} required disabled={disabled}
            aria-label={`Current ${label}`} value={draft?.text ?? current}
            onChange={event => setDraft({ text: event.target.value, original: draft?.original ?? resource })}
            onKeyDown={event => { if (draft && event.key === "Escape") { event.stopPropagation(); cancel(); } }} />
          {maximum !== undefined && <span>/ {maximum}</span>}
          {draft && <>
            <button type="submit" className="v12-metal-button sw-resource-icon" disabled={disabled} aria-label={`Apply ${label} value`}><Check size={16} aria-hidden="true" /></button>
            <button type="button" className="v12-metal-button sw-resource-icon" onClick={cancel} aria-label={`Cancel ${label} correction`}><X size={15} aria-hidden="true" /></button>
          </>}
        </form>}
      {!draft && <button className="v12-metal-button sw-resource-icon" type="button" disabled={disabled || current >= limit}
        aria-label={`Add one ${label}`} onClick={() => set(current + 1)}><Plus size={15} aria-hidden="true" /></button>}
    </>}
    {error && <span role="alert">{error}</span>}
  </div>;
}

function Shortcuts({ targetKey, tracker, adjustOnly }: { targetKey: string; tracker: Tracker; adjustOnly: boolean }) {
  const entries = tracker.linked.get(targetKey);
  if (!entries?.length) return null;
  return <div className="sw-resource-shortcuts" onClick={event => event.stopPropagation()}>
    {entries.map(({ resource, units }) => <Stepper key={resource.id} resource={resource} tracker={tracker} compact adjustOnly={adjustOnly}
      label={units.length ? `${resource.name} · copy ${units.join(", ")}` : resource.name} />)}
  </div>;
}

export function ResourceDrawer() {
  const tracker = useContext(Context);
  if (!tracker) return null;
  const { resources, disabled, targets, edit } = tracker;
  return <section className="sw-custom-resources" aria-label="Custom resources">
    <div className="sw-resource-command">
      {!!resources.length && <h3>Custom resources</h3>}
      <button type="button" className="v12-metal-button" disabled={disabled} onClick={() => edit(null)}>
        <Plus size={15} aria-hidden="true" /> Add resource
      </button>
      <ResourceHelp />
    </div>
    {disabled && <p role="status">Check the saved session in the sheet header before changing resources.</p>}
    {!!resources.length && <div className="sw-resource-list">
      {resources.map(resource => {
        const labels = resource.links.map(link => resolveResourceLink(targets, link)?.label);
        const missing = labels.filter(label => !label).length;
        return <article className="sw-resource-row" key={resource.id}>
          <div className="sw-resource-identity">
            <button type="button" className="sw-resource-name" aria-label={`Edit ${resource.name}`}
              disabled={disabled} onClick={() => edit(resource)}>
              {resource.name} <Pencil size={14} aria-hidden="true" />
            </button>
            {resource.source && <small>{resource.source}</small>}
            {resource.links.map(link => resolveResourceLink(targets, link)).filter(match => match?.unit)
              .map(match => <small key={`${match!.key}:${match!.unit}`}>{match!.label}</small>)}
            {missing > 0 && <small data-missing>{missing} unavailable {missing === 1 ? "link" : "links"} · edit to relink</small>}
          </div>
          <Stepper resource={resource} tracker={tracker} />
          {(resource.note || labels.some(Boolean)) && <details>
            <summary>{resource.note ? "Notes" : "Linked pieces"}{resource.note && labels.some(Boolean) ? " and linked pieces" : ""}</summary>
            {resource.note && <Markdown>{resource.note}</Markdown>}
            {labels.some(Boolean) && <p>{labels.filter(Boolean).join(" · ")}</p>}
          </details>}
        </article>;
      })}
    </div>}
  </section>;
}
