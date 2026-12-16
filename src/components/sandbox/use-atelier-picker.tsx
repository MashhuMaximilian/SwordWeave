"use client";
import { createContext, useState, useMemo, useEffect, useRef } from "react";
import type { LibraryToolbarState } from "@/components/library/library-toolbar";
import type { LibraryItem, LibraryResult } from "@/lib/publishing/library-query";
import type { AtelierEntry } from "@/lib/sandbox/atelier-entry";

export const AtelierSelection = createContext<((entry:AtelierEntry)=>void)|null>(null);
const pageSize = 24;
export function atelierQuery(state:LibraryToolbarState) {
  const {typeFilter, author, view: _view, ...filters} = state;
  const query = new URLSearchParams({limit:String(pageSize)});
  if (typeFilter === "GROUP_MECHANICS") query.set("atelierGroup","mechanics");
  else if (typeFilter === "GROUP_HERITAGES") query.set("atelierGroup","heritages");
  else if (typeFilter === "ALL") query.set("atelierGroup","all");
  else query.set("targetType",typeFilter);
  if (author.trim()) query.set("authorUsername",author.trim());
  for (const [key,value] of Object.entries(filters)) {
    if (value === true) query.set(key,"1");
    else if (typeof value === "string" && value.trim() && !(key === "visibility" && value === "ANY")) query.set(key,value.trim());
  }
  return query.toString();
}

function mergeRows<T extends {id:string|number}>(old:T[], next:T[]) {
  if (!next.length) return old;
  const index = new Map(old.map(row=>[row.id,row]));
  for (const row of next) index.set(row.id,row);
  return [...index.values()];
}

// The workspace owns selected definitions independently of the current
// result page. Never drop slots when another tab, sort or page is selected.
export function mergeAtelierEntry(old:AtelierEntry, next:AtelierEntry):AtelierEntry {
  return {
    primitives:mergeRows(old.primitives,next.primitives),
    effects:mergeRows(old.effects,next.effects),
    capabilities:mergeRows(old.capabilities,next.capabilities),
    heritage:mergeRows(old.heritage,next.heritage),
    items:mergeRows(old.items,next.items),
    versionMap:{...old.versionMap,...next.versionMap},
  };
}

export function useAtelierPicker(state:LibraryToolbarState, remember:(entry:AtelierEntry)=>void) {
  const [revision, setRevision] = useState(0);
  const query = atelierQuery(state);
  const key = query + "|" + revision;
  const [cursor,setCursor] = useState({key,offset:0});
  const offset = cursor.key === key ? cursor.offset : 0;
  const [page,setPage] = useState<(LibraryResult & {key:string})|null>(null);
  const [failure,setFailure] = useState("");
  const [detailError,setDetailError] = useState("");
  const [pending,setPending] = useState<LibraryItem|null>(null);
  const [ready,setReady] = useState<LibraryItem|null>(null);
  const active = useRef<AbortController|null>(null);
  const pageKey = key + ":" + offset;
  const [lastPage,setLastPage] = useState(pageKey);
  if (lastPage !== pageKey) {
    setLastPage(pageKey);
    if (cursor.key !== key) setCursor({key,offset:0});
    setFailure("");
    setDetailError("");
    setPending(null);
    setReady(null);
  }
  const visible = page?.key === key && page.offset === offset ? page : null;
  useEffect(()=>{
    const refresh = () => setRevision(n=>n+1);
    window.addEventListener("sw-sandbox-saved",refresh);
    window.addEventListener("sw:library-changed",refresh);
    return ()=>{
      window.removeEventListener("sw-sandbox-saved",refresh);
      window.removeEventListener("sw:library-changed",refresh);
    };
  },[]);
  useEffect(()=>{
    const ctrl = new AbortController();
    const timer = window.setTimeout(async()=>{
      try {
        const response = await fetch(`/api/library?${query}&offset=${offset}`, {signal:ctrl.signal,cache:"no-store"});
        if (!response.ok) throw new Error();
        const result = await response.json() as LibraryResult;
        if (!ctrl.signal.aborted) setPage({...result,key});
      } catch {
        if (!ctrl.signal.aborted) setFailure("Could not load this page. Try again or narrow the search.");
      }
    },180);
    return ()=>{window.clearTimeout(timer);ctrl.abort();active.current?.abort();};
  },[key,query,offset]);

  async function select(item:LibraryItem) {
    active.current?.abort();
    const ctrl = new AbortController();
    active.current = ctrl;
    setDetailError("");
    setPending(item);
    const kind = item.targetType.endsWith("_TEMPLATE") ? "heritage" : item.targetType.toLowerCase();
    try {
      const response = await fetch(`/api/atelier/entry?${new URLSearchParams({kind,id:item.targetId})}`,{signal:ctrl.signal,cache:"no-store"});
      if (!response.ok) throw new Error();
      const entry = await response.json() as AtelierEntry;
      if (ctrl.signal.aborted) return;
      remember(entry);
      setReady(item);
    } catch {
      if (!ctrl.signal.aborted) setDetailError("This entry is unavailable. Try another entry or refresh the list.");
    } finally { if (!ctrl.signal.aborted) setPending(null); }
  }
  const engagement = useMemo(()=>({
    reactions:Object.fromEntries((visible?.items ?? []).map(item=>[item.id,item.viewerReaction ?? null])),
    following:Object.fromEntries((visible?.items ?? []).map(item=>[item.authorId ?? "",Boolean(item.viewerFollowing)])),
  }),[visible]);
  const controls = <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" aria-live="polite">
    {failure ? <><span role="alert">{failure}</span><button type="button" onClick={()=>setRevision(n=>n+1)}>Retry</button></> :
      !visible ? "Loading entries…" : <>
        {visible.total > pageSize && <button className="v12-metal-button v12-metal-button--compact" type="button" disabled={!offset} onClick={()=>setCursor({key,offset:Math.max(0,offset-pageSize)})}>Previous</button>}
        <span>{visible.total ? `${offset+1}–${offset+visible.items.length} of ${visible.total}` : "0 entries"}</span>
        {visible.total > pageSize && <button className="v12-metal-button v12-metal-button--compact" type="button" disabled={offset+pageSize>=visible.total} onClick={()=>setCursor({key,offset:offset+pageSize})}>Next</button>}
      </>}
    {pending && <span>Opening {pending.name}…</span>}
    {detailError && <span role="alert">{detailError}</span>}
  </div>;
  return {select,ready,setReady,engagement,controls,items:visible?.items,offset};
}
