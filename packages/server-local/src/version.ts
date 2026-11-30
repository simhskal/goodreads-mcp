import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_NAME = "@organized-chaos/goodreads-mcp";

function versionFrom(path: string): string | undefined {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as {
      name?: string;
      version?: string;
    };
    if (parsed.name === PACKAGE_NAME && parsed.version) return parsed.version;
  } catch {
    return undefined;
  }
  return undefined;
}

export function readServerVersion(): string {
  const starts = [dirname(fileURLToPath(import.meta.url)), process.cwd()];
  const seen = new Set<string>();
  for (const start of starts) {
    let directory = start;
    for (let depth = 0; depth < 6; depth += 1) {
      if (seen.has(directory)) break;
      seen.add(directory);
      const version =
        versionFrom(join(directory, "package.json")) ??
        versionFrom(
          join(directory, "packages", "server-local", "package.json"),
        );
      if (version) return version;
      const parent = dirname(directory);
      if (parent === directory) break;
      directory = parent;
    }
  }
  throw new Error("Could not read the goodreads-mcp package version.");
}

export const serverVersion = readServerVersion();
