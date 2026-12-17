"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Shuffle, Check, Eye, Crown } from "lucide-react";
import { CatalogueQuickLook } from "@/components/library/catalogue-quick-look";
import { MonsterQuickDetails } from "@/components/monsters/monster-quick-details";
import { MonsterPortrait } from "@/components/monsters/monster-portrait";
import { BestiaryFilterFields } from "@/components/monsters/bestiary-filter-fields";
import { bestiaryFilterParams, bestiaryLabel, type BestiaryFilterValues } from "@/lib/monsters/profile";
import {
  appraiseRoster, type EncounterDefinition, type CreatureSummary,
} from "@/lib/encounters/model";
import { groupBudgetLimit, type EncounterGroup } from "@/lib/encounters/groups";

export function EncounterGroupPicker({
  partyBu,
  partySize,
  disabled,
  selected,
  onChoose,
  onPreview,
}: {
  partyBu: number | null;
  partySize: number | null;
  disabled: boolean;
  selected: EncounterDefinition["entries"];
  onChoose: (group: EncounterGroup) => void;
  onPreview: (creature: CreatureSummary) => void;
}) {
  const id = useId();
  const [filters, setFilters] = useState<BestiaryFilterValues>({});
  const identity = bestiaryFilterParams(filters);
  const restricting = Object.values(identity).map(bestiaryLabel).join(" · ");
  const [mode, setMode] = useState<"total" | "perCreature">("total");
  const [customBudget, setCustomBudget] = useState("100"),
    [usePartyBudget, setUsePartyBudget] = useState(true);
  const budget =
    usePartyBudget && partyBu !== null && partyBu > 0
      ? String(partyBu)
      : customBudget;
  const [customCount, setCustomCount] = useState<string | null>(null);
  const count =
    customCount ?? String(Math.max(1, Math.min(20, partySize ?? 4)));
  const [items, setItems] = useState(""),
    [boss, setBoss] = useState("");
  const [groups, setGroups] = useState<EncounterGroup[]>([]),
    [active, setActive] = useState(0);
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [lastLimits, setLastLimits] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const signature = (entries: EncounterDefinition["entries"]) =>
    entries
      .map((e) => `${e.templateId}:${e.version}:${e.quantity}`)
      .sort()
      .join("|");
  const chosen = signature(selected),
    group = groups[active];
  const suggestion = group && appraiseRoster(group, group.creatures).opposition;
  const total = groupBudgetLimit(Number(budget), Number(count), {
    mode,
    bossBudget: boss === "" ? null : Number(boss),
  });
  async function shuffle() {
    if (pending || disabled) return;
    const limit = Number(budget),
      size = Number(count),
      itemLimit = items === "" ? null : Number(items),
      bossLimit = boss === "" ? null : Number(boss);
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 10_000_000 ||
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > 20 ||
      (itemLimit !== null &&
        (!Number.isSafeInteger(itemLimit) ||
          itemLimit < 0 ||
          itemLimit > 10_000_000)) ||
      (bossLimit !== null &&
        (!Number.isSafeInteger(bossLimit) ||
          bossLimit < 1 ||
          bossLimit > 10_000_000))
    ) {
      setError(
        "Choose a positive whole-number budget and 1–20 copies. An optional boss limit must be positive. The equipment limit can be zero.",
      );
      return;
    }
    setPending(true);
    setError("");
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    try {
      const response = await fetch("/api/encounters/groups", {
        method: "POST",
        cache: "no-store",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...identity,
          budget: limit,
          count: size,
          mode,
          bossBudget: bossLimit,
          itemBudget: itemLimit,
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Could not suggest a group.");
      if (!Array.isArray(data.groups) || !data.groups.length)
        throw new Error("No complete group fits these limits.");
      setGroups(data.groups);
      setActive(0);
      setLastLimits(
        `${size} ${size === 1 ? "copy" : "copies"} · ${mode === "total" ? `${limit} BU total` : `${limit} BU per regular entry`}${bossLimit === null ? "" : ` · boss ≤ ${bossLimit} BU`}${itemLimit === null ? "" : " · equipment ≤ " + itemLimit + " BU"}${restricting ? " · " + restricting : ""}`,
      );
    } catch (reason) {
      if (!request.signal.aborted)
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not suggest a group.",
        );
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }
  return (
    <div className="sw-encounter-group-picker">
      <fieldset
        className="sw-encounter-shuffle-kit"
        disabled={disabled || pending}
      >
        <legend>Build your opposition</legend>
        <div
          className="sw-encounter-budget-mode"
          role="group"
          aria-label="Shuffle budget mode"
        >
          <button
            type="button"
            className="sw-metal-button"
            aria-pressed={mode === "total"}
            onClick={() => setMode("total")}
          >
            Whole group
          </button>
          <button
            type="button"
            className="sw-metal-button"
            aria-pressed={mode === "perCreature"}
            onClick={() => {
              setMode("perCreature");
              setCustomBudget(budget);
              setUsePartyBudget(false);
            }}
          >
            Per copy
          </button>
        </div>
        <div className="sw-encounter-shuffle-controls">
          <label>
            {mode === "total" ? "Total Bestiary BU" : "BU per regular copy"}
            <input
              type="number"
              min="1"
              max="10000000"
              step="1"
              value={budget}
              onChange={(e) => {
                setCustomBudget(e.target.value);
                setUsePartyBudget(false);
              }}
            />
          </label>
          <label>
            Copies
            <input
              type="number"
              min="1"
              max="20"
              step="1"
              value={count}
              onChange={(e) => setCustomCount(e.target.value)}
            />
          </label>
          <label>
            Boss max BU <small>optional</small>
            <input
              type="number"
              min="1"
              max="10000000"
              step="1"
              placeholder="No boss"
              value={boss}
              onChange={(e) => setBoss(e.target.value)}
            />
          </label>
          <label>
            Group Item BU <small>optional</small>
            <input
              type="number"
              min="0"
              max="10000000"
              step="1"
              placeholder="No limit"
              value={items}
              onChange={(e) => setItems(e.target.value)}
            />
          </label>
        </div>
        <div className="sw-encounter-shuffle-summary">
          <span>
            {Number.isSafeInteger(total) && total > 0
              ? `Up to ${total} Bestiary BU`
              : "Enter your limits"}
            {boss !== "" ? " · includes one boss" : ""}
          </span>
          {partyBu !== null && partyBu > 0 && (
            <button
              type="button"
              className="sw-encounter-text-action"
              onClick={() => {
                setMode("total");
                setUsePartyBudget(true);
              }}
            >
              Use party base BU · {partyBu}
            </button>
          )}
        </div>
        {boss !== "" && (
          <p className="sw-encounter-help">
            The boss replaces one regular copy.
            {mode === "total"
              ? " Its BU is included in the whole-group limit."
              : " The other copies each use the regular limit."}
          </p>
        )}
        <details>
          <summary>Bestiary filters{restricting ? " · " + restricting : ""}</summary>
          <div className="sw-bestiary-filters"><BestiaryFilterFields values={filters}
            onChange={(field, value) => setFilters(current => ({ ...current, [field]: value }))}/></div>
          {restricting && <button type="button" className="sw-encounter-text-action" onClick={() => setFilters({})}>
            Clear Bestiary filters
          </button>}
        </details>
        <button
          type="button"
          className="sw-metal-button sw-encounter-shuffle-action"
          onClick={() => void shuffle()}
        >
          <Shuffle size={17} />
          {pending
            ? "Finding groups…"
            : groups.length
              ? "Shuffle again"
              : "Shuffle groups"}
        </button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {groups.length > 0 && (
        <>
          <div
            className="sw-encounter-group-tabs"
            role="tablist"
            aria-label="Suggested groups"
          >
            {groups.map((option, index) => (
              <button
                type="button"
                key={signature(option.entries)}
                className="sw-metal-button"
                role="tab"
                aria-selected={active === index}
                  aria-controls={`${id}-roster`}
                id={`${id}-option-${index}`}
                tabIndex={active === index ? 0 : -1}
                onClick={() => setActive(index)}
                onKeyDown={(e) => {
                  if (
                    !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
                  )
                    return;
                  e.preventDefault();
                  const next =
                    e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? groups.length - 1
                        : (index +
                            (e.key === "ArrowLeft" ? -1 : 1) +
                            groups.length) %
                          groups.length;
                  setActive(next);
                  e.currentTarget.parentElement
                    ?.querySelectorAll<HTMLButtonElement>("button")
                    [next]?.focus();
                }}
              >
                <span>Group {index + 1}</span>
                <small>
                  {option.creatureBu + option.itemBu} combined BU
                </small>
                {chosen === signature(option.entries) && (
                  <Check size={14} aria-label="Chosen" />
                )}
              </button>
            ))}
          </div>
          <p className="sw-encounter-help sw-encounter-last-limits">
            Generated with: {lastLimits}
          </p>
        </>
      )}
      {group && suggestion ? (
        <section
          className={`sw-encounter-group-card${chosen === signature(group.entries) ? " is-chosen" : ""}`}
          role="tabpanel"
          id={`${id}-roster`}
          aria-labelledby={`${id}-option-${active}`}
        >
          <header>
            <div>
              <h3>Group {active + 1}</h3>
              <small>
                {group.count} {group.count === 1 ? "copy" : "copies"} · {suggestion.actors} independent {suggestion.actors === 1 ? "actor" : "actors"}<br/>
                {suggestion.baseBu} base BU + {suggestion.externalBu} External BU
                {" "}({group.itemBu} Item BU included)
              </small>
            </div>
            <button
              type="button"
              className="sw-metal-button"
              disabled={disabled || pending}
              aria-pressed={chosen === signature(group.entries)}
              onClick={() => onChoose(group)}
            >
              <Check size={16} />
              {chosen === signature(group.entries)
                ? "Group chosen"
                : selected.length
                  ? "Replace roster"
                  : "Use this group"}
            </button>
          </header>
          {group.entries.map((entry) => {
            const creature = group.creatures.find(
              (c) =>
                c.templateId === entry.templateId &&
                c.version === entry.version,
            )!;
            const isBoss =
              group.boss?.templateId === entry.templateId &&
              group.boss.version === entry.version;
            return (
              <article
                key={`${entry.templateId}:${entry.version}`}
                data-preview-trigger="true"
                className="sw-encounter-group-creature"
              >
                <span className="v12-entry-glyph">
                  <MonsterPortrait imageUrl={creature.imageUrl} name={creature.name} size={32} />
                </span>
                <button
                  type="button"
                  className="sw-encounter-group-opener"
                  data-quick-look-opener
                  onClick={() => onPreview(creature)}
                >
                  <strong>
                    {entry.quantity} × {creature.name}
                    {isBoss && (
                      <span className="sw-encounter-boss-label">
                        <Crown size={12} />
                        Boss
                      </span>
                    )}
                  </strong>
                  <small>
                    {creature.classification || creature.role || "Bestiary entry"} · {creature.budget} BU each
                    {creature.itemBu ? ` + ${creature.itemBu} Item BU` : ""}
                  </small>
                </button>
                <button
                  type="button"
                  className="sw-metal-button sw-encounter-icon-action"
                  aria-label={`Preview ${creature.name}`}
                  onClick={() => onPreview(creature)}
                >
                  <Eye size={16} />
                </button>
                <CatalogueQuickLook name={creature.name}>
                  <MonsterQuickDetails
                    id={entry.templateId}
                    version={entry.version}
                    tactics={creature.tactics}
                  />
                </CatalogueQuickLook>
              </article>
            );
          })}
        </section>
      ) : (
        !pending && (
          <div className="sw-encounter-group-empty">
            <Shuffle size={22} />
            <p>
              Shuffle up to three groups, inspect their entries, then choose a
              roster.
            </p>
          </div>
        )
      )}
      <p className="sw-encounter-help">
        The generator limits Bestiary budgets and equipment separately. Check independent actions and External BU in the roster before deciding how difficult the encounter will be.
      </p>
    </div>
  );
}
