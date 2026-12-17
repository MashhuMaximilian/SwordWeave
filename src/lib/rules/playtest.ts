import type { GuideBlock } from "./play-guide";

/** The same facts are readable from the guide, the sheet and Companion rules search. */
export const ORDINARY_HIT = "For a character or creature, roll the attacker’s current PB in dice of the eligible type on every ordinary hit. PB +4 with a d6 deals 4d6 per hit with no extra Strain for that baseline.";
export const DIE_CHOICE = "Choose an owned die that applies to this action. Buying a d8 leaves the d6 available. An item’s die stays with that item. An explicit modifier or exception keeps its own wording.";
export const REACH_RULER = "Use one ruler for reach, movement and areas. Touch covers self, contact or ordinary melee reach as applicable. As a guide, Close (2 BU) reaches 10 ft, Near 30 ft, Far 60 ft and Very Far 120 ft. Extreme continues beyond that to about three miles.";
export const MULTI_HIT = "Multiattack (12 BU) gives two attacks in one Main Intent. Scaling Multiattack (32 BU) starts at 1dX attacks in one Main Intent using an owned die and can scale both count and damage. Roll the count once. Check each attack separately and use full PB dice on each eligible hit.";
export const MULTI_HIT_EXAMPLE = "At PB +4, declare 1d8 attacks with an eligible d8 attack. A count of six means six checks. Four hits give four separate 4d8 rolls, or 16d8 before defenses. Six hits would give 24d8. A high count within the agreement adds no surprise Cost. Proposing 2d8 attacks or 6d8 per hit changes the terms.";
export const EXTERNAL_BU = "External BU combines equipment (Item BU), participating companions, vehicles and other agreed contributions. Add it to the primary participants’ base BU on each side. Count each copy and its gear once. Personal PB, level, rank and Vitality stay separate.";
export const RESOURCE_RULE = "SwordWeave does not recommend or encourage extra resource pools by default. Do not use these counters as spell slots. Start with what you want to do and agree the consequences of the attempt. Track a resource only when it represents something specific to your character, item or setting. Spending a point does not automatically settle the consequences of a larger attempt.";

export const DAMAGE_BLOCKS: GuideBlock[] = [
  {
    id: "ordinary-damage", title: "From permission to damage", body: "A die permission sets the size. PB sets how many dice to roll per hit. A separate rule, such as Multiattack, can change how many attacks you make.",
    ordered: [
      "Choose the attack, its source, targets and applicable die. Establish the stakes, roll or save, timing, Cost and ending conditions before rolling.",
      "Use the normal attack bonus for the check. On a hit, roll the damage and apply any separate modifiers and matching defenses. On a miss, omit that hit’s damage.",
      "If a save decides the outcome, use the written terms or agree success and failure first. There is no universal half-damage result.",
    ],
    details: [
      { title: "Which dice change?", body: DIE_CHOICE,
        rules: [
          "An eligible attack with d6 access deals 2d6 at level 4, 3d6 at 5, 4d6 at 9, 5d6 at 13 and 6d6 at 17. Continue the existing four-level steps, then apply any PB changes.",
          "Use the creature’s actual PB. At 150 base BU a creature normally rolls 4d6 with d6 access, at 250 BU it rolls 5d6.",
          "An authored +2 adds once per applicable hit. A rule specifying a fixed 2d6 replaces the ordinary roll if it says so. A modifier mentioning a die may need separate permission.",
          "Healing, mitigation, recurring ticks, costs, attack counts and other written rolls keep their own dice.",
        ] },
      { title: "Which source still applies?", body: "A capability can pin one particular die. Change that reference to change this recipe. Removing the last acquisition instead can strand several recipes. Check the surviving sources, prerequisites and BU before saving. Agree retraining with the table. There is no automatic refund, instant mid-scene exchange or cancellation of consequences." },
    ],
  },
  {
    id: "multiattack", title: "One intent with several attacks", body: MULTI_HIT,
    paragraphs: [
      "Use the designated attack each time. Multiattack permits damage scaling. Scaling Multiattack also permits extra count dice. If both d6 and d8 apply, choose the count die at declaration. The designated attack must still support its own output.",
      "Agree targets, timing, possible count, per-hit output, other effects and Cost for the whole sequence first. A large attempt can be demanding. Let the stakes, setting and Rule of Cool guide the decision. No dice total fixes a Strain tier. Agree any outcome-dependent terms up front.",
    ],
    example: MULTI_HIT_EXAMPLE,
  },
];

export const ECONOMY_BLOCK: GuideBlock = {
  id: "economy", title: "More actions or more attacks?",
  body: "Check the actual permission before stacking actions or repeating a special effect. Only use the designated attack in a multiattack. Neither sequence grants an unrelated action.",
  table: { caption: "What each acquisition changes", headers: ["Permission", "BU", "At the table"], rows: [
    ["Core Action Multiplication (Haste Vector)", "16", "While active, gain one extra Main Intent each round. Declare both in Council and place each on its own appropriate track."],
    ["Legendary Cadence I / II / III", "18 / 32 / 45", "Choose one tier. Refresh one, two or three legendary actions at Council. The creature names the eligible actions and their timing."],
    ["Multiattack", "12", "Make two attacks in one Main Intent. Check each separately. You can scale damage."],
    ["Scaling Multiattack", "32", "Roll one owned die for the number of attacks in one Main Intent. You can scale count and damage separately."],
  ] },
  links: [{title: "Work through six attacks", url: "/rules#multiattack"}],
};

export const RULER_BLOCK: GuideBlock = {
  id: "reach", title: "Set a ruler for the scene", body: REACH_RULER,
  paragraphs: ["The setting can use metres, paces or zones. Preserve the differences between permissions and explain what a move, a line or an area covers on the same map. A longer reach still needs access."],
  table: { caption: "Reference distances for the standard permissions", headers: ["Reach", "Approximate extent", "BU"], rows: [
    ["Touch", "Self, contact or ordinary melee", "0"], ["Close", "10 ft", "2"], ["Near", "30 ft", "4"],
    ["Far", "60 ft", "8"], ["Very Far", "120 ft", "12"], ["Extreme", "Beyond Very Far to roughly 3 miles", "24"],
  ] },
};

export const COMPANY_BLOCKS: GuideBlock[] = [
  { id: "bestiary-roles", title: "Allies, mounts and vehicles", body: "An NPC can use a full character or a Bestiary build. Record what the entry is, the roles it fills and who acts. A mount may also be an NPC and a companion. A label never attaches a copy, transfers control or opens private notes.",
    details: [
      { title: "Add, play and grow a companion", body: "In character edit mode open Character foundation, then Companions. Search the Bestiary, add an available entry to the draft, then save. Open its play sheet from the saved character. The owner’s sheet export includes the attached copies. Each keeps its own Vitality, resources and consequences. A shared template has its own version history. Check the copy before applying an upgrade.",
        example: "When the tide allows, a reed runner can scout independently. Agree who directs it, the movement it uses, the whistle that triggers its reaction and what it can perceive. An injured foot still limits it after a rest until its stated recovery. If only a harness changes, update that item. There is no required companion level." },
      { title: "Operate a vehicle", body: "A crewed function normally uses its operator’s action. State the requirements, who rolls, whose PB applies, crew and passenger capacity, Load, movement and repairs. Only an explicitly autonomous function acts independently.",
        example: "A bell ferry needs one pilot and carries four passengers up to Load 30. The pilot spends a Main Intent and uses their own roll and PB to steer. Only the listening bell reacts on its own to a shoal. Damage to the ferry can jam the rudder. Separately agree what happens to passengers. A spare pin and a quiet minute restore steering." },
    ] },
  { id: "external-bu", title: "Compare both sides of an encounter", body: EXTERNAL_BU,
    paragraphs: ["Include gear on companions and vehicles. A listed participant who is also linked counts once, as does a single shared vehicle with several operators. Two distinct copies both count. Leave absent roster members out. Keep any shared allowance optional. Compare independent actors alongside totals, objectives, terrain and timing."],
    example: "127 base + 34 equipment + 75 and 50 in companions + 100 for one crewed ferry gives 259 External BU and 386 total. With two independent companions, that is three independent actors. The ferry adds no turn. Count opposition by the same method." },
];

export const RESOURCE_BLOCK: GuideBlock = {
  id: "custom-resources", title: "Optional rule · Custom resources", body: RESOURCE_RULE,
  paragraphs: [
    "Open the expanded play controls on the character or individual Bestiary copy and add a name and current value. Set a maximum if it helps. Record what fills the pool, what spends it, the timing and how it recovers. Link several abilities to one pool or track two copies of an item separately.",
    "Adjust a pool once when you use it. Opening a capability and taking a rest never change these values automatically. Counters do not buy access. Check whether a recharge restriction affected a primitive’s BU before changing it.",
  ],
  example: "Spending one prepared seal can be the whole agreed Cost of closing a door. Sealing the entire hall reopens the discussion about scale. Do not charge a second consequence automatically.",
  links: [
    {title: "How to use custom resources", url: "/books/players-handbook#lesson-a-custom-resource-needs-a-real-procedure"},
    {title: "What consequences are", url: "/books/players-handbook#agree-consequences-as-part-of-the-working"},
    {title: "Scaling and Strain", url: "/books/players-handbook#push-the-limits"},
  ],
};
