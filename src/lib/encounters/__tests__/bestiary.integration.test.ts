import { AsyncLocalStorage } from "node:async_hooks";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { drizzle } from "drizzle-orm/pg-proxy";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { listCharacterCompanionCandidates, listCharacterCompanions } from "@/lib/character/companions";
import { createMonster, createMonsterCopy, publishMonster } from "@/lib/monsters/service";
import { queryLibrary } from "@/lib/publishing/library-query";
import { attachedParticipants } from "../attached";
import { listEncounterDirectory } from "../directory";
import { getEncounter, getRun, saveEncounter, startEncounter } from "../service";
import { pinKey } from "../budget";
import { appraiseRun } from "../model";

type Database = ReturnType<typeof drizzle<typeof schema>>;
type Connection = {
  query(text: string, parameters?: unknown[], options?: {
    rowMode: "array" | "object";
    parsers: Record<number, (s: string) => string>;
  }): Promise<{ rows: Record<string, unknown>[] }>;
};
type TestPostgres = Connection & {
  transaction<T>(work: (connection: Connection) => Promise<T>): Promise<T>;
  exec(text: string): Promise<unknown>;
  close(): Promise<void>;
};
const scope = new AsyncLocalStorage<Database>();
const fixture = vi.hoisted(() => ({ active: vi.fn<() => Database>(), transaction: vi.fn() }));
vi.mock("@/db/client", () => ({
  db: new Proxy({}, { get(_, key) {
    const active = fixture.active();
    if (key === "execute") return async (query: Parameters<Database["execute"]>[0]) => ({ rows: await active.execute(query) });
    const value = Reflect.get(active, key);
    return typeof value === "function" ? value.bind(active) : value;
  }}),
  getDb: () => fixture.active(),
  inTransaction: () => Boolean(scope.getStore()),
  withDatabaseTransaction: fixture.transaction,
}));

function connect(pg: Connection) {
  const identity = (value: string) => value;
  return drizzle((query, parameters, method) => pg.query(query, parameters, {
    rowMode: method === "all" ? "array" : "object",
    parsers: { 1082: identity, 1114: identity, 1184: identity, 1186: identity },
  }), { schema });
}

// Same optional local PostgreSQL fixture as the Companion compatibility suite.
// The only database loaded here is a fresh in-memory instance with fake data.
const fixturePath = process.env["SW_COMPANION_PGLITE_PATH"];
describe.skipIf(!fixturePath)("Bestiary links and encounter preparation in isolated PostgreSQL", () => {
  let pg: TestPostgres;
  const characterId = randomUUID();
  const ownerId = randomUUID(), editorId = randomUUID();
  const owner = "fixture_owner", editor = "fixture_editor";
  const vehicle = {
    name: "Reed cart", budget: 100, attributes: { physical: 5, mental: 1, magical: 0 },
    profile: { nature: "VEHICLE", roles: ["COMPANION", "MOUNT"], operation: "CREWED", crew: 1 },
  };
  beforeAll(async () => {
    const { PGlite } = createRequire(import.meta.url)(fixturePath!) as { PGlite: new () => TestPostgres };
    pg = new PGlite();
    const db = connect(pg);
    fixture.active.mockImplementation(() => scope.getStore() ?? db);
    fixture.transaction.mockImplementation((work: (tx: Database) => Promise<unknown>) => {
      const active = scope.getStore();
      return active ? work(active) : pg.transaction(connection => {
        const tx = connect(connection);
        return scope.run(tx, () => work(tx));
      });
    });
    const ddl = execFileSync(process.execPath, [
      "node_modules/drizzle-kit/bin.cjs", "export", "--dialect=postgresql",
      "--schema=./src/db/schema/index.ts", "--sql",
    ], { encoding: "utf8", maxBuffer: 2_000_000 });
    await pg.exec(ddl);
    await pg.exec(`
      INSERT INTO users (id, clerk_user_id, username) VALUES
        ('${ownerId}', '${owner}', 'owner-test'), ('${editorId}', '${editor}', 'editor-test');
      INSERT INTO characters (id, user_id, name, attr_physical, attr_mental, attr_magical) VALUES
        ('${characterId}', '${ownerId}', 'River guide', 4, 3, 3);
      INSERT INTO character_shares (character_id, shared_with_user_id, shared_by_user_id, can_edit)
        VALUES ('${characterId}', '${editorId}', '${owner}', true);
    `);
  }, 60_000);
  afterAll(() => pg?.close());

  it("counts equipped copies in directory, preview and run without trusting a client subtotal", async () => {
    const item = randomUUID();
    await pg.exec(`
      INSERT INTO primitives (id, name, category, bu_cost, user_id)
        VALUES (11, 'Lantern light', 'DOMAIN', 4, '${owner}');
      INSERT INTO items (id, name, item_type, user_id)
        VALUES ('${item}', 'Ferry lamp', 'TRINKET', '${owner}');
      INSERT INTO item_primitives (item_id, primitive_id) VALUES ('${item}', 11);
    `);
    const cart = await createMonster(owner, {
      ...vehicle, profile: { ...vehicle.profile, roles: [] },
      name: "Lamp cart", references: [{ kind: "ITEM", id: item }],
    });
    const preparation = {
      name: "Night crossing", visibility: "PRIVATE", partyBu: 100, partyItemBu: 0, partySize: 1,
      entries: [{ templateId: cart.id, version: 1, quantity: 2 }],
    };
    await expect(saveEncounter(owner, { ...preparation, pinnedItemBu: {} })).rejects.toThrow();
    const saved = await saveEncounter(owner, preparation);
    expect(saved.definition).not.toHaveProperty("pinnedItemBu");
    expect(saved.appraisal.opposition).toMatchObject({ total: 208, actors: 0, itemBu: 8, vehicleBu: 200 });
    const [card] = await listEncounterDirectory(owner, { ids: [saved.id] });
    expect(card?.opposition).toEqual(saved.appraisal.opposition);
    const run = await startEncounter(owner, saved.id, randomUUID(), saved.revision);
    const board = await getRun(owner, run.id);
    if (!("members" in board) || !board.members) throw new Error("Missing prepared copies.");
    expect(board.run.party).not.toHaveProperty("pinnedItemBu");
    expect(appraiseRun(board.run.party, board.members)).toEqual(saved.appraisal);
    expect(await listEncounterDirectory(editor, { ids: [saved.id] })).toEqual([]);
    // Historical records without a stored equipment subtotal still open with
    // the real amount. The lightweight card must never guess that it was zero.
    await pg.exec(`UPDATE encounters SET definition = definition - 'pinnedItemBu' WHERE id = '${saved.id}'`);
    const [oldCard] = await listEncounterDirectory(owner, { ids: [saved.id] });
    expect(oldCard?.opposition?.itemBu).toBeNull();
    expect((await getEncounter(owner, saved.id)).appraisal).toEqual(saved.appraisal);
    const restored = await saveEncounter(owner, saved.definition, saved.id, saved.revision);
    const [updatedCard] = await listEncounterDirectory(owner, { ids: [restored.id] });
    expect(updatedCard?.opposition).toEqual(saved.appraisal.opposition);
  }, 60_000);

  it("filters before paging and keeps private pins, nicknames and attached state owner-only", async () => {
    const cart = await createMonster(owner, vehicle);
    const guard = await createMonster(owner, {
      name: "Bridge keeper", budget: 25, attributes: { physical: 3, mental: 0, magical: 0 },
    }, true);
    const runner = await createMonster(owner, {
      name: "Reed runner", budget: 25, attributes: { physical: 3, mental: 0, magical: 0 },
      profile: { nature: "CREATURE", roles: ["MONSTER", "COMPANION", "MOUNT"], operation: "INDEPENDENT" },
    }, true);
    expect(await listCharacterCompanions(characterId, owner)).toEqual([]);
    const candidates = await listCharacterCompanionCandidates(characterId, owner, "mount", 0,
      { bestiaryNature: "VEHICLE", bestiaryRole: "COMPANION", bestiaryOperation: "CREWED" });
    expect(candidates.candidates.map(c => c.id)).toEqual([cart.id]);
    expect(candidates.candidates[0]?.classification).toBe("Vehicle · Companion, Mount · Crewed");
    const library = await queryLibrary({ targetType: "MONSTER", bestiaryRole: "COMPANION", sort: "RECENT" });
    expect(library.items.map(c => c.targetId)).toEqual([runner.id]);
    const old = await queryLibrary({ targetType: "MONSTER", bestiaryRole: "MONSTER", bestiaryOperation: "INDEPENDENT" });
    expect(old.items.map(c => c.targetId).sort()).toEqual([guard.id, runner.id].sort());

    const cartCopy = await createMonsterCopy(cart.id, owner, "Hidden cart", 1);
    expect(cartCopy).toBeDefined();
    await pg.exec(`
      INSERT INTO character_monster_companions (id, character_id, copy_id, position)
        VALUES ('${randomUUID()}', '${characterId}', '${cartCopy!.id}', 0);
      UPDATE monster_copies SET current_vitality=8 WHERE id='${cartCopy!.id}';
    `);
    await publishMonster(cart.id, owner, {
      ...vehicle, profile: { ...vehicle.profile, operation: "MIXED", autonomy: "The bell sounds." },
    }, false);
    expect(await listCharacterCompanions(characterId, editor)).toEqual([]);
    await expect(attachedParticipants(editor, characterId, { userId: ownerId })).rejects.toThrow();
    const { participants } = await attachedParticipants(owner, characterId, { userId: ownerId });
    expect(participants).toMatchObject([{ id: cartCopy!.id, role: "vehicle", budget: 100, independent: false }]);
    const first = { templateId: guard.id, version: 1, quantity: 2 };
    const second = { templateId: runner.id, version: 1, quantity: 1 };
    const preparation = {
      name: "The ford", visibility: "PUBLIC", partyBu: 127, partyItemBu: 34, partySize: 1,
      entries: [first, second], oppositionRoles: { [pinKey(second)]: "companion" }, characterIds: [characterId],
      participants: [...participants, ...participants, {
        id: randomUUID(), side: "opposition", name: "Hidden support", role: "other",
        budget: 8, itemBu: 2, independent: false,
      }],
    };
    await expect(saveEncounter(editor, preparation)).rejects.toThrow(/owner/);
    await expect(saveEncounter(owner, { ...preparation,
      participants: [{ ...participants[0]!, independent: true }],
    })).rejects.toThrow(/changed or is unavailable/);
    const saved = await saveEncounter(owner, preparation);
    expect(saved.definition.participants).toHaveLength(2);
    expect(saved.appraisal.party).toMatchObject({ total: 261, actors: 1, externalBu: 134 });
    expect(saved.appraisal.opposition).toMatchObject({ total: 85, actors: 3, externalBu: 35, baseBu: 50 });
    const shared = await getEncounter(null, saved.id);
    const [card] = await listEncounterDirectory(null);
    expect(card?.party).toEqual(shared.appraisal.party);
    expect(card?.opposition).toEqual(shared.appraisal.opposition);
    const run = await startEncounter(editor, saved.id, randomUUID(), saved.revision);
    const board = await getRun(editor, run.id);
    if (!("members" in board) || !board.members) throw new Error("Missing prepared copies.");
    expect(board.members).toHaveLength(3);
    expect(board.partyLinks).toEqual([]);
    expect(appraiseRun(board.run.party, board.members)).toEqual(shared.appraisal);
    for (const hidden of [cartCopy!.id, "Hidden cart", "Hidden support", characterId])
      expect(JSON.stringify({ card, shared, board })).not.toContain(hidden);
    const original = await pg.query("SELECT current_vitality::int AS vitality FROM monster_copies WHERE id=$1", [cartCopy!.id]);
    expect(original.rows).toEqual([{ vitality: 8 }]);
  }, 60_000);
});
