import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  TYPECHECK_FIX,
  typecheckForDeploy,
} from "../scripts/typecheck-build.js";

describe("Vercel build typecheck", () => {
  it("prints the local typecheck command when the build typecheck fails", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(typecheckForDeploy(() => 2)).toBe(2);
      expect(error.mock.calls.flat().join("\n")).toContain(TYPECHECK_FIX);
      expect(TYPECHECK_FIX).toContain(
        "pnpm --filter @goodreads-mcp/server-vercel typecheck",
      );
    } finally {
      error.mockRestore();
    }
  });

  it("does not add a hint when typecheck passes", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(typecheckForDeploy(() => 0)).toBe(0);
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });

  it("runs from the package build that pnpm build and Vercel both invoke", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { scripts: { build: string } };
    const root = JSON.parse(
      readFileSync(new URL("../../../package.json", import.meta.url), "utf8"),
    ) as { scripts: { build: string } };
    const vercel = JSON.parse(
      readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8"),
    ) as { buildCommand: string };

    expect(manifest.scripts.build).toBe("tsx scripts/typecheck-build.ts");
    expect(root.scripts.build).toContain("pnpm -r build");
    expect(vercel.buildCommand).toBe("pnpm build");
  });
});
