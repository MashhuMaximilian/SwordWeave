"use client";

import { browserUuid } from "@/lib/browser-uuid";
import { budgetRoles, roleLabel, type BudgetRole, type EncounterParticipant } from "@/lib/encounters/budget";

export function BudgetAssignment({ name, value, onChange }: {
  name: string;
  value: BudgetRole;
  onChange: (value: BudgetRole) => void;
}) {
  return <label className="sw-encounter-assignment">Count as
    <select value={value} aria-label={"Count " + name + " as"}
      onChange={event => onChange(event.target.value as BudgetRole)}>
      {budgetRoles.map(role => <option key={role} value={role}>{roleLabel[role]}</option>)}
    </select>
  </label>;
}

export function EncounterParticipants({ side, participants = [], attached = [], onChange }: {
  side: EncounterParticipant["side"];
  participants: EncounterParticipant[] | undefined;
  attached?: EncounterParticipant[];
  onChange: (rows: EncounterParticipant[]) => void;
}) {
  const rows = participants.filter(row => row.side === side);
  const choices = attached.filter(copy => !participants.some(row => row.id === copy.id));
  function change(row: EncounterParticipant, patch: Partial<EncounterParticipant>) {
    onChange(participants.map(previous => previous.id === row.id ? { ...row, ...patch } : previous));
  }
  function add(row: EncounterParticipant) {
    if (!participants.some(previous => previous.id === row.id)) onChange([...participants, row]);
  }
  const title = side === "party" ? "Party support" : "Extra opposition";
  return <section className="sw-encounter-participants" aria-label={title}>
    <h3>{title}</h3>
    <p className="sw-encounter-help">
      {side === "party"
        ? "Include only those taking part. A shared vehicle or a companion serving as a mount needs one row, however many people use it."
        : "Assign each Bestiary group in the roster. Add only support outside that roster here. These rows affect the comparison and create no play copies."}
    </p>
    {choices.length > 0 && <fieldset>
      <legend>Available from linked characters</legend>
      {choices.map(copy => <button key={copy.id} className="sw-metal-button" type="button"
        disabled={participants.length >= 400} onClick={() => add(copy)}>
        Add {copy.name} · {copy.budget} BU + {copy.itemBu} Item BU
      </button>)}
    </fieldset>}
    {rows.map((row, index) => {
      const name = row.name || "participant " + (index + 1);
      return <fieldset key={row.id} className="sw-encounter-participant">
        <legend>{row.characterId ? "Linked play copy" : "Manual contribution"} · {index + 1}</legend>
        {row.characterId ? <strong>{row.name}</strong> : (
          <label>Name <input value={row.name} maxLength={200} placeholder="Optional"
            onChange={event => change(row, { name: event.target.value })}/></label>
        )}
        <BudgetAssignment name={name} value={row.role} onChange={role => change(row, { role })}/>
        <div className="sw-encounter-participant-cost">
          {(["budget", "itemBu"] as const).map(field => <label key={field}>
            {field === "budget" ? (row.role === "other" ? "Other BU" : "Base BU") : "Item BU"}
            <input type="number" min={0} step={1} value={row[field]} readOnly={!!row.characterId}
              onChange={event => {
                const value = Number(event.target.value);
                if (Number.isSafeInteger(value) && value >= 0) change(row, { [field]: value });
              }}/>
          </label>)}
        </div>
        <label className="sw-encounter-independent">
          <input type="checkbox" checked={row.independent} disabled={!!row.characterId}
            onChange={event => change(row, { independent: event.target.checked })}/>
          Has independent actions
        </label>
        <button type="button" className="sw-encounter-text-action" aria-label={"Remove " + name + " from comparison"}
          onClick={() => onChange(participants.filter(item => item.id !== row.id))}>Remove</button>
      </fieldset>;
    })}
    <button className="sw-metal-button" type="button" disabled={participants.length >= 400}
      onClick={() => add({ id: browserUuid(), side, name: "", role: "other", budget: 0, itemBu: 0, independent: false })}>
      Add {side === "party" ? "party" : "opposition"} contribution
    </button>
    {!!rows.length && <p className="sw-encounter-help">Enter equipment once, on the row using it. Crewed functions use the operator’s actions. Count a vehicle as an actor only for explicit autonomy.</p>}
  </section>;
}
