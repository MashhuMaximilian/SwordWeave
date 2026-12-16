import { auth } from "@clerk/nextjs/server";
import { privateJson } from "@/lib/http/private-json";
import { entryKinds, readAtelierEntry, readGuestShuffle, validEntryId } from "@/lib/sandbox/atelier-entry";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  if (query.get("kind") === "guest-shuffle") {
    const budget = Number(query.get("budget"));
    const primitive = query.get("primitive") === "1";
    const capability = query.get("capability") === "1";
    if (!Number.isSafeInteger(budget) || budget < 1 || budget > 2147483647 || !(primitive || capability)) {
      return privateJson({error:"Invalid shuffle."},{status:400});
    }
    return privateJson(await readGuestShuffle(budget,primitive,capability));
  }
  const kind = entryKinds.find(type => type === query.get("kind"));
  const id = query.get("id") ?? "";
  if (!kind || !validEntryId(kind, id)) return privateJson({error:"Invalid entry."},{status:400});
  const { userId } = await auth();
  const entry = await readAtelierEntry(kind, id, userId);
  if (!entry.primitives.length && !entry.effects.length && !entry.capabilities.length &&
      !entry.heritage.length && !entry.items.length) return privateJson({error:"Entry unavailable."},{status:404});
  return privateJson(entry);
}
