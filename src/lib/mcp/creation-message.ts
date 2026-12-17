import type { CharacterCreationPreview } from "./proposal";
import { groupStartingRules } from "@/lib/character/starting-rules";

export function creationMessage(preview: CharacterCreationPreview) {
  const { groups } = groupStartingRules(preview.normalized.startingAccess, preview.normalized.placements);
  const lines = groups.map(({ label, free, baseline, selected, hint }) => {
    const names = selected.map(piece => piece.name).join(", ");
    const choices = free ? `${baseline} (0 BU)` : names || "Choose a primitive";
    const extras = free ? selected.filter(piece => piece.pieceKey !== null)
      .map(piece => `${piece.name} (${piece.buCost} BU)`) : [];
    return [`**${label}** — ${choices}`, extras.length ? `Additional rules · ${extras.join(", ")}` : "", hint].filter(Boolean).join("\n\n");
  });
  const drawbacks = preview.normalized.placements.filter(piece => piece.isMirrored);
  for (const piece of drawbacks) {
    lines.push([`**Mirrored drawback · ${piece.name}** (${piece.mirrorCredit} BU credit)`,
      piece.drawback?.description, piece.drawback?.eligibilityNotes].filter(Boolean).join("\n\n"));
  }
  for (const capability of preview.normalized.capabilities ?? []) {
    const members = capability.members.map(member => `${member.quantity > 1 ? `${member.quantity} × ` : ""}${member.name} (${member.role.toLowerCase()})`);
    const label = capability.authored?.forkedFrom ? ` · Private fork of ${capability.authored.forkedFrom.name}`
      : capability.authored ? " · New private capability" : "";
    lines.push(`**${capability.name}**${label} — ${members.join(", ")}.`);
  }
  const forks = new Set(preview.normalized.placements.flatMap(({ name, authored }) =>
    authored?.forkedFrom ? [`${name} from ${authored.forkedFrom.name}`] : []));
  if (forks.size) lines.push(`**Private forks** — ${[...forks].join(", ")}.`);
  lines.push(...preview.validationErrors.map(issue => issue.message), ...preview.tableQuestions);
  const otherMissing = preview.missing.filter(field => !field.startsWith("startingAccess."));
  if (otherMissing.length) lines.push(`Still needed for this draft · ${otherMissing.join(", ")}.`);
  const { physical, mental, magical, proficient } = preview.normalized.attributes;
  if (physical !== undefined && mental !== undefined && magical !== undefined) {
    lines.push(`Physical ${physical}, Mental ${mental}, Magical ${magical}${proficient ? ` · Proficient in ${proficient.toLowerCase()}` : ""} · ${preview.normalized.size.toLowerCase()} size`);
  }
  lines.push(`Level ${preview.budget.level} starts with ${preview.budget.startingBu} BU. Selected primitives cost ${preview.budget.positiveSpent} BU before ${preview.budget.mirrorCredit} BU of eligible drawback credit.`);
  return lines.join("\n\n");
}
