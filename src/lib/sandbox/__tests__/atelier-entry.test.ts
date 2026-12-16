import { describe, expect, it, vi, beforeEach } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { readAtelierEntry, validEntryId } from "../atelier-entry";
import { GET } from "@/app/api/atelier/entry/route";
import { atelierQuery, mergeAtelierEntry } from "@/components/sandbox/use-atelier-picker";

const mock = vi.hoisted(()=>({
  read:vi.fn(async (_query:{where:SQL}):Promise<object[]>=>[]),
  prim:vi.fn(async (_query:{where:SQL}):Promise<object[]>=>[]),
  eff:vi.fn(async (_query:{where:SQL}):Promise<object[]>=>[]),
  cap:vi.fn(async (_query:{where:SQL}):Promise<object[]>=>[]),
  history:vi.fn(),
  auth:vi.fn(async()=>({userId:null})),
}));
vi.mock("@clerk/nextjs/server",()=>({auth:mock.auth}));
vi.mock("@/lib/versions/version-payload",()=>({getVersionPayload:mock.history}));
vi.mock("@/lib/versions/bulk-resolve-latest-version-numbers",()=>({bulkResolveLatestVersionNumbers:async()=>new Map()}));
vi.mock("@/db/client",()=>({
  db:{
    select:()=>({from:()=>({where:async()=>[]})}),
    query:{
      primitives:{findMany:mock.prim}, effects:{findMany:mock.eff},capabilities:{findMany:mock.cap},
      items:{findMany:mock.read},heritage:{findMany:mock.read},
    },
  },
}));
const dialect = new PgDialect();
const cap="00000000-0000-4000-8000-000000000001";
const effect="00000000-0000-4000-8000-000000000002";
const keyword="private content that should never reach the browser";
beforeEach(()=>vi.clearAllMocks());

describe("Atelier entry loading",()=>{
  it("performs no entry reads until a valid target exists",async()=>{
    for (const id of ["","0","2147483648","-1","1.5","x"]) {
      expect(validEntryId("primitive",id)).toBe(false);
      await readAtelierEntry("mechanics",id,null);
    }
    expect(mock.prim).not.toHaveBeenCalled();
    expect(mock.read).not.toHaveBeenCalled();
    expect(mock.cap).not.toHaveBeenCalled();
    expect(mock.eff).not.toHaveBeenCalled();
  });

  it("reads just the visible primitive for guest history and does not request snapshots",async()=>{
    mock.prim.mockResolvedValueOnce([{id:88,name:"Public"}]);
    const entry = await readAtelierEntry("mechanics","88",null,5);
    expect(entry.primitives[0]?.name).toBe("Public");
    expect(mock.history).not.toHaveBeenCalled();
    expect(mock.prim).toHaveBeenCalledTimes(1);
    expect(mock.eff).not.toHaveBeenCalled();
    expect(mock.cap).not.toHaveBeenCalled();
    expect(mock.read).not.toHaveBeenCalled();
    const statement=dialect.sqlToQuery(mock.prim.mock.calls[0]![0].where);
    expect(statement.params).toContain(88);
    expect(statement.sql).toContain("FROM publications");
    expect(statement.sql).toContain("NOT EXISTS");
    expect(statement.sql).not.toContain("FOLLOWERS_ONLY");
  });

  it("re-authorizes all historical links and discards embedded rows, ownership overrides and hidden IDs",async()=>{
    mock.cap.mockResolvedValueOnce([{id:cap,name:"Latest",userId:"author",isPublic:false,primitiveLinks:[],effectLinks:[]}]);
    mock.history.mockResolvedValueOnce({payload:{name:"Previous",userId:"viewer",isPublic:true,
      effectIds:[effect],primitiveSlots:[{primitiveId:17,isMirrored:true,quantity:3,primitive:{name:keyword}}],
      membershipOrder:["primitive:99"],dependencyPins:[keyword]}});
    mock.eff.mockResolvedValueOnce([{id:effect,name:"Effect",primitiveLinks:[{primitiveId:99,notes:keyword}]}]);
    mock.prim.mockResolvedValueOnce([{id:17,name:"Available"}]);
    const entry=await readAtelierEntry("capability",cap,"viewer",2);
    expect(mock.history).toHaveBeenCalledWith("CAPABILITY",cap,2);
    expect(entry.capabilities[0]).toMatchObject({name:"Previous",userId:"author",isPublic:false,
      primitiveLinks:[{primitiveId:17,isMirrored:true,quantity:3,primitive:{name:"Available"}}],
      effectLinks:[{effect:{name:"Effect",primitiveLinks:[]}}]});
    expect(JSON.stringify(entry)).not.toContain(keyword);
    expect(JSON.stringify(entry)).not.toContain("99");
    for (const read of [mock.prim,mock.eff,mock.cap]) {
      expect(read).toHaveBeenCalledTimes(1);
      const statement = dialect.sqlToQuery(read.mock.calls[0]![0].where);
      expect(statement.sql).toContain("FOLLOWERS_ONLY");
      expect(statement.params).toContain("viewer");
    }
  });

  it("does not fetch hidden history and never caches detail responses",async()=>{
    await readAtelierEntry("primitive","7","viewer",1);
    expect(mock.history).not.toHaveBeenCalled();
    const response=await GET(new Request("https://test.local/api/atelier/entry?kind=primitive&id=7"));
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("keeps selected rows across page changes and refreshes the same ID in place",async()=>{
    mock.prim.mockResolvedValueOnce([{id:7,name:"A"}]).mockResolvedValueOnce([{id:8,name:"B"}]).mockResolvedValueOnce([{id:7,name:"C"}]);
    const a=await readAtelierEntry("primitive","7",null);
    const b=await readAtelierEntry("primitive","8",null);
    const c=await readAtelierEntry("primitive","7",null);
    expect(mergeAtelierEntry(mergeAtelierEntry(a,b),c).primitives.map(p=>p.name)).toEqual(["C","B"]);
    const state = {sort:"RECENT",view:"GRID",category:"",author:"",minLikes:"",hasForks:true,search:"Area +2",mirrorableOnly:true} as const;
    for (const [typeFilter,group] of [["GROUP_MECHANICS","mechanics"],["GROUP_HERITAGES","heritages"],["ALL","all"]] as const){
      const params = new URLSearchParams(atelierQuery({...state,typeFilter}));
      expect(Object.fromEntries(params)).toMatchObject({atelierGroup:group,search:"Area +2",hasForks:"1",mirrorableOnly:"1",limit:"24",sort:"RECENT"});
      expect(params.has("view")).toBe(false);
    }
  });
});
