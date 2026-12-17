**简体中文**　·　[English](./README.en.md)

# 知识迷雾 · Knowledge Fog

**把和 AI Agent 的对话变成一张知识地图。** 选一段你和 Codex 的对话，让它把聊过的概念标在地图上。点开一个词，就能回到当时的原话。

> 我打四个字，你不用帮我搜四次嘛。等我稍微停一下，你再去搜。

在 Codex 说出「防抖」这个词之前，你已经把做法讲清楚了。知识迷雾会把「谁先提出这个办法」和「谁补上了术语」分开记录。只有助手提过的概念，先不给你定级。

[离线体验地图](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/Knowledge-Fog-Preview-0.7.1.html) · [下载运行包](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/Knowledge-Fog-0.7.1.zip) · [使用指南](docs/getting-started.md) · [性能实测](docs/performance.md)

![用合成示例展示的知识球，彩色网点标出不同学科的交叠区域](docs/globe.png)

## 先试地图，或收录自己的对话

| 想做什么 | 从这里开始 |
| --- | --- |
| 看地图怎么工作 | [下载单文件 HTML](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/Knowledge-Fog-Preview-0.7.1.html)，用桌面浏览器打开。无需安装。可以拖动、缩放、搜索和筛选 52 个示例知识点。回看原话和写入个人记录需要运行包。 |
| 建自己的知识库 | [下载 v0.7.1 运行包](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/Knowledge-Fog-0.7.1.zip)，完整解压。需要 Node.js 24 或更新版本，生产依赖已随包提供。 |
| 让智能体手动收录 | 运行包内已有 Skill。[独立 Skill](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/knowledge-fog-skill-0.7.1.zip) 和 [Codex 插件](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/knowledge-fog-codex-0.7.1.zip) 可选，均需配合本机程序。 |
| 查看发布文件和校验值 | [GitHub Releases](https://github.com/Tongtonghehe/knowledge-fog/releases/tag/v0.7.1) · [SHA-256](https://github.com/Tongtonghehe/knowledge-fog/releases/download/v0.7.1/SHA256SUMS-0.7.1.txt) |

### 启动运行包

macOS 可双击 `启动知识迷雾.command`。也可以在解压后的 `Knowledge Fog` 目录打开终端，运行下面的命令。

```sh
node src/cli.ts serve --port 4175
```

在浏览器打开 [个人地图](http://127.0.0.1:4175/) 或 [示例里的提示工程](http://127.0.0.1:4175/?demo=1#Q108941486)。若启动器选择了其他端口，请以终端打印的地址为准。保留终端窗口，用 `Ctrl+C` 停止。

### 第一次收录

1. 个人地图最初只有 4 大领域和 26 门学科。先进入 **示例**，搜索「提示工程」，点 **回看证据**。示例中有 53 条记录，其中 52 条能在地图上定位。
2. 回到个人地图，打开 **我的记录 → 收录对话 → 复制收录请求**。
3. 请求里有本机路径，只粘贴到你信任且愿意收录的那段 Codex 对话里。处理完成后，在地图设置里点 **刷新数据**。

浏览和手动收录无需给本程序配置模型密钥。宿主智能体本身的用量及数据处理规则仍然适用。程序不会安装后台钩子，也不会在启动时扫描你的聊天历史。

## 这张地图怎么读

- **放大看层次**。从大领域到学科、子学科、分支、专题、词条和细节。下级区域随实际收录出现。内置词表只辅助命名和定位。
- **看颜色和网点**。多色网点表示不同归属。一个概念可以跨学科，多个区域可能同时计入它。方法应用可以参与着色，普通关联与前置依赖仅在详情里说明。面积与认知等级分开计算。
- **按认知程度筛选**。从 L1 提及，到理解、应用、分析、评价和 L6 创造。只出现在助手回答里的知识保留为本人未定级。点亮表示有对应的认知证据，无法证明持续掌握。
- **回看证据**。在「提示工程」示例中，当事人曾比较过两种提示词，后来又说自己忘了。两次记录都会保留。匹配有误时，点 **对应错了**，也可以按具体范围做 **自评**。

![提示工程的合成证据，分别展示历史表现和最近自述](docs/evidence.png)

### 用一段样例验证收录

运行包里的 `examples/studio.json` 已写好一段合成对话和候选判断。下面这一步只预检，不写个人库。

```sh
node src/cli.ts ingest --agent examples/studio.json --dry-run
```

| 对话中表现出的行为 | 样例结果 |
| --- | --- |
| 说只听说过甘特图 | L1 提及，保留记录 |
| 说清依赖链怎样决定交付日期 | 关键路径法，L2 理解 |
| 用随机抽样估计工期 | 蒙特卡洛方法，L3 应用 |

这条命令检查已有候选与原话能否对应。生成新候选需要宿主智能体或另行配置的模型。[在临时库试写、查证和去重](docs/getting-started.md#用临时库走完一次收录)

## 数据留在哪里

程序只监听本机回环地址。个人记录、引文、自评和分类修订默认保存在 `~/.knowledge-fog/`，可用 `FOG_DATA_DIR` 更改。本地记录以明文保存。地图会在浏览器缓存几何和配色。仓库及发布包只附公共资料和合成示例。

使用 `ingest --agent` 默认在本地查词。加 `--online` 会向 Wikimedia 查询公开术语。**不带 `--agent` 运行 `ingest` 时，程序可能扫描已启用的历史来源，并将对话发给配置的模型服务，产生费用。** 这种模式下，即使加了 `--dry-run` 也可能调用模型。详见[隐私、备份和常见问题](docs/getting-started.md)。

## 从源码运行

需要 Node.js 24+ 和 pnpm 11.25.0。GitHub 自动生成的 Source code 压缩包需要先安装依赖和构建。

```sh
git clone https://github.com/Tongtonghehe/knowledge-fog.git
cd knowledge-fog
pnpm install --frozen-lockfile
pnpm build
pnpm start --port 4175
```

后端位于 `src/`，由本机 HTTP 服务连接 SQLite、收录和分类模块。`atlas-study/` 实现地块、网点、空间索引和缩放，`web/src/` 提供记录和证据界面。`plugins/` 提供手动收录协议。

按 `Ctrl+C` 停止服务后再运行测试。

```sh
pnpm exec playwright install chromium
pnpm verify
pnpm test:capacity
```

大库专项测试见[容量报告](docs/performance.md)。在已安装依赖的 Git 检出目录，使用 Python 3 和 `pnpm package:local` 生成发布文件。

[数据来源与第三方声明](THIRD_PARTY_NOTICES.md) · [反馈问题](https://github.com/Tongtonghehe/knowledge-fog/issues)

反馈时请用合成数据复现，不要粘贴个人对话、密钥、数据库或带有本机路径的截图。

**简体中文**　·　[English](./README.en.md)
