"use client";
import { EntityTypeIcon } from "@/components/icons/entity-type-icon";
import { AtelierExperimentScope, useAtelierDraftRecovery, useAtelierExperiment } from "./atelier-experiment";

import { useAppAuth } from "@/components/auth/app-auth-provider";
import { readCreationReturn,setCreationReturnResult } from "@/lib/character/creation-return/model";

// /atelier — unified sandbox client.
//
// One route, one 3-column layout (library / build / preview), with a
// single source browser for the Library corpus:
//   Mechanics:  primitive | effect | capability
//   Heritage:   template (race / background / archetype)
//   Items:      item
//   Monsters:   creature template, abilities and sheet preview
//
// This merges the previous grammar-sandbox-client (primitive/effect/
// capability) and blueprint-sandbox-client (template/item/monster) into a
// single client so the page shares one SandboxLayout, one dirty-guard, one
// dispatch pipeline, and one mobile split behaviour.
//
// Build surface contract:
//   - The middle workspace owns library load/edit actions.
//   - Split mode may focus its inline Build tab after a load.
//   - The persistent Build & Preview drawer opens only from its FAB action.

import {useAccount} from "@/components/account/account-provider";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useModalStack } from "@/components/ui/modal-stack";
import { useCharacterModal } from "@/components/character-modal/character-modal-store";
import { buildSandboxUrl } from "@/lib/publishing/fork-target";
import { SandboxLayout } from "./sandbox-layout";
import { PrimitiveForm } from "./primitive-form";
import { EffectForm } from "./effect-form";
import { EffectFormPreview } from "./effect-form-preview";
import { CapabilityForm } from "./capability-form";
import { CapabilityFormPreview } from "./capability-form-preview";
import { HeritageForm } from "./heritage-form";
import { HeritageFormPreview } from "./heritage-form-preview";
import { MonsterWorkbench } from "@/components/monsters/monster-workbench";
import { MonsterSheetPreview } from "@/components/monsters/monster-template-preview";
import { AtelierMonsterLibrary } from "./atelier-monster-library";
import { ItemForm } from "./item-form";
import { ItemFormPreview } from "./item-form-preview";
import { DataQualityPanel } from "@/components/atelier/data-quality-panel";
import { GrammarLibrary } from "./grammar-library";
import { HeritageLibrary } from "./heritage-library";
import { isNavigationApproved } from "@/components/character-modal/character-modal-store";
import { UnsavedChangesModal } from "./unsaved-changes-modal";
import { useGlobalControls } from "@/components/layout/global-controls";
import { EntityPreview } from "@/components/preview/entity-preview";
import type { SandboxPreviewItem } from "@/components/library/library-item-preview";
import { useIsDark } from "@/lib/hooks/use-is-dark";
import { PhoneTypeChoices } from "@/components/library/phone-type-choices";
import { IconDisplay } from "@/components/icons/icon-display";
import type { AtelierEntry } from "@/lib/sandbox/atelier-entry";
import { AtelierSelection, mergeAtelierEntry } from "./use-atelier-picker";
import type { SaveIntent } from "@/lib/publishing/save-intent";
import { PrimitiveFormPreview } from "./primitive-form-preview";
import type { ModifierDraft, PrimitiveFormState } from "./primitive-form-preview";
import { useDrawerSlot } from "@/components/layout/build-preview-drawer";
import { cn } from "@/lib/utils";

export type AtelierTab =
  | "mechanics"
  | "heritage"
  | "item"
  | "monster";

// Concrete library entity kinds (used for load/select; the Mechanics tab
// groups primitive/effect/capability under one tab).
export type AtelierEntityKind =
  | "primitive"
  | "effect"
  | "capability"
  | "heritage"
  | "item";

// Map a concrete entity kind to its tab (Mechanics groups the three
// mechanics kinds under one tab).
function tabForKind(kind: AtelierEntityKind): AtelierTab {
  if (kind === "primitive" || kind === "effect" || kind === "capability")
    return "mechanics";
  return kind;
}

// The concrete `build` value to put in the URL for a kind — matches the
// proven deep-link format (?build=primitive&edit=…&intent=load) used by the
// working Codex/Creations flows. The Atelier tab is a library filter, but the
// URL must carry a concrete build so the server + form resolve it correctly.
function concreteBuildForKind(kind: AtelierEntityKind): string {
  switch (kind) {
    case "primitive":
      return "primitive";
    case "effect":
      return "effect";
    case "capability":
      return "capability";
    case "heritage":
      return "heritage";
    case "item":
      return "item";
  }
}

// ---------------------------------------------------------------------------
// Row shapes (merged from the two legacy clients).
// ---------------------------------------------------------------------------

type PrimitiveRow = {
  id: number;
  userId?: string | null;
  name: string;
  category: string;
  familyKey?: string | null;
  isPublic: boolean;
  costTier: string;
  buCost: number;
  mechanicalOutputText: string;
  mechanicalRule?: unknown;
  narrativeRule: string;
  isMirrorable: boolean;
  mirrorVector: string;
  mirrorBuCredit: number;
  mirrorEligibilityNotes: string;
  hardModifiers: unknown;
  sourceOrigin: string | null;
  tags: string[];
  iconSource: string | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string;
  // Phase 8.5 / Session H6 (Mashu 2026-08-03): carried but
  // never equipped. Optional in this alias type because the
  // form/state bootstrap defaults missing values to false.
  isNotEquippable?: boolean;
};

type EffectRow = {
  id: string;
  userId?: string | null;
  name: string;
  narrativeDescription: string;
  sourceOrigin: string | null;
  tags: string[];
  isPublic: boolean;
  primitiveLinks: Array<{
    primitiveId: number;
    quantity: number;
    isMirrored?: boolean;
    primitive: { id: number; name: string; category: string; buCost: number; mechanicalOutputText?: string; narrativeRule?: string };
  }>;
  iconSource: string | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string;
  // Phase 8.5 / Session H6 (Mashu 2026-08-03): carried but
  // never equipped. Optional in this alias type because the
  // form/state bootstrap defaults missing values to false.
  isNotEquippable?: boolean;
};

type CapabilityRow = {
  id: string;
  userId?: string | null;
  name: string;
  type: string;
  sourceType: string;
  verboseDescription: string;
  isPublic: boolean;
  sourceOrigin: string | null;
  tags: string[];
  primitiveLinks: Array<{
    primitiveId: number;
    role: string;
    quantity: number;
    sortOrder: number;
    slotLabel: string | null;
    isMirrored?: boolean;
    primitive: { id: number; name: string; category: string; buCost: number; mechanicalOutputText?: string; narrativeRule?: string };
  }>;
  effectLinks: Array<{
    effectId: string;
    sortOrder: number;
    slotLabel: string | null;
    notes: string | null;
    effect: { id: string; name: string; narrativeDescription: string | null; sourceOrigin: string | null; primitiveLinks?: Array<{ primitiveId: number; quantity: number; primitive: { id: number; name: string; category: string; buCost: number; mechanicalOutputText?: string; narrativeRule?: string } }> };
  }>;
  iconSource: string | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string;
  // Phase 8.5 / Session H6 (Mashu 2026-08-03): carried but
  // never equipped. Optional in this alias type because the
  // form/state bootstrap defaults missing values to false.
  isNotEquippable?: boolean;
};

type HeritageRow = {
  id: string;
  userId?: string | null;
  kind: "LINEAGE" | "UPBRINGING" | "MANIFEST";
  name: string;
  imageUrl: string | null;
  description: string | null;
  suggestedTraits: string | null;
  isPublic: boolean;
  // Phase 8 rev 10: heritage parity — see the matching HeritageRow type
  // in heritage-form.tsx and the schema column in characters.ts.
  sourceOrigin?: string | null;
  tags?: string[] | null;
  primitiveLinks: Array<{
    primitiveId: number;
    primitive: { id: number; name: string; category: string; buCost: number; mechanicalOutputText?: string; narrativeRule?: string };
  }>;
  capabilityLinks: Array<{
    capabilityId: string;
    capability: { id: string; name: string; type: string; primitiveLinks?: Array<{ primitiveId: number; primitive: { id: number; name: string; category: string; buCost: number } }> };
  }>;
  iconSource: string | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string;
  // Phase 8.5 / Session H6 (Mashu 2026-08-03): carried but
  // never equipped. Optional in this alias type because the
  // form/state bootstrap defaults missing values to false.
  isNotEquippable?: boolean;
};

type ItemRow = {
  id: string;
  userId?: string | null;
  name: string;
  itemType: string;
  rarity: string;
  // Phase 8.5 / Session H1: item size for encumbrance.
  size: string;
  buCost: number;
  description: string;
  slotCost: number;
  quantity: number;
  isTwoHanded: boolean;
  isConsumable: boolean;
  actsAsFocus: boolean;
  isPublic: boolean;
  sourceOrigin: string | null;
  tags: string[];
  primitiveLinks: Array<{
    primitiveId: number;
    primitive: { id: number; name: string; category: string; buCost: number; mechanicalOutputText?: string; narrativeRule?: string };
  }>;
  effectLinks: Array<{
    effectId: string;
    sortOrder: number;
    slotLabel: string | null;
    notes: string | null;
    effect: { id: string; name: string; narrativeDescription: string | null; primitiveLinks?: Array<{ primitiveId: number; quantity: number; primitive: { id: number; name: string; category: string; buCost: number } }> };
  }>;
  capabilityLinks: Array<{
    capabilityId: string;
    sortOrder: number;
    slotLabel: string | null;
    notes: string | null;
    capability: { id: string; name: string; type: string; primitiveLinks?: Array<{ primitiveId: number; primitive: { id: number; name: string; category: string; buCost: number } }> };
  }>;
  iconSource: string | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string;
  // Phase 8.5 / Session H6 (Mashu 2026-08-03): carried but
  // never equipped. Optional in this alias type because the
  // form/state bootstrap defaults missing values to false.
  isNotEquippable?: boolean;
};

type EditingState =
  | { kind: "primitive"; row: PrimitiveRow }
  | { kind: "effect"; row: EffectRow }
  | { kind: "capability"; row: CapabilityRow }
  | { kind: "heritage"; row: HeritageRow }
  | { kind: "item"; row: ItemRow }
  | null;

type PendingAction =
  | { kind: "loadMonster"; id: string }
  | { kind: "switchBuild"; mode: AtelierTab }
  | { kind: "startNewEntity"; choice: NewEntityChoice }
  | {
      kind: "loadFromLibrary";
      entityType: AtelierEntityKind;
      id: string | number;
      intent?: "fork" | "load";
    };

export function AtelierSandboxClient({
  initialBuild,
  initialKind,
  initialEditing,
  initialIntent,
  initialSourceId,
  // Deep-linked mechanics sub-kind (primitive/effect/capability) so a
  // fresh /atelier?build=effect opens the Effect form blank.
  initialMechanicsKind = "primitive",
  initialNew = false,
  initialCategory = null,
  initialEntry,
  primitiveCategories,
  currentUserInternalId,
  currentUser,
}: {
  initialBuild: AtelierTab;
  initialKind?: "LINEAGE" | "UPBRINGING" | "MANIFEST" | undefined;
  initialEditing: EditingState;
  initialIntent?: SaveIntent | undefined;
  initialSourceId?: string | null | undefined;
  initialMechanicsKind?: "primitive" | "effect" | "capability" | undefined;
  initialNew?: boolean;
  initialCategory?: string | null;
  initialEntry: AtelierEntry;
  primitiveCategories: Array<{ value: string; label: string; count: number }>;
  currentUserInternalId: string | null;
  currentUser: { username: string; displayName: string | null; avatarUrl: string | null } | null;
}) {
  const [detail, setDetail] = useState(initialEntry);
  const remember = useCallback((entry: AtelierEntry) => setDetail(old=>mergeAtelierEntry(old,entry)),[]);

  const {primitives, effects, capabilities, items, heritage, versionMap}: {
    primitives:PrimitiveRow[]; effects:EffectRow[]; capabilities:CapabilityRow[];
    items:ItemRow[]; heritage:HeritageRow[]; versionMap:Record<string,number>;
  } = detail;
  const {isGameMaster}=useAccount();
  const [build, setBuild] = useState<AtelierTab>(initialBuild);
  const [editing, setEditing] = useState<EditingState>(initialEditing);
  const [formIsDirty, setFormIsDirty] = useState(false);
  const [buildStarted, setBuildStarted] = useState(
    initialEditing !== null || initialNew,
  );
  const [monsterDraft, setMonsterDraft] = useState(initialBuild === "monster");
  const [monsterId, setMonsterId] = useState<string | undefined>(initialBuild === "monster" ? initialSourceId ?? undefined : undefined);
  const [monsterPreview, setMonsterPreview] = useState<Parameters<NonNullable<ComponentProps<typeof MonsterWorkbench>["onPreview"]>>[0]>(null);
  const handleMonsterPreview = useCallback((value:Parameters<NonNullable<ComponentProps<typeof MonsterWorkbench>["onPreview"]>>[0])=>setMonsterPreview(value),[]);
  const handleMonsterSaved = useCallback((id:string)=>{setMonsterId(id);setLiveIntent("load");setFormIsDirty(false);},[]);
  // Intent (fork | load) shown as a chip on the build form. We keep it in
  // React state (not just the URL) because router.push/replace to the SAME
  // pathname does NOT reliably update Next's useSearchParams / address bar
  // in this App Router setup — so we drive the chip from state and sync the
  // URL via window.history.pushState (which always updates the bar).
  const [liveIntent, setLiveIntent] = useState<SaveIntent | null>(initialIntent ?? null);
  const [formSnapshot, setFormSnapshot] = useState<{
    form: Record<string, unknown>;
    slots: unknown[];
    effectIds: string[];
    primitiveIds: string[];
    mirroredPrimitiveIds: number[];
    capabilityIds: string[];
    modifiers: ModifierDraft[];
  } | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  // Pending off-page navigation awaiting the discard confirmation (when
  // the build is dirty). Set by the nav guard; the UnsavedChangesModal
  // confirms/cancels it. Using the in-app modal (not window.confirm) keeps
  // the UX consistent with the load-into-build discard prompt.
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  const [heritageKind, setHeritageKind] = useState<
    "LINEAGE" | "UPBRINGING" | "MANIFEST" | undefined
  >(initialKind);
  const [showNewModal, setShowNewModal] = useState(false);
  const [mechanicsDraftKind, setMechanicsDraftKind] = useState<
    "primitive" | "effect" | "capability" | null
  >(initialMechanicsKind ?? null);
  // Phase 8 rev 9: + New entity → Item now needs a "the user wants to
  // author a new item" sentinel so formKind can resolve to "item" and the
  // ItemForm actually renders. Without this, picking Item leaves formKind
  // null (only editing.kind, mechanicsDraftKind, heritageKind had
  // resolution paths) and the build column silently shows nothing.
  const [itemDraftStarted, setItemDraftStarted] = useState(false);
  // Per-tab form-state cache so switching tabs never discards what you
  // were building (Point 5). Keyed by tab; each entry snapshots the
  // editing state + draft-kind selectors for that tab.
  type TabCacheEntry = {
    editing: EditingState;
    formSnapshot: typeof formSnapshot;
    mechanicsDraftKind: "primitive" | "effect" | "capability" | null;
    heritageKind: "LINEAGE" | "UPBRINGING" | "MANIFEST" | undefined;
    itemDraftStarted: boolean;
    buildStarted: boolean;
  };
  const [tabCache, setTabCache] = useState<Partial<Record<AtelierTab, TabCacheEntry>>>({});
  const tabCacheRef = useRef(tabCache);
  tabCacheRef.current = tabCache;
  const modalDescRef = useRef<string | undefined>(undefined);

  const { setSandboxFormDirty, sandboxSplit, setSandboxBottomTab } =
    useGlobalControls();
  const isDark = useIsDark();

  // Phase 8.2 batch 7 rev 2: character-edit modal bootstrap.
  // The modal store is shared via AppShell's CharacterModalProvider,
  // so we can call its hook here on /atelier and reach the live
  // store from anywhere in the sandbox.
  const characterModal = useCharacterModal();
  // Phase 8.2 batch 7 rev 4: pendingEditId no longer used here.
// The CharacterEditButton handles the bootstrap directly via
// openForEditFromStore. We still keep the localStorage hydration
// in the modal store so old clients (and bookmarks) keep working.
  // const pendingEditId = characterModal.pendingEditId;

  // Wraps openForEditFromStore + clearPendingEdit in one step so
  // the mount effect above can fire-and-forget without depending
  // on the store's identity. The store's hooks are stable, so a
  // direct call would also work — wrapping keeps the intent clear.
  // Phase 8.2 batch 7 rev 4: REMOVED bootstrapEditFromStore and
  // consumedEditRef — see the now-disabled useEffect below.
  // The Edit button calls openForEditFromStore directly.
  //
  //   const bootstrapEditFromStore = useCallback(
  //     (characterId: string) => {
  //       void characterModal.openForEditFromStore(characterId).then(() => {
  //         characterModal.clearPendingEdit();
  //       });
  //     },
  //     [characterModal],
  //   );
  //   const consumedEditRef = useRef<string | null>(null);

  // A library load targets the middle workspace. In split mode that
  // workspace is represented by the inline Build tab, so focus it without
  // opening the separate persistent Build & Preview drawer.
  const focusMiddleWorkspace = useCallback(() => {
    window.dispatchEvent(new CustomEvent("sw-phone-focus-build"));
    if (sandboxSplit) setSandboxBottomTab("build");
  }, [sandboxSplit, setSandboxBottomTab]);

  const router = useRouter();
  const pathname = usePathname();
  const currentSearchParams = useSearchParams();
  const {userId:creationReturnAccountId}=useAppAuth();
  const creationReturnToken=useRef(currentSearchParams?.get("creationReturn")??null);
  const [creationReturnSaved,setCreationReturnSaved]=useState<string|null>(null);
  const [creationReturnError,setCreationReturnError]=useState("");
  useEffect(()=>{
    const accountId=creationReturnAccountId,token=creationReturnToken.current;if(!accountId||!token)return;
    const record=readCreationReturn(localStorage,token,accountId);if(!record)return;
    const onSaved=async(event:Event)=>{
      const detail=(event as CustomEvent<{kind:string;id:string;row?:{kind?:string;name?:string}}>).detail;
      if(!detail?.id||detail.kind!==record.kind)return;
      const targetType=detail.kind==="heritage"?`${detail.row?.kind??heritageKind??record.heritageKind}_TEMPLATE`:detail.kind.toUpperCase();
      try {const response=await fetch(`/api/characters/creation-return?${new URLSearchParams({targetType,targetId:detail.id})}`);const data=await response.json();if(!response.ok)throw new Error(data.error??"Unable to return this saved entry.");setCreationReturnResult(localStorage,token,accountId,data.entry);setCreationReturnSaved(data.entry.name);setCreationReturnError("");}
      catch(error){setCreationReturnError(error instanceof Error?error.message:"Unable to return this saved entry.");}
    };
    window.addEventListener("sw-sandbox-saved",onSaved);return()=>window.removeEventListener("sw-sandbox-saved",onSaved);
  },[creationReturnAccountId,heritageKind]);

  // Modal stack — the preview popup is pushed here. When we Load/Fork
  // into build we must clear it explicitly: the pathname stays
  // /atelier (unlike the legacy routes), so ModalStackHost's
  // pathname-change auto-clear does NOT fire. Without stack.clear() the
  // preview modal stays on top of the page, hiding the URL change.
  const stack = useModalStack();

  const [seed, setSeed] = useState({initialBuild,initialEntry,initialEditing});
  if (seed.initialEntry !== initialEntry || seed.initialBuild !== initialBuild || seed.initialEditing !== initialEditing) {
    setSeed({initialBuild,initialEntry,initialEditing});
    if (seed.initialEntry !== initialEntry) setDetail(previous => mergeAtelierEntry(previous,initialEntry));
    if (seed.initialBuild !== initialBuild) setBuild(initialBuild);
    if (seed.initialEditing !== initialEditing) setEditing(initialEditing);
  }

  // Phase 8.2 batch 7 rev 2: bootstrap the character-edit modal.
//
// Two triggers:
//   - On mount: read pendingEditId from localStorage. If present,
//     fetch + seed + clear.
//   - On pendingEditId change while mounted: re-bootstrap. This
//     covers SPA navigation: user clicks Edit on Character A from
//     /characters → /atelier (mount fires). Then opens Character
//     B from another page while still on /atelier → openForEdit
//     writes a new id to localStorage and _setPendingEditId,
//     which re-triggers this effect.
//
// We use `consumedRef` to dedupe: track the last id we consumed
// and ignore re-fires for the same id (e.g. the atelier's own
// soft-nav re-renders after navigation).
//
// Per Mashu 2026-07-23: editing is the same UX as creating from
// the FAB. The user clicks Edit → /atelier → modal pre-fills.
//
// Phase 8.2 batch 7 rev 4: REMOVED. The CharacterEditButton now
// calls openForEditFromStore directly, which opens the modal in
// edit mode synchronously. No localStorage dance, no useEffect
// race. The atelier doesn't need to bootstrap anything — by the
// time /atelier renders, the modal store already has the
// editCharacterId set. This effect was the source of the
// "modal opens in CREATE mode instead of EDIT mode" bug.
// useEffect(() => {
//   if (!pendingEditId) return;
//   if (consumedEditRef.current === pendingEditId) return;
//   consumedEditRef.current = pendingEditId;
//   bootstrapEditFromStore(pendingEditId);
// }, [pendingEditId, bootstrapEditFromStore]);

// Phase 8.2 batch 7 rev 4: removed debug log. The
// openForEditFromStore direct-call fix means we no longer need
// to trace state — the modal opens synchronously in edit mode.

  // Mirrored from the form's onStateChange. Drives the dirty-check gate.
  useEffect(() => {
    setSandboxFormDirty(formIsDirty || editing !== null);
  }, [formIsDirty, editing, setSandboxFormDirty]);

  // destructure the character modal state we need for the nav guard
  const {
    editCharacterId,
    isSeedingEdit,
    isOpen: charModalIsOpen,
    isDirty: charModalIsDirty,
  } = characterModal;

  // Navigation guard: when the build has unsaved changes, warn before
  // leaving the sandbox. The user wants to be able to navigate to
  // /creations, /library, etc., but with the SAME in-app "discard changes
  // or cancel" modal that appears when loading into build over existing
  // work — not the browser's native confirm().
  //  - Internal <Link> clicks to a path outside /atelier -> open the
  //    in-app UnsavedChangesModal (pendingNav), confirming navigates there.
  //  - tab close / refresh (beforeunload) -> native browser prompt (cannot
  //    be intercepted with an in-app modal).
  useEffect(() => {
    // Guard off-page navigation (FAB links, header nav) whenever the build
    // has content loaded OR unsaved edits — not just when dirty. Matches
    // the user expectation: "when there is content in the build and I leave,
    // the discard modal should appear." Uses `editing` in the closure, so
    // `editing` must be in the dep array (stale-closure bug fixed).
    // Phase 8.2 rev 4: Also guard when character modal is dirty (has pending
    // changes) or is in edit mode (editCharacterId is set) or the modal is
    // open (charModalIsOpen) or seeding an edit (isSeedingEdit).
    if (!formIsDirty && editing === null && !charModalIsDirty && !editCharacterId && !charModalIsOpen && !isSeedingEdit) return;
    const onAnchorClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey)
        return;
      const anchor = (e.target as HTMLElement | null)?.closest(
        "a[href]",
      ) as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank") return;
      const href = anchor.getAttribute("href") ?? "";
      // Only guard navigation away from the sandbox page.
      if (href.startsWith("/atelier")) return;
      if (!href.startsWith("/")) return; // external / hash links ignored
      // Open the in-app discard modal; confirming navigates to href.
      e.preventDefault();
      e.stopPropagation();
      modalDescRef.current =
        "You have unsaved changes in the build. Leaving will discard them. Continue?";
      setPendingNav(href);
    };
    const onSwNavigateAway = (event: Event) => {
      // Check if it's a CustomEvent<string> and has a detail property.
      if (
        !(event instanceof CustomEvent) ||
        typeof (event as CustomEvent<string>).detail !== "string"
      ) {
        return;
      }
      const href = (event as CustomEvent<string>).detail;
      // Only guard navigation away from the sandbox page.
      if (href.startsWith("/atelier")) return;
      if (!href.startsWith("/")) return; // external / hash links ignored
      // Prevent the default handling of the event (which is to navigate)
      event.preventDefault();
      // Show the modal
      modalDescRef.current =
        "You have unsaved changes in the build. Leaving will discard them. Continue?";
      setPendingNav(href);
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // Phase 8.3d (Mashu 2026-07-27): if the save handler just
      // approved the navigation (right before window.location.assign),
      // do not prompt. Same guard as character-modal.tsx.
      if (isNavigationApproved()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("click", onAnchorClick, true);
    window.addEventListener("sw-navigate-away", onSwNavigateAway);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("click", onAnchorClick, true);
      window.removeEventListener("sw-navigate-away", onSwNavigateAway);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [formIsDirty, editing, charModalIsDirty, editCharacterId, charModalIsOpen, isSeedingEdit]);

  useEffect(() => {
    function onStartNewEntity(event: Event) {
      if (!(event instanceof CustomEvent)) return;
      const kind = event.detail;
      if(kind === "monster"){guardedStartNewEntity({tab:"monster",label:"Bestiary",hint:"Creature, NPC, construct or vehicle",icon:"lorc/gluttonous-smile"});return;}
      if (kind !== "primitive" && kind !== "effect" && kind !== "capability") return;
      guardedStartNewEntity({
        tab: "mechanics",
        mechanicsSubKind: kind,
        label: kind[0].toUpperCase() + kind.slice(1),
        hint: "",
        icon: kind === "primitive" ? "delapouite/cube" : kind === "effect" ? "lorc/cubes" : "lorc/cubeforce",
      });
    }
    window.addEventListener("sw-start-new-entity", onStartNewEntity);
    return () => window.removeEventListener("sw-start-new-entity", onStartNewEntity);
  });

  // Focus the inline workspace on server-routed loads. The persistent
  // drawer remains closed until the user explicitly opens it from the FAB.
  const focusedInitialBuild = useRef<string | null>(null);
  useEffect(() => {
    if (initialEditing === null && !initialNew) return;
    const key = initialEditing ? `${initialEditing.kind}:${initialEditing.row.id}` : "new";
    if (window.matchMedia("(max-width: 767px)").matches) {
      if (focusedInitialBuild.current === key) return;
      focusedInitialBuild.current = key;
    }
    focusMiddleWorkspace();
  }, [initialEditing, initialNew, focusMiddleWorkspace]);

  const applyPendingAction = useCallback(

    (action: PendingAction) => {
      if (action.kind === "switchBuild") {
        // A tab is a LIBRARY FILTER only. Switching it must never touch the
        // build form, the editing state, or the URL. The form is decoupled
        // (renderkeyed on editing.kind), so browsing a different tab keeps
        // whatever you loaded in the build intact.
        setBuild(action.mode);
        return;
      }
      if (action.kind === "loadMonster") {
        stack.clear();setEditing(null);setMechanicsDraftKind(null);setHeritageKind(undefined);setItemDraftStarted(false);setMonsterDraft(true);setMonsterId(action.id);setMonsterPreview(null);setFormSnapshot(null);setFormIsDirty(false);setBuildStarted(true);setShowNewModal(false);setLiveIntent("load");focusMiddleWorkspace();window.history.replaceState(null,"",`/atelier?build=monster&edit=${encodeURIComponent(action.id)}&intent=load`);return;
      }
      if (action.kind === "startNewEntity") {
        startNewEntity(action.choice);
        return;
      }
      const { entityType, id } = action;
      const idStr = String(id);
      // Map to the concrete targetType buildSandboxUrl expects. For
      // heritage, "TEMPLATE" isn't a valid key — resolve the concrete
      // sub-kind (RACE/BACKGROUND/ARCHETYPE) from the loaded row.
      let targetType = entityType.toUpperCase();
      if (entityType === "heritage") {
        const row = heritage.find((t) => String(t.id) === idStr);
        targetType = row?.kind ? `${row.kind}_TEMPLATE` : "LINEAGE_TEMPLATE";
      }
      // Close the preview popup (the pathname stays /atelier, so
      // ModalStackHost's auto-clear won't fire — clear explicitly).
      stack.clear();
      // Populate the form CLIENT-SIDE immediately. We do NOT rely on
      // router.push re-running the server component (Next treats a push to
      // the same pathname as a soft navigation and may skip the re-render,
      // leaving the form empty). Setting editing here fills the form now;
      // the URL update below keeps it deep-linkable + drives the intent chip.
      // NOTE: ids may arrive as strings (fork's engagement targetId) or
      // numbers (load's row id) — compare with String() on both sides.
      if (entityType === "primitive") {
        const row = primitives.find((p) => String(p.id) === idStr);
        if (!row) return;
        setEditing({ kind: "primitive", row });
      } else if (entityType === "effect") {
        const row = effects.find((e) => String(e.id) === idStr);
        if (!row) return;
        setEditing({ kind: "effect", row });
      } else if (entityType === "capability") {
        const row = capabilities.find((c) => String(c.id) === idStr);
        if (!row) return;
        setEditing({ kind: "capability", row });
      } else if (entityType === "heritage") {
        const row = heritage.find((t) => String(t.id) === idStr);
        if (!row) return;
        setEditing({ kind: "heritage", row });
      } else if (entityType === "item") {
        const row = items.find((i) => String(i.id) === idStr);
        if (!row) return;
        setEditing({ kind: "item", row });
      }
      setMonsterDraft(false);
      setMonsterPreview(null);
      // Reset the live form snapshot. The preview is built as
      // `formSnapshot?.form ?? row`; if we DON'T clear it here, a stale
      // snapshot from the previously-loaded entity (e.g. a template, which
      // has no `category` field) is used for the new primitive preview,
      // and PrimitiveFormPreview's categoryLabel(undefined) throws
      // "Cannot read properties of undefined (reading 'split')". Clearing
      // it forces the preview to fall back to `row` (which always has a
      // category) until the newly-loaded form repopulates the snapshot.
      setFormSnapshot(null);
      setFormIsDirty(false);
      setBuildStarted(true);
      setShowNewModal(false);
      // Focus the inline middle workspace. Opening Build & Preview is a
      // separate, explicit FAB action.
      focusMiddleWorkspace();
      // Update the URL with the concrete ?build=<kind>&edit=<id>&intent=load|fork
      // (same format the working /sandbox/grammar|blueprint routes use).
      // IMPORTANT: do NOT use router.push/replace here. A Next navigation
      // re-renders the server, which re-resolves initialEditing and pushes a
      // server editing row down that the setEditing(initialEditing) sync
      // effect then applies OVER the client editing we just set — during the
      // same commit where editing.kind is switching. That mid-transition
      // swap throws a render error ("reload page") on load-over-content,
      // reset, etc. window.history.replaceState updates the address bar +
      // deep-link state WITHOUT a Next navigation, so no server re-render,
      // no crash. The form is already filled by setEditing above.
      const target = buildSandboxUrl(targetType, String(id), action.intent ?? "load");
      if (target) {
        const url = `/atelier${target.search}`;
        window.history.replaceState(null, "", url);
      }
      setLiveIntent((action.intent ?? "load") as SaveIntent);
      return;
    },
    [
      stack,
      router,
      focusMiddleWorkspace,
      buildSandboxUrl,
      primitives,
      effects,
      capabilities,
      heritage,
      items,
    ],
  );

  function guardedSwitchBuild(newMode: AtelierTab) {
    // The source selector only changes the Library corpus. It never
    // replaces or resets the mounted author draft.
    if (newMode === build) return;
    applyPendingAction({ kind: "switchBuild", mode: newMode });
  }

  // "New entity" picker: open the editor for the chosen kind directly.
  // No discard prompt, no tab-cache wipe — just switch to the target tab
  // with a blank form of the chosen kind. The build column then renders
  // the right editor (Point 3 / Point 5).
  function startNewEntity(choice?: NewEntityChoice) {
    setShowNewModal(false);
    setMonsterDraft(choice?.tab === "monster");
    setMonsterId(undefined);
    setMonsterPreview(null);
    if (choice?.heritageSubKind) {
      setHeritageKind(choice.heritageSubKind);
      // Phase 8 rev 7: clear stale mechanicsDraftKind so formKind doesn't
      // resolve to a capability form. Without this, picking Lineage after
      // a previous Capability pick leaves mechanicsDraftKind="capability",
      // and the formKind computation at line 675 returns "capability"
      // because it prioritizes mechanicsDraftKind over heritageKind.
      setMechanicsDraftKind(null);
      // Phase 8 rev 9: clear itemDraftStarted too — same stale-state risk
      // as mechanicsDraftKind. If the user picked Item previously and
      // then picks Lineage, formKind would resolve to "item" because
      // itemDraftStarted was still true.
      setItemDraftStarted(false);
    }
    if (choice?.mechanicsSubKind) {
      setMechanicsDraftKind(choice.mechanicsSubKind);
      // Phase 8 rev 7: clear stale heritageKind so formKind doesn't
      // resolve to a heritage form when picking a mechanics kind.
      setHeritageKind(undefined);
      // Phase 8 rev 9: clear itemDraftStarted too.
      setItemDraftStarted(false);
    }
    if (choice?.tab === "monster") {setHeritageKind(undefined);setMechanicsDraftKind(null);setItemDraftStarted(false);}
    if (choice?.tab === "item") {
      // Phase 8 rev 9: Item doesn't have a sub-kind (items use itemType,
      // not a heritage-style sub-kind), but it needs a sentinel so
      // formKind can resolve to "item". Without this, picking Item left
      // formKind null and the build column showed nothing.
      setItemDraftStarted(true);
      setHeritageKind(undefined);
      setMechanicsDraftKind(null);
    }
    // Phase 8 rev 6: sync the active tab to the chosen kind. The previous
    // behavior was "deliberately do NOT switch the active tab — the build
    // form renders from the chosen draft kind, independent of the tab."
    // That left the user in a broken state after picking heritage or item:
    // heritageKind/item was set so the HeritageForm / ItemForm rendered on
    // the right, but the URL had no build param and parseBuild(undefined)
    // fell back to "mechanics", so GrammarLibrary rendered on the left with
    // canSlot=false — the "Slot into build" button vanished.
    //
    // The fix: set build to choice.tab so the library switches to match.
    // For mechanics kinds this is a no-op when already on mechanics; for
    // heritage and item kinds it correctly switches to HeritageLibrary /
    // ItemLibrary.
    if (choice?.tab) {
      setBuild(choice.tab);
    }
    setEditing(null);
    setFormSnapshot(null);
    setFormIsDirty(false);
    // buildStarted must go FALSE on reset: it gates the "what do you want
    // to build?" chooser. If we left it true, re-opening the (now empty)
    // build panel would skip the chooser and show a blank form instead of
    // re-prompting — exactly the bug where reset+reopen didn't ask.
    setBuildStarted(false);
    setLiveIntent(null);
    const nextParams = new URLSearchParams(
      currentSearchParams?.toString() ?? "",
    );
    // Clear ALL loaded-entity params so Reset returns to a clean
    // /atelier (the user wants the URL stripped on Reset, not
    // left with a stale ?build=). We use replaceState (not router.replace):
    // a Next navigation re-renders the server and re-resolves
    // initialEditing, which can throw during the editing -> null transition
    // (the "reload page" error). replaceState updates the bar + deep-link
    // state without a server re-render.
    //
    // Phase 8 rev 6: set build to match choice.tab instead of stripping
    // it. The chooser knows which tab to switch to; we honor it.
    nextParams.delete("edit");
    nextParams.delete("intent");
    if (choice?.tab) {
      nextParams.set("build", choice.tab);
    } else {
      nextParams.delete("build");
    }
    const clearedUrl = nextParams.toString()
      ? `${pathname}?${nextParams.toString()}`
      : pathname;
    window.history.replaceState(null, "", clearedUrl);
    window.dispatchEvent(new CustomEvent("sw-navigate-away", { detail: clearedUrl }));
  }

  function guardedStartNewEntity(choice: NewEntityChoice) {
    if (!formIsDirty && editing === null && !buildStarted) {
      startNewEntity(choice);
      return;
    }
    modalDescRef.current = `You have an active ${activeEditorKind ?? "entity"} draft. Creating a new ${choice.label.toLowerCase()} will discard it.`;
    setPendingAction({ kind: "startNewEntity", choice });
  }

  function guardedLibrarySelect(
    entityType: AtelierEntityKind,
    id: string | number,
    intent: "fork" | "load" = "load",
  ) {
    // Same entity already loaded? No-op.
    if (editing?.kind === entityType) {
      const editingId = (editing.row as { id: string | number }).id;
      if (editingId === id) return;
    }
    // Fork and load both apply directly only when the workspace is empty.
    // Otherwise the in-app prompt lets the author explicitly discard the
    // current draft before replacing it.
    if (editing === null && !formIsDirty && !buildStarted) {
      applyPendingAction({ kind: "loadFromLibrary", entityType, id, intent });
      return;
    }
    const verb = intent === "fork" ? "Forking" : "Loading";
    modalDescRef.current = `You have unsaved changes in the ${buildLabel(build)} form. ${verb} another row will discard them.`;
    setPendingAction({ kind: "loadFromLibrary", entityType, id, intent });
  }

  // PrimitiveForm publishes live preview state from an effect. Keep this
  // callback stable so updating the parent snapshot does not manufacture a
  // new callback and retrigger that child effect indefinitely.
  const handlePrimitiveStateChange = useCallback(
    (state: {
      form: PrimitiveFormState;
      modifiers: ModifierDraft[];
      hardModifiers: unknown[];
      isDirty: boolean;
    }) => {
      setFormIsDirty(state.isDirty);
      setFormSnapshot({
        form: state.form as unknown as Record<string, unknown>,
        slots: [],
        effectIds: [],
        primitiveIds: [],
        mirroredPrimitiveIds: [],
        capabilityIds: [],
        modifiers: state.modifiers,
      });
    },
    [],
  );

  useAtelierDraftRecovery("primary", { build, editing, mechanicsDraftKind, heritageKind: heritageKind ?? null, itemDraftStarted, buildStarted, monsterDraft, monsterId: monsterId ?? null, liveIntent, tabCache }, formIsDirty || editing !== null || buildStarted || monsterDraft, saved => {
    setBuild(saved.build); setEditing(saved.editing); setMechanicsDraftKind(saved.mechanicsDraftKind);
    setHeritageKind(saved.heritageKind ?? undefined); setItemDraftStarted(saved.itemDraftStarted);
    setBuildStarted(saved.buildStarted); setMonsterDraft(saved.monsterDraft); setMonsterId(saved.monsterId ?? undefined);
    setLiveIntent(saved.liveIntent); setTabCache(saved.tabCache);
  }, "workspace");
  const guestMonsterCatalog = useMemo(() => ({ primitives, effects, capabilities, items, heritage }), [primitives, effects, capabilities, items, heritage]);

  const builderNode = useMemo(() => {
    if(monsterDraft)return <MonsterWorkbench key={monsterId??"new-monster"} {...(monsterId?{id:monsterId}:{})} embedded publicCatalog={guestMonsterCatalog} rememberGuest={remember} intent={liveIntent} onPreview={handleMonsterPreview} onDirty={setFormIsDirty} onSaved={handleMonsterSaved}/>;
    const urlIntent = (currentSearchParams?.get("intent") ?? null) as
      | "fork"
      | "load"
      | null;
    const urlEdit = currentSearchParams?.get("edit") ?? null;
    // Prefer the live React state (set on load/fork via pushState) over the
    // URL, because a same-pathname pushState doesn't re-render useSearchParams.
    const liveIntentResolved = liveIntent ?? urlIntent ?? initialIntent ?? null;
    const liveSourceId = urlEdit ?? initialSourceId ?? null;
    const formCommon = { intent: liveIntentResolved, sourceId: liveSourceId };
    // The build form is INDEPENDENT of the library tab. Which form renders
    // is driven by what's loaded (editing.kind) or, for a blank "new entity"
    // draft, by the chosen draft kind. The active tab is just a library
    // filter and must never switch/reset the form.
    //
    // Phase 8 rev 9: added itemDraftStarted as a fourth draft-kind resolver
    // so picking Item from + New entity renders the ItemForm. Previously
    // formKind only knew about primitive/effect/capability/heritage, so
    // Item left formKind null and ItemForm never rendered.
    const formKind: "primitive" | "effect" | "capability" | "heritage" | "item" | null =
      editing?.kind ??
      (mechanicsDraftKind
        ? mechanicsDraftKind
        : heritageKind
          ? "heritage"
          : itemDraftStarted
            ? "item"
            : null);

    if (formKind === "primitive") {
      return (
        <PrimitiveForm
          key={`primitive:${editing?.kind === "primitive" ? editing.row.id : "new"}:${initialCategory ?? "default"}`}
          initialPrimitive={editing?.kind === "primitive" ? editing.row : null}
          initialCategory={
            initialNew &&
            initialCategory &&
            primitiveCategories.some((category) => category.value === initialCategory)
              ? initialCategory
              : null
          }
          {...formCommon}
          onStateChange={handlePrimitiveStateChange}
          onSaved={(saved) => {
            const outcome = (saved as { dispatchOutcome?: { swapTarget: boolean; newId: string | number } }).dispatchOutcome;
            if (outcome?.swapTarget && outcome.newId != null) {
              const nextParams = new URLSearchParams(
                currentSearchParams?.toString() ?? "",
              );
              nextParams.set("edit", String(outcome.newId));
              window.dispatchEvent(new CustomEvent("sw-navigate-away", { detail: `${pathname}?${nextParams.toString()}` }));
              router.replace(
                nextParams.toString()
                  ? `${pathname}?${nextParams.toString()}`
                  : pathname,
              );
              const { dispatchOutcome: _omit, ...newRow } = saved as {
                dispatchOutcome?: unknown;
              } & Record<string, unknown>;
              setEditing({ kind: "primitive", row: newRow as never });
              setFormIsDirty(false);
            }
            // Phase 8.1 batch 13.4 follow-up: tell the library list a
            // primitive just saved so it can scroll/highlight the
            // new row without a full page refresh. Mashu 2026-07-22:
            // "I have to refresh the page to find it in list."
            //
            // We pass the saved row in the event detail so the
            // library can prepend it optimistically — that way the
            // user sees the new entity land BEFORE the server-side
            // router.refresh() round-trip completes. Mashu 2026-07-22
            // follow-up: "I search without refreshing, still can't
            // find it without refresh." So we also accept the row in
            // the detail and let the library inject it into its
            // toolbarState-reset list synchronously.
            window.dispatchEvent(
              new CustomEvent("sw-sandbox-saved", {
                detail: {
                  kind: "primitive",
                  id: String(
                    (saved as { id?: number }).id ??
                      outcome?.newId ??
                      "",
                  ),
                  row: saved,
                },
              }),
            );
            router.refresh();
          }}
          onReset={startNewEntity}
        />
      );
    }
    if (formKind === "effect") {
      return (
        <EffectForm
          initialEffect={editing?.kind === "effect" ? editing.row : null}
          {...formCommon}
          availablePrimitives={primitives.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            buCost: p.buCost,
            mechanicalRule: p.mechanicalRule,
            mechanicalOutputText: p.mechanicalOutputText,
            narrativeRule: p.narrativeRule,
          }))}
          onStateChange={(state) => {
            setFormIsDirty(state.isDirty);
            setFormSnapshot({
              form: state.form as unknown as Record<string, unknown>,
              slots: state.slots,
              effectIds: [],
              primitiveIds: [],
              mirroredPrimitiveIds: [],
              capabilityIds: [],
              modifiers: [],
            });
          }}
          // Phase 8.1 batch 13.4 follow-up: tell the library list an
          // effect just saved so it can scroll/highlight the new
          // row. Mashu 2026-07-22: "I have to refresh the page to
          // find it in list." The form internally calls router.refresh
          // already; this fires the event so the list can do a soft
          // scroll/highlight on top of that.
          onSaved={(saved) => {
            window.dispatchEvent(
              new CustomEvent("sw-sandbox-saved", {
                detail: {
                  kind: "effect",
                  id: String((saved as { id?: string }).id ?? ""),
                },
              }),
            );
            router.refresh();
          }}
          onReset={startNewEntity}
        />
      );
    }
    if (formKind === "capability") {
      return (
        <CapabilityForm
          initialCapability={
            editing?.kind === "capability" ? editing.row : null
          }
          {...formCommon}
          availablePrimitives={primitives.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            buCost: p.buCost,
            mechanicalRule: p.mechanicalRule,
            mechanicalOutputText: p.mechanicalOutputText,
            narrativeRule: p.narrativeRule,
          }))}
          availableEffects={effects}
          onStateChange={(state) => {
            setFormIsDirty(state.isDirty);
            setFormSnapshot({
              form: state.form as unknown as Record<string, unknown>,
              slots: state.slots,
              effectIds: state.effectIds,
              primitiveIds: [],
              mirroredPrimitiveIds: [],
              capabilityIds: [],
              modifiers: [],
            });
          }}
          // Phase 8.1 batch 13.4 follow-up: tell the library list a
          // capability just saved so it can scroll/highlight the new
          // row. See effect branch for the rationale.
          onSaved={(saved) => {
            window.dispatchEvent(
              new CustomEvent("sw-sandbox-saved", {
                detail: {
                  kind: "capability",
                  id: String((saved as { id?: string }).id ?? ""),
                },
              }),
            );
            router.refresh();
          }}
          onReset={startNewEntity}
        />
      );
    }
    if (formKind === "heritage") {
      return (
        <HeritageForm
          initialTemplate={editing?.kind === "heritage" ? editing.row : null}
          initialKind={heritageKind ?? undefined}
          availablePrimitives={primitives}
          availableCapabilities={capabilities}
          {...formCommon}
          onStateChange={(state) => {
            setFormIsDirty(state.isDirty);
            setFormSnapshot({
              form: state.form as unknown as Record<string, unknown>,
              slots: [],
              effectIds: [],
              primitiveIds: state.primitives.map((p) => String(p.id)),
              mirroredPrimitiveIds: [],
              capabilityIds: state.capabilities.map((c) => String(c.id)),
              modifiers: [],
            });
          }}
          // Phase 8.1 batch 13.4 follow-up: dispatch sw-sandbox-saved so the
          // library list scrolls to the newly saved template.
          onSaved={(saved) => {
            window.dispatchEvent(
              new CustomEvent("sw-sandbox-saved", {
                detail: {
                  kind: "heritage",
                  id: String((saved as { id?: string }).id ?? ""),
                },
              }),
            );
            router.refresh();
          }}
          onReset={startNewEntity}
        />
      );
    }
    if (formKind === "item") {
      return (
        <ItemForm
          initialItem={editing?.kind === "item" ? editing.row : null}
          availablePrimitives={primitives}
          availableCapabilities={capabilities}
          availableEffects={effects}
          {...formCommon}
          onStateChange={(state) => {
            setFormIsDirty(state.isDirty);
            setFormSnapshot({
              form: state.form as unknown as Record<string, unknown>,
              slots: [],
              effectIds: state.effectIds,
              primitiveIds: state.primitiveSlots.map((p) => String(p.primitiveId)),
              mirroredPrimitiveIds: state.primitiveSlots
                .filter((p) => p.isMirrored)
                .map((p) => p.primitiveId),
              capabilityIds: state.capabilityIds,
              modifiers: [],
            });
          }}
          // Phase 8.1 batch 13.4 follow-up: dispatch sw-sandbox-saved so the
          // library list scrolls to the newly saved item.
          onSaved={(saved) => {
            window.dispatchEvent(
              new CustomEvent("sw-sandbox-saved", {
                detail: {
                  kind: "item",
                  id: String((saved as { id?: string }).id ?? ""),
                },
              }),
            );
            router.refresh();
          }}
          onReset={startNewEntity}
        />
      );
    }
    return <p className="p-4 text-sm text-muted-foreground">Choose an entity to start building.</p>;
  }, [
    monsterDraft, monsterId, handleMonsterPreview, handleMonsterSaved, guestMonsterCatalog, remember,
    editing,
    buildStarted,
    mechanicsDraftKind,
    heritageKind,
    primitives,
    effects,
    capabilities,
    initialKind,
    initialNew,
    initialCategory,
    initialIntent,
    initialSourceId,
    currentSearchParams,
    pathname,
    router,
    handlePrimitiveStateChange,
  ]);

  const previewNode = useMemo(() => {
    if(monsterDraft)return monsterPreview ? <MonsterSheetPreview {...monsterPreview} compact/> : emptyPreview("Creature preview", "Resolve the creature to inspect its sheet.");
    // Form preview is driven by what's loaded (or the blank draft kind),
    // NOT the active library tab. Same decoupling as builderNode.
    //
    // Phase 8 rev 9: same itemDraftStarted resolver as builderNode above.
    const formKind: "primitive" | "effect" | "capability" | "heritage" | "item" | null =
      editing?.kind ??
      (mechanicsDraftKind
        ? mechanicsDraftKind
        : heritageKind
          ? "heritage"
          : itemDraftStarted
            ? "item"
            : null);
    if (formKind === "primitive") {
      const snapForm = formSnapshot?.form as
        | {
            name: string;
            category: string;
            costTier: string;
            buCost: string;
            mechanicalOutputText: string;
            narrativeRule: string;
            isMirrorable: boolean;
            mirrorVector: string;
            mirrorBuCredit: string;
            mirrorEligibilityNotes: string;
            isPublic: boolean;
            iconSource: string | null;
            iconKey: string | null;
            iconUrl: string | null;
            iconColor: string;
            sourceOrigin: string;
            tags: string;
          }
        | undefined;
      if (!snapForm && !editing) {
        return emptyPreview("Pick a primitive from the Library", "Click any primitive in the Library column to load it here.");
      }
      const row = editing?.kind === "primitive" ? editing.row : null;
      const form = snapForm ?? (row ? {
        name: row.name,
        category: row.category,
        isPublic: row.isPublic,
        costTier: row.costTier,
        buCost: String(row.buCost),
        mechanicalOutputText: row.mechanicalOutputText,
        narrativeRule: row.narrativeRule,
        isMirrorable: row.isMirrorable,
        mirrorVector: row.mirrorVector,
        mirrorBuCredit: String(row.mirrorBuCredit),
        mirrorEligibilityNotes: row.mirrorEligibilityNotes,
        sourceOrigin: row.sourceOrigin ?? "",
        tags: row.tags.join(", "),
        iconSource: row.iconSource,
        iconKey: row.iconKey,
        iconUrl: row.iconUrl,
        iconColor: row.iconColor,
      } : null);
      if (!form) return null;
      const previewItem: SandboxPreviewItem = {
        kind: "primitive",
        row: {
          id: -1,
          name: form.name || "Unnamed Primitive",
          category: form.category,
          buCost: Number(form.buCost) || 0,
          isPublic: form.isPublic,
          costTier: form.costTier,
          mechanicalOutputText: form.mechanicalOutputText,
          narrativeRule: form.narrativeRule,
          isMirrorable: form.isMirrorable,
          mirrorVector: form.mirrorVector,
          mirrorBuCredit: Number(form.mirrorBuCredit) || 0,
          mirrorEligibilityNotes: form.mirrorEligibilityNotes,
          hardModifiers: [],
          sourceOrigin: form.sourceOrigin || null,
          tags:
            typeof form.tags === "string"
              ? form.tags.split(",").map((t) => t.trim()).filter(Boolean)
              : [],
          iconSource: form.iconSource,
          iconKey: form.iconKey,
          iconUrl: form.iconUrl,
          iconColor: form.iconColor,
        },
      };
      return (
        <EntityPreview
          item={previewItem}
          variant="build"
          buildModifiers={formSnapshot?.modifiers ?? []}
        />
      );
    }
    if (formKind === "effect") {
      const snapForm = formSnapshot?.form as
        | {
            name: string;
            narrativeDescription: string;
            sourceOrigin: string;
            tags: string;
            isPublic: boolean;
            iconSource: string | null;
            iconKey: string | null;
            iconUrl: string | null;
            iconColor: string;
          }
        | undefined;
      const snapSlots = formSnapshot?.slots as
        | Array<{ primitiveId: number; quantity: number; isMirrored?: boolean; primitive: { id: number; name: string; category: string; buCost: number } }>
        | undefined;
      if (!snapForm && !editing) {
        return emptyPreview("Pick an effect from the Library", "Click any effect to load it. You can also slot primitives into the Build form for a new effect.");
      }
      const row = editing?.kind === "effect" ? editing.row : null;
      const form = snapForm ?? (row ? {
        name: row.name,
        narrativeDescription: row.narrativeDescription,
        sourceOrigin: row.sourceOrigin ?? "",
        tags: row.tags.join(", "),
        isPublic: row.isPublic,
        iconSource: row.iconSource,
        iconKey: row.iconKey,
        iconUrl: row.iconUrl,
        iconColor: row.iconColor,
      } : null);
      const slots = snapSlots ?? (row ? row.primitiveLinks.map((link) => ({
        primitiveId: link.primitiveId,
        quantity: link.quantity,
        isMirrored: link.isMirrored,
        primitive: link.primitive,
      })) : []);
      if (!form) return null;
      return <EffectFormPreview form={form} slots={slots.map(slot => ({...slot, primitive: {...primitives.find(p => p.id === slot.primitiveId), ...slot.primitive}}))} />;
    }
    if (formKind === "capability") {
      const snapForm = formSnapshot?.form as
        | {
            name: string;
            type: string;
            sourceType: string;
            verboseDescription: string;
            sourceOrigin: string;
            tags: string;
            isPublic: boolean;
            iconSource: string | null;
            iconKey: string | null;
            iconUrl: string | null;
            iconColor: string;
          }
        | undefined;
      const snapSlots = formSnapshot?.slots as
        | Array<{ primitiveId: number; role: string; quantity: number; sortOrder: number; slotLabel: string | null; isMirrored: boolean; primitive: { id: number; name: string; category: string; buCost: number } }>
        | undefined;
      const snapEffectIds = formSnapshot?.effectIds as string[] | undefined;
      if (!snapForm && !editing) {
        return emptyPreview("Pick a capability from the Library", "Click any capability to load it. Slot primitives + effects into the Build form for a new one.");
      }
      const row = editing?.kind === "capability" ? editing.row : null;
      const form = snapForm ?? (row ? {
        name: row.name,
        type: row.type,
        sourceType: row.sourceType,
        verboseDescription: row.verboseDescription,
        sourceOrigin: row.sourceOrigin ?? "",
        tags: row.tags.join(", "),
        isPublic: row.isPublic,
        iconSource: row.iconSource,
        iconKey: row.iconKey,
        iconUrl: row.iconUrl,
        iconColor: row.iconColor,
      } : null);
      const formWithDefaults = form
        ? {
            ...form,
            iconSource: form.iconSource ?? null,
            iconKey: form.iconKey ?? null,
            iconUrl: form.iconUrl ?? null,
            iconColor: form.iconColor ?? "#ffffff",
          }
        : null;
      const slots = snapSlots ?? (row ? row.primitiveLinks.map((link) => ({
        primitiveId: link.primitiveId,
        role: link.role ?? "OTHER",
        quantity: link.quantity,
        sortOrder: link.sortOrder,
        slotLabel: link.slotLabel ?? link.primitive.name,
        isMirrored: link.isMirrored ?? false,
        primitive: link.primitive,
      })) : []);
      const effectRefs = (snapEffectIds ?? row?.effectLinks.map(link => link.effectId) ?? []).map(id => {
        const stored = row?.effectLinks.find(link => link.effectId === id)?.effect;
        const effect = effects.find(effect => effect.id === id);
        const source = stored && !snapEffectIds ? stored : effect ?? stored;
        return {
          id,
          name: source?.name ?? "Unavailable effect",
          narrativeDescription: source?.narrativeDescription ?? "",
          ...(source?.primitiveLinks ? {primitiveLinks: source.primitiveLinks.map(link => ({...link, primitive: {...primitives.find(p => p.id === link.primitiveId), ...link.primitive}}))} : {}),
        };
      });
      if (!formWithDefaults) return null;
      return (
        <CapabilityFormPreview form={formWithDefaults} slots={slots.map(slot => ({...slot, primitive: {...primitives.find(p => p.id === slot.primitiveId), ...slot.primitive}}))} effects={effectRefs} />
      );
    }
    if (formKind === "heritage") {
      const snapForm = formSnapshot?.form as
        | {
            kind: "LINEAGE" | "UPBRINGING" | "MANIFEST";
            name: string;
            imageUrl: string;
            description: string;
            suggestedTraits: string;
            isPublic: boolean;
            // Phase 8 rev 10: heritage parity — sourceOrigin + tags now
            // flow through formSnapshot too. They were missing from the
            // heritage preview's snapForm type (and from HeritageFormState
            // before this round) so tags chips couldn't render in preview.
            sourceOrigin: string;
            tags: string;
            iconSource: string | null;
            iconKey: string | null;
            iconUrl: string | null;
            iconColor: string;
          }
        | undefined;
      const snapPrimitiveIds = formSnapshot?.primitiveIds as string[] | undefined;
      const snapCapabilityIds = formSnapshot?.capabilityIds as string[] | undefined;
      const row = editing?.kind === "heritage" ? editing.row : null;
      if (!snapForm && !row) {
        return emptyPreview("Pick a template from the Library", "Click any template to load it. Or build a new one in the Build form.");
      }
      const form = snapForm ?? (row ? {
        kind: row.kind,
        name: row.name,
        imageUrl: row.imageUrl ?? "",
        description: row.description ?? "",
        suggestedTraits: row.suggestedTraits ?? "",
        isPublic: row.isPublic,
        // Phase 8 rev 10: heritage parity — surface sourceOrigin + tags
        // into the preview pane (matches item preview at line 1199).
        sourceOrigin: row.sourceOrigin ?? "",
        tags: (row.tags ?? []).join(", "),
        iconSource: row.iconSource,
        iconKey: row.iconKey,
        iconUrl: row.iconUrl,
        iconColor: row.iconColor,
      } : null);
      const primitiveSlots = snapPrimitiveIds
        ? snapPrimitiveIds
            .map((id) => primitives.find((p) => String(p.id) === id))
            .filter((p): p is PrimitiveRow => Boolean(p))
            .map((p) => ({ id: p.id, name: p.name, category: p.category, buCost: p.buCost, mechanicalRule:p.mechanicalRule, mechanicalOutputText:p.mechanicalOutputText, narrativeRule:p.narrativeRule }))
        : (row ? row.primitiveLinks.map((link) => ({ ...primitives.find(p => p.id === link.primitiveId), ...link.primitive, id: link.primitiveId })) : []);
      const capabilitySlots = (snapCapabilityIds ?? row?.capabilityLinks.map(link => link.capabilityId) ?? []).map(id => {
        const capability = capabilities.find(capability => capability.id === id);
        const stored = row?.capabilityLinks.find(link => link.capabilityId === id)?.capability;
        return {
          id, name: capability?.name ?? stored?.name ?? "Unavailable capability", category:capability?.type ?? stored?.type ?? "Capability", buCost:0,
          ...(capability ? {description:capability.verboseDescription, primitiveLinks:capability.primitiveLinks.map(link => ({...link,primitive:{...primitives.find(p=>p.id===link.primitiveId),...link.primitive}})), effects:capability.effectLinks.map(link => {
            const effect = effects.find(effect => effect.id === link.effectId);
            return {...effect,...link.effect,id:link.effectId,...(link.effect.primitiveLinks ?? effect?.primitiveLinks ? {primitiveLinks:(link.effect.primitiveLinks ?? effect?.primitiveLinks ?? []).map(primitive=>({...primitive,primitive:{...primitives.find(p=>p.id===primitive.primitiveId),...primitive.primitive}}))}:{})};
          })} : stored?.primitiveLinks ? {primitiveLinks:stored.primitiveLinks.map(link=>({...link,primitive:{...primitives.find(p=>p.id===link.primitiveId),...link.primitive}}))} : {}),
        };
      });
      if (!form) return null;
      return <HeritageFormPreview form={form} primitives={primitiveSlots} capabilities={capabilitySlots} />;
    }
    if (formKind === "item") {
      const snapForm = formSnapshot?.form as
        | {
            name: string;
            itemType: string;
            rarity: string;
            size: string;
            buCost: string;
            description: string;
            slotCost: string;
            quantity: string;
            isTwoHanded: boolean;
            isConsumable: boolean;
            actsAsFocus: boolean;
            // Phase 8.5 / Session H6 (Mashu 2026-08-03):
            // carried-but-not-equippable. Optional on the
            // snapshot shape because old persisted snapshots
            // pre-date migration 0051.
            isNotEquippable?: boolean;
            isPublic: boolean;
            sourceOrigin: string;
            tags: string;
            iconSource: string | null;
            iconKey: string | null;
            iconUrl: string | null;
            iconColor: string;
          }
          | undefined;
      const snapPrimitiveIds = formSnapshot?.primitiveIds as string[] | undefined;
      const snapCapabilityIds = formSnapshot?.capabilityIds as string[] | undefined;
      const snapEffectIds = formSnapshot?.effectIds as string[] | undefined;
      const row = editing?.kind === "item" ? editing.row : null;
      if (!snapForm && !row) {
        return emptyPreview("Pick an item from the Library", "Click any item to load it. Or build a new one in the Build form.");
      }
      const form = snapForm ?? (row ? {
        name: row.name,
        itemType: row.itemType,
        rarity: row.rarity,
        // Phase 8.5 H1: carry size into the preview; default to SMALL
        // for legacy rows that pre-date the column.
        size: row.size ?? "SMALL",
        buCost: String(row.buCost),
        description: row.description,
        slotCost: String(row.slotCost),
        quantity: String(row.quantity ?? 1),
        isTwoHanded: row.isTwoHanded,
        isConsumable: row.isConsumable,
        actsAsFocus: row.actsAsFocus,
        isNotEquippable: row.isNotEquippable ?? false,
        isPublic: row.isPublic,
        sourceOrigin: row.sourceOrigin ?? "",
        tags: row.tags.join(", "),
        iconSource: row.iconSource,
        iconKey: row.iconKey,
        iconUrl: row.iconUrl,
        iconColor: row.iconColor,
      } : null);
      const formWithDefaults = form
        ? {
            ...form,
            iconSource: form.iconSource ?? null,
            iconKey: form.iconKey ?? null,
            iconUrl: form.iconUrl ?? null,
            iconColor: form.iconColor ?? "#ffffff",
            // Phase 8.5 / Session H6 (Mashu 2026-08-03):
            // defensively default carried-but-not-equippable
            // when the form preview is constructed from an
            // older snapshot that pre-dates the field.
            isNotEquippable: form.isNotEquippable ?? false,
          }
        : null;
      const snapMirroredIds = new Set<number>(formSnapshot?.mirroredPrimitiveIds ?? []);
      const primitiveSlots = snapPrimitiveIds
        ? snapPrimitiveIds.map((id) => primitives.find((p) => String(p.id) === id)).filter((p): p is PrimitiveRow => Boolean(p)).map((p) => ({ primitiveId: p.id, isMirrored: snapMirroredIds.has(p.id), primitive: p }))
        : (row ? row.primitiveLinks.map((link) => ({ primitiveId: link.primitiveId, isMirrored: (link as { isMirrored?: boolean }).isMirrored, primitive: link.primitive })) : []);
      const capabilitySlots = (snapCapabilityIds ?? row?.capabilityLinks.map(link=>link.capabilityId) ?? []).map(id=>{
        const capability=capabilities.find(capability=>capability.id===id);
        const stored=row?.capabilityLinks.find(link=>link.capabilityId===id)?.capability;
        return {id,name:capability?.name ?? stored?.name ?? "Unavailable capability",type:capability?.type ?? stored?.type ?? "Capability",sourceType:capability?.sourceType ?? "",
          ...(capability ? {description:capability.verboseDescription,primitiveLinks:capability.primitiveLinks.map(link=>({...link,primitive:{...primitives.find(p=>p.id===link.primitiveId),...link.primitive}})),effects:capability.effectLinks.map(link=>{
            const effect=effects.find(effect=>effect.id===link.effectId);
            const primitiveLinks=link.effect.primitiveLinks ?? effect?.primitiveLinks;
            return {...effect,...link.effect,id:link.effectId,...(primitiveLinks ? {primitiveLinks:primitiveLinks.map(primitive=>({...primitive,primitive:{...primitives.find(p=>p.id===primitive.primitiveId),...primitive.primitive}}))}:{})};
          })}:stored?.primitiveLinks ? {primitiveLinks:stored.primitiveLinks.map(link=>({...link,primitive:{...primitives.find(p=>p.id===link.primitiveId),...link.primitive}}))}:{}),
        };
      });
      const effectSlots = (snapEffectIds ?? row?.effectLinks.map(link=>link.effectId) ?? []).map(id=>{
        const effect=effects.find(effect=>effect.id===id);
        const stored=row?.effectLinks.find(link=>link.effectId===id)?.effect;
        const source=effect ?? stored;
        return {id,name:source?.name ?? "Unavailable effect",narrativeDescription:source?.narrativeDescription ?? "",...(source?.primitiveLinks ? {primitiveLinks:source.primitiveLinks.map(link=>({...link,primitive:{...primitives.find(p=>p.id===link.primitiveId),...link.primitive}}))}:{})};
      });
      if (!formWithDefaults) return null;
      return <ItemFormPreview form={formWithDefaults} primitiveSlots={primitiveSlots.map(slot=>({...slot,primitive:{...primitives.find(p=>p.id===slot.primitiveId),...slot.primitive}}))} capabilitySlots={capabilitySlots} effectSlots={effectSlots} />;
    }
    return monsterPreview ? <MonsterSheetPreview {...monsterPreview} compact/> : emptyPreview("Creature preview", "Choose a creature in the Library or start a new monster build.");
  }, [build, editing, formSnapshot, primitives, capabilities, effects, monsterDraft, monsterPreview]);

  // Library column — one persistent browser with a source-type filter.
  const libraryNode = useMemo(() => {
    const isMechanics = build === "mechanics";
    const editingKey = editing
      ? `${editing.kind}:${editing.row.id}`
      : null;
    // Phase 8 rev 9: pass the loaded build form's kind to the libraries
    // so their "Slot into build" button visibility follows what's
    // actually in the build column, not the URL tab. Per the user's spec:
    //   - buildKind=primitive  → no slot (you're authoring a primitive)
    //   - buildKind=effect     → slot on primitive previews
    //   - buildKind=capability → slot on primitive + effect previews
    //   - buildKind=heritage   → slot on primitive + capability previews
    //   - buildKind=item       → slot on primitive + effect + capability
    // editing.kind wins (loaded entity always counts); otherwise the
    // draft-kind sentinel drives it.
    const buildFormKind: "primitive" | "effect" | "capability" | "heritage" | "item" | "monster" | null =
      monsterDraft ? "monster" : editing?.kind ??
      (mechanicsDraftKind
        ? mechanicsDraftKind
        : heritageKind
          ? "heritage"
          : itemDraftStarted
            ? "item"
            : null);
    const sourcePicker = (
      <nav className="v12-source-browser-picker" aria-label="Browse source">
        <div className="v12-source-browser-choices">
          {([
            ["mechanics", "Mechanics"],
            ["heritage", "Heritages"],
            ["item", "Items"],
            ["monster", "Monsters"],
          ] as const).filter(([value])=>isGameMaster||value!=="monster").map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={build === value}
              onClick={() => guardedSwitchBuild(value)}
            >
              <EntityTypeIcon type={value}/><b>{label}</b>
            </button>
          ))}
        </div>
      </nav>
    );
    if(build === "monster")return <div className="v12-unified-source-browser">{sourcePicker}<AtelierMonsterLibrary currentUserInternalId={currentUserInternalId} onLoad={id=>{const action:PendingAction={kind:"loadMonster",id};if(formIsDirty||editing||buildStarted){modalDescRef.current="Loading this creature will replace the current draft in the middle workspace.";setPendingAction(action);}else applyPendingAction(action);}}/></div>;
    if (isMechanics) {
      return (
        <div className="v12-unified-source-browser">{sourcePicker}
        <GrammarLibrary
          phoneSourceControl={<PhoneTypeChoices label="Browse collection" value={build} options={[{value:"mechanics",label:"Mechanics"},{value:"heritage",label:"Heritages"},{value:"item",label:"Items"},{value:"monster",label:"Monsters"}].filter(option=>isGameMaster||option.value!=="monster")} onChange={value=>guardedSwitchBuild(value as AtelierTab)}/>}
          build={build as "mechanics"}
          buildFormKind={buildFormKind}
          remember={remember}
          primitives={primitives}
          effects={effects}
          capabilities={capabilities}
          items={items}
          heritage={heritage}
          primitiveCategories={primitiveCategories}
            currentUserInternalId={currentUserInternalId}
          currentUser={currentUser}
          versionMap={versionMap}
          editingKey={editingKey}
          onSelect={(entityType, id) =>
            guardedLibrarySelect(entityType as AtelierEntityKind, id)
          }
          onFork={(targetType, targetId) =>
            guardedLibrarySelect(
              (targetType.endsWith("_TEMPLATE") ? "heritage" : targetType === "PRIMITIVE"
                ? "primitive"
                : targetType === "EFFECT"
                  ? "effect"
                  : targetType === "CAPABILITY"
                    ? "capability"
                    : targetType.toLowerCase()) as AtelierEntityKind,
              targetId,
              "fork",
            )
          }
        /></div>
      );
    }
    return (
      <div className="v12-unified-source-browser">{sourcePicker}
      <HeritageLibrary
        phoneSourceControl={<PhoneTypeChoices label="Browse collection" value={build} options={[{value:"mechanics",label:"Mechanics"},{value:"heritage",label:"Heritages"},{value:"item",label:"Items"},{value:"monster",label:"Monsters"}].filter(option=>isGameMaster||option.value!=="monster")} onChange={value=>guardedSwitchBuild(value as AtelierTab)}/>}
        build={build as "heritage" | "item" | "monster"}
        buildFormKind={buildFormKind}
        remember={remember}
        heritage={heritage}
        items={items}
        primitives={primitives}
        capabilities={capabilities}
        effects={effects}
        primitiveCategories={primitiveCategories}
        currentUserInternalId={currentUserInternalId}
        currentUser={currentUser}
        editingKey={editingKey}
        onSelect={(entityType, id) =>
          guardedLibrarySelect(entityType as AtelierEntityKind, id)
        }
        onFork={(targetType, targetId) =>
          guardedLibrarySelect(
            (targetType === "LINEAGE_TEMPLATE" ||
            targetType === "UPBRINGING_TEMPLATE" ||
            targetType === "MANIFEST_TEMPLATE"
              ? "heritage"
              : targetType.toLowerCase()) as AtelierEntityKind,
            targetId,
            "fork",
          )
        }
        versionMap={versionMap}
      /></div>
    );
  }, [
    build,
    remember,
    primitives,
    effects,
    capabilities,
    heritage,
    items,
    primitiveCategories,
    currentUserInternalId,
    versionMap,
    editing,
    // buildFormKind depends on these — must be in deps so the library
    // re-renders (and re-derives canSlot) when the user picks a different
    // kind from + New entity.
    mechanicsDraftKind,
    heritageKind,
    itemDraftStarted,
    guardedLibrarySelect, formIsDirty, focusMiddleWorkspace, monsterDraft, buildStarted, applyPendingAction,
  ]);

  const activeEditorKind =
    monsterDraft ? "monster" : editing?.kind ??
    mechanicsDraftKind ??
    (heritageKind ? "heritage" : itemDraftStarted ? "item" : null);
  const activeEditorName =
    (monsterDraft ? monsterPreview?.definition.name : undefined) ||
    (formSnapshot?.form?.["name"] as string | undefined)?.trim() ||
    (editing?.row as { name?: string } | undefined)?.name ||
    (activeEditorKind
      ? `Untitled ${activeEditorKind}`
      : "Choose what to build");
  const sourceLabel =
    activeEditorKind === "capability"
      ? "Primitives and effects"
      : activeEditorKind === "effect"
        ? "Primitives"
        : activeEditorKind === "heritage"
          ? "Primitives and capabilities"
          : activeEditorKind === "monster" ? "Primitives, abilities & equipment"
          : activeEditorKind === "item"
            ? "Primitives, effects and capabilities"
            : "Library corpus";

  return (
    <>
      {creationReturnToken.current&&<section className="border-b border-border bg-card p-3 text-sm"><p>{creationReturnSaved?`${creationReturnSaved} saved. Return to select it for your character.`:"Creating for your character draft. Save the entry, then return to character creation."}</p><a className="mt-2 inline-block rounded border px-3 py-2 text-primary" href={`/characters/new?creationReturn=${encodeURIComponent(creationReturnToken.current)}`}>Return to character creation</a>{creationReturnError&&<p role="alert" className="text-red-400">{creationReturnError}</p>}</section>}
      {/* Phase 8.I i1 (Mashu 2026-08-04): malformed-modifier audit.
          Lives at the top of the atelier so it's visible to authors
          editing primitives. NOT in the drawer — drawer follows
          sheet logic (engine drops invalid modifiers silently). */}
      <div className="v12-section-head border-b border-border bg-card/30 px-4 py-2" data-atelier-surface data-quality-shell>
        <DataQualityPanel primitives={primitives} />
      </div>
      <SandboxLayout
        storageKey="atelier-v12-exact-2"
        columnMeta={{
          sourceKicker: activeEditorKind ? `Add to this ${activeEditorKind}` : "Explore the Library",
          sourceTitle: sourceLabel,
          buildKicker: "Recipe",
          buildTitle: activeEditorKind ? `What this ${activeEditorKind} stores` : "Choose what to build",
          previewKicker: activeEditorKind ? `Live build preview · ${activeEditorKind}` : "Live build preview",
          previewTitle: activeEditorName,
          buildActions: (
            <button type="button" className="v12-metal-button v12-metal-button--compact" onClick={() => setShowNewModal(true)}>
              New entity
            </button>
          ),
        }}
        library={libraryNode}
        builder={
          <BuilderPane
            showNewModal={showNewModal}
            onPickNew={guardedStartNewEntity}
            onCloseNew={() => setShowNewModal(false)}
          >
            <AtelierExperimentScope key={`primary:${editing?.row.id ?? monsterId ?? "new"}`} scope={`primary:${editing?.row.id ?? monsterId ?? "new"}`}>{builderNode}</AtelierExperimentScope>
          </BuilderPane>
        }
        preview={previewNode}
      />
      <SecondaryBuildWorkspace remember={remember} heritage={heritage} primitives={primitives} effects={effects} capabilities={capabilities} items={items} />
      <UnsavedChangesModal
        isOpen={pendingAction !== null || pendingNav !== null}
        onCancel={() => {
          setPendingAction(null);
          setPendingNav(null);
        }}
        onConfirm={() => {
          if (pendingNav) {
            const href = pendingNav;
            setPendingNav(null);
            setPendingAction(null);
            // Discard the build before leaving: clear editing + URL so the
            // destination page doesn't inherit stale build state, and the
            // next time Atelier is opened it starts empty (Reset-equivalent).
            startNewEntity();
            window.location.assign(href);
            return;
          }
          if (pendingAction) applyPendingAction(pendingAction);
          setPendingAction(null);
        }}
        {...(modalDescRef.current !== undefined && {
          description: modalDescRef.current,
        })}
      />
    </>
  );
}

function SecondaryBuildWorkspace({
  heritage,
  remember,
  primitives,
  effects,
  capabilities,
  items,
}: {
  remember:(entry:AtelierEntry)=>void;
  heritage:HeritageRow[];
  primitives: PrimitiveRow[];
  effects: EffectRow[];
  capabilities: CapabilityRow[];
  items: ItemRow[];
}) {
  const { openDrawer } = useGlobalControls();
  const experiment = useAtelierExperiment();
  const guestMonsterCatalog = useMemo(() => ({ primitives, effects, capabilities, items, heritage }), [primitives, effects, capabilities, items, heritage]);
  const [initialEntry, setInitialEntry] = useState<EditingState>(null);
  const [kind, setKind] = useState<"primitive" | "effect" | "capability" | "heritage" | "item" | "monster" | null>(null);
  const [secondaryMonsterId,setSecondaryMonsterId]=useState<string|undefined>();
  const [secondaryMonsterName,setSecondaryMonsterName]=useState("");
  const [pendingReplacement,setPendingReplacement]=useState<(() => void)|null>(null);
  const [secondaryMonsterReady,setSecondaryMonsterReady]=useState(false);
  const onMonsterReady=useCallback(()=>setSecondaryMonsterReady(true),[]);
  const [phone, setPhone] = useState(false);
  const [modalPreview, setModalPreview] = useState<ReactNode>(null);
  const onMonsterState=useCallback<NonNullable<ComponentProps<typeof MonsterWorkbench>["onPreview"]>>(value=>{setModalPreview(value?<MonsterSheetPreview {...value} compact/>:null);if(value)setSecondaryMonsterName(value.definition.name);},[]);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setPhone(media.matches);
    update(); media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const onPrimitiveState = useCallback<NonNullable<ComponentProps<typeof PrimitiveForm>["onStateChange"]>>(state => setModalPreview(<PrimitiveFormPreview form={state.form} modifiers={state.modifiers}/>), []);
  const onEffectState = useCallback<NonNullable<ComponentProps<typeof EffectForm>["onStateChange"]>>(state => setModalPreview(<EffectFormPreview form={state.form} slots={state.slots}/>), []);
  const onCapabilityState = useCallback<NonNullable<ComponentProps<typeof CapabilityForm>["onStateChange"]>>(state => setModalPreview(<CapabilityFormPreview form={state.form} slots={state.slots} effects={effects.filter(effect => state.effectIds.includes(effect.id))}/>), [effects]);
  const onHeritageState = useCallback<NonNullable<ComponentProps<typeof HeritageForm>["onStateChange"]>>(state => setModalPreview(<HeritageFormPreview form={state.form} primitives={state.primitives} capabilities={state.capabilities}/>), []);
  const onItemState = useCallback<NonNullable<ComponentProps<typeof ItemForm>["onStateChange"]>>(state => setModalPreview(<ItemFormPreview form={state.form} primitiveSlots={state.primitiveSlots} capabilitySlots={capabilities.filter(capability=>state.capabilityIds.includes(capability.id)).map(capability=>({...capability,effects:capability.effectLinks.map(link=>({...link.effect,id:link.effectId}))}))} effectSlots={effects.filter(effect=>state.effectIds.includes(effect.id))}/>), [capabilities,effects]);
  const [heritageKind, setHeritageKind] = useState<"LINEAGE" | "UPBRINGING" | "MANIFEST">("MANIFEST");
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState<{ kind: "primitive" | "effect" | "capability" | "heritage" | "item" | "monster"; id: string; name: string; heritageKind?: "LINEAGE" | "UPBRINGING" | "MANIFEST" } | null>(null);
  const [pendingSlot, setPendingSlot] = useState<{kind:"primitive"|"effect"|"capability"|"item";id:string|number;label:string} | null>(null);
  const slotBus = useMemo(() => new EventTarget(), []);
  const characterModal = useCharacterModal();

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{kind:"primitive"|"effect"|"capability"|"item";id:string|number;label:string}>).detail;
      if (!detail) return;
      if (!kind) {
        setSecondaryMonsterReady(false);
        setPendingSlot(detail);
        setKind(detail.kind === "item" ? "monster" : detail.kind === "capability" ? "heritage" : "capability");
      } else {
        slotBus.dispatchEvent(new CustomEvent("sw-sandbox-slot", { detail }));
      }
    };
    window.addEventListener("sw-slot-secondary-build", handler);
    return () => window.removeEventListener("sw-slot-secondary-build", handler);
  }, [kind, slotBus]);

  useEffect(() => {
    const replace = (event: Event) => {
      if (!phone) return;
      const entry = (event as CustomEvent<EditingState>).detail;
      if (!entry || !["primitive", "effect", "capability", "heritage", "item"].includes(entry.kind)) return;
      const apply=()=>{
        setSecondaryMonsterId(undefined);setInitialEntry(entry);setKind(entry.kind);
        if (entry.kind === "heritage") setHeritageKind(entry.row.kind);
        setSaved(null);setPendingSlot(null);setModalPreview(null);setRevision(value=>value+1);
        window.dispatchEvent(new CustomEvent("sw-sandbox-close-preview"));openDrawer("build");
      };
      if(kind)setPendingReplacement(()=>apply);else apply();
    };
    window.addEventListener("sw-replace-secondary-build", replace);
    return () => window.removeEventListener("sw-replace-secondary-build", replace);
  }, [phone, kind, openDrawer]);

  useEffect(()=>{const replace=(event:Event)=>{const detail=(event as CustomEvent<{id:string;name:string}>).detail;if(!detail?.id)return;const apply=()=>{setSecondaryMonsterReady(false);setSecondaryMonsterId(detail.id);setKind("monster");setInitialEntry(null);setSaved(null);setPendingSlot(null);setModalPreview(null);setRevision(value=>value+1);openDrawer("build");};if(kind)setPendingReplacement(()=>apply);else apply();};window.addEventListener("sw-replace-secondary-monster",replace);return()=>window.removeEventListener("sw-replace-secondary-monster",replace);},[kind,openDrawer]);

  const requestReset = () => {
    if(kind)setPendingReplacement(()=>reset);else reset();
  };
  const reset = () => {setSecondaryMonsterName("");setSecondaryMonsterReady(false); setSecondaryMonsterId(undefined);setInitialEntry(null); setModalPreview(null); setKind(null); setHeritageKind("MANIFEST"); setSaved(null); setPendingSlot(null); setRevision((value) => value + 1); };
  const commonSaved = (next: { id: string; name: string }, nextKind: NonNullable<typeof kind>, heritageKind?: "LINEAGE" | "UPBRINGING" | "MANIFEST") => {
    setSaved({ kind: nextKind, id: String(next.id), name: next.name, ...(heritageKind ? { heritageKind } : {}) });
    window.dispatchEvent(new CustomEvent("sw:library-changed"));
  };
  const primitiveOptions = primitives.map(({id,name,category,buCost,mechanicalRule,mechanicalOutputText,narrativeRule})=>({id,name,category,buCost,mechanicalRule,mechanicalOutputText,narrativeRule}));

  useAtelierDraftRecovery("secondary", { kind, initialEntry, heritageKind, secondaryMonsterId: secondaryMonsterId ?? null }, kind !== null, recovered => {
    setKind(recovered.kind); setInitialEntry(recovered.initialEntry); setHeritageKind(recovered.heritageKind);
    setSecondaryMonsterId(recovered.secondaryMonsterId ?? undefined);
    if (recovered.kind) openDrawer("build");
  }, "workspace");

  const content = (
    <AtelierExperimentScope scope={`secondary:${initialEntry?.row.id ?? secondaryMonsterId ?? "new"}`} experiment={experiment}><AtelierSelection.Provider value={remember}><div className="v12-secondary-build" key={revision}>
      <button type="button" data-drawer-reset hidden onClick={requestReset}>Reset modal build</button>
      <header><div><p className="v12-kicker">Persistent build modal</p><h2>{initialEntry ? initialEntry.row.name : kind==="monster" ? secondaryMonsterName||"New Bestiary entry" : kind ? `New ${kind}` : "Choose a long-running build"}</h2></div>{kind ? <button type="button" className="v12-metal-button" onClick={requestReset}>Change build</button> : null}</header>
      {!kind ? (
        <NewEntityChoices
          className="space-y-4"
          onPick={(choice) => {
            if (choice.tab === "monster") {setSecondaryMonsterReady(false);setSecondaryMonsterId(undefined);setKind("monster");return;}
            if (choice.mechanicsSubKind === "primitive") {
              if (phone) { setKind("primitive"); return; }
              // Primitive authoring belongs to the middle workspace. Close
              // the persistent modal and let the main Atelier chooser apply
              // the normal dirty-draft guard.
              window.dispatchEvent(new CustomEvent("sw-close-build-drawer"));
              window.dispatchEvent(new CustomEvent("sw-start-new-entity", { detail: "primitive" }));
              return;
            }
            if (choice.mechanicsSubKind) {
              setKind(choice.mechanicsSubKind);
              return;
            }
            if (choice.heritageSubKind) {
              setHeritageKind(choice.heritageSubKind);
              setKind("heritage");
              return;
            }
            if (choice.tab === "item") setKind("item");
          }}
        />
      ) : null}
      {kind === "monster" ? <MonsterWorkbench key={`monster-${revision}`} {...(secondaryMonsterId?{id:secondaryMonsterId}:{})} embedded publicCatalog={guestMonsterCatalog} rememberGuest={remember} slotEvents={slotBus} onReady={onMonsterReady} onPreview={onMonsterState} onSaved={id=>{setSecondaryMonsterId(id);commonSaved({id,name:"Creature"},"monster");}}/> : null}
      {kind === "primitive" ? <PrimitiveForm key={`primitive-${revision}`} initialPrimitive={initialEntry?.kind === "primitive" ? initialEntry.row : null} intent={initialEntry ? "fork" : null} onStateChange={onPrimitiveState} onSaved={row=>commonSaved({id:String(row.id),name:row.name},"primitive")} /> : null}
      {kind === "capability" ? <CapabilityForm {...(phone ? {onStateChange:onCapabilityState} : {})} key={`cap-${revision}`} slotEvents={slotBus} initialCapability={initialEntry?.kind === "capability" ? initialEntry.row : null} intent={initialEntry ? "fork" : null} availablePrimitives={primitiveOptions} availableEffects={effects} onSaved={(row)=>commonSaved(row,"capability")} /> : null}
      {kind === "effect" ? <EffectForm {...(phone ? {onStateChange:onEffectState} : {})} key={`eff-${revision}`} slotEvents={slotBus} initialEffect={initialEntry?.kind === "effect" ? initialEntry.row : null} intent={initialEntry ? "fork" : null} availablePrimitives={primitiveOptions} onSaved={(row)=>commonSaved(row,"effect")} /> : null}
      {kind === "heritage" ? <HeritageForm {...(phone ? {onStateChange:onHeritageState} : {})} key={`her-${revision}`} slotEvents={slotBus} initialTemplate={initialEntry?.kind === "heritage" ? initialEntry.row : null} intent={initialEntry ? "fork" : null} initialKind={heritageKind} availablePrimitives={primitiveOptions} availableCapabilities={capabilities} onSaved={(row)=>commonSaved(row,"heritage",row.kind)} /> : null}
      {kind === "item" ? <ItemForm {...(phone ? {onStateChange:onItemState} : {})} key={`item-${revision}`} slotEvents={slotBus} initialItem={initialEntry?.kind === "item" ? initialEntry.row : null} intent={initialEntry ? "fork" : null} availablePrimitives={primitiveOptions} availableCapabilities={capabilities} availableEffects={effects} onSaved={(row)=>commonSaved(row,"item")} /> : null}
      {pendingSlot && (kind!=="monster"||secondaryMonsterReady) ? <SecondarySlotDelivery slotBus={slotBus} detail={pendingSlot} onDelivered={()=>setPendingSlot(null)} /> : null}
      {saved ? <div className="v12-secondary-build-saved"><span>Saved: {saved.name}</span>{saved.kind!=="monster"&&<button type="button" className="v12-metal-button v12-metal-button--primary" onClick={()=>{
        const tab = saved.kind === "item" ? "items" : characterModal.activeStep === "lineage" || characterModal.activeStep === "upbringing" || characterModal.activeStep === "manifest" ? characterModal.activeStep : "manifest";
        if(saved.kind === "primitive") characterModal.queueSlot({kind:"primitive",primitiveId:Number(saved.id),tab,name:saved.name});
        if(saved.kind === "capability") characterModal.queueSlot({kind:"capability",capabilityId:saved.id,tab,name:saved.name});
        if(saved.kind === "effect") characterModal.queueSlot({kind:"effect",effectId:saved.id,tab,name:saved.name});
        if(saved.kind === "item") characterModal.queueSlot({kind:"item",itemId:saved.id,tab:"items",name:saved.name});
        if(saved.kind === "heritage" && saved.heritageKind) characterModal.queueSlot({kind:"heritage",heritageId:saved.id,heritageKind:saved.heritageKind,name:saved.name});
        characterModal.openForSlot();
      }}>Slot into character</button>}</div> : null}
    </div></AtelierSelection.Provider></AtelierExperimentScope>
  );
  useDrawerSlot(useMemo(() => ({ build: content, preview: phone || kind==="monster" ? modalPreview ?? <p className="p-4">Choose a build and add its rules to see the preview.</p> : null }), [content, phone, modalPreview, kind]));
  return <UnsavedChangesModal isOpen={pendingReplacement!==null} title="Replace the modal build?" description="This replaces the draft in Build & Preview. Your primary editor stays unchanged." onCancel={()=>setPendingReplacement(null)} onConfirm={()=>{pendingReplacement?.();setPendingReplacement(null);}}/>;
}

function SecondarySlotDelivery({
  slotBus,
  detail,
  onDelivered,
}: {
  slotBus: EventTarget;
  detail: {kind:"primitive"|"effect"|"capability"|"item";id:string|number;label:string};
  onDelivered: () => void;
}) {
  useEffect(() => {
    slotBus.dispatchEvent(new CustomEvent("sw-sandbox-slot", { detail }));
    onDelivered();
  }, [detail, onDelivered, slotBus]);
  return null;
}

function emptyPreview(title: string, sub: string) {
  return (
    <div className="flex h-full items-center justify-center p-6 text-center">
      <div className="max-w-xs space-y-2">
        <p className="text-sm font-medium text-muted-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{sub}</p>
      </div>
    </div>
  );
}

function buildLabel(mode: AtelierTab): string {
  switch (mode) {
    case "mechanics": return "Mechanics";
    case "heritage": return "Heritage";
    case "item": return "Items";
    case "monster": return "Bestiary";
  }
}

// ---- New-entity picker (Stage 3) ----------------------------------------

type NewEntityChoice = {
  tab: AtelierTab;
  heritageSubKind?: "LINEAGE" | "UPBRINGING" | "MANIFEST";
  mechanicsSubKind?: "primitive" | "effect" | "capability";
  label: string;
  hint: string;
  icon: string;
};

// The 8 entity kinds the user can start from an empty build. Labels use
// the renamed taxonomy (Lineage / Upbringing / Manifest) per the user's
// rename spec, even though the underlying tab/type keep their canonical
// ids. Grouped for display only.
const NEW_ENTITY_GROUPS: { heading: string; choices: NewEntityChoice[] }[] = [
  {
    heading: "Mechanics",
    choices: [
      { tab: "mechanics", mechanicsSubKind: "primitive", label: "Primitive", hint: "Raw mechanical building block", icon: "delapouite/cube" },
      { tab: "mechanics", mechanicsSubKind: "effect", label: "Effect", hint: "Composed primitive effect", icon: "lorc/cubes" },
      { tab: "mechanics", mechanicsSubKind: "capability", label: "Capability", hint: "Ability built from primitives + effects", icon: "lorc/cubeforce" },
    ],
  },
  {
    heading: "Heritages",
    choices: [
      { tab: "heritage", heritageSubKind: "LINEAGE", label: "Lineage", hint: "Lineage", icon: "lorc/dna2" },
      { tab: "heritage", heritageSubKind: "UPBRINGING", label: "Upbringing", hint: "Upbringing", icon: "delapouite/plant-roots" },
      { tab: "heritage", heritageSubKind: "MANIFEST", label: "Manifest", hint: "Manifest", icon: "caro-asercion/tarot-11-justice" },
    ],
  },
  {
    heading: "Items",
    choices: [
      { tab: "item", label: "Item", hint: "Equipable / consumable", icon: "lorc/battle-gear" },
    ],
  },
  {
    heading: "Monsters",
    choices: [
      { tab: "monster", label: "Bestiary", hint: "Monster, NPC, mount, companion, construct or vehicle", icon: "lorc/gluttonous-smile" },
    ],
  },
];

/**
 * The same entity chooser is used by the inline Atelier editor and the
 * persistent FAB build modal. Keeping the groups and button markup here is
 * deliberate: the two entry points should offer the same choices and the
 * shared treatment for every entity kind.
 */
function NewEntityChoices({
  onPick,
  className,
}: {
  onPick: (choice: NewEntityChoice) => void;
  className?: string;
}) {
  const {isGameMaster}=useAccount();
  return (
    <div className={cn("v12-new-entity-choice-groups", className)}>
      {NEW_ENTITY_GROUPS.filter(group=>isGameMaster||group.heading!=="Monsters").map((group) => (
        <section key={group.heading}>
          <p className="v12-kicker mb-2 text-xs text-muted-foreground">
            {group.heading}
          </p>
          <div className="v12-new-entity-choices grid grid-cols-1 gap-1.5">
            {group.choices.map((choice) => {
              const disabled = false;
              return (
                <button
                  key={choice.label + (choice.heritageSubKind ?? "")}
                  type="button"
                  disabled={disabled}
                  aria-disabled={disabled}
                  onClick={() => onPick(choice)}
                  className={cn(
                    "flex items-center gap-3 rounded-lg border border-transparent px-3 py-2 text-left transition-colors",
                    disabled && "cursor-not-allowed opacity-45",
                  )}
                >
                  <EntityTypeIcon iconKey={choice.icon} size={24}/>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground">
                      {choice.label}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {choice.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function BuilderPane({
  showNewModal,
  onPickNew,
  onCloseNew,
  children,
}: {
  showNewModal: boolean;
  onPickNew: (choice: NewEntityChoice) => void;
  onCloseNew: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col" data-atelier-surface>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      {showNewModal ? (
        <NewEntityModal onPick={onPickNew} onClose={onCloseNew} />
      ) : null}
    </div>
  );
}

function NewEntityModal({
  onPick,
  onClose,
}: {
  onPick: (choice: NewEntityChoice) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="v12-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="v12-modal-surface v12-new-entity-modal v12-instrument w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="New entity"
      >
        <div className="v12-section-head flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-normal">Start a new entity</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 hover:bg-accent"
          >
            <span className="text-base leading-none">×</span>
          </button>
        </div>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto p-4">
          <NewEntityChoices
            onPick={onPick}
            className="space-y-4"
          />
        </div>
      </div>
    </div>
  );
}
