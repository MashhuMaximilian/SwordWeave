"use client";
import { useState } from "react";
import { Dice5 } from "lucide-react";
import { attackResult, attackSummary, declareAttack, requiresTableRoll, type AttackAccess, type AttackPlan, type Sequence } from "@/lib/engine/attack-output";
import { rollDice } from "@/lib/engine/runtime-resolver";
import "./attack-output.css";

type Props = {
  access: AttackAccess;
  pb: number;
  bonus: number;
  preview?: boolean;
  operation?: "CREWED" | "MIXED" | "INDEPENDENT" | undefined;
};

function playRoll(term: string) {
  // This is a convenience roller. A very large declaration is still legal at the table.
  if (!term.includes("d")) return `Fixed damage · ${term}`;
  const { rolls, total } = rollDice(term);
  return `${term} → ${rolls.length <= 16 ? "dice " + rolls.join(", ") + " · " : ""}total ${total}`;
}

export function AttackOutput(props: Props) {
  const {access, pb, operation} = props;
  const crew = operation === "CREWED" || operation === "MIXED";
  const summary = crew ? "Check the function’s acting PB" : attackSummary(pb, access);
  return <details className="sw-attack-output">
    <summary><span>Ordinary damage</span> <strong>{summary}</strong></summary>
    <p>Roll the attacker’s current PB in dice on each hit. Use the designated attack’s own die and modifiers. This baseline adds no Strain. Check the source for exceptions, saves and extra effects.</p>
    {crew && <p>The operator spends their action for a crewed function. Check whose PB and roll the function uses. Only explicit autonomy gives a separate action.</p>}
    {access.review.map((rule, index) => <p className="sw-attack-review" key={index}><b>Check source</b> · {rule} This may be a modifier or conditional output. Confirm die access separately.</p>)}
    {access.dice.length > 0 && (props.preview
      ? <ul>{access.dice.map(d => <li key={d.key}>{d.die} · {d.label}</li>)}</ul>
      : <Declaration key={JSON.stringify([access,pb,props.bonus,operation])} {...props} />)}
  </details>;
}

function Declaration({ access, pb, bonus, operation }: Props) {
  const [die, setDie] = useState(access.dice[0]!.key);
  const [kind, setKind] = useState<Sequence["kind"]>("single");
  const [countKey, setCountKey] = useState(die);
  const [countDice, setCountDice] = useState("1");
  const [damageDice, setDamageDice] = useState("");
  const [modifier, setModifier] = useState("");
  const [exception, setException] = useState("");
  const [saveTerms, setSaveTerms] = useState("");
  const crew = operation === "CREWED" || operation === "MIXED";
  const [actorPb, setActorPb] = useState(crew ? "" : String(pb));
  const [run, setRun] = useState<{plan: AttackPlan; count: number; steps: string[]; check?: string} | null>(null);
  const active = run && run.steps.length < run.count;
  let plan: AttackPlan | undefined;
  let problem = "";
  try {
    if (!Number.isSafeInteger(Number(actorPb)) || Number(actorPb) < 1) throw new Error("Enter the PB specified by the function.");
    plan = declareAttack(access,Number(actorPb),die,
      kind === "rolled" ? {kind,countKey,countDice:Number(countDice)} : {kind},
      {damageDice:Number(damageDice || actorPb),modifier,exception});
  } catch (e) { problem = e instanceof Error ? e.message : "Check the declaration."; }
  const manual = plan && [plan.count, plan.perHit].some(requiresTableRoll);
  function begin() {
    if (!plan || manual) return;
    const count = kind === "rolled" ? rollDice(plan.count).total : Number(plan.count);
    setRun({ plan, count, steps: [] });
  }
  function resolve(outcome: "hit" | "miss" | "save") {
    if (!run || !active) return;
    const term = attackResult(run.plan,outcome,saveTerms);
    const description = outcome === "save" ? term : term ? playRoll(term) : "Miss · no hit damage";
    const step = [run.check,description].filter(Boolean).join(" · ");
    setRun({plan:run.plan, count:run.count, steps:[...run.steps,step]});
  }
  const options = access.dice.map(d => <option key={d.key} value={d.key}>{d.die} · {d.label}</option>);
  return <>
    {!run && <>
      <div className="sw-attack-inputs">
        {crew && <label>Acting PB<input type="number" min="1" value={actorPb} onChange={e=>setActorPb(e.target.value)}/></label>}
        <label>Die per hit<select value={die} onChange={e=>setDie(e.target.value)}>{options}</select></label>
        {(access.fixed.length > 0 || access.rolled.length > 0) && <label>One Main Intent<select value={kind} onChange={e=>setKind(e.target.value as Sequence["kind"])}>
          <option value="single">One attack</option>
          {!!access.fixed.length && <option value="fixed">Multiattack · 2 attacks</option>}
          {!!access.rolled.length && <option value="rolled">Scaling Multiattack</option>}
        </select></label>}
        {kind === "rolled" && <>
          <label>Count die<select value={countKey} onChange={e=>setCountKey(e.target.value)}>{options}</select></label>
          <label>Count dice<input type="number" min="1" value={countDice} onChange={e=>setCountDice(e.target.value)}/></label>
        </>}
        <label>Damage dice per hit<input type="number" min="1" disabled={!!exception.trim()} placeholder={actorPb} value={damageDice} onChange={e=>setDamageDice(e.target.value)}/></label>
        <label>Damage modifier<input type="text" maxLength={80} disabled={!!exception.trim()} placeholder="e.g. +2 or +1d6" value={modifier} onChange={e=>setModifier(e.target.value)}/></label>
      </div>
      <label>Specific rule, if any · replaces all hit damage<input placeholder="e.g. 7 or 2d6+3" value={exception} onChange={e=>setException(e.target.value)}/></label>
      <label>Save terms (optional)<input maxLength={120} placeholder="What changes on a save?" value={saveTerms} onChange={e=>setSaveTerms(e.target.value)}/></label>
      {kind !== "single" && <p>{(kind === "fixed" ? access.fixed : access.rolled).join(" / ")} · Use only the designated attack. Resolve each separately. {kind==="rolled" && "Roll the count once. A high count adds no surprise Cost."}</p>}
      <p>Agree targets, timing, pressure and Cost for the whole sequence first. Add only modifiers that apply to each hit. Keep one-use effects separate. Use the written or agreed outcome for saves.</p>
      <div aria-live="polite" className="sw-attack-total">{plan ? <strong>{plan.count} {plan.count==="1"?"attack":"attacks"} · {plan.perHit} per hit</strong> : problem}</div>
      {manual && <p>Roll a sequence this large at the table.</p>}
      <button type="button" disabled={!plan || manual} onClick={begin}>{kind==="rolled" ? "Roll attack count" : "Start sequence"}</button>
    </>}
    {run && <>
      <p><b>{run.plan.count} → {run.count} {run.count===1?"attack":"attacks"} · {run.plan.perHit} per hit</b> · {run.plan.source}</p>
      {run.plan.countSource && <p>Count die · {run.plan.countSource}</p>}
      {saveTerms.trim() && <p>Save · {saveTerms.trim()}</p>}
      <ol aria-live="polite">{run.steps.map((step,i)=><li key={i}>{step}</li>)}</ol>
      {active && <>
        <p aria-live="polite"><b>Attack {run.steps.length+1} of {run.count}</b> · {run.check ?? "Use your check or the agreed save."}</p>
        <div className="sw-attack-buttons">
          {!crew && !run.check && <button type="button" onClick={()=>setRun({...run,check:playRoll(`1d20${bonus<0?"":"+"}${bonus}`)})}><Dice5 size={15}/> Roll attack {bonus>=0?"+":""}{bonus}</button>}
          <button type="button" onClick={()=>resolve("hit")}>Hit · {run.plan.perHit.includes("d") ? "roll " : ""}{run.plan.perHit}</button>
          <button type="button" onClick={()=>resolve("miss")}>Miss</button>
          <button type="button" onClick={()=>resolve("save")}>Use save terms</button>
        </div>
      </>}
      <button type="button" onClick={()=>setRun(null)}>{active?"End sequence":"New sequence"}</button>
      <p>Temporary rolls only. Apply agreed changes on the affected sheet.</p>
    </>}
  </>;
}
