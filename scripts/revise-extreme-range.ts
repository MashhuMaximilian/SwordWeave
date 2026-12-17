/** Requires separate release permission and a verified recovery point. See playtest-catalogue-audit.md. */
import { pool } from "../src/db/client";
import { reviseExtremeRange } from "./lib/extreme-range-revision";

async function run() {
  const args = process.argv.slice(2);
  if (!(args.length === 1 && args[0] === "--inspect") &&
      !(args.length === 2 && args[0] === "--apply" && /^[0-9a-f]{64}$/.test(args[1] ?? ""))) {
    throw new Error("Use --inspect or --apply <approved preview digest>.");
  }
  try {
    console.log(JSON.stringify(await reviseExtremeRange(args[1]), null, 2));
  } finally {
    await pool.end();
  }
}

run().catch(error => {
  const message = error instanceof Error ? error.message : "";
  console.error(/^(Extreme Range release stopped\.|Use --inspect)/.test(message) ? message
    : "Range release failed. Check database access, locks and the target before retrying.");
  process.exitCode = 1;
});
