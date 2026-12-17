"use client";

import {
  bestiaryLabel, bestiaryNatures, bestiaryOperations, bestiaryRoles,
  type BestiaryFilterValues,
} from "@/lib/monsters/profile";
import "./bestiary-profile.css";

const fields = [
  ["bestiaryNature", "Nature", "All natures", bestiaryNatures],
  ["bestiaryRole", "Role", "All roles", bestiaryRoles],
  ["bestiaryOperation", "Operation", "All operations", bestiaryOperations],
] as const;

export function BestiaryFilterFields({ values, onChange }: {
  values: BestiaryFilterValues;
  onChange: (field: keyof BestiaryFilterValues, value: string) => void;
}) {
  return <>{fields.map(([field, label, all, options]) =>
    <label key={field} className="sw-bestiary-filter">{label}
      <select value={values[field] ?? ""} onChange={event => onChange(field, event.target.value)}>
        <option value="">{all}</option>
        {options.map(value => <option key={value} value={value}>{bestiaryLabel(value)}</option>)}
      </select>
    </label>)}</>;
}
