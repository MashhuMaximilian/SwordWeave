import { describe, expect, it } from "vitest";
import { PDF_MODULES, PDF_PRESETS, printPreset, storedModules } from "../modules";
import { characterPdfOptionsSchema, websiteCharacterPdfOptionsSchema } from "../options";

describe("website print sections", () => {
  it("recognises presets regardless of order and preserves individual selections", () => {
    for (const [name, modules] of Object.entries(PDF_PRESETS)) {
      expect(printPreset([...modules].reverse())).toBe(name);
      expect(websiteCharacterPdfOptionsSchema.parse({ modules }).modules).toEqual(modules);
    }
    expect(PDF_PRESETS.full).toEqual(PDF_MODULES);
    expect(PDF_PRESETS.complete).toContain("vehicles");
    expect(PDF_PRESETS.complete).not.toContain("journal");
    expect(printPreset(["inventory"])).toBeUndefined();
    expect(storedModules(["vehicles", "unknown", "vehicles", "guide", "inventory"])).toEqual(["inventory", "vehicles"]);
    expect(storedModules(["guide"])).toBeUndefined();
    expect(storedModules(null)).toBeUndefined();
  });

  it("rejects malformed or contradictory requests without changing Companion options", () => {
    for (const modules of [[], ["guide"], ["unknown"], ["front", "front"], "full"]) {
      expect(websiteCharacterPdfOptionsSchema.safeParse({ modules }).success).toBe(false);
    }
    expect(characterPdfOptionsSchema.safeParse({ modules: ["front"] }).success).toBe(false);
    expect(websiteCharacterPdfOptionsSchema.parse({})).toEqual(characterPdfOptionsSchema.parse({}));
  });
});
