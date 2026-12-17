import { describe,it,expect,vi,beforeEach } from "vitest";
import type { LoadedNode } from "@/lib/character/workspace/load-nodes";
import type { EntityKey } from "@/lib/character/workspace/model";
const fixtures=vi.hoisted(()=>({nodes:new Map<string,LoadedNode>(),denied:new Set<string>()}));
const load=vi.hoisted(()=>vi.fn(async(keys:EntityKey[])=>new Map(keys.map(k=>[k,fixtures.nodes.get(k)!] as [EntityKey,LoadedNode]).filter(([,n])=>!!n))));
vi.mock("@/lib/character/workspace/load-nodes",()=>({loadWorkspaceNodes:load}));
vi.mock("../visibility",()=>({readableMonsterComponents:async(keys:EntityKey[])=>new Set(keys.filter(k=>!fixtures.denied.has(k)))}));
vi.mock("@/db/client",()=>({db:{select:()=>({from:()=>({where:async()=>[]})})}}));
import { resolveMonsterComposition,type MonsterComponentPin } from "../composition";
import { monsterDefinitionSchema } from "../model";
import { resolveMonster } from "../resolve";
const definition=(references:unknown[])=>monsterDefinitionSchema.parse({name:"Sentinel",budget:100,attributes:{physical:6,mental:0,magical:0},references});
const primitive=(id:number,value:number):LoadedNode=>({row:{id,name:`P${id}`,category:"METRIC",buCost:4,isPublic:true,hardModifiers:[{kind:"modify",target:"max_vitality",operation:"add",value}]},links:[],versions:[]});
beforeEach(()=>{fixtures.nodes.clear();fixtures.denied.clear();load.mockClear();});
describe("monster version-aware composition",()=>{
 it("preserves unpublished attack permissions across a saved copy without leaking private row metadata", async () => {
  const die = { id: 1, name: "Standard Die Block", category: "INTENSITY_DICE", buCost: 2,
   mechanicalRule: { family: "DICE", bindings: { dice: "1d6" } },
   mechanicalOutputText: "Unlock [1d6] damage or healing output." };
  const sequence = { id: 2, name: "Multiattack", category: "ACTION_ECONOMY", buCost: 12,
   mechanicalOutputText: "Make two attacks with the designated attack as one Main Intent. Roll each attack separately. You can scale their damage." };
  for (const row of [die, sequence]) fixtures.nodes.set(`primitive:${row.id}`, {
   row: { ...row, userId: "private-author", unrelated: "do not copy" }, versions: [], links: [],
  });
  const d = definition([{kind:"PRIMITIVE",id:"1"}, {kind:"PRIMITIVE",id:"2"}]);
  let pins: MonsterComponentPin[] = [];
  const slots = await resolveMonsterComposition(d, "owner", value => {pins = value;});
  const expected = resolveMonster(d, slots).attacks;
  expect(expected.dice.map(die => die.die)).toEqual(["d6"]);
  expect(expected.fixed).toHaveLength(1);
  const saved = JSON.stringify(pins);
  expect(saved).not.toMatch(/private-author|do not copy/);
  // Both sources changed and were unshared after the copy was created.
  for (const id of [1,2]) {
   fixtures.nodes.set(`primitive:${id}`, primitive(id, 999));
   fixtures.denied.add(`primitive:${id}`);
  }
  const copy = {...d, componentPins: JSON.parse(saved) as MonsterComponentPin[]};
  await expect(resolveMonsterComposition(copy, null)).rejects.toThrow("unavailable");
  const restored = await resolveMonsterComposition(copy, "owner", undefined, {trustedPinnedComposition:true});
  expect(resolveMonster(d, restored).attacks).toEqual(expected);
 });
 it("uses the historical die, never the latest die or a grant quoted only in prose", async () => {
  const die = { id: 1, name: "Output", category: "INTENSITY_DICE", buCost: 2 };
  const old = { ...die, mechanicalOutputText: "Unlock [1d6] damage or healing output." };
  const current = { ...die, mechanicalOutputText: "Unlock [1d8] damage or healing output." };
  fixtures.nodes.set("primitive:1", {row: current, links: [], versions: [
    {id:"old",number:1,latest:false,deltaKind:"FULL",snapshot:old},
    {id:"new",number:2,latest:true,deltaKind:"FULL",snapshot:current},
  ]});
  const d = definition([{kind:"PRIMITIVE",id:"1",versionId:"old"}]);
  const historical = resolveMonster(d, await resolveMonsterComposition(d)).attacks;
  expect(historical.dice.map(die => die.die)).toEqual(["d6"]);
  const legacy = {...definition([{kind:"PRIMITIVE",id:"1"}]), componentPins: [
   {kind:"primitive" as const, id:"1", key:"primitive:1:unpublished", name:"Output", versionId:null, links:[],
    fallback:{...die, narrativeRule:old.mechanicalOutputText}},
  ]};
  const slots = await resolveMonsterComposition(legacy, "owner", undefined, {trustedPinnedComposition:true});
  expect(slots[0]?.mechanicalDescription).toBe(old.mechanicalOutputText);
  expect(resolveMonster(legacy, slots).attacks).toMatchObject({dice:[],review:["Output · Direct"]});
 });
 it("reads canonical slots from historical containers and exact child pins",async()=>{
  fixtures.nodes.set("primitive:1",{...primitive(1,999),versions:[{id:"new",number:2,latest:true,deltaKind:"FULL",snapshot:{name:"Latest",buCost:4,hardModifiers:[]}},{id:"old",number:1,latest:false,deltaKind:"FULL",snapshot:{name:"Historical",category:"METRIC",buCost:3,hardModifiers:[{kind:"modify",target:"max_vitality",operation:"add",value:2}]}}]});
  fixtures.nodes.set("capability:c",{row:{id:"c",name:"C",isPublic:true},links:[],versions:[{id:"c2",number:2,latest:true,deltaKind:"FULL",snapshot:{name:"new"}},{id:"c1",number:1,latest:false,deltaKind:"FULL",snapshot:{name:"old",primitiveSlots:[{primitiveId:1}],dependencyPins:[{kind:"primitive",id:1,versionId:"old",data:{primitiveId:1,versionId:"old",quantity:2}}]}}]});
  const slots=await resolveMonsterComposition(definition([{kind:"CAPABILITY",id:"c",versionId:"c1"}]));expect(slots).toHaveLength(1);expect(slots[0]!.name).toBe("Historical");expect(slots[0]!.buCost).toBe(3);expect(slots[0]!.quantity).toBe(2);expect(slots[0]!.hardModifiers[0]!.value).toBe(2);expect(slots[0]!.dependencyVersions).toContain("primitive:1:old");
 });
 it("batches sibling primitives and retains shared alternate supplies",async()=>{
  fixtures.nodes.set("primitive:1",primitive(1,2));fixtures.nodes.set("primitive:2",primitive(2,3));
  fixtures.nodes.set("capability:a",{row:{name:"A",isPublic:true},versions:[],links:[{kind:"primitive",id:1,data:{}},{kind:"primitive",id:2,data:{}}]});fixtures.nodes.set("capability:b",{row:{name:"B",isPublic:true},versions:[],links:[{kind:"primitive",id:1,data:{}}]});
  const slots=await resolveMonsterComposition(definition([{kind:"CAPABILITY",id:"a"},{kind:"CAPABILITY",id:"b"}]));expect(slots).toHaveLength(2);expect(slots[0]!.supplyKeys).toHaveLength(2);expect(load.mock.calls).toEqual([[["capability:a","capability:b"]],[["primitive:1","primitive:2"]]]);
 });
 it("does not borrow live modifier content when a historical snapshot lacks it",async()=>{
  fixtures.nodes.set("primitive:1",{...primitive(1,999),versions:[{id:"new",number:2,latest:true,deltaKind:"FULL",snapshot:{name:"New"}},{id:"old",number:1,latest:false,deltaKind:"FULL",snapshot:{name:"Old",category:"METRIC",buCost:1}}]});const slots=await resolveMonsterComposition(definition([{kind:"PRIMITIVE",id:"1",versionId:"old"}]));expect(slots[0]!.hardModifiers).toEqual([]);expect(slots[0]!.consequenceBehavior).toBeNull();
 });
 it("stores only references for published rules and retains a bounded fallback for unversioned ones",async()=>{
  fixtures.nodes.set("primitive:1",{...primitive(1,999),versions:[{id:"p1",number:1,latest:true,deltaKind:"FULL",snapshot:{name:"Published",category:"METRIC",buCost:4,hardModifiers:[{kind:"modify",target:"max_vitality",operation:"add",value:2}]}}]});fixtures.nodes.set("primitive:2",primitive(2,3));
  let pins:MonsterComponentPin[]=[];const d=definition([{kind:"PRIMITIVE",id:"1",versionId:"p1"},{kind:"PRIMITIVE",id:"2"}]);await resolveMonsterComposition(d,null,value=>{pins=value;});
  expect(pins.find(p=>p.id==="1")?.fallback).toBeUndefined();expect(JSON.stringify(pins.find(p=>p.id==="1"))).not.toContain("hardModifiers");expect(pins.find(p=>p.id==="2")?.fallback?.["hardModifiers"]).toHaveLength(1);
  const unversioned=fixtures.nodes.get("primitive:2")!;unversioned.row["hardModifiers"]=[{value:999}];unversioned.versions=[{id:"future",number:1,latest:true,deltaKind:"FULL",snapshot:{name:"Future",hardModifiers:[{value:999}]}}];
  const restored=await resolveMonsterComposition({...d,componentPins:pins});expect(restored.find(p=>p.primitiveId===2)?.hardModifiers[0]?.value).toBe(3);
 });
 it("rejects private dependencies before materializing their rules",async()=>{fixtures.nodes.set("primitive:1",primitive(1,999));fixtures.denied.add("primitive:1");await expect(resolveMonsterComposition(definition([{kind:"PRIMITIVE",id:"1"}]))).rejects.toThrow("unavailable");});
 it("keeps authorized exact play pins after source permissions change, while public sources stay gated",async()=>{
  fixtures.nodes.set("primitive:1",primitive(1,2));const d=definition([{kind:"PRIMITIVE",id:"1"}]);let pins:MonsterComponentPin[]=[];await resolveMonsterComposition(d,"owner",value=>{pins=value;});fixtures.denied.add("primitive:1");
  await expect(resolveMonsterComposition({...d,componentPins:pins},null)).rejects.toThrow("unavailable");
  const slots=await resolveMonsterComposition({...d,componentPins:pins},"owner",undefined,{trustedPinnedComposition:true});expect(slots[0]?.hardModifiers[0]?.value).toBe(2);
  await expect(resolveMonsterComposition(d,"owner",undefined,{trustedPinnedComposition:true})).rejects.toThrow("incomplete");
 });
 it("rejects cycles rather than silently losing dependencies",async()=>{fixtures.nodes.set("effect:a",{row:{name:"a",isPublic:true},versions:[],links:[{kind:"effect",id:"b",data:{}}]});fixtures.nodes.set("effect:b",{row:{name:"b",isPublic:true},versions:[],links:[{kind:"effect",id:"a",data:{}}]});await expect(resolveMonsterComposition(definition([{kind:"EFFECT",id:"a"}]))).rejects.toThrow("Cyclic");});
});

describe("page-scoped monster reads", () => {
  it("coalesces a full page, keeps mutable slots independent and checks revocation on the next page", async () => {
    const { createMonsterPageLoader } = await import("../page-loader");
    const pageLoader = createMonsterPageLoader("follower");
    fixtures.nodes.set("primitive:1", primitive(1, 2));
    const cards = await Promise.all(Array.from({ length: 30 }, (_, i) => resolveMonsterComposition(
      definition([{ kind: "PRIMITIVE", id: "1", quantity: i + 1 }]), "follower", undefined, { pageLoader },
    )));
    expect(load).toHaveBeenCalledTimes(1);
    expect(cards.map(slots => slots[0]?.quantity)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    fixtures.denied.add("primitive:1");
    await expect(resolveMonsterComposition(definition([{ kind: "PRIMITIVE", id: "1" }]), "follower", undefined,
      { pageLoader: createMonsterPageLoader("follower") })).rejects.toThrow("unavailable");
  });

  it("keeps historical pins, mirrors and a missing version distinct across cards", async () => {
    const { createMonsterPageLoader } = await import("../page-loader");
    const pageLoader = createMonsterPageLoader(null);
    fixtures.nodes.set("primitive:1", { ...primitive(1, 2), versions: [
      { id: "old", number: 1, latest: false, deltaKind: "FULL", snapshot: { name: "Earlier", buCost: 2 } },
      { id: "new", number: 2, latest: true, deltaKind: "FULL", snapshot: { name: "Current", buCost: 4 } },
    ] });
    const [a, b, missing] = await Promise.all(["old", "new", "missing"].map(versionId =>
      resolveMonsterComposition(definition([{ kind: "PRIMITIVE", id: "1", isMirrored: versionId === "old", versionId }]),
        null, undefined, { pageLoader }).catch(() => null)));
    expect(a?.[0]).toMatchObject({ name: "Earlier", buCost: 2, isMirrored: true });
    expect(b?.[0]).toMatchObject({ name: "Current", buCost: 4, isMirrored: false });
    expect(missing).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
