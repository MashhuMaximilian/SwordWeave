"use client";

import { MarkdownEditor } from "@/components/ui/markdown-editor";
import {
  bestiaryLabel, bestiaryNatures, bestiaryOperations, bestiaryRoles,
  defaultBestiaryProfile, operatingFields, operationGuidance,
  operationNoteLimit, requiresAutonomy, type BestiaryProfile,
} from "@/lib/monsters/profile";
import "./bestiary-profile.css";

const hints: Record<keyof typeof operatingFields, string> = {
  autonomy: "The lantern can watch for fog and sound its bell by itself. A pilot handles every other function.",
  requirements: "Who controls it? When is it available? Which station, skill or signal does it need?",
  resolution: "Who rolls, which practice applies and whose PB does this function use?",
  movement: "What can move or react, when and under whose control?",
  damage: "What can harm it? How does that affect its Vitality?",
  occupants: "When does danger reach a rider, crew member or passenger?",
  loss: "Which function stops working, and what remains usable?",
  repair: "What restores the lost function or clears a consequence?",
};

export function BestiaryProfileEditor({ profile = defaultBestiaryProfile, disabled, onChange }: {
  profile: BestiaryProfile | undefined;
  disabled: boolean;
  onChange: (profile: BestiaryProfile) => void;
}) {
  const { nature, operation, roles } = profile;
  const needAutonomy = requiresAutonomy(profile);
  const patch = (change: Partial<BestiaryProfile>) => onChange({ ...profile, ...change });
  function noteField(key: keyof typeof operatingFields) {
    const required = key === "autonomy" && needAutonomy;
    return <div key={key} className="monster-field sw-forge-field">
      <span>{operatingFields[key]}{required ? " (required)" : ""}</span>
      <MarkdownEditor
        className="sw-forge-markdown"
        ariaLabel={operatingFields[key]}
        value={profile[key] ?? ""}
        rows={2}
        maxLength={operationNoteLimit}
        disabled={disabled}
        required={required}
        placeholder={hints[key]}
        onChange={value => patch({ [key]: value })}
      />
    </div>;
  }
  return <section className="monster-subsection sw-bestiary-editor" aria-label="Bestiary identity">
    <h3>Identity &amp; operation</h3>
    <div className="sw-bestiary-fields">
      <label className="monster-field sw-forge-field">What is it?
        <select value={nature} disabled={disabled} onChange={event => {
          const next = event.target.value as BestiaryProfile["nature"];
          patch({
            nature: next,
            ...(next === "VEHICLE" ? { operation: "CREWED" } : {}),
            ...(next === "VEHICLE" && profile === defaultBestiaryProfile ? { roles: [] } : {}),
          });
        }}>
          {bestiaryNatures.map(value => <option key={value} value={value}>{bestiaryLabel(value)}</option>)}
        </select>
      </label>
      <label className="monster-field sw-forge-field">Who acts?
        <select value={operation} disabled={disabled} onChange={event =>
          patch({ operation: event.target.value as BestiaryProfile["operation"] })}>
          {bestiaryOperations.map(value => <option key={value} value={value}>{bestiaryLabel(value)}</option>)}
        </select>
      </label>
    </div>
    <p className="monster-muted" aria-live="polite">{operationGuidance(profile)}</p>
    {(needAutonomy || profile.autonomy) && <>
      {!needAutonomy && <p className="monster-muted">An earlier description of autonomous functions is still saved in this entry. Clear it below if it no longer applies.</p>}
      {noteField("autonomy")}
    </>}
    <fieldset className="sw-bestiary-roles">
      <legend>Roles in play</legend>
      {bestiaryRoles.map(role => <label key={role}>
        <input type="checkbox" checked={roles.includes(role)} disabled={disabled}
          onChange={event => patch({ roles: event.target.checked ? [...roles, role] : roles.filter(value => value !== role) })} />
        {bestiaryLabel(role)}
      </label>)}
    </fieldset>
    <p className="monster-muted">Choose any roles that fit. These labels help people find an entry. Attaching a companion, sharing a sheet and deciding who acts are separate choices.</p>
    {roles.includes("NPC") && <p className="monster-muted">An NPC can use this Bestiary build or a <a href="/characters/new" target="_blank" rel="noopener noreferrer">full character sheet</a> with character progression.</p>}
    <details>
      <summary>Operating notes, capacity &amp; recovery</summary>
      <div className="sw-bestiary-notes">
        <p className="monster-muted">Record the agreed limits for this build. Leave unused fields blank. These notes never change its stats or grant extra actions.</p>
        <div className="sw-bestiary-fields">
          {(["crew", "passengers", "load"] as const).map(key =>
            <label className="monster-field sw-forge-field" key={key}>{key === "crew" ? "Crew capacity" : key === "passengers" ? "Passenger capacity" : "Cargo allowance (Load)"}
              <input type="number" min={0} step={1} value={profile[key] ?? ""} disabled={disabled} onChange={event => {
                const value = event.target.valueAsNumber;
                if (!event.target.value) patch({ [key]: undefined });
                else if (Number.isSafeInteger(value) && value >= 0) patch({ [key]: value });
              }} />
            </label>)}
        </div>
        {(Object.keys(operatingFields) as (keyof typeof operatingFields)[])
          .filter(key => key !== "autonomy").map(noteField)}
      </div>
    </details>
    <details>
      <summary>Examples for the table</summary>
      <div className="sw-bestiary-notes">
        <p><strong>Thistle, a marsh runner.</strong> Companion and mount. Her player directs her when she is within whistle range. She spends her own movement to carry a rider and can react to a collapsing bank. An injured leg still slows her next scene. Record it on her private play copy.</p>
        <p><strong>The Reed Bell, a canal skiff.</strong> One pilot, three passengers, 12 Load. The pilot spends a Main Intent to thread the locks and rolls with their own PB. A collision costs the hull Vitality and may throw an exposed rider overboard. A jammed rudder prevents steering until repaired at a dock. Only the fog bell can act on its own, so use Mixed operation.</p>
      </div>
    </details>
  </section>;
}
