"use client";
import { MarkdownEditor } from "@/components/ui/markdown-editor";
import { useAtelierExperiment } from "./atelier-experiment";
import { PhonePiecePicker } from "./phone-piece-picker";
import {readTableGuidance,writeTableGuidance,type TableGuidance} from "@/lib/capabilities/table-guidance";
import { RollResolutionEditor } from "./roll-resolution-editor";
import { EMPTY_RESOLUTION, readRollResolution, writeRollResolution, type RollResolution } from "@/lib/capabilities/roll-resolution";
import { readJsonResponse } from "@/lib/http/read-json-response";
import { RecipePrimitiveIdentity } from "./recipe-primitive-identity";
import { AuthorChapters, AuthorChapter } from "./author-chapters";
import { SortableBundleList,SortableMember } from "@/components/characters/workspace/sortable-bundle-list";

// EffectForm: controlled form-only composer for effects.
// Receives optional initialEffect for ?edit= pre-fill.
// Fires onStateChange so the page can render a live preview.
// Save logic lives here. Library + preview + saved-effects are owned by the page.
import { Trash2 } from "lucide-react";
import { useMemo, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { EffectFormState, SlottedPrimitive } from "./effect-form-preview";
import { type CharacterSlotMetadata, useCharacterAuthoring, useCharacterFormRecovery } from "./character-authoring-context";
import { AuthorPublishFields } from "./author-publish-fields";
import { saveIntentLabel } from "@/lib/publishing/save-intent";
import { computeEffectContentHash } from "@/lib/publishing/hash-content";
import { IconSlot } from "@/components/icons/icon-slot";
import type { IconSource } from "@/components/icons/icon-display";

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
    notes?: string | null;
    /**
     * Phase 7 Q-M-UX: per-slot Mirrored flag from the DB. Defaulted
     * to false when reading legacy rows that predate migration 0034.
     */
    isMirrored?: boolean;
    primitive: {
      id: number;
      name: string;
      category: string;
      buCost: number;
    };
  }>;
  // Phase 8: per-entity iconography
  iconSource: string | null;
  iconKey: string | null;
  iconUrl: string | null;
  iconColor: string;
};

export type EffectFormSlot = {
  primitiveId: number;
  quantity: number;
  /**
   * Per-slot notes from the source row. Optional in the UI; the form
   * silently carries them so a "save with no edits" round-trip computes
   * the same content hash as the source's stored hash. Without this, the
   * dispatcher's no-op short-circuit never fires for legacy rows.
   */
  notes?: string | undefined;
  /**
   * Phase 7 Q-M-UX: per-slot Mirrored flag. Drives the BU debt at
   * template/character-creation time but does NOT change the effect's
   * own BU cost. Defaults to false.
   */
  isMirrored: boolean;
  primitive: {
    id: number;
    name: string;
    category: string;
    buCost: number;
  };
};

const blankForm: EffectFormState = {
  name: "",
  narrativeDescription: "",
  sourceOrigin: "",
  tags: "",
  isPublic: false,
  // Phase 8: per-entity iconography
  iconSource: null,
  iconKey: null,
  iconUrl: null,
  iconColor: "#d8ad54",
};

export function EffectForm({
  initialEffect,
  saveRequest = fetch,
  slotEvents,
  initialPrimitiveIds = [],
  initialPrimitiveSlots = {},
  availablePrimitives: sourcePrimitives,
  intent,
  sourceId: _sourceId, // Phase 2: kept for the future when forms use sourceId in the body; the PATCH route reads it from the URL.
  onStateChange,
  onSaved,
  onReset,
}: {
  saveRequest?: typeof fetch;
  slotEvents?: EventTarget;
  initialPrimitiveIds?: number[];
  initialPrimitiveSlots?: Record<number, CharacterSlotMetadata>;
  initialEffect?: EffectRow | null;
  /**
   * The list of primitives the user can slot in. Passed from the page so the
   * picker can be rendered when the user clicks "+ Slot primitive".
   */
  availablePrimitives: Array<{
    id: number;
    name: string;
    category: string;
    buCost: number;
    mechanicalOutputText?: string | null;
    narrativeRule?: string | null;
  }>;
  /**
   * Phase 2: the save intent from `?intent=fork|load`. The PATCH route
   * reads this from the body to decide between fork-on-save and
   * version-update. Null = greenfield (POST, not PATCH).
   */
  intent?: "fork" | "load" | null;
  /**
   * Phase 2: the source row's id. Currently the URL `/api/effects/[id]`
   * carries this, but forms that need it for client-side logic can read
   * it from here. The PATCH route uses the URL param.
   */
  sourceId?: string | number | null;
  onStateChange?: (state: {
    form: EffectFormState;
    slots: EffectFormSlot[];
    /**
     * True once the user has touched the form since the last reset/save/load.
     */
    isDirty: boolean;
  }) => void;
  onSaved?: (effect: EffectRow) => void;
  onReset?: () => void;
}) {
  const characterAuthoring = useCharacterAuthoring();
  const experiment = useAtelierExperiment();
  const [recoveredCatalog, setRecoveredCatalog] = useState<{ primitives: typeof sourcePrimitives } | null>(null);
  const availablePrimitives = useMemo(() => [...sourcePrimitives, ...(recoveredCatalog?.primitives ?? []).filter((entry) => !sourcePrimitives.some((current) => current.id === entry.id))], [sourcePrimitives, recoveredCatalog]);

  const [table,setTable]=useState<TableGuidance|null>(null);
  const [resolution,setResolution] = useState<RollResolution>({...EMPTY_RESOLUTION});
  const [orderChanged,setOrderChanged]=useState(false);
  const [form, setForm] = useState<EffectFormState>(blankForm);
  const [slots, setSlots] = useState<EffectFormSlot[]>(() => initialPrimitiveIds.flatMap((id, index) => { const primitive = availablePrimitives.find(p => p.id === id); return primitive ? [{ primitiveId: id, primitive, quantity: 1, isMirrored: false, ...initialPrimitiveSlots[id] }] : []; }));
  const [sourceCollectionId, setSourceCollectionId] = useState<string | null>(null);
  useEffect(()=>{
    if(experiment?.anonymous || !initialEffect?.id){setSourceCollectionId(null);return;}
    const type="EFFECT"; const ctrl=new AbortController();
    fetch(`/api/collections/source?targetType=${type}&targetId=${initialEffect.id}`,{signal:ctrl.signal}).then(r=>r.json()).then(d=>setSourceCollectionId(d.collection?.id??null)).catch(()=>{});
    return()=>ctrl.abort();
  },[initialEffect?.id, experiment?.anonymous]);
  const [message, setMessage] = useState("");
  const [isPending, startTransition] = useTransition();
  const [isDirty, setIsDirty] = useState(false);
  const router = useRouter();
  const recovery = useCharacterFormRecovery("effect", { catalog: { primitives: availablePrimitives.filter((entry) => slots.some((slot) => slot.primitiveId === entry.id)) }, form, slots, resolution, table, orderChanged }, isDirty, (saved) => {
    setTable(saved.table ?? null); setRecoveredCatalog(saved.catalog); setForm(saved.form); setResolution(saved.resolution ?? {...EMPTY_RESOLUTION}); setSlots(saved.slots); setOrderChanged(saved.orderChanged);
    setIsDirty(true); setMessage(characterAuthoring ? "Restored your unfinished character piece." : "Restored your unfinished Atelier draft.");
  });

  // Pre-load from initialEffect — only on mount or when the user loads
  // a different entity (id changes). Without the id check, switching
  // rows in the library would not refresh the form.
  const bootstrappedRef = useRef<string | null>(null);
  useEffect(() => {
    if (recovery.restored) return;
    const id = initialEffect?.id ?? null;
    if (bootstrappedRef.current === id) return;
    bootstrappedRef.current = id;
    if (!initialEffect) return;
    const guidance=readTableGuidance(initialEffect.narrativeDescription);
    // Hydrate optional play intent when loading an effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTable(guidance.table);
    const resolved=readRollResolution(guidance.description);
    // Rehydrate the loaded entity together with the rest of this editor.
    setResolution(resolved.resolution);
    setForm({
      name: initialEffect.name,
      narrativeDescription: resolved.description,
      sourceOrigin: initialEffect.sourceOrigin ?? "",
      tags: (initialEffect.tags ?? []).join(", "),
      isPublic: initialEffect.isPublic,
      // Phase 8: per-entity iconography
      iconSource: initialEffect.iconSource,
      iconKey: initialEffect.iconKey,
      iconUrl: initialEffect.iconUrl,
      iconColor: initialEffect.iconColor,
    });
    setSlots(
      initialEffect.primitiveLinks.map((link) => ({
        primitiveId: link.primitiveId,
        quantity: link.quantity,
        notes: link.notes ?? undefined,
        // Phase 7 Q-M-UX: read per-slot Mirrored flag from the link.
        // `link.isMirrored` is the DB column we just added in migration 0034.
        isMirrored: link.isMirrored ?? false,
        primitive: link.primitive,
      })),
    );
    setIsDirty(false); // pristine after load
    setMessage(
      characterAuthoring ? "Editing this character’s draft. Apply changes after review." : initialEffect.userId
        ? "Loaded your effect for editing."
        : "Loaded library effect. Saving creates your private copy.",
    );
  }, [initialEffect]);

  // Fire onStateChange.
  useEffect(() => {
    onStateChange?.({ form:{...form,narrativeDescription:writeTableGuidance(writeRollResolution(form.narrativeDescription,resolution),table)}, slots, isDirty });
  }, [form, slots, onStateChange, isDirty, resolution, table]);

  // External reset trigger from the speed-dial FAB / pinned Save/Reset footer.
  useEffect(() => {
    const handler = () => resetEditor();
    window.addEventListener("sw-sandbox-reset", handler);
    return () => window.removeEventListener("sw-sandbox-reset", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onReset]);

  // External slot trigger: the user clicks a primitive in the Library
  // column and taps "Slot into build" in its preview. EffectForm only
  // accepts primitives, so filter on kind and ignore everything else.
  useEffect(() => {
    const handler = (event: Event) => {
      const e = event as CustomEvent<{
        kind: "primitive" | "effect" | "capability";
        id: number | string;
        label: string;
        operation?: "add-reference";
      } & CharacterSlotMetadata>;
      if (e.detail.kind !== "primitive") return;
      const id =
        typeof e.detail.id === "string" ? Number(e.detail.id) : e.detail.id;
      if (!Number.isFinite(id)) return;
      addSlot(id, e.detail.operation === "add-reference", {
          ...(e.detail.isMirrored !== undefined ? { isMirrored: e.detail.isMirrored } : {}),
          ...(e.detail.quantity !== undefined ? { quantity: e.detail.quantity } : {}),
          ...(e.detail.role !== undefined ? { role: e.detail.role } : {}),
        });
    };
    (slotEvents ?? window).addEventListener("sw-sandbox-slot", handler);
    return () => (slotEvents ?? window).removeEventListener("sw-sandbox-slot", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availablePrimitives]);

  function updateForm(field: keyof EffectFormState, value: string | boolean) {
    setIsDirty(true);
    setForm((current) => ({ ...current, [field]: value }));
  }

  function addSlot(primitiveId: number, referenceOnly = false, metadata: CharacterSlotMetadata = {}) {
    setIsDirty(true);
    setSlots((current) => {
      const existing = current.find((s) => s.primitiveId === primitiveId);
      if (existing && referenceOnly) return Object.keys(metadata).length ? current.map((slot) => slot.primitiveId === primitiveId ? { ...slot, ...metadata } : slot) : current;
      if (existing) {
        return current.map((s) =>
          s.primitiveId === primitiveId
            ? { ...s, quantity: s.quantity + 1 }
            : s,
        );
      }
      const primitive = availablePrimitives.find((p) => p.id === primitiveId);
      if (!primitive) return current;
      return [
        ...current,
        { primitiveId, quantity: 1, primitive, isMirrored: false, ...metadata },
      ];
    });
  }

  function updateQuantity(primitiveId: number, quantity: number) {
    setIsDirty(true);
    setSlots((current) =>
      current.map((s) =>
        s.primitiveId === primitiveId
          ? { ...s, quantity: Math.max(1, quantity) }
          : s,
      ),
    );
  }

  function removeSlot(primitiveId: number) {
    setIsDirty(true);
    setSlots((current) => current.filter((s) => s.primitiveId !== primitiveId));
  }

  function resetEditor() {
    recovery.clear();
    setResolution({...EMPTY_RESOLUTION}); setTable(null);
    setForm(blankForm);
    setSlots([]);
    setIsDirty(false); // pristine after reset
    setMessage("Started a fresh effect.");
    bootstrappedRef.current = null; // allow re-bootstrap on next entity load
    onReset?.();
  }

  function submitEffect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (experiment && !experiment.requireAccount("save this draft")) return;
    setMessage("");

    const body: Record<string, unknown> = {
      ...(orderChanged?{membershipOrder:slots.map(s=>`primitive:${s.primitiveId}`)}:{}),
      name: form.name,
      narrativeDescription: writeTableGuidance(writeRollResolution(form.narrativeDescription,resolution),table),
      sourceCollectionId,
      sourceOrigin: sourceCollectionId ? null : form.sourceOrigin || null,
      tags: form.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      isPublic: characterAuthoring ? false : form.isPublic,
      primitiveSlots: slots.map((s) => ({
        primitiveId: s.primitiveId,
        quantity: s.quantity,
        notes: s.notes ?? "",
        // Phase 7 Q-M-UX: per-slot Mirrored flag drives the BU debt at
        // template/character-creation time but does NOT change the
        // effect's own BU cost.
        isMirrored: s.isMirrored,
      })),
    };

    // Phase 2: thread `intent` into the PATCH body so the server's
    // dispatch matrix can decide fork vs version-update vs no-op.
    // POST (greenfield) doesn't need intent — the row is always new.
    if (intent && initialEffect) {
      body["intent"] = intent;
    }

    const url = initialEffect ? `/api/effects/${initialEffect.id}` : "/api/effects";
    const method = initialEffect ? "PATCH" : "POST";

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
            : "Unable to save effect.";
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

      const effect =
        payload && typeof payload === "object" && "effect" in payload
          ? (payload.effect as EffectRow)
          : null;

      if (effect) {
        window.dispatchEvent(new CustomEvent("sw:library-changed"));
      recovery.clear();
      onSaved?.(effect);
      }
      resetEditor();
      if (!characterAuthoring) router.refresh();
      setMessage(characterAuthoring ? "Saved to the character draft. Review changes before applying." : `Effect "${effect?.name ?? "(unnamed)"}" saved.`);
      } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Unable to save. Your edits are still here; please retry."); }
    });
  }

  const totalBu = slots.reduce(
    (sum, slot) => sum + Math.abs(slot.primitive.buCost * slot.quantity),
    0,
  );

  return (
    <form
      className="v12-effect-author grid grid-cols-1 gap-4 rounded-md border border-border bg-card p-4 sm:p-5"
      onSubmit={submitEffect}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            {initialEffect ? "Inspect Effect" : "Add New Effect"}
          </p>
          {(() => {
            if (characterAuthoring) return null;
            const label = saveIntentLabel(
              intent ?? null,
              initialEffect?.name ?? null,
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
        <button
          type="button"
          data-drawer-reset
            onClick={resetEditor}
          className="h-9 rounded-md border border-border bg-background px-3 text-sm font-bold text-foreground"
        >
          Reset
        </button>
      </div>

      <AuthorChapters defaultActive="identity" order={["identity", "pieces", "table", "publish"]} guideKind="effect">
        <AuthorChapter id="pieces" title="Pieces">
      <PhonePiecePicker allowedKinds={["primitive"]} entries={[...availablePrimitives.map(entry=>({id:entry.id,name:entry.name,kind:"primitive" as const,description:entry.mechanicalOutputText,buCost:entry.buCost}))]} onChoose={entry=>{if(entry.kind === "primitive") addSlot(Number(entry.id),true);setIsDirty(true);}}/>
      <section className="rounded-md border border-border bg-background p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold">Slotted Primitives</h3>
          <span className="v12-kicker">Direct composition</span>
        </div>
        {slots.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            No primitives slotted yet. Pick a primitive from the Library
            column and use its &ldquo;Add to active effect&rdquo; action.
          </p>
        ) : (
          <SortableBundleList className="mt-3 space-y-2" ids={slots.map(s=>String(s.primitiveId))} onOrder={order=>{setSlots(order.map(id=>slots.find(s=>String(s.primitiveId)===id)!));setOrderChanged(true);setIsDirty(true);}}>
            {slots.map((slot) => (
              <SortableMember id={String(slot.primitiveId)} label={slot.primitive.name}
                key={slot.primitiveId}
                className="v12-author-recipe-piece flex items-center gap-2 rounded-md border border-border bg-card p-2"
              >
                <RecipePrimitiveIdentity mirrored={slot.isMirrored} primitive={{...availablePrimitives.find(p => p.id === slot.primitiveId),...slot.primitive,id:slot.primitiveId}} />
                <div className="v12-recipe-member-controls flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => removeSlot(slot.primitiveId)}
                    aria-label={`Remove ${slot.primitive.name}`}
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-md border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-accent"
                  >
                    <Trash2 className="size-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
              </SortableMember>
            ))}
          </SortableBundleList>
        )}
      </section>

        </AuthorChapter>
        <AuthorChapter id="identity" title="Identity">
      {/* Phase 7.5 v4-rev: mobile layout — Icon + Name on
          one row. Mashu: "And in effects just the name and
          icon on the same row." */}
      <div className="grid grid-cols-[auto_1fr] items-center gap-2 md:hidden">
        <div>
          <IconSlot
            appearance="medallion"
            iconSource={(form.iconSource as IconSource | null) ?? null}
            iconKey={form.iconKey ?? null}
            iconUrl={form.iconUrl ?? null}
            iconColor={form.iconColor ?? "#d8ad54"}
            onChange={(next) =>
              setForm({
                ...form,
                iconSource: next.iconSource,
                iconKey: next.iconKey ?? null,
                iconUrl: next.iconUrl ?? null,
                iconColor: next.iconColor,
              })
            }
            size={56}
            label="Icon"
            helper=""
          />
        </div>
        <label className="block text-sm font-medium">
          Effect Name
          <input
            className="mt-1.5 h-9 w-full rounded-md border border-input bg-background px-3 text-base outline-none ring-ring focus:ring-2"
            value={form.name}
            onChange={(event) => updateForm("name", event.target.value)}
            placeholder="Vertigo Spasms"
            required
          />
        </label>
      </div>

      {/* Desktop layout — original full-width stack.
          Hidden on mobile, shown on md+. */}
      <div className="hidden md:block">
        <IconSlot
          appearance="medallion"
          iconSource={(form.iconSource as IconSource | null) ?? null}
          iconKey={form.iconKey}
          iconUrl={form.iconUrl}
          iconColor={form.iconColor}
          onChange={(next) =>
            setForm({
              ...form,
              iconSource: next.iconSource,
              iconKey: next.iconKey ?? null,
              iconUrl: next.iconUrl ?? null,
              iconColor: next.iconColor,
            })
          }
          size={56}
          label="Icon"
          helper="Pick from game-icons.net or upload your own."
        />
      </div>

      <label className="hidden text-sm font-medium md:block">
        Effect Name
        <input
          className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none ring-ring focus:ring-2"
          value={form.name}
          onChange={(event) => updateForm("name", event.target.value)}
          placeholder="Vertigo Spasms"
          required
        />
      </label>

      <label className="block text-sm font-medium">
        Verbose Description
        <MarkdownEditor
          textareaClassName="mt-2 min-h-24 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none ring-ring focus:ring-2"
          ariaLabel="Verbose description" value={form.narrativeDescription}
          onChange={value => updateForm("narrativeDescription", value)}
          placeholder="What does this effect do and feel like in play?"
        />
      </label>

        </AuthorChapter>
        <AuthorChapter id="table" title="At the table"><RollResolutionEditor value={resolution} onChange={value=>{setResolution(value);setIsDirty(true);}}/></AuthorChapter>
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
        tagsPlaceholder="debuff, poison, movement"
        sourcePlaceholder="Core Campaign"
      />

        </AuthorChapter>
      </AuthorChapters>
      <div className="flex flex-wrap items-center gap-3">
        <button
          className="h-10 rounded-md bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-60"
          disabled={isPending}
          type="submit"
          data-sandbox-submit
        >
          {isPending ? "Saving..." : characterAuthoring ? (characterAuthoring.isEditing ? "Update draft" : "Add to draft") : "Save Effect"}
        </button>
        {message ? (
          <p className="text-sm text-muted-foreground">{message}</p>
        ) : null}
      </div>
    </form>
  );
}

// DEAD CODE REMOVED — Phase-7 cleanup: the in-form PrimitivePicker
// was removed because the "+ Slot primitive" button was removed.
// Slotting primitives happens via the Library column's "Slot into
// build" action. PrimitivePicker is gone; the slot list is rendered
// directly from the `slots` state.
//
// The function used to live here.
