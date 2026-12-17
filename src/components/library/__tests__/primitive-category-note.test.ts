import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrimitiveCategoryNote } from "../primitive-category-note";

describe("primitive category guidance", () => {
  it.each(["BOSS_ECONOMY", "TACTICAL", "VERB_ACCESS", null])("explains eligibility for %s", (family) => {
    const html = renderToStaticMarkup(createElement(PrimitiveCategoryNote, { family, id: "family-help" }));
    expect(html).toContain('id="family-help"');
    expect(html).toContain('role="note"');
    expect(html).toContain("Player characters, NPCs, monsters, companions and vehicles");
    expect(html).toContain("requirements they meet");
    expect(html.includes("“Boss”")).toBe(family === "BOSS_ECONOMY" || family === "TACTICAL");
  });
});
