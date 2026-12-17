"""Identifiers for purchased occurrences in the modular folio.

Never resolve against a live catalogue or a display name. Conditional, item,
mirrored and ambiguous records still have a reference and their exact rule.
The snapshot's shared engine result is authoritative for ordinary dice.
"""
import re

from .design import RANGES

# Player's Handbook, "Three access families". These are reminders, not grants.
VERBS = {
    "I": "Interact, create, destroy or apply force.",
    "II": "Reshape, redirect, combine or transfer.",
    "III": "Reconfigure systems, impose constraints or redirect bounded causal chains.",
    "IV": "Alter fundamental constraints or governing logic within agreed scope.",
}
FAMILIES = {
    "VERB_ACCESS": "VERB",
    "DOMAIN_ACCESS": "DOMAIN",
    "STRUCTURE": "STRUCTURE",
    "RANGE": "RANGE",
    "DICE": "DICE",
}
CATEGORIES = {
    "VERB_TIER": "VERB", "DOMAIN": "DOMAIN", "STRUCTURAL": "STRUCTURE",
    "RANGE": "RANGE", "INTENSITY_DICE": "DICE", "OUTPUT": "DICE",
}
# Older market templates have 'structure: null'. Only these reviewed *rules*,
# with the structure family, identify the corresponding tier on their own.
STRUCTURES = {
    "Single-target, self, touch, line-of-sight, fixed-object, or direct point application.": "I",
    "Small multi-target groups, chains, cones, radii, shaped areas, directional spreads, and fields.": "II",
    "Expanding zones, moving fields, branching chains, conditional targets, layered regions, and reactive patterns.": "III",
    "Global, scene-wide, priority, inclusion/exclusion, state-triggered, recursive, or changing target rules.": "IV",
}
DIE = r"1?(d[1-9]\d{0,5})"


def text(value):
    return " ".join(value.split()) if isinstance(value, str) else ""


def tier(value):
    match = re.fullmatch(r"(?:tier\s*)?(IV|III|II|I|[1-4])", str(value).strip(), re.I)
    if match:
        key = match[1].upper()
        return list(VERBS)[int(key) - 1] if key.isdigit() else key


def condition(primitive, rule):
    """Report what was recorded. An empty switch never means unrestricted."""
    triggers = []
    explicit = False
    unknown = False
    modifiers = primitive.get("hardModifiers") or []
    for entry in (rule, *modifiers):
        if not isinstance(entry, dict):
            continue
        raw = entry.get("condition")
        obj = raw if isinstance(raw, dict) else {}
        kind = text(obj.get("kind")).lower()
        notice = (text(entry.get("conditionText")) or text(raw) or text(obj.get("text"))
                  or text(obj.get("label")) or text(entry.get("trigger")))
        if (notice.lower().rstrip(".") in ("unconditional", "unrestricted", "always", "no condition")
                or (not notice and kind in ("unconditional", "always"))):
            explicit = True
        elif notice:
            triggers.append(notice)
        elif raw or entry.get("conditional") is True:
            unknown = True
    # The website decodes preset keys, tags, axes and compound AND/OR with
    # the same condition resolver used by the editor. Do not print raw keys.
    labels = [text(s) for s in primitive.get("pdfConditionLabels") or [] if text(s)]
    for label in labels:
        if label.lower().rstrip(".") in ("unconditional", "unrestricted", "always", "no condition"):
            explicit = True
        elif not any(label.casefold() == present.casefold() for present in triggers):
            triggers.append(label)
    if triggers or unknown:
        return "Conditional", list(dict.fromkeys(triggers))
    return ("Unrestricted" if explicit else "No condition recorded"), []


def describe(primitive, row, die):
    """Return display facts and a separately gated front value, never a new rule."""
    rule = primitive.get("mechanicalRule") or {}
    family = rule.get("family")
    category = CATEGORIES.get(row["category"])
    kind = FAMILIES.get(family) or category
    original = primitive.get("bindings") or {}
    resolved = rule.get("bindings") or {}
    bindings = {**original, **resolved}
    conflict = any(original[key] and resolved[key] and original[key] != resolved[key]
                   for key in original.keys() & resolved.keys())
    mechanical = text(row["mechanical"])
    narrative = text(row["verbose"])
    status, triggers = condition(primitive, rule)
    # Classification alone, a price, or a Roman numeral in a name is not evidence.
    safe = (not row["is_mirrored"] and status != "Conditional" and not conflict
            and (not text(rule.get("text")) or text(rule["text"]) == mechanical)
            and rule.get("recipient", "SELF") == "SELF"
            and rule.get("operation", "grant") == "grant"
            and kind == category and not primitive.get("hardModifiers"))
    label = value = hint = ""
    generic = not narrative or narrative.rstrip(".") in (mechanical.rstrip("."), "Table-resolved rule", row["name"])
    canonical = family in (None, "DOCUMENTED", "DESCRIPTIVE") or family in FAMILIES
    if kind == "VERB" and canonical:
        bound = tier(bindings.get("tier")) if family == "VERB_ACCESS" else None
        match = re.fullmatch(r"Grant \[([^\]]+)\] verb access\.?", mechanical, re.I)
        stated = tier(match[1]) if match else None
        level = bound or stated
        if level and not (bound and stated and bound != stated):
            label = "VERB " + level
            if safe and (mechanical in ("", "Table-resolved rule") or stated == level):
                value = level
                if generic:
                    hint = VERBS[level] + " Keep to the purchased scope."
    elif kind == "DOMAIN" and canonical:
        bound = text(bindings.get("domain")) if family == "DOMAIN_ACCESS" else ""
        match = re.fullmatch(r"Grant \[([^\]]+)\] domain access(?: at ([^.]+))?\.?", mechanical, re.I)
        subject = bound or (text(match[1]) if match else "")
        if subject.lower() not in ("", "domain", "[domain]") and not (
                match and bound and bound.lower() != match[1].lower()):
            statement = re.match(r"^(?:This )?Tier (IV|III|II|I|[1-4]) domain\b", narrative, re.I)
            levels = {v for v in (tier(bindings.get("tier")), tier(match[2]) if match else None,
                                  tier(statement[1]) if statement else None) if v}
            subject = subject.replace("_", " ")
            subject = subject[0].upper() + subject[1:]
            label = ("DOMAIN " + next(iter(levels)) if len(levels) == 1 else "DOMAIN") + " / " + subject
            if safe and len(levels) <= 1 and (mechanical in ("", "Table-resolved rule") or match):
                value = subject
                if generic:
                    hint = "Use an owned verb on this subject within its purchased scope. Range and structure apply separately."
    elif kind == "STRUCTURE" and family == "STRUCTURE":
        levels = {v for v in (tier(bindings.get("tier")), tier(bindings.get("structure")),
                               STRUCTURES.get(narrative)) if v}
        if len(levels) == 1:
            label = "STRUCTURE " + next(iter(levels))
    elif kind == "RANGE" and canonical:
        bound = text(bindings.get("range")) if family == "RANGE" else ""
        match = re.fullmatch(r"Set maximum range to ([^.]+)\.?", mechanical, re.I)
        def band(s):
            return next((v for v in RANGES if re.fullmatch(v + r"(?:\s*\([^()]*\))?", s, re.I)), "")
        stated, selected = band(match[1]) if match else "", band(bound)
        if (selected or stated) and not (bound and match and selected != stated):
            label = "RANGE / " + (selected or stated)
            if safe and (not mechanical or stated):
                value = selected or stated
    elif kind == "DICE":
        # The loader already resolved access, including legacy exceptions.
        granted = re.fullmatch(DIE, str(die), re.I)
        modifier = re.fullmatch(DIE, text(rule.get("value")), re.I)
        binding = re.fullmatch(DIE, text(bindings.get("dice")), re.I) if family == "DICE" else None
        if granted and not (binding and granted[1].lower() != binding[1].lower()):
            label = "DICE / " + granted[1].lower()
            if safe:
                value = granted[1].lower()
        elif modifier and rule.get("operation") in ("add", "subtract"):
            label = "DICE / " + modifier[1].lower() + " modifier"
        elif binding:
            label = "DICE / " + binding[1].lower() + " (check scope)"
    if conflict:
        label = "CHECK SCOPE"
    if row["is_mirrored"]:
        label = " / ".join(part for part in (label, "MIRRORED") if part)
    if rule.get("operation") == "revoke":
        label = " / ".join(part for part in (label, "REVOKE") if part)
    if rule.get("recipient") in ("TARGET", "SCENE"):
        label = " / ".join(part for part in (label, rule["recipient"]) if part)
    additions = [hint] if hint else []
    if status == "Conditional":
        if not triggers:
            additions.append("Trigger not recorded. Check the source before applying this rule.")
        for trigger in triggers:
            if trigger.lower() not in (mechanical + " " + narrative).lower():
                additions.append("Trigger / " + trigger)
    return dict(label=label, value=value, status=status, additions=additions)


def redundant_name(name, label):
    """Suppress only literal restatements in a display heading. Keep custom names."""
    lower = text(name).lower()
    lower_label = label.lower()
    if not lower_label:
        return False
    if lower == lower_label:
        return True
    if lower_label.startswith("domain") and " / " in label:
        subject = lower_label.split(" / ", 1)[1]
        return lower in (subject, "domain of " + subject)
    if lower_label.startswith("range / "):
        return lower == lower_label[8:] + " range"
    return lower.replace(" access tier ", " ").replace(" tier ", " ") == lower_label
