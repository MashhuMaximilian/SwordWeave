"use client";
import { EncounterCard } from "@/components/encounters/encounter-card";
import { playNote } from "@/lib/engine/attack-output";
import { CompositionMechanics } from "./composition-mechanics";
import type { ReactNode } from "react";
import type { LibraryItem } from "@/lib/publishing/library-query";
import type { LibraryEngagement } from "./library-table";
import { libraryAuthorLabel, libraryOrigin } from "@/lib/publishing/library-classification";
import { libraryHeritageArt } from "@/lib/heritage/lineage-art";
import { IconDisplay } from "@/components/icons/icon-display";
import { LikeForkBar } from "@/components/engagement/like-fork-bar";
import { Markdown } from "@/components/ui/markdown";
import { LibraryQuickDetails } from "./library-quick-details";
import { ArrowUpRight } from "lucide-react";
import type { LibraryView } from "@/lib/preferences/library-prefs";
import "./catalogue-layout.css";

const ENTITY_ICONS: Record<string, string> = { PRIMITIVE: "delapouite/cube", EFFECT: "lorc/cubes", CAPABILITY: "lorc/cubeforce", LINEAGE_TEMPLATE: "lorc/dna2", UPBRINGING_TEMPLATE: "delapouite/plant-roots", MANIFEST_TEMPLATE: "caro-asercion/tarot-11-justice", ITEM: "lorc/battle-gear", MONSTER: "lorc/gluttonous-smile" };
export function LibraryEntityIcon({ item, size = 24 }: { item: LibraryItem; size?: number }) {
  return <IconDisplay portraitUrl={libraryHeritageArt(item)} iconSource={item.iconSource ?? "GAME_ICONS"} iconKey={item.iconSource ? item.iconKey : ENTITY_ICONS[item.targetType] ?? "delapouite/cube"} iconUrl={item.iconUrl} iconColor={item.iconSource ? item.iconColor : "#64c7c1"} size={size} alt="" />;
}
export function libraryCatalogueStatus(item: LibraryItem) {
  return item.definitionKind === "TEMPLATE" ? "Template" : libraryOrigin(item) === "system" ? "Canonical" : "Community";
}
/** The Library's catalogue material and interaction, shared by collection links and entries. */
export function LibraryCatalogueSurface({ glyph, title, status, badge, children, footer, selected = false, onSelect, rowId, className = "", actionLabel }: { glyph: ReactNode; title: string; status?: ReactNode; badge?: ReactNode; children?: ReactNode; footer?: ReactNode; selected?: boolean; onSelect: () => void; rowId?: string; className?: string; actionLabel?: string }) {
  return <article data-library-row-id={rowId} data-preview-trigger="true" aria-label={actionLabel ?? `Preview ${title}`} aria-current={selected ? "true" : undefined} className={`v12-entry-row ${className}${selected ? " is-selected" : ""}`} onClick={onSelect} role="button" tabIndex={0} onKeyDown={event => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onSelect(); } }}>
    <span className="v12-entry-glyph" aria-hidden="true">{glyph}</span><div className="v12-entry-copy"><div className="v12-entry-title-line"><h3>{title}</h3>{status}</div>{children}{footer}</div>{badge}
  </article>;
}
export function LibraryCatalogueCard({ item, engagement, currentUserInternalId, selected, onSelect, children, view }: { item: LibraryItem; engagement?: LibraryEngagement; currentUserInternalId: string | null; selected?: boolean; onSelect: (item: LibraryItem) => void; children?: ReactNode; view?: LibraryView | undefined }) {
  if(item.targetType === "ENCOUNTER") return item.encounter ? <EncounterCard row={item.encounter} view={view ?? "GRID"} onPreview={()=>onSelect(item)}/> : <p>Encounter preview unavailable.</p>;
  if (view === "LIST") return <LibraryCatalogueSurface className="sw-catalogue-row" rowId={item.id} selected={selected ?? false} onSelect={() => onSelect(item)} glyph={<LibraryEntityIcon item={item} />} title={item.name}

    badge={<div className="sw-catalogue-row-end"><b>{item.buCost===null ? item.targetType === "COLLECTION" ? "Collection" : "Sheet" : `${item.buCost} BU`}</b><LibraryQuickDetails item={item}/><ArrowUpRight size={14} aria-hidden="true" /></div>}>
    <span className="sw-catalogue-row-summary">{catalogueSummary(item)}</span>
    <div className="sw-catalogue-row-meta"><span>{item.targetType === "MONSTER" ? item.category : item.targetType.replaceAll("_TEMPLATE", "").toLowerCase()} · {libraryCatalogueStatus(item)} · {libraryAuthorLabel(item)}</span><div className="sw-catalogue-row-actions" onClick={event=>event.stopPropagation()}><LikeForkBar targetType={item.targetType} targetId={item.targetId} initialLikes={item.likesCount} initialDislikes={item.dislikesCount} initialForks={item.forkCount} initialFlags={item.flagCount} initialUserReaction={item.viewerReaction !== undefined ? item.viewerReaction : engagement?.reactions[item.id] ?? null} currentUserId={currentUserInternalId} compact/></div></div>
  </LibraryCatalogueSurface>;
  return <LibraryCatalogueSurface className={view === "GRID" ? "sw-catalogue-grid-card" : ""} rowId={item.id} selected={selected ?? false} onSelect={() => onSelect(item)} glyph={<LibraryEntityIcon item={item} />} title={item.name} status={<span className={`v12-tag ${libraryOrigin(item) === "community" ? "v12-tag--violet" : "v12-tag--teal"}`}>{libraryCatalogueStatus(item)}</span>} badge={<span className="v12-tag">{item.buCost===null ? item.targetType === "COLLECTION" ? "Collection" : "Sheet" : `${item.buCost} BU`}</span>} footer={<div className="v12-entry-lineage"><span>{libraryAuthorLabel(item)}{item.versionNumber ? ` · v${item.versionNumber}` : ""}{item.descendantCount ? ` · ${item.descendantCount} descendants` : ""}</span><div onClick={event => event.stopPropagation()}><LikeForkBar targetType={item.targetType} targetId={item.targetId} initialLikes={item.likesCount} initialDislikes={item.dislikesCount} initialForks={item.forkCount} initialFlags={item.flagCount} initialUserReaction={item.viewerReaction !== undefined ? item.viewerReaction : engagement?.reactions[item.id] ?? null} initialFollowing={item.viewerFollowing ?? (item.authorId ? engagement?.following[item.authorId] : false) ?? false} authorId={item.authorId} authorUsername={libraryOrigin(item) === "system" ? null : item.authorUsername} currentUserId={currentUserInternalId} compact /></div></div>}>
    {catalogueRule(item) && <p className="text-sm text-muted-foreground">{catalogueRule(item)}</p>}
    {item.targetType === "MONSTER" && <p className="sw-bestiary-identity">{item.category}</p>}
    <LibraryQuickDetails item={item}/>{children ?? <>{item.compositionPaths?.length ? <CompositionMechanics paths={item.compositionPaths} compact onPrimitive={() => onSelect(item)}/> : null}{!item.compositionPaths?.length && item.mechanicalDescription ? <Markdown className="v12-entry-mechanical" copyRole="mechanical">{item.mechanicalDescription}</Markdown> : null}</>}{item.description ? <Markdown className="v12-entry-summary">{item.description}</Markdown> : null}
  </LibraryCatalogueSurface>;
}

function catalogueRule(item: LibraryItem) {
  return item.targetType === "PRIMITIVE" ? playNote({
    name: item.name, category: item.category, mechanicalOutputText: item.mechanicalDescription,
  }) : null;
}
function catalogueSummary(item: LibraryItem) {
  const note = catalogueRule(item);
  const description = item.description || item.verboseDescription || item.mechanicalDescription || item.compositionPaths?.[0]?.mechanicalDescription;
  const summary = note ? [item.mechanicalDescription || description, note].filter(Boolean).join(" · ") : description;
  return (summary || "Open the preview to explore this entry.").replace(/[*_`#>]/g, "").replace(/\s+/g, " ").slice(0, 240);
}
