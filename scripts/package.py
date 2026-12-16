"""Create a local release from a reviewed index and the locked production dependencies."""
import hashlib
import json
import os
from pathlib import Path
from shutil import copy2
from subprocess import check_output, run
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
DIST = ROOT / "dist"
VERSION = json.loads(Path("package.json").read_text())["version"]
RUNTIME = {
    "README.md", "README.en.md", "THIRD_PARTY_NOTICES.md",
    "docs/getting-started.md", "docs/performance.md", "docs/globe.png", "docs/evidence.png",
    "启动知识迷雾.command", "fog", "package.json", "pnpm-lock.yaml", "examples/studio.json",
    "config/app.json", "config/layout.json", "config/type-roots.json",
    "data/demo.json", "data/guides.json", "data/layout.geojson", "data/public.json",
    "data/taxonomy.json", "data/topics.json",
    *("data/relations/" + key + ".json" for key in
      ("domains", "lexicon", "library", "places", "review", "snapshot", "topics")),
}
PLUGIN = {
    "codex/.codex-plugin/plugin.json", "codex/skills/knowledge-fog/SKILL.md",
    "knowledge-fog/SKILL.md", ".agents/plugins/marketplace.json",
}


def archive(filename, files):
    """Never follow links, include computer metadata, or publish a partial archive."""
    target = DIST / f"{filename}-{VERSION}.zip"
    temp = target.with_suffix(".zip.tmp")
    with ZipFile(temp, "w", compression=ZIP_DEFLATED, compresslevel=6) as out:
        for name, source in sorted(files.items()):
            if source.is_symlink() or not source.is_file() or ".." in Path(name).parts:
                raise ValueError(f"Not a regular release file: {name}")
            if source.name.startswith((".env", ".DS_Store")) or source.suffix in {
                ".log", ".jsonl", ".db", ".sqlite", ".sqlite3", ".db-wal", ".db-shm", ".pem", ".key"
            }:
                raise ValueError(f"Unexpected data file: {name}")
            entry = ZipInfo(name, (2026, 12, 16, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            entry.create_system = 3
            mode = 0o755 if source.name in {"fog", "启动知识迷雾.command", "cli.ts"} else 0o644
            entry.external_attr = (0o100000 | mode) << 16
            out.writestr(entry, source.read_bytes())
    with ZipFile(temp) as check:
        bad = check.testzip()
        if bad:
            raise ValueError(f"Corrupted entry: {bad}")
    temp.replace(target)
    print(target.name, len(files), "files", hashlib.sha256(target.read_bytes()).hexdigest())


def package():
    # Do not pick up files from an untracked workspace, even under data/ or dist/.
    tracked = set(check_output(["git", "ls-files", "-z"]).decode().split("\0"))
    sources = RUNTIME | {p for p in tracked if p.startswith("src/") and (
        p.endswith(".ts") or p == "src/record/recognize/prompt.md" or
        p.startswith("src/store/migrations/") and p.endswith(".sql"))}
    missing = (sources | {"src/app.ts", "src/cli.ts", "src/store/migrations/001.sql"}) - tracked
    if missing:
        raise ValueError(f"Missing reviewed runtime inputs: {sorted(missing)}")
    run(["git", "diff", "--quiet", "--", *sorted(sources)], check=True)
    sources |= {"dist/licenses.md", "atlas-study/关系地图.html"}
    sources.update("dist/plugins/" + p for p in PLUGIN)
    files = {"Knowledge Fog/" + p: ROOT / p for p in sources}
    with TemporaryDirectory(prefix="fog-runtime-") as stage:
        for item in ("package.json", "pnpm-lock.yaml"):
            copy2(item, stage)
        run(["pnpm", "install", "--prod", "--frozen-lockfile", "--offline",
             "--ignore-scripts", "--config.node-linker=hoisted"], cwd=stage, check=True)
        for dependency in (Path(stage) / "node_modules").iterdir():
            if dependency.name.startswith("."):
                continue
            if dependency.is_symlink():
                raise ValueError("Expected an isolated hoisted install")
            for path in dependency.rglob("*"):
                # Production packages also ship TypeScript, source maps, examples,
                # podcasts and reference guides. Preserve legal notices alongside JS.
                if not path.is_file() or path.name == ".DS_Store":
                    continue
                legal = path.name.lower().startswith(("license", "licence", "notice", "copyright", "copying"))
                if not legal and path.suffix.lower() in {
                    ".map", ".ts", ".cts", ".mts", ".mdx", ".mp3", ".yml", ".yaml",
                }:
                    continue
                files["Knowledge Fog/" + path.relative_to(stage).as_posix()] = path
        archive("Knowledge-Fog", files)
    built = DIST / "plugins"
    archive("knowledge-fog-skill", {"knowledge-fog/SKILL.md": built / "knowledge-fog/SKILL.md"})
    archive("knowledge-fog-codex", {"fog-local/" + s: built / s for s in PLUGIN if not s.startswith("knowledge-fog/")})
    artifacts = [DIST / f"{name}-{VERSION}.zip" for name in
                 ("Knowledge-Fog", "knowledge-fog-codex", "knowledge-fog-skill")]
    artifacts.append(DIST / f"Knowledge-Fog-Preview-{VERSION}.html")
    (DIST / f"SHA256SUMS-{VERSION}.txt").write_text("".join(
        f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path.name}\n" for path in artifacts))


if __name__ == "__main__":
    package()
