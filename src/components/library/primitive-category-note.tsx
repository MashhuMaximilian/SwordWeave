/** A family is a browsing aid. The primitive itself supplies the requirements. */
export function PrimitiveCategoryNote({ family, id }: { family?: string | null; id?: string }) {
  const boss = family === "BOSS_ECONOMY" || family === "TACTICAL";
  return (
    <p className="sw-primitive-category-note" id={id} role="note">
      <strong>{boss ? "“Boss” is a category name." : "Categories group similar rules."}</strong>{" "}
      Player characters, NPCs, monsters, companions and vehicles can use any primitive whose requirements they meet.
    </p>
  );
}
