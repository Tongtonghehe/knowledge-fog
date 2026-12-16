import { existsSync } from "node:fs";
import { cp, mkdir, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const src = import.meta.dirname;
const dist = resolve(src, "../dist/plugins");
// In-place upgrades must not leave v0.4 automatic hooks in a manual-only plugin.
if (["codex/hooks", "claude-code", "shared/hooks"].some((path) => existsSync(join(dist, path)))) {
  const backup = resolve(src, "../.cache");
  await mkdir(backup, { recursive: true });
  await rename(dist, join(backup, "plugins-v04-" + Date.now()));
}
const out = join(dist, "codex");
await cp(join(src, "codex/.codex-plugin"), join(out, ".codex-plugin"), { recursive: true });
await cp(join(src, "shared/skills"), join(out, "skills"), { recursive: true });
await cp(join(src, "shared/skills/knowledge-fog"), join(dist, "knowledge-fog"), { recursive: true });
const market = join(dist, ".agents/plugins");
await mkdir(market, { recursive: true });
await writeFile(
  join(market, "marketplace.json"),
  JSON.stringify(
    {
      name: "fog-local",
      interface: { displayName: "Knowledge Fog" },
      plugins: [
        {
          name: "knowledge-fog",
          source: { source: "local", path: "./codex" },
          policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
          category: "Learning",
        },
      ],
    },
    null,
    2,
  ) + "\n",
);
