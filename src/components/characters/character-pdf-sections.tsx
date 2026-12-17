import { PDF_MODULES, PDF_PRESETS, printPreset, type PdfModule } from "@/lib/character-pdf/modules";

const sections: Record<PdfModule, string> = {
  front: "Character front and overflow", guide: "At a glance and page guide",
  primitives: "Full primitive rules", compositions: "Capabilities and effects",
  inventory: "Inventory and item cards", identity: "Story, heritage and build account",
  totals: "Totals and sources", companions: "Companions", vehicles: "Vehicles",
  advancement: "Advancement and gear", workbench: "Builder and blank workbench",
  recovery: "Consequences and recovery", journal: "Travel journal", cards: "Cut-out field cards",
};
const presets = {
  table: ["At the table", "Play references, rules, gear and allies. Omits character history, calculations and worksheets."],
  complete: ["Complete character", "Adds story, heritage, build details and calculations. Leaves out optional worksheets and cut-out cards."],
  full: ["Full folio", "Everything in Complete, plus advancement, builder, recovery, travel and field cards. Uses the most paper."],
} as const;

export function PrintSections({ pages, change }: { pages: PdfModule[]; change: (next: PdfModule[]) => void }) {
  const selected = printPreset(pages);
  const omitted = PDF_MODULES.filter(page => !pages.includes(page));
  return <section className="sw-print-sections" aria-label="PDF contents">
    <h3>Pages{!selected && " · Custom"}</h3>
    <div className="sw-print-presets">
      {(Object.keys(presets) as (keyof typeof presets)[]).map(key =>
        <button key={key} type="button" aria-pressed={selected === key} onClick={() => change(PDF_PRESETS[key])}>
          <strong>{presets[key][0]}</strong><span>{presets[key][1]}</span>
        </button>)}
    </div>
    <details>
      <summary>Customise pages · {pages.length} sections selected</summary>
      <div>{PDF_MODULES.map(page => <label key={page}>
        <input type="checkbox" checked={pages.includes(page)} disabled={page === "guide" && !pages.includes("front")}
          onChange={event => {
            const next = new Set(pages);
            if (event.target.checked) next.add(page);
            else { next.delete(page); if (page === "front") next.delete("guide"); }
            change(PDF_MODULES.filter(key => next.has(key)));
          }} />
        {sections[page]}
      </label>)}</div>
      <p>The guide accompanies the front. Item cards include their attached rules. Clear all to select a single section.</p>
      <button type="button" onClick={() => change([])}>Clear all</button>
    </details>
    {!pages.length ? <p role="alert">Select at least one section to create a PDF.</p> :
      !selected && <p>Left out · {omitted.map(key => sections[key]).join(", ")}.</p>}
    <p>Only available records print. The front includes overflow, damage and resource details. Your choices are saved in this browser.</p>
  </section>;
}
