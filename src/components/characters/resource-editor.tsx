"use client";

import { Check, Link2, Search, Trash2, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { InstrumentDialogFrame } from "@/components/ui/instrument-dialog";
import { MarkdownEditor } from "@/components/ui/markdown-editor";
import { browserUuid } from "@/lib/browser-uuid";
import { resolveResourceLink, resourceLink, type ResourceTarget } from "@/lib/play-state/resource-links";
import { resourceLimits, resourceValueSchema, type PlayResource } from "@/lib/play-state/resources";
import { ResourceWarning } from "./resource-help";

type Targets = ReadonlyMap<string, ResourceTarget>;

function LinkChoice({ target, links, toggle, duplicate }: {
  target: ResourceTarget; links: string[]; toggle: (key: string) => void; duplicate: boolean;
}) {
  const [copy, setCopy] = useState("1");
  const count = target.quantity ?? 1;
  const unit = Number(copy);
  const key = resourceLink(target, unit);
  const checked = links.includes(key);
  const invalid = unit < 1 || unit > count || !Number.isSafeInteger(unit);
  const [kind, id, version] = target.key.split(":");
  return <div className="sw-resource-choice">
    <label>
      <input type="checkbox" checked={checked} disabled={invalid || (!checked && links.length >= resourceLimits.links)} onChange={() => toggle(key)} />
      <span>{target.name}<small>{kind}{duplicate ? ` · ${(version || id)?.slice(0, 8)}` : ""}</small></span>
    </label>
    {count > 1 && <label>Copy
      <input type="number" inputMode="numeric" min={1} max={count} step={1} aria-label={`Copy number for ${target.name}`}
        value={copy} onChange={event => setCopy(event.target.value)} />
      of {count}
    </label>}
  </div>;
}

function LinkPicker({ targets, links, update }: { targets: Targets; links: string[]; update: (next: string[]) => void }) {
  const [query, setQuery] = useState("");
  const names = new Set<string>(), repeated = new Set<string>();
  const choices = [...targets.values()].filter(target => {
    if (names.has(target.name)) repeated.add(target.name);
    names.add(target.name);
    return `${target.key.split(":")[0]} ${target.name}`.toLowerCase().includes(query.trim().toLowerCase());
  }).sort((a, b) => a.name.localeCompare(b.name));
  const toggle = (link: string) => update(links.includes(link) ? links.filter(entry => entry !== link) : [...links, link]);
  return <fieldset className="sw-resource-links">
    <legend><Link2 size={16} aria-hidden="true" /> Linked pieces <small>Optional</small></legend>
    {links.length > 0 && <div className="sw-resource-selections">{links.map((link, index) => {
      const match = resolveResourceLink(targets, link);
      const label = match?.label ?? `Unavailable ${link.split(":")[0]} · ${index + 1}`;
      return <button type="button" key={link} className="v12-metal-button" data-missing={!match || undefined}
        onClick={() => toggle(link)} aria-label={`Unlink ${label}`}>{label} <X size={14} aria-hidden="true" /></button>;
    })}</div>}
    {targets.size > 0 ? <>
      <p>One counter can serve several abilities. For separate charges, give each item copy its own counter.</p>
      <label className="sw-resource-search"><Search size={16} aria-hidden="true" />
        <input type="search" aria-label="Find pieces to link" value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a primitive, capability, effect or item" />
      </label>
      <div className="sw-resource-choices">{choices.map(target => <LinkChoice key={target.key} target={target} links={links} toggle={toggle} duplicate={repeated.has(target.name)} />)}
        {!choices.length && <p>No matching pieces on this sheet.</p>}
      </div>
      {links.length === resourceLimits.links && <p role="status">All {resourceLimits.links} links are in use. Unlink a piece to choose another.</p>}
    </> : <p>When this sheet has abilities or items, you can link them here.</p>}
  </fieldset>;
}

export function ResourceEditor({ initial, targets, onClose, change, disabled }: {
  initial: PlayResource | null; targets: Targets; onClose: () => void;
  change: (previous: PlayResource | null, next: PlayResource | null) => string | null;
  disabled: boolean;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [current, setCurrent] = useState(String(initial?.current ?? 0));
  const [maximum, setMaximum] = useState(initial?.maximum === undefined ? "" : String(initial.maximum));
  const [source, setSource] = useState(initial?.source ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [links, setLinks] = useState(initial?.links ?? []);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const titleId = useId(), noteId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    first.current?.focus({ preventScroll: true });
    return () => element.close();
  }, []);
  const commit = (next: PlayResource | null) => {
    const problem = change(initial, next);
    if (problem) setError(problem);
    else onClose();
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || removing) return;
    if (!name.trim()) return setError("Give the resource a name.");
    const value = resourceValueSchema.safeParse({
      name: name.trim(), current: current ? Number(current) : NaN,
      ...(maximum ? { maximum: Number(maximum) } : {}),
      ...(source.trim() ? { source: source.trim() } : {}),
      ...(note.trim() ? { note } : {}), links,
    });
    if (!value.success) return setError("Use whole numbers from zero to the maximum. Leave the maximum blank for no limit.");
    commit({ ...value.data, id: initial?.id ?? browserUuid() });
  }
  return createPortal(<dialog className="sw-resource-dialog" ref={dialog} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={event => event.stopPropagation()}>
    <InstrumentDialogFrame titleId={titleId} title={initial ? "Edit resource" : "Add resource"}
      kicker="Play sheet · Manual tracking" onClose={onClose}>
      <form className="sw-resource-form" onSubmit={submit}>
        {!initial && <ResourceWarning />}
        <div className="sw-resource-basics">
          <label>Name<input ref={first} required maxLength={resourceLimits.name} value={name} onChange={event => setName(event.target.value)} placeholder="Prepared seals" /></label>
          <label>Current<input required type="number" inputMode="numeric" min={0} step={1} max={maximum || Number.MAX_SAFE_INTEGER}
            value={current} onChange={event => setCurrent(event.target.value)} /></label>
          <label>Maximum<input type="number" inputMode="numeric" min={0} step={1} max={Number.MAX_SAFE_INTEGER} placeholder="No limit"
            value={maximum} onChange={event => setMaximum(event.target.value)} /></label>
        </div>
        <p>Change the current value here to correct a mistake. Using an ability or resting never changes this counter automatically.</p>
        <label>Source <small>Optional</small><input maxLength={resourceLimits.source} value={source} onChange={event => setSource(event.target.value)} placeholder="Where the resource comes from" /></label>
        <div>
          <label htmlFor={noteId}>Gain, spending and recovery <small>Optional</small></label>
          <MarkdownEditor id={noteId} rows={2} maxLength={resourceLimits.note} value={note} onChange={setNote}
            placeholder="Prepare each seal with fresh wax. Break one to close a door." />
        </div>
        <LinkPicker targets={targets} links={links} update={setLinks} />
        <div className="sw-resource-footer">
          {disabled && <p role="alert">Resolve the saved session issue before editing this resource.</p>}
          {error && <p role="alert">{error}</p>}
          {removing && initial ? <>
            <p>Remove {initial.name} and its links? Linked pieces stay on this sheet.</p>
            <button type="button" className="v12-metal-button" onClick={() => setRemoving(false)}>Keep resource</button>
            <button type="button" className="v12-metal-button" disabled={disabled} onClick={() => commit(null)}>Confirm removal</button>
          </> : <>
            {initial && <button type="button" className="v12-metal-button sw-resource-delete" onClick={() => setRemoving(true)}>
              <Trash2 size={15} aria-hidden="true" /> Remove
            </button>}
            <button type="button" className="v12-metal-button" onClick={onClose}>Cancel</button>
            <button type="submit" className="v12-metal-button" disabled={disabled}>
              <Check size={16} aria-hidden="true" /> {initial ? "Save changes" : "Add resource"}
            </button>
          </>}
        </div>
      </form>
    </InstrumentDialogFrame>
  </dialog>, document.body);
}
