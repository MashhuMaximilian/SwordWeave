import {GMOnly} from "@/components/account/account-provider";
import { EntityTypeIcon } from "@/components/icons/entity-type-icon";
import { encounters } from "@/db/schema/encounters";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { Hammer } from "lucide-react";
import { auth, currentUser } from "@clerk/nextjs/server";
import { NewCharacterButton } from "@/components/characters/new-character-button";
import { db } from "@/db/client";
import { CreationsClient } from "./creations-client";
import { resolveLocalAuthorIdentity } from "@/lib/auth/author-resolver";
import { archiveCounts, initialArchiveFilters } from "./archive-query";
import { loadArchive } from "./archive-loader";

export const dynamic = "force-dynamic";

export default async function CreationsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string }>;
}) {
  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in?redirect=/creations");
  }
  const clerkAccount = process.env.NODE_ENV === "development" ? await currentUser() : null;
  const ownerIdentity = await resolveLocalAuthorIdentity(
    userId,
    clerkAccount?.username,
  );
  const ownerClerkId = ownerIdentity.clerkUserId;

  const params = await searchParams;
  const initialFilters = initialArchiveFilters(params.type, params.status);
  const [counts, encounterCount, initialPage] = await Promise.all([
    archiveCounts(ownerClerkId),
    db.$count(encounters, eq(encounters.ownerId, userId)),
    loadArchive(ownerIdentity, initialFilters),
  ]);
  const totalCreations = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const mechanicsCount = counts.primitive + counts.effect + counts.capability + counts.item;
  const characterCount = counts.character + counts.build;

  return (
    <main className="v12-creations-page">
      <header className="v12-creations-hero v12-archive-command">
        <div className="v12-archive-emblem" aria-hidden="true">
          <Hammer />
        </div>
        <div className="v12-archive-heading">
          <p className="v12-kicker">Authored corpus · {totalCreations} persistent records</p>
          <div className="v12-archive-title-line">
            <h1>Maker&apos;s Archive</h1>
            <span>Private collection</span>
          </div>
          <p className="v12-creations-deck">
            Your rules, heritages, equipment, characters, and monsters. Inspect
            a design, return it to the Atelier, or control who may discover it.
          </p>
        </div>
        <div className="v12-creations-actions v12-archive-actions">
          <Link
            prefetch={false}
            href="/atelier?build=primitive"
            className="v12-metal-button"
          >
            <EntityTypeIcon type="GROUP_MECHANICS"/> New Mechanics
          </Link>
          <Link
            prefetch={false}
            href="/atelier?build=heritage"
            className="v12-metal-button"
          >
            <EntityTypeIcon type="GROUP_HERITAGES"/> New Heritage
          </Link>
          <NewCharacterButton variant="outline" />
          <GMOnly><Link href="/monsters/new" className="v12-metal-button"><EntityTypeIcon type="CREATE_MONSTER"/> Create Monster</Link></GMOnly>
          <Link href="/collections?create=1#create-collection" className="v12-metal-button"><EntityTypeIcon type="COLLECTION"/> New Collection</Link>
        </div>
      </header>
      <div className="v12-archive-telemetry" aria-label="Creation summary">
        <span><b>{mechanicsCount}</b> mechanics</span>
        <span><b>{counts.template}</b> heritages</span>
        <span><b>{characterCount}</b> characters &amp; builds</span>
        <span><b>{counts.monster}</b> monsters &amp; NPCs</span>
      </div>

      <CreationsClient
        key={ownerClerkId}
        counts={counts}
        initialEncounterCount={encounterCount}
        initialFilters={initialFilters}
        initialPage={initialPage}
        currentUserInternalId={ownerIdentity.internalUserId}
      />
    </main>
  );
}
