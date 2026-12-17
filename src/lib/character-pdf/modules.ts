/** Ordered for printing. Only these identifiers cross the website PDF boundary.
 * Companion clients retain the original presentation-only options. */
export const PDF_MODULES = [
  "front", "guide", "primitives", "compositions", "inventory", "identity", "totals",
  "companions", "vehicles", "advancement", "workbench", "recovery", "journal", "cards",
] as const;
export type PdfModule = typeof PDF_MODULES[number];

export const PDF_PRESETS = {
  table: ["front", "guide", "primitives", "compositions", "inventory", "companions", "vehicles"],
  complete: PDF_MODULES.slice(0, 9),
  full: [...PDF_MODULES],
} satisfies Record<string, PdfModule[]>;

export function storedModules(input: unknown): PdfModule[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const keys = PDF_MODULES.filter(key => input.includes(key) && (key !== "guide" || input.includes("front")));
  return keys.length ? keys : undefined;
}

export function printPreset(modules: readonly PdfModule[]) {
  return (Object.keys(PDF_PRESETS) as (keyof typeof PDF_PRESETS)[]).find(key => {
    const preset = PDF_PRESETS[key];
    return preset.length === modules.length && preset.every(page => modules.includes(page));
  });
}
