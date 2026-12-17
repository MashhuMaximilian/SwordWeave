import { describe, expect, it } from "vitest";
import books from "@/lib/publications/books.json";
import { readGuideRules } from "../rules";

const resource = "https://example.test/api/mcp";

describe("Companion rules answers", () => {
  it.each([
    ["How do I declare Scaling Multiattack and what does a high roll cost?", "damage", /12 BU.*32 BU.*once.*full PB.*16d8.*24d8.*no surprise Cost/],
    ["Multiattack", "damage", /designated attack.*damage scaling/],
    ["With PB +4 and a d6, how many damage dice does my monster roll?", "damage", /4d6 per hit.*no extra Strain.*150 base BU.*250 BU.*Healing/],
    ["Does a successful save always halve the damage?", "damage", /agree success and failure first.*no universal half/],
    ["Explain Haste Vector and Legendary Cadence in one paragraph", "combat", /16 BU.*18 \/ 32 \/ 45 BU.*Refresh.*Council/],
    ["Help me calculate External BU with a shared vehicle.", "sheet", /each side.*once.*259 External BU.*386/],
    ["Does a crewed vehicle act independently?", "sheet", /operator’s action.*whose PB.*explicitly autonomous/],
    ["What are the rules for custom resources?", "sheet", /spell slots.*never change.*prepared seal.*second consequence/],
    ["What is the price of Close range?", "strain", /2 BU.*10 ft.*120 ft.*three miles/],
    ["May I keep my d6 after buying d8 or do I have to retrain?", "sheet", /leaves the d6.*one composition.*other sources/],
    ["Can a player invent an action on the spot?", "strain", /signal keeper.*Far access.*separate decisions/],
    ["How do I improvise with my existing purchases?", "strain", /signal keeper.*Far access/],
    ["Should I agree the Cost in advance?", "strain", /negligible.*does not mandate/],
    ["When is a timing clash different from an Active Contest?", "combat", /Active Contest.*timing clash/],
  ] as const)("%s", (question, topic, text) => {
    const { entries } = readGuideRules(question, resource);
    const first = entries[0]!;
    expect(first?.topicId).toBe(topic);
    expect(first.summary).toMatch(text);
    expect(first.summary).not.toMatch(/undefined|null/);
    expect(first.url).toBe("https://example.test/rules#" + topic);
    expect(Object.keys(first).sort()).toEqual(["bookUrl", "contentRevision", "summary", "title", "topicId", "url"]);
    const url = new URL(first.bookUrl!);
    const book = books.find(book => "/books/" + book.slug === url.pathname);
    expect(book?.headings.some(item => "#" + item.id === url.hash)).toBe(true);
    expect(new Set(entries.map(entry => entry.topicId)).size).toBe(entries.length);
  });

  it("keeps literal matches and reports unknown terms rather than inventing a rule", () => {
    expect(readGuideRules("Vitality", resource).entries.some(entry => entry.ruleDetails?.length)).toBe(true);
    expect(readGuideRules("Zzzctreon", resource)).toEqual({ entries: [], incomplete: true });
  });
});
