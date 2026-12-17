"use client";

import { createContext, useContext } from "react";
import { playNote, type RuleInput } from "@/lib/engine/attack-output";

export const AttackerPb = createContext<number | undefined>(undefined);

export function PrimitivePlayNote({ rule, mirrored }: { rule: RuleInput; mirrored?: boolean | undefined }) {
  const pb = useContext(AttackerPb);
  const note = mirrored ? null : playNote(rule, pb);
  return note ? <span className="block text-sm leading-relaxed text-muted-foreground" data-rule-note="true">{note}</span> : null;
}
