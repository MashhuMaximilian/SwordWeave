import type { NextRequest } from "next/server";
import { privateJson } from "@/lib/http/private-json";
import { listItemTags, listPrimitiveCategories } from "@/lib/publishing/library-query";

/** Type changes happen without a server navigation. Fetch only the filter
 * options relevant to the newly selected shelf. Counts stay public-only. */
export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get("type");
  if (type !== "ITEM" && type !== "PRIMITIVE") return privateJson({ error: "Unknown shelf." }, { status: 400 });
  try {
    return privateJson({ options: await (type === "ITEM" ? listItemTags() : listPrimitiveCategories()) });
  } catch {
    return privateJson({ error: "Could not load filter options." }, { status: 500 });
  }
}
