"use client";
import {useAccount} from "@/components/account/account-provider";
import { EntityTypeIcon } from "@/components/icons/entity-type-icon";


// =============================================================================
// CreationsClient — filterable table of the signed-in user's authored entries.
// Filters: type (all / primitive / effect / capability / template / item / character)
//          status (all / draft = isPublic=false)
//          view  (GRID | LIST — P5R-6 added the LIST toggle)
//
// Renders as a stack of filter chips on mobile, with the result set as a
// LibraryTable. Card click pushes a ModalStack entry showing a
// per-entity-type preview body — no separate "View" / "Add" buttons.
//
// The preview also includes a visibility selector (PRIVATE / FOLLOWERS_ONLY /
// PUBLIC). Changing visibility POSTs to /api/creations/visibility which
// creates / updates a `publications` row. There is no separate publish
// action — visibility IS the publish state, and version history becomes
// accessible to the matching audience as soon as the chip flips to
// PUBLIC or FOLLOWERS_ONLY.
// =============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Swords } from "lucide-react";
import { CatalogueViewToggle } from "@/components/library/catalogue-view-toggle";
import { EncounterArchive } from "@/components/encounters/encounter-archive";
import { MonsterTemplatePreview } from "@/components/monsters/monster-template-preview";
import { BestiaryFilterFields } from "@/components/monsters/bestiary-filter-fields";
import { useModalStack } from "@/components/ui/modal-stack";
import { CollectionsClient } from "@/components/collections/collections-client";
import "./creations-tabs.css";
import { LibraryTable } from "@/components/library/library-table";
import { ColumnSearchBar } from "@/components/library/column-search-bar";
import { useFilterSlot } from "@/components/layout/right-filter-panel";
import { useGlobalControls } from "@/components/layout/global-controls";
import { PreviewActions } from "@/components/preview/preview-shared";
import { visibilityLabel, type Visibility } from "@/components/library/visibility-select";
import { fetchArchivePage } from "./archive-action";
import type { ArchiveFilters } from "./archive-query";
type ArchivePage = Awaited<ReturnType<typeof fetchArchivePage>>;
import { cn } from "@/lib/utils";
import { authorDisplayUsername } from "@/lib/publishing/author-display";
import type { LibraryItem } from "@/lib/publishing/library-query";
import type { LibraryView } from "@/lib/preferences/library-prefs";

type TypeFilter =
  | "all"
  | "primitive"
  | "effect"
  | "capability"
  | "template"
  | "item"
  | "character"
  | "build"
  | "monster";
type CreationTab = "mechanics" | "heritages" | "characters" | "monsters" | "collections" | "encounters";
const TAB_TYPES: Record<CreationTab, TypeFilter[]> = {
  mechanics: ["primitive", "effect", "capability", "item"],
  heritages: ["template"],
  characters: ["character", "build"],
  monsters: ["monster"],
  collections: [],
  encounters: [],
};

interface CreationsClientProps {
  initialPage: ArchivePage;
  counts: Record<Exclude<TypeFilter, "all">, number>;
  initialEncounterCount: number;
  initialFilters: ArchiveFilters;
  currentUserInternalId: string | null;
}

const TYPE_CHIPS: Array<{ key: TypeFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "primitive", label: "Primitives" },
  { key: "effect", label: "Effects" },
  { key: "capability", label: "Capabilities" },
  { key: "template", label: "Heritage" },
  { key: "item", label: "Items" },
  { key: "character", label: "Characters" },
  { key: "build", label: "Builds" },
  { key: "monster", label: "Bestiary" },
];

// Map LibraryItem.targetType to TypeFilter.
const TARGET_TYPE_MAP: Record<string, TypeFilter> = {
  PRIMITIVE: "primitive",
  EFFECT: "effect",
  CAPABILITY: "capability",
  LINEAGE_TEMPLATE: "template",
  UPBRINGING_TEMPLATE: "template",
  MANIFEST_TEMPLATE: "template",
  ITEM: "item",
  CHARACTER: "character",
  MONSTER: "monster",
  BUILD_TEMPLATE: "build",
};

export function CreationsClient({
  initialPage,
  counts,
  initialFilters,
  initialEncounterCount,
  currentUserInternalId,
}: CreationsClientProps) {
  const {isGameMaster}=useAccount();
  const [filters, setFilters] = useState(initialFilters);
  const { type, tab, status, kind, visibility, search, collectionFilter, heritageKind } = filters;
  const { bestiaryNature, bestiaryRole, bestiaryOperation } = filters;
  const update = useCallback((patch: Partial<ArchiveFilters>) =>
    setFilters(current => ({ ...current, page: 1, ...patch })), []);
  const [reload, setReload] = useState(0);
  const [response, setResponse] = useState<{
    filters: ArchiveFilters; source: ArchivePage; reload: number; data?: ArchivePage;
  } | null>(null);
  const initial = filters === initialFilters && !reload;
  const latest = response?.filters === filters && response.source === initialPage && response.reload === reload;
  const page = initial ? initialPage : latest ? response.data : null;
  const pending = !initial && !latest;
  useEffect(() => {
    if (initial || tab === "collections" || tab === "encounters") return;
    let active = true;
    const timer = setTimeout(() => {
      void fetchArchivePage(filters).then(
        data => { if (active) setResponse({ filters, source: initialPage, reload, data }); },
        () => { if (active) setResponse({ filters, source: initialPage, reload }); },
      );
    }, search ? 220 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [filters, initial, initialPage, reload, search, tab]);
  const [encounterCount, setEncounterCount] = useState(initialEncounterCount);
  const tabListRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = tabListRef.current;
    const selected = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !selected || list.scrollWidth <= list.clientWidth) return;
    const left = list.scrollLeft + selected.getBoundingClientRect().left - list.getBoundingClientRect().left;
    list.scrollTo({ left: Math.max(0, left - (list.clientWidth - selected.offsetWidth) / 2) });
  }, [tab]);
  const [collectionRows,setCollectionRows]=useState<{id:string;name:string;system_kind:string|null}[]>([]);
  // LibraryTable supports both modes. This personal archive defaults to its
  // richer catalog grid. Resizing into a narrow screen switches to LIST so
  // the records remain readable without cramped two-column cards. Local state
  // only; /library/browse persists its own independent preference.
  const [view, setView] = useState<LibraryView>("GRID");
  // Lifted visibility map so optimistic updates from the preview modal
  // re-render the table without a refresh. Keyed by LibraryItem.id.
  // The previous implementation mutated `item.visibility` directly,
  // which didn't trigger a re-render of the table.
  const [visibilityById, setVisibilityById] = useState<
    Record<string, "PRIVATE" | "FOLLOWERS_ONLY" | "PUBLIC">
  >({});
  const items = useMemo(
    () =>
      (page?.items ?? []).map((item) => ({
        ...item,
        category:
          item.category?.toUpperCase().startsWith("USER:") ? null : item.category,
        visibility: visibilityById[item.id] ?? item.visibility ?? "PRIVATE",
      })),
    [page, visibilityById],
  );

  const router = useRouter();
  const stack = useModalStack();
  const { setFilterPanelOpen } = useGlobalControls();

  // The right-side filter panel shows advanced filter chips (type + status).
  // Search is in the column header for quick access.
  // Memoize the slot content so the panel doesn't see a new ref every render.
  const filterSlot = useMemo(
    () => (
      <div className="space-y-3">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
            Type
          </p>
          <div className="flex flex-wrap gap-1.5">
            {TYPE_CHIPS.filter(c => c.key === "all" || TAB_TYPES[tab].includes(c.key)).map((c) => {
              const active = type === c.key;
              const count = c.key === "all" ? TAB_TYPES[tab].reduce((n, key) => n + (key === "all" ? 0 : counts[key]), 0) : counts[c.key];
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => update({type: c.key})}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:border-primary",
                  )}
                >
                  {c.label}
                  {count > 0 ? (
                    <span className="ml-1 opacity-70">({count})</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
        {tab === "monsters" && <div className="sw-bestiary-filters">
          <BestiaryFilterFields values={{ bestiaryNature, bestiaryRole, bestiaryOperation }}
            onChange={(field, value) => update({ [field]: value || undefined })}/>
        </div>}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
            Status
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { key: "all", label: "All" },
                { key: "draft", label: "Drafts only" },
              ] as const
            ).map((c) => {
              const active = status === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => update({status: c.key})}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:border-primary",
                  )}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
        {/* Phase 9 follow-up: "Kind" filter chips slice the list by
            authorship origin. "Forks only" shows rows whose sourceOrigin
            starts with "fork:" (came from someone else's entity); the
            "Creations only" chip is the inverse. "All" passes both. */}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
            Kind
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { key: "all", label: "All" },
                { key: "fork", label: "Forks only" },
                { key: "creation", label: "Creations only" },
              ] as const
            ).map((c) => {
              const active = kind === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => update({kind: c.key})}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:border-primary",
                  )}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
        {/* Phase 9 follow-up: "Visibility" filter chips slice the list by
            the canonical publication audience. The "Drafts only" Status
            chip above covers PRIVATE; this group separates PUBLIC and
            FOLLOWERS_ONLY. */}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
            Visibility
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { key: "all", label: "All" },
                { key: "public", label: "Public" },
                { key: "followers", label: "Followers only" },
                { key: "private", label: "Private only" },
              ] as const
            ).map((c) => {
              const active = visibility === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => update({visibility: c.key})}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:border-primary",
                  )}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
        <p className="text-xs text-muted-foreground/80">
          Tip: cards open a preview modal. Click &quot;Open source page&quot; inside to
          visit the full canonical detail page.
        </p>
      </div>
    ),
    [tab, type, status, kind, visibility, counts, update, bestiaryNature, bestiaryRole, bestiaryOperation],
  );
  useFilterSlot(tab === "encounters" || tab === "collections" ? null : filterSlot);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      void fetch("/api/collections", { signal: controller.signal, cache: "no-store" })
        .then(r => r.json()).then(list => setCollectionRows(list.collections ?? [])).catch(() => {});
    };
    const changed = () => { load(); if (collectionFilter) setReload(n => n + 1); };
    load();
    window.addEventListener("sw-collections-changed", changed);
    return () => { controller.abort(); window.removeEventListener("sw-collections-changed", changed); };
  }, [collectionFilter]);
  const hasActiveFilters =
    (tab === "monsters" && Boolean(bestiaryNature || bestiaryRole || bestiaryOperation)) ||
    type !== "all" ||
    status !== "all" ||
    kind !== "all" ||
    visibility !== "all";

  const tabMeta: Record<CreationTab, { description: string; count: number }> = {
    mechanics: {
      description: "Rules, effects, capabilities, and equipment",
      count: counts.primitive + counts.effect + counts.capability + counts.item,
    },
    heritages: {
      description: "Lineages, upbringings, and manifests",
      count: counts.template,
    },
    characters: {
      description: "Character sheets and reusable builds",
      count: counts.character + counts.build,
    },
    monsters: {
      description: "Your Bestiary templates",
      count: counts.monster,
    },
    encounters: { description: "Private encounter preparations and saved runs", count: encounterCount },
    collections: {
      description: "Organize your creations into collections",
      count: collectionRows.length,
    },
  };

  const tabIcon = {
    mechanics: "GROUP_MECHANICS",
    heritages: "GROUP_HERITAGES",
    characters: "CHARACTER",
    monsters: "MONSTER",
    collections: "COLLECTION",
    encounters: "ENCOUNTER",
  } satisfies Record<CreationTab, string>;

  const mechanicIndexLabel: Record<TypeFilter, string> = {
    all: "Rules, effects, capabilities, and equipment",
    primitive: "Atomic rules and mechanical modifiers",
    effect: "Runtime effects and resolved states",
    capability: "Active and passive capability designs",
    item: "Equipment, weapons, and carried artifacts",
    template: "Heritage templates",
    character: "Living character sheets",
    build: "Reusable character builds",
    monster:"Bestiary templates",
  };

  return (
    <div className="v12-creations-browser">
      <div ref={tabListRef} role="tablist" aria-label="My creations" className="v12-creations-tabs v12-creations-tabs--with-collections">
        {([['mechanics', 'Mechanics'], ['heritages', 'Heritages'], ['characters', 'Characters'], ['monsters', 'Bestiary'], ['encounters', 'Encounters'], ['collections', 'Collections']] as const).filter(([key])=>isGameMaster||!["monsters","encounters"].includes(key)).map(([key, label]) => {
          const iconType = tabIcon[key];
          return (
            <button key={key} type="button" role="tab" aria-selected={tab === key}
              onClick={() => { update({tab: key, type: 'all'}); }}
              className={cn('v12-creations-tab', tab === key ? 'is-active' : '')}>
              {key === "encounters" ? <Swords size={20}/> : <EntityTypeIcon type={iconType}/>}
              <span>{label}</span>
              <b>{tabMeta[key].count}</b>
            </button>
          );
        })}
      </div>
      {tab === "encounters" ? <div role="tabpanel" aria-label="Encounters"><EncounterArchive onCount={setEncounterCount} /></div> : tab === "collections" ? (
        <div role="tabpanel" aria-label="Collections" className="v12-creations-collections-panel">
          <CollectionsClient embedded />
        </div>
      ) : <>
      {tab === "mechanics" && (
        <div role="group" aria-label="Mechanic kind" className="v12-creations-subtabs v12-creations-subtabs--mechanics">
          {([['all', 'All mechanics'], ['primitive', 'Primitives'], ['effect', 'Effects'], ['capability', 'Capabilities'], ['item', 'Items']] as const).map(([key, label]) => {
            const count = key === "all"
              ? tabMeta.mechanics.count
              : counts[key];
            return (
              <button key={key} type="button" aria-pressed={type === key} onClick={() => update({type: key})}
                className={cn('v12-creations-chip', type === key ? 'is-active' : '')}>
                <EntityTypeIcon type={key === "all" ? "GROUP_MECHANICS" : key}/><span>{label}</span><b>{count}</b>
              </button>
            );
          })}
        </div>
      )}
      {tab === "heritages" && (
        <div role="group" aria-label="Heritage kind" className="v12-creations-subtabs">
          {([['all', 'All heritages'], ['LINEAGE_TEMPLATE', 'Lineages'], ['MANIFEST_TEMPLATE', 'Manifests'], ['UPBRINGING_TEMPLATE', 'Upbringings']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={heritageKind === key} onClick={() => update({heritageKind: key})}
              className={cn('v12-creations-chip', heritageKind === key ? 'is-active' : '')}>
              <EntityTypeIcon type={key === "all" ? "GROUP_HERITAGES" : key}/><span>{label}</span>
            </button>
          ))}
        </div>
      )}
      <div className="v12-creations-toolbar">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <ColumnSearchBar
              search={search}
              onSearchChange={search => update({search})}
              onOpenFilters={() => setFilterPanelOpen(true)}
              hasActiveFilters={hasActiveFilters}
            />
          </div>
          <CatalogueViewToggle view={view} onChange={setView} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3"><Link href="/collections" className="text-sm text-primary">Manage collections</Link><select aria-label="Filter by collection" className="rounded border bg-background p-2 text-sm" value={collectionFilter} onChange={e=>update({collectionFilter: e.target.value})}><option value="">All collections</option>{collectionRows.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div className="v12-creations-index-head">
        <div>
          <span>Archive index</span>
          <strong>{tab === "mechanics" ? mechanicIndexLabel[type] : tabMeta[tab].description}</strong>
        </div>
        <p>
          <b>{page?.total}</b>
          <span>{page?.total === 1 ? "record" : "records"} in view</span>
        </p>
      </div>

      {pending ? <p role="status">Loading creations…</p> : !page ? (
        <p role="alert">Could not load your creations. <button type="button" onClick={() => setReload(n => n+1)}>Try again</button></p>
      ) : Object.values(counts).every(n => n === 0) ? (
        <div className="v12-creations-empty">
          <p className="text-sm font-medium text-muted-foreground">
            You haven&apos;t authored anything yet.
          </p>
          <p className="max-w-sm text-xs text-muted-foreground">
            Start by composing a primitive in the sandbox, or fork an existing
            entry from the library. Everything you create will appear here.
          </p>
        </div>
      ) : (
        <div className={cn("v12-catalogue-results", view === "GRID" ? "is-grid" : "is-list")}>
          <LibraryTable
            items={items}
            view={view}
            surface="catalogue"
            engagement={page.engagement}
            currentUserInternalId={currentUserInternalId}
            onSelect={(item) => {
              if(item.targetType==="MONSTER"){if(stack.canPush)stack.push({key:`creation:${item.id}`,label:item.name,category:"Monster",content:<MonsterTemplatePreview id={item.targetId} compact/>});return;}
              if (!stack.canPush) return;
              const isDraft = item.visibility === "PRIVATE";
              stack.push({
                key: `creation:${item.id}`,
                label: item.name,
                category: `${TARGET_TYPE_MAP[item.targetType] ?? "item"}${isDraft ? " · draft" : ""}`,
                content: (
                  <CreationPreview
                    item={item}
                    onDeleted={() => {
                      // After delete: close the modal stack and refresh
                      // the parent server tree so the card disappears.
                      stack.clear();
                      router.refresh();
                    }}
                    onEdit={() => {
                      // Close the preview modal BEFORE navigating, otherwise
                      // the modal stays open over the new sandbox page and
                      // the build drawer (which opens on the new page's
                      // initialEditing effect) appears behind the modal —
                      // the user sees nothing happen.
                      stack.clear();
                      const targetType = item.targetType;
                      if (targetType === "PRIMITIVE")
                        router.push(
                          `/atelier?build=primitive&edit=${item.targetId}&intent=load`,
                        );
                      else if (targetType === "EFFECT")
                        router.push(
                          `/atelier?build=effect&edit=${item.targetId}&intent=load`,
                        );
                      else if (targetType === "CAPABILITY")
                        router.push(
                          `/atelier?build=capability&edit=${item.targetId}&intent=load`,
                        );
                      else if (targetType === "ITEM")
                        router.push(
                          `/atelier?build=item&edit=${item.targetId}&intent=load`,
                        );
                      else if (
                        targetType === "LINEAGE_TEMPLATE" ||
                        targetType === "UPBRINGING_TEMPLATE" ||
                        targetType === "MANIFEST_TEMPLATE"
                      ) {
                        router.push(
                          `/atelier?build=heritage&edit=${item.targetId}&intent=load`,
                        );
                      } else if (targetType === "CHARACTER") {
                        router.push(
                          `/characters/${item.targetId}`,
                        );
                      } else if (targetType === "BUILD_TEMPLATE") {
                        // Builds have their own sandbox route at
                        // /sandbox/builds (not /sandbox/blueprint — that
                        // route is for heritage/items/monsters). Builds
                        // are a separate table (see db/schema/characters.ts)
                        // keyed by uuid; ?edit=<id> makes the page load
                        // the row into the BuildComposer with full
                        // capability-link hydration. Without this branch
                        // the user clicked Edit on a build and got a
                        // silent no-op (the URL was never built).
                        router.push(
                          `/sandbox/builds?edit=${item.targetId}&intent=load`,
                        );
                      }
                    }}
                    onVisibilityChange={async (vis) => {
                      // Capture the previous value BEFORE the optimistic
                      // update so the rollback below can restore it on
                      // failure. The previous implementation read from
                      // `prev[item.id]` inside the rollback, but by then
                      // `prev[item.id]` had already been overwritten with
                      // the new value, so the rollback was a no-op and
                      // failures left the UI showing the new (unsaved)
                      // chip state.
                      const previousVisibility: Visibility =
                        visibilityById[item.id] ??
                        item.visibility ??
                        "PRIVATE";
                      // Optimistic update — the local visibilityById map
                      // drives the re-render so the chip changes colour
                      // immediately. The previous version mutated
                      // `item.visibility` directly which React didn't see.
                      setVisibilityById((prev) => ({
                        ...prev,
                        [item.id]: vis,
                      }));
                      try {
                        const res = await fetch("/api/creations/visibility", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            targetType: item.targetType,
                            targetId: item.targetId,
                            visibility: vis,
                          }),
                        });
                        if (!res.ok) {
                          const data = await res.json().catch(() => ({}));
                          throw new Error(
                            data.error ?? `HTTP ${res.status}`,
                          );
                        }
                        // API success — refresh server data so the next
                        // render reflects any server-side defaults (e.g.
                        // re-fetching publication status). router.refresh
                        // is non-blocking; the optimistic state stays.
                        router.refresh();
                      } catch (e) {
                        // Roll back optimistic update to the captured
                        // previous value (not `prev[item.id]`, which has
                        // already been overwritten).
                        setVisibilityById((prev) => ({
                          ...prev,
                          [item.id]: previousVisibility,
                        }));
                        throw e;
                      }
                    }}
                  />
                ),
              });
            }}
            showClearFilters={false}
            emptyTitle="No creations match"
            emptyDescription="Adjust your type/status filters or search for a different name."
          />
          {page.pages > 1 && <nav aria-label="Archive pages" className="flex items-center justify-center gap-3 py-4">
            <button type="button" className="v12-metal-button" disabled={page.page <= 1} onClick={() => update({page: page.page-1})}>Previous</button>
            <span aria-live="polite">{page.page} / {page.pages}</span>
            <button type="button" className="v12-metal-button" disabled={page.page >= page.pages} onClick={() => update({page: page.page+1})}>Next</button>
          </nav>}
        </div>
      )}
      </>}
    </div>
  );
}

// -----------------------------------------------------------------------------
// CreationPreview — body for the modal stack entry. Shows the row's key fields
// and offers "Edit in sandbox" / "Open source page" / "View fork history".
// -----------------------------------------------------------------------------

function CreationPreview({
  item,
  onEdit,
  onVisibilityChange,
  onDeleted,
}: {
  item: LibraryItem;
  onEdit: () => void;
  onVisibilityChange?: (vis: "PRIVATE" | "FOLLOWERS_ONLY" | "PUBLIC") => void;
  /**
   * Called after a successful delete so the parent can refresh / close
   * the modal. Without this, the deleted card would still show until
   * a manual reload.
   */
  onDeleted?: () => void;
}) {
  // Visibility IS the publish state. PRIVATE = only me. FOLLOWERS_ONLY = me
  // and my followers (creates a publication row). PUBLIC = everyone (creates
  // a publication row). There is no separate "publish" action — changing
  // visibility in the modal is itself the publish. The visibility API
  // (/api/creations/visibility) creates/updates the publications row
  // synchronously so the version history page sees a publication as soon
  // as the chip flips to PUBLIC or FOLLOWERS_ONLY.
  //
  // `liveVisibility` mirrors the user's most recent chip click so the
  // Delete-button gate updates immediately. Without it, `canDelete` would
  // read the stale `item.visibility` captured when the modal opened and
  // the "Unpublish to delete" placeholder would stay visible until refresh.
  const [liveVisibility, setLiveVisibility] = useState<Visibility>(
    (item.visibility ?? "PRIVATE") as Visibility,
  );
  // Delete is only safe when nothing is published. With our model that
  // means visibility must be PRIVATE — any publication row (PUBLIC or
  // FOLLOWERS_ONLY) blocks deletion since other people may have slotted
  // it into their builds and pinned that version.
  const canDelete = liveVisibility === "PRIVATE";

  async function handleDelete() {
    const res = await fetch("/api/creations/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: item.targetType,
        targetId: item.targetId,
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? `HTTP ${res.status}`);
    }
    // PreviewActions closes its own confirm dialog on success; fire
    // onDeleted so the parent refreshes + closes its own modal.
    onDeleted?.();
  }

  // Visibility IS the publish action. There is no separate "publish" button
  // in this modal — the visibility chip on the left is the only thing that
  // creates / removes a publication row (see /api/creations/visibility).
  // PRIVATE → no publication row. FOLLOWERS_ONLY / PUBLIC → publication row
  // visible to the right audience.

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-border bg-card p-3">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          {TARGET_TYPE_MAP[item.targetType] ?? item.targetType}
          {item.publishedAt ? " · published" : " · draft"}
        </p>
        <h3 className="font-display text-xl font-semibold">{item.name}</h3>
        {item.description ? (
          <p className="mt-1 line-clamp-3 text-sm text-muted-foreground">
            {item.description.length > 140
              ? `${item.description.slice(0, 140)}…`
              : item.description}
          </p>
        ) : null}
      </div>

      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <dt className="uppercase text-muted-foreground">Type</dt>
          <dd>{item.targetType}</dd>
        </div>
        <div>
          <dt className="uppercase text-muted-foreground">Visibility</dt>
          <dd>{visibilityLabel(liveVisibility)}</dd>
        </div>
        {authorDisplayUsername(item) ? (
          <div>
            <dt className="uppercase text-muted-foreground">Author</dt>
            {/* Phase 9 follow-up: mask admin authors via unified helper. */}
            <dd>{authorDisplayUsername(item) ?? "System"}</dd>
          </div>
        ) : null}
      </dl>

      {/* Unified action bar — identical to the library / atelier previews.
          Edit · Source · Versions in a 3-col grid, plus a full-width Delete
          (gated on PRIVATE visibility) with its own confirm dialog. */}
      <PreviewActions
        onEdit={onEdit}
        openSourceHref={`/library/item/${item.id}`}
        versionHistoryHref={`/library/item/${item.id}/versions`}
        onDelete={handleDelete}
        deletable={Boolean(onDeleted)}
        canDelete={canDelete}
        visibility={liveVisibility}
        {...(onVisibilityChange
          ? {
              onVisibilityChange: (next: Visibility) => {
                setLiveVisibility(next);
                void Promise.resolve(onVisibilityChange(next)).catch(() => {
                  setLiveVisibility((item.visibility ?? "PRIVATE") as Visibility);
                });
              },
            }
          : {})}
      />
    </div>
  );
}
