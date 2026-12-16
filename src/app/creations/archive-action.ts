"use server";

import { auth, currentUser } from "@clerk/nextjs/server";
import { resolveLocalAuthorIdentity } from "@/lib/auth/author-resolver";
import { archiveFilters, type ArchiveFilters } from "./archive-query";
import { loadArchive } from "./archive-loader";

export async function fetchArchivePage(input: ArchiveFilters) {
  const { userId } = await auth.protect();
  const filters = archiveFilters.parse(input);
  const account = process.env.NODE_ENV === "development" ? await currentUser() : null;
  const owner = await resolveLocalAuthorIdentity(userId, account?.username);
  return loadArchive(owner, filters);
}
