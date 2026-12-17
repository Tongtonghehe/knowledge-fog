[简体中文](./README.md)　·　**English**

# Knowledge Fog · 知识迷雾

**Turn conversations with your AI agent into a map of what you know.** Pick a Codex conversation and explore the ideas in it on a zoomable globe. Open a concept to read the words that put it there.

> If I type four letters, you don’t need to search four times. Just wait until I pause.

You described **debouncing** before Codex gave it a name. Knowledge Fog keeps track of who first proposed the idea and who supplied the term. If only the assistant mentioned a concept, your level stays unset.

[Offline preview](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/Knowledge-Fog-Preview-0.7.1.html) · [Download the app](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/Knowledge-Fog-0.7.1.zip) · [User guide](docs/getting-started.md) · [Benchmarks](docs/performance.md)

![A globe of synthetic examples with colored dots where fields of study overlap](docs/globe.png)

## Explore the demo or add your own conversations

The interface, sample conversations and detailed guides are in Chinese. The steps below include the labels you’ll see on screen.

| Goal | Where to start |
| --- | --- |
| Explore the globe offline | [Download the HTML preview](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/Knowledge-Fog-Preview-0.7.1.html) and open it in a desktop browser. Rotate, zoom, search and filter 52 mapped examples. To read excerpts or save personal records, use the app. |
| Build your own map | [Download the v0.7.1 ZIP](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/Knowledge-Fog-0.7.1.zip) and extract the entire folder. You need Node.js 24 or newer. The ZIP includes the runtime dependencies. |
| Add a chat with an agent | The app includes the instructions for your agent. The optional [standalone skill](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/knowledge-fog-skill-0.7.1.zip) and [Codex plugin](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/knowledge-fog-codex-0.7.1.zip) both require the local app. |
| Verify the downloads | [Release notes](https://github.com/Tongtonghehe/knowledge-fog/releases/tag/v0.7.1) · [SHA-256 checksums](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/SHA256SUMS-0.7.1.txt) |

### Start the app

On macOS, double-click `启动知识迷雾.command`. On any platform, you can open a terminal in the extracted `Knowledge Fog` folder and run the following command.

```sh
node src/cli.ts serve --port 4175
```

Open [your map](http://127.0.0.1:4175/) or [the prompt engineering example](http://127.0.0.1:4175/?demo=1#Q108941486). If the launcher picked a different port, use the address printed in the terminal. Keep the terminal open and press `Ctrl+C` to stop the server.

### Add your first conversation

1. Your map starts with four domains and 26 disciplines. Open **示例** (Demo), search for **提示工程** (prompt engineering) and select **回看证据** (Review evidence). The demo has 53 records, 52 of which have a location on the globe.
2. Return to your personal map. Select **我的记录** (My records) → **收录对话** (Add conversation) → **复制收录请求** (Copy instructions).
3. Paste the instructions into the Codex conversation you want to add. They include local paths, so share them only with an agent you trust. When the agent finishes, select **刷新数据** (Refresh data) in Settings.

Browsing and adding chats this way require no separate API key for Knowledge Fog. Your agent’s usage limits and data policies still apply. The app installs no background hook and does not scan your chat history at startup.

## Read the map

- **Zoom in** to move from broad domains through disciplines, subfields, branches and topics to individual concepts and details. The map fills in as you add conversations. The built-in catalog helps match names and locations.
- **Follow the dots** to see which fields share a concept. One concept can count toward several fields. Using a method in another field can add color to the map. Prerequisites and general associations appear only in the details. Region size is independent of your level.
- **Filter by evidence** from L1 (mention) through understanding, application, analysis and evaluation to L6 (creation). Each level describes what you demonstrated in a particular context. Your understanding may have changed since then.
- **Review the original words**. In the example below, the speaker compared two prompts and later said they’d forgotten the technique. Both observations stay visible. Choose **对应错了** to flag an incorrect match or **自评** to record your own assessment for a specific task.

![The prompt engineering demo shows an earlier comparison and the speaker’s later self-assessment](docs/evidence.png)

### Check the sample conversation

The app includes a synthetic conversation and three proposed matches in `examples/studio.json`. Run this check without writing to your personal database.

```sh
node src/cli.ts ingest --agent examples/studio.json --dry-run
```

| What the speaker did | Expected result |
| --- | --- |
| Said they’d heard of a Gantt chart | L1 · Mention |
| Explained how a chain of dependencies determines the delivery date | Critical path method, L2 · Understanding |
| Used random sampling to estimate project duration | Monte Carlo method, L3 · Application |

This command checks the proposed matches against the conversation. Creating new matches requires your agent or a separately configured model. The [temporary database walkthrough](docs/getting-started.md#用临时库走完一次收录) covers saving, reviewing and deduplicating records.

## Where your data goes

The server listens on the loopback interface. Records, quotes, self-assessments and classification edits are stored locally in plain text under `~/.knowledge-fog/` by default. Set `FOG_DATA_DIR` to choose another location. The browser caches layout and color data. The repository and release files include public reference material and synthetic examples.

`ingest --agent` looks up terms locally by default. Adding `--online` queries Wikimedia for public terms. **Running `ingest` without `--agent` may scan enabled history sources, send conversation text to your configured model provider and incur charges.** In that mode, even a dry run can call the model. See the [guide to privacy, backups and troubleshooting](docs/getting-started.md).

## Run from source

Use Node.js 24+ and pnpm 11.25.0. GitHub’s automatic source archives also require the install and build steps.

```sh
git clone https://github.com/Tongtonghehe/knowledge-fog.git
cd knowledge-fog
pnpm install --frozen-lockfile
pnpm build
pnpm start --port 4175
```

The local HTTP server in `src/` connects SQLite with the ingestion and classification modules. `atlas-study/` handles the map, dots, spatial index and zoom. `web/src/` contains the records and evidence views. `plugins/` contains the instructions for manual ingestion.

Stop the server with `Ctrl+C` before running the tests.

```sh
pnpm exec playwright install chromium
pnpm verify
pnpm test:capacity
```

See the [50,000-term benchmark](docs/performance.md) for the capacity tests. To build release files, use Python 3 and run `pnpm package:local` in a Git checkout with dependencies installed.

[Data sources and third-party notices](THIRD_PARTY_NOTICES.md) · [Report an issue](https://github.com/Tongtonghehe/knowledge-fog/issues)

Please reproduce issues with synthetic data. Keep personal conversations, credentials, database files and screenshots showing local paths out of public reports.

[简体中文](./README.md)　·　**English**
