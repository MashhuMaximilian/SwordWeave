import { createHash } from "node:crypto";
import { GUIDE_BOOK_REFERENCES } from "@/lib/publications/book-links";
import { DIE_CHOICE, ORDINARY_HIT } from "@/lib/rules/playtest";
import { PLAY_GUIDE, searchGuide, type GuideBlock } from "@/lib/rules/play-guide";

const contentRevision = createHash("sha256").update(JSON.stringify(PLAY_GUIDE)).digest("hex").slice(0, 12);

// Return a concise, sourced answer through the existing fields, even if a
// question contains conversational words absent from the full-text index.
interface GuideExcerpt {
  when: RegExp;
  topic: string;
  section?: string;
  book?: string;
  anchor?: string;
  extract?: (block: GuideBlock) => string | undefined;
}

const excerpts: GuideExcerpt[] = [
  { when: /\b(first|new|starting)\b.{0,30}\bcharacter\b|\bcharacter (?:creation|foundation)\b/i, topic: "first-character" },
  { when: /\b(?:multiattack|attack count|multiple attacks|several attacks|more than one attack)\b/i,
    topic: "damage", section: "multiattack", anchor: "one-intent-can-contain-several-attacks",
    extract: block => [block.body, ...block.paragraphs ?? [], block.example].join(" ") },
  { when: /\b(?:half damage|successful save|on a save|save.based attack|saving throw.{0,20}damage)\b/i,
    topic: "damage", section: "ordinary-damage", anchor: "attacks-saves-and-your-dc",
    extract: block => block.ordered?.find(step => step.startsWith("If a save")) },
  { when: /\b(?:damage dice|ordinary (?:damage|hit)|damage per hit|pb dice|damage.*(?:pb|d\d+|level)|(?:pb|d\d+|level).*damage)\b/i,
    topic: "damage", section: "ordinary-damage", anchor: "read-the-attack-and-the-hit-separately",
    extract: block => [ORDINARY_HIT, DIE_CHOICE, ...block.details?.[0]?.rules ?? []].join(" ") },
  { when: /\b(?:legendary (?:cadence|actions?)|haste vector|action economy|main intents?)\b/i,
    topic: "combat", section: "economy", anchor: "action-economy-permissions",
    extract: block => block.table?.rows.map(([name, bu, procedure]) => `${name} (${bu} BU) · ${procedure}`).join(" ") },
  { when: /\b(?:custom resources?|resource (?:counters?|pools?)|spell slots?)\b/i,
    topic: "sheet", section: "custom-resources", anchor: "lesson-a-custom-resource-needs-a-real-procedure",
    extract: block => [block.body, block.paragraphs?.[1], block.example].join(" ") },
  { when: /\b(?:external bu|companion bu|vehicle bu|encounter (?:balance|budget|bu|total)|count.{0,22}(?:companion|vehicle))\b/i,
    topic: "sheet", section: "external-bu", book: "srd", anchor: "count-the-convoy-once",
    extract: block => [block.body, block.paragraphs?.[0], block.example].join(" ") },
  { when: /\b(?:vehicles?|crewed|companions?|bestiary roles?)\b/i,
    topic: "sheet", section: "bestiary-roles", anchor: "bring-a-companion-or-vehicle",
    extract: block => [block.body, ...block.details?.map(detail => detail.body) ?? []].join(" ") },
  { when: /\b(?:retrain\w*|(?:replace|remove|keep|lose|exchange).{0,26}(?:die|dice|d\d+|primitive))\b/i,
    topic: "sheet", section: "retrain", anchor: "rewrite-without-losing-the-history-of-play",
    extract: block => [DIE_CHOICE, block.body].join(" ") },
  { when: /\b(?:close range|extreme range|range permissions?|range bands?|very far|how far is close|close.{0,15}(?:feet|ft|bu))\b/i,
    topic: "strain", section: "reach", book: "srd", anchor: "range-permissions" },
  { when: /\b(?:improvis\w*|invent an action|new action in play)\b/i,
    topic: "strain", section: "improvise", anchor: "improvise-with-what-you-own",
    extract: block => [block.body, block.example].join(" ") },
  { when: /\b(?:consequences?|agree (?:the )?cost|extra cost|cost of (?:an |the )?attempt)\b/i,
    topic: "strain", section: "agreed-cost", anchor: "agree-consequences-as-part-of-the-working" },
  { when: /\b(?:active contests?|timing clash\w*|automatic interruption)\b/i, topic: "combat", section: "scene-order",
    extract: block => [block.body, block.example].join(" ") },
];

export function readGuideRules(question: string, resource: string) {
  const relevant = excerpts.filter(excerpt => excerpt.when.test(question));
  const exact = searchGuide(question);
  // Preserve all literal matches. Lead with the specific rule instead of a
  // cross-reference in a general chapter that happens to match the same words.
  const targeted = relevant.flatMap(answer => PLAY_GUIDE.filter(topic => topic.id === answer.topic));
  const topics = [...new Set([...targeted, ...exact])];
  const entries = topics.slice(0, 5).map(topic => {
    const excerpt = relevant.find(answer => answer.topic === topic.id);
    const block = excerpt?.section && topic.blocks.find(item => item.id === excerpt.section);
    const book = excerpt?.anchor ? { slug: excerpt.book ?? "players-handbook", anchor: excerpt.anchor } : GUIDE_BOOK_REFERENCES[topic.id];
    const foundation = topic.id === "first-character"
      ? topic.blocks.find(block => block.title === "Make sure the foundation can act") : undefined;
    const drawbacks = topic.id === "first-character"
      ? topic.blocks.find(block => block.title === "Choose strengths and any real drawbacks") : undefined;
    return {
      topicId: topic.id,
      title: topic.title,
      summary: block ? (excerpt?.extract?.(block) ?? block.body ?? topic.summary) : topic.summary,
      url: new URL(`/rules#${topic.id}`, resource).href,
      ...(book ? { bookUrl: new URL(`/books/${book.slug}#${book.anchor}`, resource).href } : {}),
      ...(foundation ? { startingAccess: [foundation.body, ...foundation.details?.map(detail => detail.body) ?? [], drawbacks?.body].filter((rule): rule is string => !!rule) } : {}),
      ...(topic.id === "vitality" ? { ruleDetails: topic.blocks } : {}),
      contentRevision,
    };
  });
  return { entries, incomplete: entries.length === 0 || topics.length > entries.length };
}
