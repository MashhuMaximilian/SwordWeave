"use client";

// =============================================================================
// LibraryPreviewPane — bottom-half / right-side preview for the selected
// library row in /library/browse.
//
// Renders the LibraryItem data we already have from queryLibrary() — full
// description, tags, engagement, author info, link to the canonical detail
// page. Doesn't fetch additional per-row data; if you need slot-by-slot
// detail (primitive slots, mirror data, etc.) the user clicks "Open detail
// page" to navigate to /library/item/[id] which renders the full entity.
// =============================================================================

import { CollectionPreview } from "@/components/collections/collection-preview";
import { EncounterPreview } from "@/components/encounters/encounter-preview";
import Link from "next/link";
import { ArrowRight, ExternalLink, History, User as UserIcon } from "lucide-react";
import { LikeForkBar } from "@/components/engagement/like-fork-bar";
import { ForkMapButton } from "@/components/engagement/fork-map-button";
import { PreviewFlagSummary } from "@/components/engagement/flags-section";
import { Markdown } from "@/components/ui/markdown";
import {
  authorDisplayName,
  authorDisplayUsername,
} from "@/lib/publishing/author-display";
import type { LibraryItem } from "@/lib/publishing/library-query";
import type { LibraryEngagement } from "@/components/library/library-table";

interface LibraryPreviewPaneProps {
  item: LibraryItem | null;
  engagement: LibraryEngagement;
  currentUserInternalId: string | null;
  onClose?: () => void;
}

export function LibraryPreviewPane({
  item,
  engagement,
  currentUserInternalId,
  onClose,
}: LibraryPreviewPaneProps) {
  if (!item) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <div className="max-w-xs space-y-2">
          <p className="text-sm font-medium text-muted-foreground">
            Select an entry from the table
          </p>
          <p className="text-xs text-muted-foreground">
            Click any row to preview it here. Drag the divider between panes
            to resize.
          </p>
        </div>
      </div>
    );
  }

  if(item.targetType === "COLLECTION")return <div className="h-full overflow-auto"><CollectionPreview id={item.targetId}/></div>;
  if(item.targetType === "ENCOUNTER")return <div className="h-full overflow-auto"><EncounterPreview id={item.targetId}/></div>;
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-start justify-between gap-3 border-b border-border bg-card px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            {item.targetType.replace(/_/g, " ").toLowerCase()}
            {item.category ? ` · ${item.category.replace(/_/g, " ")}` : ""}
          </p>
          <h2 className="mt-0.5 truncate text-xl font-semibold leading-tight">
            {item.name}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {item.buCost !== null && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
              {item.buCost} BU
            </span>
          )}
          <Link
            prefetch={false}
            href={item.targetType==="MONSTER"?`/monsters/${item.targetId}`:`/library/item/${item.id}`}
            className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium hover:bg-accent"
          >
            Open
            <ExternalLink className="size-3" />
          </Link>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 items-center rounded-md border border-border bg-background px-2 text-xs font-medium hover:bg-accent sm:hidden"
              aria-label="Close preview"
            >
              ×
            </button>
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="space-y-5">
          {item.description ? (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Description
              </h3>
              <div className="text-sm leading-6 text-foreground [&_p]:m-0 [&_strong]:font-semibold [&_em]:italic [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_a]:underline [&_a]:text-primary">
                <Markdown>{item.description}</Markdown>
              </div>
            </section>
          ) : (
            <p className="text-sm italic text-muted-foreground">
              No description provided.
            </p>
          )}

          {item.tags.length > 0 ? (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Tags
              </h3>
              <div className="flex flex-wrap gap-1">
                {item.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-secondary px-2 py-0.5 text-xs"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {authorDisplayUsername(item) ? (
            // Phase 9 follow-up: mask admin authors. The preview
            // pane shows "Author" + a profile link; we skip the
            // section entirely when the row is admin-authored so
            // the link doesn't point at an admin's user profile.
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Author
              </h3>
              <Link
                href={`/u/${authorDisplayUsername(item)}`}
                className="flex items-center gap-2 text-sm hover:text-foreground"
              >
                {item.authorAvatarUrl ? (
                  <img
                    src={item.authorAvatarUrl}
                    alt=""
                    className="size-5 rounded-full"
                  />
                ) : (
                  <UserIcon className="size-4" />
                )}
                <span className="font-semibold">
                  {authorDisplayName(item) ?? authorDisplayUsername(item)}
                </span>
              </Link>
            </section>
          ) : null}

          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Engagement
            </h3>
            <LikeForkBar
              targetType={item.targetType as GridLikeForkTargetType}
              targetId={item.targetId}
              initialLikes={item.likesCount}
              initialDislikes={item.dislikesCount}
              initialForks={item.forkCount}
              initialUserReaction={engagement.reactions[item.id] ?? null}
              authorId={item.authorId}
              authorUsername={item.authorUsername}
              currentUserId={currentUserInternalId}
            />
            <div className="mt-3 pb-2">
              <PreviewFlagSummary
                targetType={item.targetType}
                targetId={item.targetId}
              />
            </div>
          </section>

          <section className="v12-preview-action-group grid grid-cols-3 gap-2 border-t border-border pt-4">
            <Link
              prefetch={false}
              href={item.targetType==="MONSTER"?`/monsters/${item.targetId}`:`/library/item/${item.id}`}
              className="v12-metal-button min-w-0 justify-center"
            >
              Source
              <ArrowRight className="size-3.5 shrink-0" />
            </Link>
            {item.targetType!=="MONSTER"&&<ForkMapButton
              targetType={item.targetType}
              targetId={item.targetId}
              targetName={item.name}
              className="min-w-0 justify-center"
            />}
            <Link prefetch={false} rel={item.targetType === "MONSTER" ? undefined : "nofollow"} href={item.targetType==="MONSTER"?`/monsters/${item.targetId}`:`/library/item/${item.id}/versions`} className="v12-metal-button min-w-0 justify-center gap-1.5 text-[11px]">
              <History className="size-3.5 shrink-0" /> Versions
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}

// LikeForkBar accepts a narrower union than LibraryTargetType.
type GridLikeForkTargetType =
  | "MONSTER"
  | "PRIMITIVE"
  | "CAPABILITY"
  | "CHARACTER"
  | "ITEM"
  | "LINEAGE_TEMPLATE"
  | "UPBRINGING_TEMPLATE"
  | "MANIFEST_TEMPLATE";
