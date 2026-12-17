import type { PlayOverrides } from "@/lib/play-state/model";
import { readResources, resourceAmount } from "@/lib/play-state/resources";
import { resolveResourceLink, type ResourceTarget } from "@/lib/play-state/resource-links";
import { attackSummary, ordinaryDamage, type AttackAccess } from "@/lib/engine/attack-output";

/** Export display names only. Removed links keep their pool, never their old identifiers. */
export function printableResources(overrides: PlayOverrides, targets: ResourceTarget[]) {
  const available = new Map(targets.map(target => [target.key, target]));
  return readResources(overrides).map(pool => ({
    name: pool.name, amount: resourceAmount(pool), source: pool.source ?? "", note: pool.note ?? "",
    links: pool.links.map(link => resolveResourceLink(available, link)?.label ?? "Link no longer on this sheet"),
  }));
}

export function printableAttacks(pb: number, access: AttackAccess, checkOperator = false) {
  const usePb = !checkOperator && Number.isSafeInteger(pb) && pb > 0;
  const lines = access.dice.map(({ die, label }) =>
    `${die} · ${label} · ${usePb ? ordinaryDamage(pb, die) : "check the acting PB"} per eligible hit`);
  if (access.fixed.length) lines.push("Multiattack · two separate attacks in one Main Intent. Scale damage only.");
  if (access.rolled.length) lines.push("Scaling Multiattack · choose an owned count die. Roll once for the sequence. Count and per-hit damage can scale separately.");
  if (access.fixed.length || access.rolled.length)
    lines.push("Use the designated attack. Agree targets, timing, Cost and the possible whole sequence before rolling. Only hits deal hit damage.");
  for (const entry of access.review) lines.push(`Confirm access before use · ${entry}`);
  return { summary: checkOperator ? "Check the function’s acting PB" : attackSummary(pb, access), lines };
}
