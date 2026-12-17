"use client";
import { MarkdownEditor } from "@/components/ui/markdown-editor";
import { useAtelierExperiment } from "./atelier-experiment";
import { CHARACTER_SIZES } from "@/lib/heritage/lineage-size";
import { SIZE_BASE_SPEED, SIZE_CAPACITY } from "@/lib/engine/encumbrance";
import "@/app/heritage-author-identity.css";
import { PhonePiecePicker } from "./phone-piece-picker";
import { PhonePieceDetails } from "./phone-piece-details";
import { readJsonResponse } from "@/lib/http/read-json-response";
import { RecipeComposition, RecipeEntityIdentity, recipeCompositionBu, type RecipePrimitiveLink, type RecipeEffectLink } from "./recipe-composition";
import { RecipePrimitiveIdentity } from "./recipe-primitive-identity";
import { AuthorChapters, AuthorChapter } from "./author-chapters";
import { SortableBundleList,SortableMember } from "@/components/characters/workspace/sortable-bundle-list";

// HeritageForm: controlled form-only composer for heritage (race/background/archetype).
// Kind selector switches which primitive category is allowed.
// PATCH support via initialTemplate.

import { Trash2 } from "lucide-react";
import { useMemo, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  saveDraft,
  loadDraft,
  clearDraft,
  makeDraftKey,
} from "@/lib/sandbox/form-draft";
import type {
  HeritageFormState,
  TemplateSlot,
} from "./heritage-form-preview";
import { useCharacterAuthoring, useCharacterFormRecovery } from "./character-authoring-context";
import { AuthorPublishFields } from "./author-publish-fields";
import { PortraitInput } from "@/components/characters/portrait-input";
import { IconSlot } from "@/components/icons/icon-slot";
import type { IconSource } from "@/components/icons/icon-display";
import { saveIntentLabel } from "@/lib/publishing/save-intent";

type HeritageRow = {
  id: string;
  userId?: string | null;
  kind: "LINEAGE" | "UPBRINGING" | "MANIFEST";
  name: string;
  defaultSize?: string | null;
  imageUrl: string | null;
  description: string | null;
  suggestedTraits: string | null;
  isPublic: boolean;
  // Phase 8 rev 10: heritage parity — items/capabilities/effects carry
  // these fields. Heritage was missing tags (sourceOrigin was on the
  // schema but absent here). Both are now properly typed.
  sourceOrigin?: string | null;
  tags?: string[] | null;
  primitiveLinks: Array<{
    primitiveId: number;
    /**
     * Phase 7 Q-M-UX: per-slot Mirrored flag from the DB.
     */
    isMirrored?: boolean;
    primitive: {
      id: number;
      name: string;
      category: string;
      buCost: number;
    };
  }>;
  // Phase 8.1 batch 13.1 follow-up: heritage can bundle capabilities
  // (and via them, effects). The atelier-sandbox-client's HeritageRow
  // already had this field — the form was missing it, which is why
  // editing an existing template showed no capability slots. Adding
  // it here so the form's effect can hydrate capabilityIds from the
  // loaded row (see useEffect at the bottom of the form).
  capabilityLinks?: Array<{
    capabilityId: string;
    capability: { id: string; name: string };
  }>;
  // Phase 8: per-entity iconography
  iconSource: string | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string | null;
};

const blankForm: HeritageFormState = {
  kind: "LINEAGE",
  name: "",
  defaultSize: "MEDIUM",
  imageUrl: "",
  description: "",
  suggestedTraits: "",
  isPublic: false,
  // Phase 8 rev 10: heritage parity — see HeritageFormState above.
  sourceOrigin: "",
  tags: "",
  // Phase 8: per-entity iconography
  iconSource: null,
  iconKey: null,
  iconUrl: null,
  iconColor: "#d8ad54",
};

function expectedCategory(kind: string): string {
  // Mashu 2026-07-09: category restrictions removed. Templates can
  // slot any primitive regardless of category — designers decide what
  // belongs to a race/background/archetype based on intent, not a
  // hard-coded taxonomy. The picker now shows the full primitive
  // library so anything can be added; the slot rules in the
  // relationships schema still enforce primitives + capabilities only
  // (no effects, no items), which is the actual safety constraint.
  //
  // This function is kept (returns empty string) because some callers
  // still reference the variable. If a future constraint returns,
  // this is the single hook point.
  void kind;
  return "";
}

function kindSingular(kind: string): string {
  if (kind === "LINEAGE") return "Lineage";
  if (kind === "UPBRINGING") return "Upbringing";
  if (kind === "MANIFEST") return "Manifest";
  return kind;
}

export function HeritageForm({
  initialTemplate,
  saveRequest = fetch,
  slotEvents,
  initialKind,
  initialPrimitiveIds = [],
  initialCapabilityIds = [],
  initialMirroredIds = [],
  availablePrimitives: sourcePrimitives,
  availableCapabilities: sourceCapabilities,
  intent,
  sourceId: _sourceId, // Phase 2: kept for the future when forms use sourceId in the body; the PATCH route reads it from the URL.
  onStateChange,
  onSaved,
  onReset,
}: {
  saveRequest?: typeof fetch;
  slotEvents?: EventTarget;
  initialTemplate?: HeritageRow | null;
  initialKind?: "LINEAGE" | "UPBRINGING" | "MANIFEST" | undefined;
  initialPrimitiveIds?: number[];
  initialCapabilityIds?: string[];
  initialMirroredIds?: number[];
  availablePrimitives: Array<{
    id: number;
    name: string;
    category: string;
    buCost: number;
    mechanicalOutputText?: string | null;
    narrativeRule?: string | null;
  }>;
  availableCapabilities: Array<{
    id: string;
    name: string;
    type: string;
    sourceType: string;
    verboseDescription?: string;
    primitiveLinks?: RecipePrimitiveLink[];
    effectLinks?: RecipeEffectLink[];
  }>;
  /**
   * Phase 2: the save intent from `?intent=fork|load`. The PATCH route
   * reads this from the body to decide between fork-on-save and
   * version-update. Null = greenfield (POST, not PATCH).
   */
  intent?: "fork" | "load" | null;
  /**
   * Phase 2: the source row's id. Currently the URL `/api/heritage/[id]`
   * carries this, but forms that need it for client-side logic can read
   * it from here. The PATCH route uses the URL param.
   */
  sourceId?: string | number | null;
  onStateChange?: (state: {
    form: HeritageFormState;
    primitives: TemplateSlot[];
    capabilities: TemplateSlot[];
    /**
     * True once the user has touched the form since the last reset/save/load.
     */
    isDirty: boolean;
  }) => void;
  onSaved?: (template: HeritageRow) => void | boolean | Promise<void | boolean>;
  onReset?: () => void;
}) {
  const characterAuthoring = useCharacterAuthoring();
  const experiment = useAtelierExperiment();
  const [recoveredCatalog, setRecoveredCatalog] = useState<{ primitives: typeof sourcePrimitives; capabilities: typeof sourceCapabilities } | null>(null);
  const availablePrimitives = useMemo(() => [...sourcePrimitives, ...(recoveredCatalog?.primitives ?? []).filter((entry) => !sourcePrimitives.some((current) => current.id === entry.id))], [sourcePrimitives, recoveredCatalog]);
  const availableCapabilities = useMemo(() => [...sourceCapabilities, ...(recoveredCatalog?.capabilities ?? []).filter((entry) => !sourceCapabilities.some((current) => current.id === entry.id))], [sourceCapabilities, recoveredCatalog]);

  const [orderChanged,setOrderChanged]=useState(false);
  const [form, setForm] = useState<HeritageFormState>({
    ...blankForm,
    kind: initialTemplate?.kind ?? initialKind ?? "LINEAGE",
  });
  const [primitiveIds, setPrimitiveIds] = useState<number[]>(() => [...new Set(initialPrimitiveIds)]);
  // Phase 7 Q-M-UX: parallel Set tracking which primitive slots are
  // mirrored. Stored as a Set for O(1) lookup; flattened to primitiveSlots
  // at payload-time. Templates keep the flat primitiveIds array because
  // the UI doesn't need to render per-slot rows for slots (slots are
  // already trivially mirrored-aware via the workspace mirror-canonical
  // table — the sandbox shows the toggle in the chip list below).
  const [isMirroredIds, setIsMirroredIds] = useState<Set<number>>(
    () => new Set<number>(initialMirroredIds),
  );
  const [capabilityIds, setCapabilityIds] = useState<string[]>(() => [...new Set(initialCapabilityIds)]);
  const [mirroredSet, setMirroredSet] = useState<Set<string>>(new Set());
  const [sourceCollectionId, setSourceCollectionId] = useState<string | null>(null);
  useEffect(()=>{
    if(experiment?.anonymous || !initialTemplate?.id){setSourceCollectionId(null);return;}
    const type=`${initialTemplate.kind}_TEMPLATE`; const ctrl=new AbortController();
    fetch(`/api/collections/source?targetType=${type}&targetId=${initialTemplate.id}`,{signal:ctrl.signal}).then(r=>r.json()).then(d=>setSourceCollectionId(d.collection?.id??null)).catch(()=>{});
    return()=>ctrl.abort();
  },[initialTemplate?.id, experiment?.anonymous]);
  const [message, setMessage] = useState("");
  const [isPending, startTransition] = useTransition();
  const [isDirty, setIsDirty] = useState(false);
  const router = useRouter();
  const recovery = useCharacterFormRecovery("heritage", { catalog: { primitives: availablePrimitives.filter((entry) => primitiveIds.includes(entry.id)), capabilities: availableCapabilities.filter((entry) => capabilityIds.includes(entry.id)) }, form, primitiveIds, capabilityIds, mirroredIds: [...isMirroredIds], orderChanged }, isDirty, (saved) => {
    setRecoveredCatalog(saved.catalog); setForm(saved.form); setPrimitiveIds(saved.primitiveIds); setCapabilityIds(saved.capabilityIds); setIsMirroredIds(new Set(saved.mirroredIds)); setOrderChanged(saved.orderChanged);
    setIsDirty(true); setMessage(characterAuthoring ? "Restored your unfinished character piece." : "Restored your unfinished Atelier draft.");
  });

  const bootstrappedRef = useRef<string | null>(null);
  useEffect(() => {
    if (recovery.restored) return;
    const id = initialTemplate?.id ?? null;
    if (bootstrappedRef.current === id) return;
    bootstrappedRef.current = id;
    if (!initialTemplate) return;
    setForm({
      kind: initialTemplate.kind,
      defaultSize: initialTemplate.defaultSize ?? "MEDIUM",
      name: initialTemplate.name,
      imageUrl: initialTemplate.imageUrl ?? "",
      description: initialTemplate.description ?? "",
      suggestedTraits: initialTemplate.suggestedTraits ?? "",
      isPublic: initialTemplate.isPublic,
      // Phase 8 rev 10: heritage parity — pull sourceOrigin + tags from
      // the loaded template so editing an existing heritage shows its
      // current values (matching item-form.tsx:185-186).
      sourceOrigin: initialTemplate.sourceOrigin ?? "",
      tags: (initialTemplate.tags ?? []).join(", "),
      // Phase 8: per-entity iconography
      iconSource: initialTemplate.iconSource,
      iconKey: initialTemplate.iconKey,
      iconUrl: initialTemplate.iconUrl,
      iconColor: initialTemplate.iconColor ?? "#d8ad54",
    });
    // Check for a saved draft (e.g. when the form unmounted in the panel
    // and remounted in the drawer). If a draft exists, restore primitiveIds
    // and capabilityIds from it instead of the initial data.
    const draftKey = makeDraftKey("template", id, characterAuthoring?.namespace);
    const draft = loadDraft(draftKey);
    if (draft) {
      setPrimitiveIds(draft.primitiveIds);
      setCapabilityIds(draft.capabilityIds);
      // Phase 7 Q-M-UX: restore mirrored set from draft if present.
      // Legacy drafts (pre-mirror-UX) restore an empty set — every slot
      // defaults to non-mirrored, which is the safe default.
      setIsMirroredIds(
        new Set<number>(
          (draft as { isMirroredIds?: number[] }).isMirroredIds ?? [],
        ),
      );
      setIsDirty(true);
      setMessage("Restored your in-progress edits.");
      clearDraft(draftKey);
      return;
    }
    setPrimitiveIds(initialTemplate.primitiveLinks.map((l) => l.primitiveId));
    // Phase 8.1 batch 13.1 follow-up: hydrate capability slots from
    // the loaded row. Previously this was `[]` (overwriting any
    // bundled capabilities on edit, which silently dropped them on
    // save). Mashu 2026-07-22: "if I go to my creations and edit
    // something, it gets me to atelier, opens build modal, but i do
    // not see the capabilities and/or effects I slotted in which is
    // bad."
    setCapabilityIds(
      (initialTemplate.capabilityLinks ?? []).map((cl) => cl.capabilityId),
    );
    // Phase 7 Q-M-UX: restore the per-slot Mirrored flags from the
    // saved row. The DB column was added in migration 0034; legacy
    // rows simply get an empty set (all slots non-mirrored).
    setIsMirroredIds(
      new Set<number>(
        initialTemplate.primitiveLinks
          .filter((l) => l.isMirrored)
          .map((l) => l.primitiveId),
      ),
    );
    setIsDirty(false); // pristine after load
    setMessage(
      characterAuthoring ? "Editing this character’s draft. Apply changes after review." : initialTemplate.userId
        ? "Loaded your template for editing."
        : "Loaded library template. Saving creates your private copy.",
    );
  }, [initialTemplate]);

  // Phase 8 rev 9: re-sync form.kind when initialKind changes. Previously
  // the form only read initialKind in useState(), so a re-pick of "+ New
  // entity → Upbringing" while a Lineage form was already mounted left
  // the header showing "Lineage" until the user clicked Reset. Reset
  // re-reads initialKind (it does `setForm({ ...blankForm, kind:
  // initialKind ?? "LINEAGE" })`) which is why Reset "fixed" the bug —
  // it forced the re-sync by hand. Now we re-sync automatically whenever
  // the parent's initialKind changes AND we're not editing an existing
  // template (edits must preserve the loaded template's kind).
  useEffect(() => {
    if (recovery.restored || initialTemplate) return; // editing — don't override loaded kind
    const targetKind = initialKind ?? "LINEAGE";
    setForm((f) => (f.kind === targetKind ? f : { ...f, kind: targetKind }));
  }, [initialKind, initialTemplate]);

  // Save draft on unmount — when the form unmounts in the panel (split
  // mode exit) or in the drawer, save the current primitiveIds/capabilityIds
  // so the other instance can restore them on mount.
  useEffect(() => {
    if (characterAuthoring) return;
    return () => {
      const id = initialTemplate?.id ?? null;
      const draftKey = makeDraftKey("template", id);
      if (primitiveIds.length > 0 || capabilityIds.length > 0) {
        saveDraft(draftKey, {
          primitiveIds,
          effectIds: [],
          capabilityIds,
          notesByIndex: {},
          // Phase 7 Q-M-UX: persist the mirrored set alongside the
          // draft so a round-trip restore re-applies the user's
          // mirror choices. Stored as array for JSON serializability.
          ...({ isMirroredIds: Array.from(isMirroredIds) } as Record<
            string,
            unknown
          >),
        });
      } else {
        clearDraft(draftKey);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primitiveIds, capabilityIds, initialTemplate?.id]);

  // Mashu 2026-07-09: removed the category filter. All primitives are
  // allowed regardless of template kind. Designers slot whatever makes
  // sense; the schema only enforces that heritage contain primitives +
  // capabilities (no effects, no items), which is checked at save time
  // by the heritage API.
  const allowedPrimitives = availablePrimitives;
  const slottedPrimitives = primitiveIds
    .map((id) => availablePrimitives.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const slottedCapabilities = capabilityIds
    .map((id) => availableCapabilities.find((c) => c.id === id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  useEffect(() => {
    onStateChange?.({
      form,
      primitives: slottedPrimitives,
      capabilities: slottedCapabilities.map((c) => ({
        id: c.id,
        name: c.name,
        category: c.type,
        buCost: recipeCompositionBu(c.primitiveLinks,c.effectLinks),
        ...(c.primitiveLinks ? {primitiveLinks:c.primitiveLinks.map(link=>({...link,primitive:{...link.primitive,category:link.primitive.category??"OTHER"}}))} : {}),
        effects:(c.effectLinks??[]).map(link=>({id:link.effectId,name:link.effect.name,...(link.effect.primitiveLinks?{primitiveLinks:link.effect.primitiveLinks.map(p=>({...p,primitive:{...p.primitive,category:p.primitive.category??"OTHER"}}))}:{})})),
      })),
      isDirty,
    });
  }, [form, slottedPrimitives, slottedCapabilities, onStateChange, isDirty]);

  // External reset trigger from the speed-dial FAB / pinned Save/Reset footer.
  useEffect(() => {
    const handler = () => resetEditor();
    window.addEventListener("sw-sandbox-reset", handler);
    return () => window.removeEventListener("sw-sandbox-reset", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onReset]);

  // External slot trigger: the user can slot primitives AND capabilities
  // into a template. Effect slots will be added once the schema gains
  // template↔effect link support.
  useEffect(() => {
    const handler = (event: Event) => {
      const e = event as CustomEvent<{
        kind: "primitive" | "effect" | "capability";
        id: number | string;
        label: string;
        operation?: "add-reference";
        isMirrored?: boolean;
      }>;
      if (e.detail.kind === "primitive") {
        const id =
          typeof e.detail.id === "string" ? Number(e.detail.id) : e.detail.id;
        if (!Number.isFinite(id)) return;
        setPrimitiveIds((prev) =>
          prev.includes(id) ? (e.detail.operation === "add-reference" ? prev : prev.filter((x) => x !== id)) : [...prev, id],
        );
        if (e.detail.isMirrored !== undefined) setIsMirroredIds((previous) => {
          const next = new Set(previous);
          if (e.detail.isMirrored) next.add(id); else next.delete(id);
          return next;
        });
        setIsDirty(true);
        return;
      }
      if (e.detail.kind === "capability") {
        const id = String(e.detail.id);
        setCapabilityIds((prev) =>
          prev.includes(id) ? (e.detail.operation === "add-reference" ? prev : prev.filter((x) => x !== id)) : [...prev, id],
        );
        setIsDirty(true);
        return;
      }
      // effect kind — no-op until template↔effect links ship.
    };
    (slotEvents ?? window).addEventListener("sw-sandbox-slot", handler);
    return () => (slotEvents ?? window).removeEventListener("sw-sandbox-slot", handler);
  }, []);

  function updateForm(field: keyof HeritageFormState, value: string | boolean) {
    setIsDirty(true);
    setForm((current) => ({ ...current, [field]: value }));
  }

  function togglePrimitive(id: number) {
    setIsDirty(true);
    setPrimitiveIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
    // Phase 7 Q-M-UX: when removing a primitive, drop it from the
    // mirrored set so it doesn't leak across an add/remove cycle.
    // When adding it back later, the user re-checks Mirror explicitly.
    setIsMirroredIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function toggleCapability(id: string) {
    setIsDirty(true);
    setCapabilityIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function resetEditor() {
    recovery.clear();
    setForm({ ...blankForm, kind: initialKind ?? "LINEAGE" });
    setPrimitiveIds([]);
    setCapabilityIds([]);
    setIsMirroredIds(new Set<number>());
    setIsDirty(false); // pristine after reset
    setMessage("Started a fresh template.");
    bootstrappedRef.current = null; // allow re-bootstrap on next entity load
    onReset?.();
  }

  function submitTemplate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (experiment && !experiment.requireAccount("save this draft")) return;
    setMessage("");

    if (!form.name.trim()) {
      setMessage("Name is required.");
      return;
    }

    const body: Record<string, unknown> = {
      ...(orderChanged?{membershipOrder:[...primitiveIds.map(id=>`primitive:${id}`),...capabilityIds.map(id=>`capability:${id}`)]}:{}),
      kind: form.kind,
      defaultSize: form.kind === "LINEAGE" ? form.defaultSize ?? "MEDIUM" : null,
      name: form.name.trim(),
      imageUrl: form.imageUrl.trim() || null,
      description: form.description.trim() || null,
      suggestedTraits: form.suggestedTraits.trim() || null,
      isPublic: characterAuthoring ? false : form.isPublic,
      // Phase 8 rev 10: heritage parity — items/capabilities/effects
      // already POST sourceOrigin + tags. Heritage was missing both;
      // adding them here + on the server closes the gap. Tags are
      // comma-separated in the form; split into string[] for the DB.
      sourceCollectionId,
      sourceOrigin: sourceCollectionId ? null : form.sourceOrigin.trim() || null,
      tags: form.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      primitiveIds,
      // Phase 7 Q-M-UX: also send primitiveSlots for clients that support
      // the new schema. Server accepts either primitiveIds or
      // primitiveSlots (the latter takes precedence when both are sent).
      primitiveSlots: primitiveIds.map((id) => ({
        primitiveId: id,
        isMirrored: isMirroredIds.has(id),
      })),
      capabilityIds,
    };

    // Phase 2: thread `intent` into the PATCH body so the server's
    // dispatch matrix can decide fork vs version-update vs no-op.
    // POST (greenfield) doesn't need intent — the row is always new.
    if (intent && initialTemplate) {
      body["intent"] = intent;
    }

    const url = initialTemplate
      ? `/api/heritage/${initialTemplate.id}`
      : "/api/heritage";
    const method = initialTemplate ? "PATCH" : "POST";

    startTransition(async () => {
      try {
      const response = await saveRequest(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload: unknown = await readJsonResponse(response);

      if (!response.ok) {
        const error =
          payload && typeof payload === "object" && "error" in payload
            ? String(payload.error)
            : "Unable to save template.";
        setMessage(error);
        return;
      }

      // Phase 2: handle the dispatchOutcome shape. The server may have
      // returned a no-op (with a user-facing message) instead of a row.
      const outcome =
        payload && typeof payload === "object" && "dispatchOutcome" in payload
          ? (payload.dispatchOutcome as {
              kind: "no-op" | "forked" | "version-update";
              message?: string;
              newId?: string | number;
              swapTarget?: boolean;
            })
          : null;

      if (outcome?.kind === "no-op") {
        setMessage(outcome.message ?? "Nothing to save.");
        return;
      }

      const template =
        payload && typeof payload === "object" && "template" in payload
          ? (payload.template as HeritageRow)
          : null;

      if (template) {
        if ((await onSaved?.(template)) === false) return;
        recovery.clear();
      }
      resetEditor();
      if (!characterAuthoring) router.refresh();
      setMessage(characterAuthoring ? "Saved to the character draft. Review changes before applying." : `Template "${template?.name ?? "(unnamed)"}" saved.`);
      } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Unable to save. Your edits are still here; please retry."); }
    });
  }

  // Mashu 2026-07-09: Math.abs() per the mirror rule. Defensive.
  const directBu = slottedPrimitives.reduce(
    (sum, p) => sum + Math.abs(p.buCost),
    0,
  );
  const computedBu = directBu + slottedCapabilities.reduce(
    (sum, capability) => sum + recipeCompositionBu(capability.primitiveLinks, capability.effectLinks),
    0,
  );

  return (
    <form
      className="v12-heritage-author grid grid-cols-1 gap-4 rounded-md border border-border bg-card p-4 sm:p-5"
      onSubmit={submitTemplate}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            {initialTemplate
              ? `Edit ${kindSingular(form.kind)}`
              : `New ${kindSingular(form.kind)}`}
          </p>
          {(() => {
            if (characterAuthoring) return null;
            const label = saveIntentLabel(
              intent ?? null,
              initialTemplate?.name ?? null,
            );
            if (!label) return null;
            const isFork = intent === "fork";
            return (
              <span
                data-testid="save-intent-chip"
                className={
                  isFork
                    ? "inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium uppercase tracking-wide text-primary"
                    : "inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium uppercase tracking-wide text-muted-foreground"
                }
                title={
                  isFork
                    ? "Save will create a fork owned by you."
                    : "Save will update in place if you own this; otherwise create a fork."
                }
              >
                {label}
              </span>
            );
          })()}
        </div>
        <div className="flex items-center gap-2">
          {/* Phase 8 rev 8: replaced the legacy <select> with a read-only
              badge. The dropdown was redundant (the kind is already set by
              heritageKind from the + New entity chooser, and the form
              won't even render without one), and the option labels used
              the OLD taxonomy (Race / Background / Archetype) that no
              longer matches the rename to Lineage / Upbringing / Manifest.
              A read-only badge is both clearer and prevents the user from
              picking a kind that doesn't match the URL/chooser selection. */}
          {!initialTemplate ? (
            <span className="inline-flex h-9 items-center rounded-md border border-border bg-muted/40 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {kindSingular(form.kind)}
            </span>
          ) : null}
          <button
            type="button"
            data-drawer-reset
            onClick={resetEditor}
            className="h-9 rounded-md border border-border bg-background px-3 text-sm font-bold text-foreground"
          >
            Reset
          </button>
        </div>
      </div>

      <AuthorChapters defaultActive="identity" order={["identity", "pieces", "publish"]} guideKind={form.kind === "LINEAGE" ? "lineage" : form.kind === "UPBRINGING" ? "upbringing" : "manifest"}>
        <AuthorChapter id="pieces" title="Pieces">
      <PhonePiecePicker allowedKinds={["primitive","capability"]} entries={[...availablePrimitives.map(entry=>({id:entry.id,name:entry.name,kind:"primitive" as const,description:entry.mechanicalOutputText,buCost:entry.buCost})),...availableCapabilities.map(entry=>({id:entry.id,name:entry.name,kind:"capability" as const}))]} onChoose={entry=>{if(entry.kind === "primitive") setPrimitiveIds(previous=>previous.includes(Number(entry.id))?previous:[...previous,Number(entry.id)]);if(entry.kind === "capability") setCapabilityIds(previous=>previous.includes(String(entry.id))?previous:[...previous,String(entry.id)]);setIsDirty(true);}}/>
      <section className="rounded-md border border-border bg-background p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold">
            {kindSingular(form.kind)} Primitives
          </h3>
          <span className="rounded-sm bg-primary px-2 py-1 text-xs font-bold text-primary-foreground">
            {directBu} BU
          </span>
        </div>
        <p className="v12-recipe-budget-summary">Total recipe · {computedBu} BU</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Pick any primitive — categories are not restricted for this kind.
        </p>

        {primitiveIds.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            No primitives slotted. Pick a primitive from the Library
            column and use its &ldquo;Add to active heritage&rdquo; action.
          </p>
        ) : (
          <SortableBundleList className="mt-3 space-y-2" ids={primitiveIds.map(String)} onOrder={order=>{setPrimitiveIds(order.map(Number));setOrderChanged(true);setIsDirty(true);}}>
            {slottedPrimitives.map((p) => (
              <SortableMember id={String(p.id)} label={p.name}
                key={p.id}
                className="v12-author-recipe-piece flex flex-col gap-3 rounded-md border border-border bg-card p-3 text-sm"
              >
                <RecipePrimitiveIdentity mirrored={isMirroredIds.has(p.id)} primitive={p} />
                <div className="v12-recipe-member-controls flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => togglePrimitive(p.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground hover:bg-accent"
                  >
                    <Trash2 className="size-3.5" />
                    <span className="hidden sm:inline">Remove</span>
                  </button>
                </div>
              </SortableMember>
            ))}
          </SortableBundleList>
        )}
      </section>

      <section className="rounded-md border border-border bg-background p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold">Bundled Capabilities</h3>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Capabilities granted automatically when this template is applied.
        </p>

        {capabilityIds.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            No capabilities bundled. Pick a capability from the Library
            column and use its &ldquo;Add to active heritage&rdquo; action.
          </p>
        ) : (
          <SortableBundleList className="mt-3 space-y-2" ids={capabilityIds} onOrder={order=>{setCapabilityIds(order);setOrderChanged(true);setIsDirty(true);}}>
            {slottedCapabilities.map((c) => (
              <SortableMember id={c.id} label={c.name}
                key={c.id}
                className="v12-composite-member group rounded-lg border border-border bg-card p-2.5 text-sm"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <RecipeEntityIdentity targetType="CAPABILITY" id={c.id} kicker={`Granted capability · ${c.type} · ${c.sourceType}`} name={c.name} buCost={recipeCompositionBu(c.primitiveLinks,c.effectLinks)} />
                  <button
                    type="button"
                    onClick={() => toggleCapability(c.id)}
                    aria-label={`Remove ${c.name}`}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-background text-muted-foreground opacity-70 hover:bg-accent group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
                <div className="mt-2 border-t border-border/60 pt-1"><PhonePieceDetails><RecipeComposition id={c.id} {...(c.primitiveLinks ? { primitiveLinks: c.primitiveLinks } : {})} {...(c.effectLinks ? { effectLinks: c.effectLinks } : {})} /></PhonePieceDetails></div>
              </SortableMember>
            ))}
          </SortableBundleList>
        )}
      </section>

        </AuthorChapter>
        <AuthorChapter id="identity" title="Identity">
      <section aria-label="Heritage identity" className="sw-heritage-identity">
        <PortraitInput
          value={form.imageUrl}
          onChange={(value) => updateForm("imageUrl", value)}
          characterName={form.name}
          label="Heritage portrait"
          frame={{ x: 50, y: 20, zoom: 1 }}
          layout="identity"
          identityFields={<>
            <label className="sw-heritage-identity__field">
              <span>Name</span>
              <input
                value={form.name}
                onChange={(event) => updateForm("name", event.target.value)}
                placeholder={`e.g. ${form.kind === "LINEAGE" ? "Ironborn" : form.kind === "UPBRINGING" ? "Sellsword" : "Stormweaver"}`}
                required
              />
            </label>
            {form.kind === "LINEAGE" ? <label className="sw-heritage-identity__field">
              <span>Default size</span>
              <select value={form.defaultSize ?? "MEDIUM"} onChange={event => updateForm("defaultSize", event.target.value)}>
                {CHARACTER_SIZES.map(size => <option key={size} value={size}>
                  {size.charAt(0) + size.slice(1).toLowerCase()} · {SIZE_CAPACITY[size]} Load · {SIZE_BASE_SPEED[size]} ft walk · {Math.ceil(SIZE_BASE_SPEED[size] / 2)} ft swim/climb
                </option>)}
              </select>
              <small>
                {CHARACTER_SIZES.filter(size => size === (form.defaultSize ?? "MEDIUM")).map(size => <span key={size}>
                  {SIZE_CAPACITY[size]} base Load · {SIZE_BASE_SPEED[size]} ft walk · {Math.ceil(SIZE_BASE_SPEED[size] / 2)} ft swim/climb. {" "}
                </span>)}
                Physical and primitives can add to these values. Quickbuild inherits this size.
              </small>
            </label> : null}
            <p className="sw-heritage-identity__hint">A portrait keeps its original colors. Leave it empty to use the icon.</p>
          </>}
        />
        <div className="sw-heritage-identity__icon">
          <IconSlot
            appearance="medallion"
            iconSource={(form.iconSource as IconSource | null) ?? null}
            iconKey={form.iconKey}
            iconUrl={form.iconUrl}
            iconColor={form.iconColor}
            onChange={(next) => setForm({
              ...form,
              iconSource: next.iconSource,
              iconKey: next.iconKey ?? null,
              iconUrl: next.iconUrl ?? null,
              iconColor: next.iconColor,
            })}
            size={40}
            label="Fallback icon"
            helper="Used when there is no portrait."
          />
        </div>
      </section>

      <label className="block text-sm font-medium">
        Description / Lore
        <MarkdownEditor
          textareaClassName="mt-2 min-h-24 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none ring-ring focus:ring-2"
          ariaLabel="Description / Lore" value={form.description}
          onChange={value => updateForm("description", value)}
          placeholder="Lore, mechanics summary, anything notable..."
          rows={4}
        />
      </label>

      <label className="block text-sm font-medium">
        Suggested Traits (markdown)
        <MarkdownEditor
          textareaClassName="mt-2 min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none ring-ring focus:ring-2"
          ariaLabel="Suggested traits" value={form.suggestedTraits}
          onChange={value => updateForm("suggestedTraits", value)}
          placeholder="Personality traits, hooks, suggested names..."
          rows={3}
        />
      </label>


        </AuthorChapter>

        <AuthorChapter id="publish" title="Publish">
      <AuthorPublishFields
        sourceCollectionId={sourceCollectionId}
        onSourceCollectionChange={setSourceCollectionId}
        tags={form.tags}
        sourceOrigin={form.sourceOrigin}
        isPublic={form.isPublic}
        onTagsChange={(value) => updateForm("tags", value)}
        onSourceOriginChange={(value) => updateForm("sourceOrigin", value)}
        onPublicChange={(value) => updateForm("isPublic", value)}
        tagsPlaceholder="fire, knight, focus"
        sourcePlaceholder="manual | build:<id> | …"
      />

        </AuthorChapter>
      </AuthorChapters>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          data-sandbox-submit
          disabled={isPending}
          className="h-10 rounded-md bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {isPending
            ? "Saving..."
            : characterAuthoring
              ? characterAuthoring.isEditing ? "Update draft" : "Add to draft"
            : initialTemplate
              ? "Save Changes"
              : `Create ${kindSingular(form.kind)}`}
        </button>
        {message ? (
          <p className="text-sm text-muted-foreground">{message}</p>
        ) : null}
      </div>
    </form>
  );
}
