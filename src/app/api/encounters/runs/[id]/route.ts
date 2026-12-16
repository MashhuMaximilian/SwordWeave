import { z } from "zod";
import { encounterRequest } from "@/lib/encounters/http";
import { rosterRevision } from "@/lib/encounters/run-poll";
import { EncounterError, getRun, mutateRun } from "@/lib/encounters/service";
import { readBoundedJson } from "@/lib/http/read-bounded-json";
type Context = { params: Promise<{ id: string }> };
export const GET = (r: Request, c: Context) =>
  encounterRequest(async (owner) => {
    const id = z.uuid().parse((await c.params).id);
    if (new URL(r.url).searchParams.get("session") === "1") {
      return getRun(owner, id, true, r.headers.get("x-sw-state-revision"));
    }
    const stamp = await rosterRevision(owner, id);
    if (stamp === undefined) throw new EncounterError("Encounter run not found.", 404);
    if (stamp && stamp === r.headers.get("x-sw-roster")) return { unchanged: true };
    const result = await getRun(owner, id);
    return { ...result, stamp: "pinnedRoster" in result && result.pinnedRoster ? stamp : null };
  });
export const PATCH = (r: Request, c: Context) =>
  encounterRequest(async (owner) =>
    mutateRun(
      owner,
      z.uuid().parse((await c.params).id),
      await readBoundedJson(r, 131072),
    ),
  );
