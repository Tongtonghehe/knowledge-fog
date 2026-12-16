# Knowledge Fog · 知识迷雾

[中文](README.md) · [Offline preview](<https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.0/Knowledge-Fog-Preview-0.7.0.html>) · [Ready-to-run ZIP](<https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.0/Knowledge-Fog-0.7.0.zip>) · [Release notes and checksums](https://github.com/Tongtonghehe/knowledge-fog/releases/tag/v0.7.0)

Explore the ideas you have encountered in selected Codex conversations on a zoomable globe. Each assessment links to a specific observation. The UI and the bundled examples are in Chinese.

![A halftone globe with overlapping fields of study, using synthetic examples](docs/globe.png)

**Try the map.** Download the single-file HTML preview and open it in a desktop browser. It contains 52 mapped examples. Drag to rotate, zoom through the hierarchy, and search for “Bézier”. It works offline without a model or a server. Evidence review requires the local app.

**Start the app.** Install Node.js 24 or newer. Extract the ready-to-run ZIP, open a terminal in the `Knowledge Fog` folder and run the following command.

```sh
node src/cli.ts serve --port 4175
```

Open the [synthetic demo](http://127.0.0.1:4175/?demo=1#Q108941486) or [your own globe](http://127.0.0.1:4175/). On macOS you can also open `启动知识迷雾.command` and follow the address in the terminal.

**Add a conversation.** In personal mode, choose **我的记录 → 收录对话 → 复制收录请求**. Paste the generated instructions in the Codex conversation you choose. Once the agent finishes, use **刷新数据** in Settings. The app has no automatic capture hook. The host agent handles recognition under its own terms and usage limits. No separate API key is required for this workflow.

The initial globe has 4 domains and 26 disciplines. Multiple colors show overlapping memberships. Areas represent structure. Use the level filter to distinguish a mention from demonstrated understanding, application, analysis, evaluation or creation. Assistant-only mentions leave your own level unset. Open **回看证据** to check the excerpt and correct the match.

**Privacy.** The service listens on loopback. The default local data folder is `~/.knowledge-fog/`. Set `FOG_DATA_DIR` to select another. The browser caches layout geometry and pigments. The prepared-packet path `ingest --agent` uses local lookups by default. Adding `--online` queries Wikimedia for public terms. Running model-based ingestion without `--agent` may send conversation text to a configured provider and incur charges, even during a dry run. Keep your database, terminal output and real conversations out of public reports.

**Build from source.** Use Node.js 24+, pnpm 11.25.0 and the checked-in lockfile.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start --port 4175
pnpm exec playwright install chromium
pnpm verify
```

Stop the server with Ctrl+C before running the test commands. See the [usage guide](docs/getting-started.md), [50,000-term benchmark](docs/performance.md) and [third-party notices](THIRD_PARTY_NOTICES.md).
