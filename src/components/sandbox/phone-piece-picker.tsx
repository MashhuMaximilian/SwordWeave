"use client";
import { Markdown } from "@/components/ui/markdown";
import { PhoneTypeChoices } from "@/components/library/phone-type-choices";
import { useState, useContext, useEffect } from "react";
import { Plus, Search } from "lucide-react";
import { DetailModal } from "@/components/ui/detail-modal";
import { useIsMobile } from "@/lib/hooks/use-is-mobile";
import { AtelierSelection, useAtelierPicker } from "./use-atelier-picker";
import type { AtelierEntry } from "@/lib/sandbox/atelier-entry";

export type PhonePieceOption = {id:string|number;kind:"primitive"|"effect"|"capability";name:string;description?:string|null|undefined;buCost?:number|null};
type Props = {
  entries:PhonePieceOption[];
  allowedKinds:PhonePieceOption["kind"][];
  onChoose:(entry:PhonePieceOption)=>void;
};

/** Embedded character editors have their own permitted options. The secondary
 * Atelier drawer instead pages the same catalogue as the main browser. */
export function PhonePiecePicker({entries,allowedKinds,onChoose}:Props) {
  const phone=useIsMobile();
  const remember = useContext(AtelierSelection);
  const [open,setOpen]=useState(false);
  const [search,setSearch]=useState("");
  const [kind,setKind]=useState("all");
  if(!phone)return null;
  const kinds=remember ? allowedKinds : [...new Set(entries.map(entry=>entry.kind))];
  const filtered=entries.filter(entry=>(kind==="all"||entry.kind===kind)&&`${entry.name} ${entry.description??""}`.toLowerCase().includes(search.toLowerCase()));
  function choose(entry:PhonePieceOption) {
    onChoose(entry);
    setOpen(false);
  }
  return <>
    <button type="button" className="phone-add-piece v12-metal-button" onClick={event=>{
      if(event.currentTarget.closest(".phone-atelier-editor") && !event.currentTarget.closest("[role=dialog]")){
        window.dispatchEvent(new Event("sw-phone-focus-browse"));
        return;
      }
      setSearch("");
      setKind(remember ? allowedKinds[0]! : "all");
      setOpen(true);
    }}><Plus size={16}/> Add a piece</button>
    <DetailModal isOpen={open} onClose={()=>setOpen(false)} title="Add a piece">
      <div className="phone-piece-picker">
        <label className="phone-picker-search"><Search size={16}/><input autoFocus aria-label="Search pieces" placeholder="Search rules, effects, capabilities…" value={search} onChange={event=>setSearch(event.target.value)}/></label>
        {kinds.length>1?<PhoneTypeChoices label="Piece type" value={kind} options={[...(remember ? [] : [{value:"all",label:"All"}]),...kinds.map(type=>({value:type,label:type.charAt(0).toUpperCase()+type.slice(1)}))]} onChange={setKind}/>:null}
        {open && (remember ? <PagedPieces remember={remember} search={search} kind={kind} onChoose={choose}/> :
          <><p className="phone-picker-count">{filtered.length} available</p>
            <div className="phone-picker-results">{filtered.map(entry=><button type="button" key={`${entry.kind}:${entry.id}`} onClick={()=>choose(entry)}><span><strong>{entry.name}</strong><small>{entry.kind}{entry.buCost!=null?` · ${entry.buCost} BU`:""}</small>{entry.description?<p><Markdown inline>{entry.description}</Markdown></p>:null}</span><Plus size={18} aria-label="Add"/></button>)}{!filtered.length?<p>No matching pieces. Try another search.</p>:null}</div>
          </>)}
      </div>
    </DetailModal>
  </>;
}

function PagedPieces({remember,search,kind,onChoose}:{
  remember:(entry:AtelierEntry)=>void;
  search:string;
  kind:string;
  onChoose:Props["onChoose"];
}) {
  const picker = useAtelierPicker({
    search,sort:"ENGAGEMENT",view:"LIST",category:"",author:"",minLikes:"",hasForks:false,
    typeFilter:kind==="effect"?"EFFECT":kind==="capability"?"CAPABILITY":"PRIMITIVE",
  },remember);
  const {ready:entry,setReady} = picker;
  useEffect(()=>{
    if (!entry) return;
    setReady(null);
    onChoose({kind:entry.targetType==="EFFECT"?"effect":entry.targetType==="CAPABILITY"?"capability":"primitive",id:entry.targetId,name:entry.name});
  },[entry,setReady,onChoose]);
  return <>{picker.controls}<div className="phone-picker-results">
    {picker.items?.map(entry=><button type="button" key={entry.id} onClick={()=>void picker.select(entry)}>
      <span><strong>{entry.name}</strong><small>{kind}{entry.buCost!=null?` · ${entry.buCost} BU`:""}</small>
        {entry.description?<p><Markdown inline>{entry.description}</Markdown></p>:null}</span><Plus size={18} aria-label="Add"/>
    </button>)}
  </div></>;
}
