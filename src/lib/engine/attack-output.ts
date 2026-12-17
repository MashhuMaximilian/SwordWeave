/** A die permission is a size. Never write derived damage into a purchased rule. */
export type Die = `d${number}`;
export type AttackSource = {
  key: string;
  primitiveId?: number;
  name: string;
  category: string;
  rule?: unknown;
  text?: string | null | undefined;
  source?: string | undefined;
  inactive?: boolean | undefined;
  mirrored?: boolean | undefined;
};
export type AttackDie = { key: string; die: Die; label: string; primitiveId?: number };
export type AttackAccess = {
  dice: AttackDie[];
  review: string[];
  fixed: string[];
  rolled: string[];
};

export function dieSize(term: unknown): Die | null {
  if (typeof term !== "string") return null;
  const match = /^1?d([1-9]\d{0,5})$/i.exec(term.trim());
  return match && Number(match[1]) >= 2 ? `d${Number(match[1])}` : null;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

// The two saved permissions are identified by their complete reviewed rules.
// An unrelated fork with additional limits must remain a table decision.
const fixedPermission = "Make two attacks with the designated attack as one Main Intent. Roll each attack separately. You can scale their damage.";
const rolledPermission = "Make 1dX attacks with the designated attack as one Main Intent, using a die type you own. Roll each attack separately. You can scale both the number of attacks and their damage.";

// These five known grants predate structured DICE bindings. A name, a damage
// bonus or a dice-shaped substring in a different rule is insufficient.
const originalBlocks = new Map<string, [string, Die]>([
  ["1d6 Damage / Healing. Inherits execution Source. Fundamental balance baseline.", ["Standard Die Block (1d6)", "d6"]],
  ["1d8 Damage / Healing. Standard martial/spell cutoff.", ["Heavy Die Block (1d8)", "d8"]],
  ["1d10 Damage / Healing. High-tier concentrated payload.", ["Impact Die Block (1d10)", "d10"]],
  ["1d12 Damage / Healing. Heavy Strain threat line.", ["Calamity Die Block (1d12)", "d12"]],
  ["1d20 Damage / Healing. Mythic/Reality-breaking scale.", ["Existential Tear (1d20)", "d20"]],
]);

export function isDieRule(category: unknown, rule: unknown): boolean {
  return category === "INTENSITY_DICE" || category === "OUTPUT" || record(rule)["family"] === "DICE";
}

/** Only an unambiguous grant qualifies. A modifier, quantity, or die mentioned in
 * prose is not proof of access. Keep the original text visible for table review. */
export function attackAccess(sources: readonly AttackSource[]): AttackAccess {
  const result: AttackAccess = { dice: [], review: [], fixed: [], rolled: [] };
  for (const entry of sources) {
    if (entry.inactive || entry.mirrored) continue;
    const label = [entry.name, entry.source].filter(Boolean).join(" · ");
    const rule = record(entry.rule);
    const family = rule["family"];
    const text = String(entry.text || rule["text"] || "").trim();
    const restricted = Boolean(rule["conditionText"] || rule["condition"] ||
      (rule["recipient"] && rule["recipient"] !== "SELF") ||
      (rule["operation"] && rule["operation"] !== "grant") ||
      (rule["text"] && String(rule["text"]).trim() !== text));
    if (entry.category === "ACTION_ECONOMY") {
      const explicit = !restricted && (!family || family === "DOCUMENTED");
      if (explicit && text === fixedPermission) result.fixed.push(label);
      else if (explicit && text === rolledPermission) result.rolled.push(label);
      else if (/multiattack/i.test(entry.name) || /designated attack as one Main Intent/i.test(text))
        result.review.push([label, text].filter(Boolean).join(" — "));
      continue;
    }
    if (!isDieRule(entry.category, rule)) continue;
    const binding = record(rule["bindings"])["dice"];
    const unlock = /^Unlock \[(1?d\d+)\] damage or healing output\.?$/i.exec(text);
    const block = entry.category === "INTENSITY_DICE" ? originalBlocks.get(text) : undefined;
    const stated = block && entry.name === block[0] ? block[1] : dieSize(unlock?.[1]);
    const die = family === "DICE" ? dieSize(binding) : !family || family === "DOCUMENTED" ? stated : null;
    if (!die || restricted || (text && stated !== die)) {
      result.review.push([label, text].filter(Boolean).join(" — "));
      continue;
    }
    result.dice.push({ key: entry.key, die, label, ...(entry.primitiveId != null ? { primitiveId: entry.primitiveId } : {}) });
  }
  return result;
}

export interface RuleInput {
  name?: string | undefined;
  category?: string | null | undefined;
  mechanicalRule?: unknown;
  mechanicalOutputText?: string | null | undefined;
}

export function eligibleDie(input: RuleInput) {
  return attackAccess([{ key: "grant", name: input.name ?? "", category: input.category ?? "",
    rule: input.mechanicalRule, text: input.mechanicalOutputText }]).dice[0]?.die;
}

/** Context goes alongside the pinned rule. Never rewrite a recipe or a roll. */
export function playNote(input: RuleInput, pb?: number): string | null {
  const {category, name, mechanicalOutputText} = input;
  if (category === "RANGE") {
    if (name === "Extreme Range") return "Current reach · beyond Very Far (120 ft) to roughly three miles, with no gap." +
      (/\b240\s*(?:ft|feet)\b/i.test(mechanicalOutputText ?? "") ? " The 240 ft wording belongs to an earlier rule." : "");
    if (name === "Touch Range") return "Self, contact or ordinary melee reach as applicable.";
    if (name === "Close Range") return "Close reaches about 10 ft. Match the setting’s ruler for movement and areas.";
  }
  if (category === "BOSS_ECONOMY" && /^Legendary Cadence I{1,3}$/.test(name ?? "") &&
    mechanicalOutputText?.includes("Refresh this pool at the start of Council.")) {
    return "Mark the chosen tier at Council. Check the sheet’s eligible actions and timing before spending a use.";
  }
  if (category === "ACTION_ECONOMY") {
    const access = attackAccess([{ key:"permission", name:name ?? "", category, text:mechanicalOutputText, rule:input.mechanicalRule }]);
    if (access.fixed.length || access.rolled.length)
      return (access.rolled.length ? "Choose an eligible count die and roll the count once. " : "") +
        "Use full PB dice on each ordinary hit. Agree the whole sequence and Cost first. Misses deal no hit damage.";
    if (name === "Core Action Multiplication (Haste Vector)" && mechanicalOutputText?.includes("extra Main Intent"))
      return "Declare both Main Intents in Council. Place each on its appropriate track.";
  }
  if (!isDieRule(category, input.mechanicalRule)) return null;
  const die = eligibleDie(input);
  if (!die) return category !== "OUTPUT"
    ? "Check the source before treating this as die access. Keep separate modifiers, conditions and specific outputs as written." : null;
  const hit = pb !== undefined && Number.isSafeInteger(pb) && pb > 0
    ? ordinaryDamage(pb,die) : "current PB in " + die + " dice";
  return `Ordinary damage · ${hit} per eligible hit. This baseline adds no Strain. Use the source’s own healing or exception.`;
}

export function ordinaryDamage(pb: number, die: Die): string {
  if (!Number.isSafeInteger(pb) || pb < 1 || dieSize(die) !== die) throw new RangeError("Check the current PB and eligible die.");
  return `${pb}${die}`;
}

export function attackSummary(pb: number, access: AttackAccess): string {
  if (!Number.isSafeInteger(pb) || pb < 1) return "Check the attacker’s current PB.";
  const options = [...new Set(access.dice.map(({ die }) => ordinaryDamage(pb, die)))];
  return options.length ? options.join(" or ") + " per eligible hit" : `PB ${pb} · check die access`;
}

export type Sequence =
  | { kind: "single" | "fixed" }
  | { kind: "rolled"; countKey: string; countDice: number };
export type AttackPlan = {
  count: string;
  perHit: string;
  source: string;
  countSource?: string;
};

/** These are declared additions, never extra die permissions. Validate a
 * small, complete expression before handing it to the general dice roller.
 * In particular, never silently ignore a malformed or partial modifier. */
function damageModifier(value: number | string | undefined) {
  if (value === undefined || value === 0) return "";
  const text = String(value).trim().toLowerCase().replace(/\s*([+-])\s*/g, "$1");
  if (!text || /^[+-]?0+$/.test(text)) return "";
  const signed = /^[+-]/.test(text) ? text : "+" + text;
  const terms = signed.match(/[+-](?:[1-9]\d{0,5}d[1-9]\d{0,5}|\d{1,8})/g);
  if (!terms || signed.length > 80 || terms.join("") !== signed ||
      terms.some(term => term.endsWith("d1"))) {
    throw new Error("Enter a printed modifier such as +2, +1d6 or +1d6-2.");
  }
  return signed;
}

/** The limit is for a single browser roll, never a ceiling on table play. */
export function requiresTableRoll(expression: string) {
  return [...expression.matchAll(/(\d+)d\d+/g)].reduce((count, term) => count + Number(term[1]), 0) > 10_000;
}

/** The calling sheet supplies current PB and available sources, not an inventory
 * increment. An exception is the entire authored output, including modifiers. */
export function declareAttack(access: AttackAccess, pb: number, dieKey: string,
  sequence: Sequence, options: { damageDice?: number; modifier?: number | string; exception?: string } = {}): AttackPlan {
  const selected = access.dice.find(d => d.key === dieKey);
  if (!selected) throw new Error("Choose an applicable die for the designated attack.");
  // A printed replacement takes precedence over *both* disabled fields.
  // Never multiply flat damage or apply the ordinary modifier a second time.
  let perHit = options.exception?.trim().toLowerCase() || "";
  if (perHit) {
    if (!/^(?:\d{1,8}|[1-9]\d{0,5}d[1-9]\d{0,5}([+-]\d{1,8})?)$/.test(perHit) || /d1(?:[+-]|$)/.test(perHit))
      throw new Error("Enter the full printed amount, such as 7 or 2d6+3.");
  } else {
    perHit = ordinaryDamage(options.damageDice ?? pb, selected.die) + damageModifier(options.modifier);
  }
  if (sequence.kind === "fixed" && !access.fixed.length) throw new Error("Multiattack is required.");
  if (sequence.kind === "rolled") {
    const count = access.dice.find(d => d.key === sequence.countKey);
    if (!access.rolled.length || !count || !Number.isSafeInteger(sequence.countDice) || sequence.countDice < 1)
      throw new Error("Scaling Multiattack and an applicable count die are required.");
    return { count: `${sequence.countDice}${count.die}`, countSource: count.label, perHit, source: selected.label };
  }
  return { count: sequence.kind === "fixed" ? "2" : "1", perHit, source: selected.label };
}

/** A save can have any agreed outcome. Never silently halve it or multiply
 * non-attack rolls (such as healing, recurring ticks, or upkeep). */
export function attackResult(plan: AttackPlan, outcome: "hit" | "miss" | "save", saveTerms?: string) {
  if (outcome === "miss") return null;
  if (outcome === "save") return saveTerms?.trim() || "Use the source or agreed save outcome.";
  return plan.perHit;
}
