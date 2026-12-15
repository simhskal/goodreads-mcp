import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// Vercel runs `pnpm build` (`vercel.json` buildCommand), which runs this
// package's build. A failing typecheck has to fail that command, or the
// hosted functions deploy with the errors CI already rejects.
export const TYPECHECK_FIX =
  "Typecheck failed for @goodreads-mcp/server-vercel. Run `pnpm --filter @goodreads-mcp/server-vercel typecheck` and fix the errors above before this deploy can succeed.";

export function typecheckForDeploy(run = runPackageTypecheck): number {
  const status = run();
  if (status === 0) return 0;
  console.error(`\n${TYPECHECK_FIX}\n`);
  return status ?? 1;
}

function runPackageTypecheck(): number {
  const result = spawnSync("pnpm", ["run", "typecheck"], { stdio: "inherit" });
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && import.meta.url === pathToFileURL(entry).href;
}

if (isDirectRun()) {
  process.exit(typecheckForDeploy());
}
