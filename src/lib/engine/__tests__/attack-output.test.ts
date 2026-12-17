import { describe, it, expect } from "vitest";
import { monsterBaselines } from "@/lib/monsters/model";
import { proficiencyBonus } from "../stats";
import { attackAccess, attackResult, attackSummary, declareAttack, ordinaryDamage, playNote, requiresTableRoll } from "../attack-output";
const die = (key: string, value: string) => ({ key, category:"INTENSITY_DICE", name:"Die", rule:{family:"DICE",bindings:{dice:value}} });
const fixed = {key:"a", name:"Multiattack",category:"ACTION_ECONOMY",text:"Make two attacks with the designated attack as one Main Intent. Roll each attack separately. You can scale their damage."};
const rolled = {...fixed,key:"b",name:"Scaling Multiattack",text:"Make 1dX attacks with the designated attack as one Main Intent, using a die type you own. Roll each attack separately. You can scale both the number of attacks and their damage."};
const dice = [die("minor","1d6"),die("heavy","1d8")];
const access = attackAccess([...dice,fixed,rolled]);
it("distinguishes historic Extreme wording from the continuous current reach", () => {
  const grant = { name: "Extreme Range", category: "RANGE" };
  expect(playNote({ ...grant, mechanicalOutputText: "Extreme (240 ft–3 miles)" })).toMatch(/120 ft.*earlier rule/);
  expect(playNote(grant)).not.toContain("240");
});
describe("Additional actions", () => {
  it("keeps a tier and an extra Main Intent separate from attack-count permission", () => {
    const rules = [
      { category: "BOSS_ECONOMY", name: "Legendary Cadence III", mechanicalOutputText: "Gain three legendary actions per round. Refresh this pool at the start of Council." },
      { category: "ACTION_ECONOMY", name: "Core Action Multiplication (Haste Vector)", mechanicalOutputText: "While this effect is active, gain one extra Main Intent each round." },
    ];
    expect(playNote(rules[0]!)).toContain("chosen tier");
    expect(playNote(rules[1]!)).toContain("both Main Intents");
    expect(playNote({ ...rules[0], mechanicalOutputText: "At the end of another turn." })).toBeNull();
    const available = attackAccess(rules.map(row => ({...row, key:row.name, text:row.mechanicalOutputText})));
    expect(available.fixed).toEqual([]);
    expect(available.rolled).toEqual([]);
  });
});
describe("Ordinary damaging attacks",()=>{
  it("keeps explicitly declared extra dice separate from PB, count and a one-off save", () => {
    const plan = declareAttack(access, 4, "minor", {kind:"rolled",countKey:"heavy",countDice:1}, {modifier:" + 1D4 - 2 "});
    expect(plan).toMatchObject({count:"1d8",perHit:"4d6+1d4-2"});
    expect(attackResult(plan,"save","Release the line.")).toBe("Release the line.");
    expect(attackResult(plan,"miss")).toBeNull();
    expect(attackResult(plan,"hit")).toBe("4d6+1d4-2");
    expect(access.dice.map(entry=>entry.die)).toEqual(["d6","d8"]);
    expect(declareAttack(access, 4, "minor", {kind:"single"}, {modifier:"-3"}).perHit).toBe("4d6-3");
    expect(declareAttack(access, 4, "minor", {kind:"single"}, {modifier:"1d8"}).perHit).toBe("4d6+1d8");
    expect(requiresTableRoll("4d6+9997d8")).toBe(true);
    expect(requiresTableRoll("4d6-9996d8")).toBe(false);
  });

  it("does not partially evaluate an invalid expression", () => {
    for (const modifier of ["1d10 +", "2d", "1.5", "3 4", "1d1", "2d8+2d0", "PB", "++2", "1e10"])
      expect(() => declareAttack(access, 4, "minor", {kind:"single"}, {modifier})).toThrow(/printed modifier/);
    expect(() => declareAttack(access, 4, "minor", {kind:"single"}, {exception:"3d1-1"})).toThrow(/printed amount/);
  });

  it("uses a full authored replacement independently of the disabled scale and modifier", () => {
    const plan = declareAttack(access, 5, "minor", {kind:"fixed"}, {exception:"7", damageDice:0, modifier:4});
    expect(attackResult(plan, "hit")).toBe("7");
    expect(attackResult(plan, "miss")).toBeNull();
    expect(declareAttack(access, 5, "minor", {kind:"single"}, {exception:"2D6-1", modifier:4}).perHit).toBe("2d6-1");
    expect(() => declareAttack(access, 5, "minor", {kind:"single"}, {exception:"attack +3"})).toThrow(/printed amount/);
  });
  it.each([[4,2],[5,3],[8,3],[9,4],[10,4],[12,4],[13,5],[16,5],[17,6],[20,6],[21,7],[30,9]] as const)("uses the current PB at level %i",(level,pb)=>{
    expect(ordinaryDamage(proficiencyBonus(level),"d6")).toBe(pb+"d6");
  });
  it.each([[100,3],[101,4],[150,4],[250,5]])("uses full creature proficiency at %i BU",(budget,pb)=>{
    expect(ordinaryDamage(monsterBaselines(budget!).pb,"d6")).toBe(pb+"d6");
  });
  it("derives once, keeps both choices and separates count from damage",()=>{
    expect(attackSummary(4,access)).toBe("4d6 or 4d8 per eligible hit");
    expect(declareAttack(access,4,"minor",{kind:"rolled",countKey:"heavy",countDice:4})).toMatchObject({count:"4d8",perHit:"4d6"});
    const plan=declareAttack(access,4,"heavy",{kind:"rolled",countKey:"heavy",countDice:1});
    expect(plan.count).toBe("1d8");
    expect(["hit","hit","miss","hit","hit","miss"].map(x=>attackResult(plan,x as "hit"|"miss"))).toEqual(["4d8","4d8",null,"4d8","4d8",null]);
    expect(attackResult(plan,"save","Move 10 ft on a success.")).toBe("Move 10 ft on a success.");
    expect(attackResult(plan,"save")).not.toMatch(/half/);
    expect(declareAttack(access,5,"minor",{kind:"fixed"},{modifier:3})).toMatchObject({count:"2",perHit:"5d6+3"});
    expect(declareAttack(access,5,"minor",{kind:"fixed"},{exception:"2d6+1"}).perHit).toBe("2d6+1");
    expect(declareAttack(access,4,"heavy",{kind:"single"},{damageDice:6}).perHit).toBe("6d8");
    expect(dice[0]?.rule.bindings.dice).toBe("1d6");
  });
  it("requires the matching action and a live path to the individual die",()=>{
    const restricted=attackAccess([...dice,{...fixed,mirrored:true},{...rolled,inactive:true}]);
    expect(()=>declareAttack(restricted,2,"minor",{kind:"fixed"})).toThrow();
    expect(()=>declareAttack(restricted,2,"minor",{kind:"rolled",countKey:"heavy",countDice:1})).toThrow();
    const item={...die("item","1d6"),source:"Bell · item"};
    const changed=attackAccess([{...die("minor","1d6"),inactive:true},item]);
    expect(changed.dice).toEqual([{key:"item",die:"d6",label:"Die · Bell · item"}]);
    expect(()=>declareAttack(changed,2,"minor",{kind:"single"})).toThrow();
  });
  it("accepts only exact original market blocks and rejects incompatible bindings", () => {
    const source = { key: "block", name: "Standard Die Block (1d6)", category: "INTENSITY_DICE",
      text: "1d6 Damage / Healing. Inherits execution Source. Fundamental balance baseline." };
    const result = attackAccess([source, { ...source, name: "Borrowed" }, { ...source, text: source.text + " Only in rain." },
      { ...source, rule: { family: "DICE", bindings: { dice: "1d8" } } },
      { ...source, rule: { family: "DICE", bindings: { dice: "1d6" }, conditionText: "Only in water" } }]);
    expect(result.dice.map(d => d.die)).toEqual(["d6"]);
    expect(result.review).toHaveLength(4);
  });
  it("keeps revoked, changed, conditional and ambiguous attack sequences for review", () => {
    const result = attackAccess([{ ...fixed, rule: { operation: "revoke" } },
      { ...fixed, text: fixed.text + " Only in the first round." },
      { ...rolled, rule: { family: "DOCUMENTED", text: "Only once" } },
      { ...rolled, rule: { conditionText: "Only on full moons" } }]);
    expect(result.fixed).toHaveLength(0);
    expect(result.rolled).toHaveLength(0);
    expect(result.review).toHaveLength(4);
  });
  it("never promotes extra damage, mixed outputs or free text to a permission",()=>{
    const suspect=["Add +1d6 to Action.Damage.","Heal 1d6 every round.","Spend 1d6.","2d8 damage or 1d4 mitigation."];
    const ambiguous=attackAccess([...suspect.map(text=>({...die(text,"1d6"),text})),die("many","2d8"),{...rolled,text:"Once per day, spend 1d6."}]);
    expect(ambiguous.dice).toEqual([]);
    expect(ambiguous.review).toHaveLength(6);
    expect(ambiguous.rolled).toEqual([]);
  });
});
