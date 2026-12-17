"use client";
import type {
  appraiseEncounter,
  EncounterDefinition,
} from "@/lib/encounters/model";
import { budgetRows } from "@/lib/encounters/budget";
export function EncounterBudgetReadout({
  draft,
  appraisal,
  onEditParty,
}: {
  draft: EncounterDefinition;
  appraisal: ReturnType<typeof appraiseEncounter>;
  onEditParty?: () => void;
}) {
  return (
    <section
      className="sw-encounter-readout"
      aria-label="Live encounter budget comparison"
    >
      <header>
        <strong>Budget comparison</strong>
        {onEditParty && <button
          type="button"
          className="sw-encounter-text-action"
          onClick={onEditParty}
        >
          Edit party
        </button>}
      </header>
      <table>
        <caption className="sr-only">
          Budget and independent actor totals for each side
        </caption>
        <thead>
          <tr>
            <th scope="col">BU</th>
            <th scope="col">Party</th>
            <th scope="col">Opposition</th>
          </tr>
        </thead>
        <tbody>
          {budgetRows.map(([key, label]) => (
            <tr key={key} className={key === "total" ? "sw-encounter-readout-total" : undefined}>
              <th scope="row">{label}</th>
              <td>{appraisal.party[key] ?? "—"}</td>
              <td aria-live={key === "total" ? "polite" : undefined}>
                {appraisal.missing ? "…" : appraisal.opposition[key]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {appraisal.difference !== null && (
        <p className="sw-encounter-help">
          Opposition{" "}
          {appraisal.difference === 0
            ? "matches the party total"
            : `${Math.abs(appraisal.difference)} BU ${appraisal.difference > 0 ? "above" : "below"} the party`}
          {appraisal.ratio === null ? "" : ` · ${appraisal.ratio.toFixed(2)}×`}.
        </p>
      )}
      <p className="sw-encounter-help">
        External BU includes equipment, companions, vehicles and other agreed support.
        Combined BU adds that subtotal to base BU. Personal stats stay unchanged.
        {draft.partySize === null && " Enter the party size to compare independent actors."}
      </p>
    </section>
  );
}
