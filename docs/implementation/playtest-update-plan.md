# SwordWeave playtest update · 16 December 2026

This is a local release candidate against main 25c6c3ce. The 16 December implementation brief supersedes the earlier dice experiments. Keep the existing character sheet structure, all styles, scaling grid, authored exceptions and pinned histories. Do not automate budget increases, free retraining, recurring charges or healing. Private records and any derived examples stay out of public content.

**17 December amendment.** The subsequent Study 07 handoff approved the modular PDF redesign. Include it in both prepared downloads and the website. Retain the web character sheet structure, the approved first page and the existing Companion GPT interface. Add an owned-tier reference on page 2 and identify the source and limits of each recorded permission. Explain category names across the primitive Library and Atelier. Publication still needs separate approval.

For the results, unresolved catalogue questions and release decisions, see the [verification report](playtest-update-report.md).

## Investigation

- The older development checkout has hundreds of pending changes, including print sources and review notes absent from main. Read it for those assets only. Use a separate linked worktree and output path. Never write into release archives.
- The engine resolves incoming resistance separately from attack output. Character and monster PB have distinct existing sources. Raw permission strings, composed outputs, authored modifiers and historical logs must not be blindly multiplied.
- Read-only publication checks confirmed Haste Vector 189 v4 (16 BU), Legendary Cadence 394–396 v4 (18/32/45), Multiattack 23972 v1 (12) and Scaling Multiattack 23973 v1 (32). No inserts or automatic rewrites. Cadence uses one tier. Only Scaling Multiattack can scale attack count.
- Bestiary definitions, encounter snapshots and per-subject play overrides already support pinned identities and versioned writes. Extend these structures compatibly before considering schema work. Anonymous public projections and reviewer tools must never acquire private play details.
- The original publication README describes an earlier set of books. The current light releases use the Interwoven PHB, Organic-edge GM and Reference SRD, with separate reading and print files where offered. Trace the core manuscripts, expanded lessons, digital JSON, PDF masters, Quick Core, static packs and R2 routes independently.

## Work and acceptance order

1. Build one tested ordinary attack calculation for both sides. Integrate with character, creature, item, builder, preview and PDF paths. Review structured permissions and ambiguous legacy sources separately. Test the five player thresholds and later levels, actual monster PB, fixed/rolled sequences, modifiers, explicit exceptions, misses and saves.
2. Update the Play Guide, onboarding, Atelier, core manuscripts, expanded publications, Quick Core, reference tables and digital readers. Check all three resource anchors, pricing, math and original examples. Retain the pending upkeep ruling.
3. Add optional Bestiary identity, overlapping roles and operation details, filters, copy and attachment displays. Add External BU with distinct participating identities to both encounter sides, preserving historical arithmetic. Validate duplicate, shared, vehicle, item and actor cases.
4. Add optional resource tracking to revisioned character and Bestiary play state. Test links, independent copies, concurrency, backup, guidance, keyboard/touch, private exports and unauthorized views.
5. Exercise the existing GPT contract, including all read reviewer cases and write safeguards, using isolated fixtures. Test new and saved sheets and public/owner paths. Do not connect real player accounts or run writes in production.
6. Rebuild and reopen the edition outputs, readers and printable/download packs in local staging. Test 12 styles, orientation, density and color choices, low and high volume at levels 3/5/10/20/30, recoverable prose and continuation pages. Measure text bounds, links, fonts and artifact digests, then inspect rendered pages and interfaces.
7. Run focused and broad regression checks, compare failures to the starting revision and prepare a release inventory, publication steps, limitations and remaining decisions. No commits, pushes, external uploads, live data edits, deployment or publication without separate approval.
