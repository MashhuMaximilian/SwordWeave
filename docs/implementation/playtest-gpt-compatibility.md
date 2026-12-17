# SwordWeave Companion compatibility

Checked 16 December 2026 against Git `25c6c3ce`. This rehearsal used fictional accounts, the actual MCP server, an in-memory PostgreSQL database (PGlite), simulated Clerk sessions and the native Python PDF renderer. Network access was disabled.

## Public interface

The initial [listing cases](../integrations/swordweave-companion-plugin/plugin.json) cover read access. The [release guide](../integrations/chatgpt-companion-release.md) separately enables reviewed writes. Both profiles were checked at `/api/mcp` using the same fixture settings for the baseline and the candidate.

| Release configuration | Baseline and candidate | SwordWeave OAuth scopes |
| --- | --- | --- |
| Read-only | 16 read tools | `read` |
| Reviewed writes | 39 tools, including 19 read tools | `read`, `create`, `edit`, `play` |

Each scope uses the `swordweave:` prefix. The HTTP responses matched byte for byte after identical JSON serialization for `tools/list`, `resources/list`, `resources/read`, protected-resource metadata and the unauthenticated `read_rules` challenge. This comparison included schemas, descriptions, annotations, per-tool security and the `character-review-v1.html` widget. The listing files and OAuth routes were unchanged.

One existing lookup gap surfaced. The full first-character question, including “Cite the Play Guide”, returned no topic on the baseline. The candidate now returns the correct topic. The new rules use existing response fields.

## Rehearsal results

The [integration rehearsal](../../src/lib/mcp/__tests__/creation.integration.test.ts) exercises the following cases through SDK calls and application handlers.

- **P1–P3** passed. The first-character answer cites the guide and covers the four choices, free Touch and d4. Exact catalogue pins give a 20/25 BU starter preview with 5 remaining. The roster stays unchanged.
- **P4–P5** passed. Gale Reed saves at 24/25 BU. The signed-in PDF includes the linked manual resource and Sedge Lantern. Its independent play sheet has 13 Vitality. The Bestiary link still opens Cavern Choir Bat v1 after a v2 edit.
- **N1–N3** passed. An unrelated private sheet is denied in the tool, native API and PDF. A Vitality preview leaves the native session unchanged. A build with only Touch and d8 reports both missing choices.
- **Reviewed writes** passed. The release rejects insufficient scopes, another account’s approval and early apply. The approved starter and Vitality change both replay safely. The Vitality change preserves the manual pool, whose private text stays out of the MCP session response. The progression PDF requires its own approval and denies the wrong browser account.

The last isolated MCP run passed **134 of 134 tests**. This includes all nine lock-order checks against a disposable PostgreSQL 16.12 cluster listening on a private Unix socket, with TCP disabled. The other database and PDF tests used `SW_COMPANION_PGLITE_PATH` and `SW_COMPANION_NATIVE_PDF_PYTHON`. The cluster was shut down and removed. The test driver logged an existing warning about overlapping client queries before pg 9. A pinned INTENSITY_DICE bonus alone now retains the free Minor Die Block, while an actual owned die still covers the choice. The response schema is unchanged.

The first-character answer and website use the same distinction. Neris’s archived +1d8 is a damage modifier. The replacement teaching example requires an explicit d8 grant before using d8 as the ordinary die. The approval screen shows a paid bonus separately when free d4 applies. A targeted regression covers both the visible choice and the saved budget.

This is local evidence. It does not establish live OAuth behavior, ChatGPT phrasing, deployment status or an OpenAI review decision.
