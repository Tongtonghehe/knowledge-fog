# 来源与第三方声明 · Third-party notices

本项目由独立开发者维护。下列资料和组件各自保留原有的出处、作者与许可。以下声明仅说明第三方内容的来源。

## 学科、词条与关系

- 领域、学科与子学科结构取自 [OpenAlex](https://openalex.org/)，转换为本机可读的树形数据，标识和名称保存在 `data/taxonomy.json`。OpenAlex 的数据使用 [CC0](https://help.openalex.org/access/pricing/)。
- Q 编号、部分中文标签与结构化元数据来自 [Wikidata](https://www.wikidata.org/)，参见 [Wikidata 的 CC0 说明](https://www.wikidata.org/wiki/Wikidata:Licensing)。
- 词条标题、分类线索及涉及百科文字的测试样本来自 [英文维基百科](https://en.wikipedia.org/)贡献者，经过摘取、翻译、精简或重新组织。适用的百科文本依 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供，参见 [Wikimedia 使用条款](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en)。可通过各页历史查阅贡献者。
- 课程、论文和技术文档的出处见 `data/topics.json` 中的 `sources` 和 `src/knowledge/precedents.ts`。学科映射、智能体推断、关系强弱和可视化位置均由本项目另行整理。它们可能与原始资料存在差异。
- 教学用对话、浏览器演示、规模测试和测试夹具中的人名、任务与认知判断用于演示。

## 软件组件

前端构建会把 React、Lucide 等组件的许可文本写入 `dist/licenses.md`。运行包随附该文件，单文件预览内嵌第三方声明。Node.js 运行时依赖随运行包保留其软件包及许可证文件，版本锁定见 `pnpm-lock.yaml`。

## 关系样本引用的百科修订

下表对应 `data/relations/snapshot.json` 中的固定样本。链接指向当时的特定修订，后续条目内容可能发生变化。

| 英文词条与修订 | 结构化条目 |
| --- | --- |
| [Computer graphics](https://en.wikipedia.org/w/index.php?oldid=1387953490) | [Q7600677](https://www.wikidata.org/wiki/Q7600677) |
| [Computer-aided design](https://en.wikipedia.org/w/index.php?oldid=1391285647) | [Q184793](https://www.wikidata.org/wiki/Q184793) |
| [Parametric design](https://en.wikipedia.org/w/index.php?oldid=1374729228) | [Q18386598](https://www.wikidata.org/wiki/Q18386598) |
| [Constraint (computer-aided design)](https://en.wikipedia.org/w/index.php?oldid=1301277066) | [Q48769818](https://www.wikidata.org/wiki/Q48769818) |
| [Geometric modeling](https://en.wikipedia.org/w/index.php?oldid=1383237023) | [Q1002535](https://www.wikidata.org/wiki/Q1002535) |
| [Bézier curve](https://en.wikipedia.org/w/index.php?oldid=1383230532) | [Q214728](https://www.wikidata.org/wiki/Q214728) |
| [Bézier surface](https://en.wikipedia.org/w/index.php?oldid=1321323976) | [Q926066](https://www.wikidata.org/wiki/Q926066) |
| [De Casteljau's algorithm](https://en.wikipedia.org/w/index.php?oldid=1391208299) | [Q1179419](https://www.wikidata.org/wiki/Q1179419) |
| [B-spline](https://en.wikipedia.org/w/index.php?oldid=1383141232) | [Q2083109](https://www.wikidata.org/wiki/Q2083109) |
| [Non-uniform rational B-spline](https://en.wikipedia.org/w/index.php?oldid=1363480328) | [Q734737](https://www.wikidata.org/wiki/Q734737) |
| [Subdivision surface](https://en.wikipedia.org/w/index.php?oldid=1376084839) | [Q1529124](https://www.wikidata.org/wiki/Q1529124) |
| [Ray tracing (graphics)](https://en.wikipedia.org/w/index.php?oldid=1385868351) | [Q619942](https://www.wikidata.org/wiki/Q619942) |
| [Texture mapping](https://en.wikipedia.org/w/index.php?oldid=1382835507) | [Q752176](https://www.wikidata.org/wiki/Q752176) |
| [Global illumination](https://en.wikipedia.org/w/index.php?oldid=1366158836) | [Q1531701](https://www.wikidata.org/wiki/Q1531701) |
| [Machine learning](https://en.wikipedia.org/w/index.php?oldid=1391271016) | [Q2539](https://www.wikidata.org/wiki/Q2539) |
| [Natural language processing](https://en.wikipedia.org/w/index.php?oldid=1389021188) | [Q30642](https://www.wikidata.org/wiki/Q30642) |
| [Deep learning](https://en.wikipedia.org/w/index.php?oldid=1391277248) | [Q197536](https://www.wikidata.org/wiki/Q197536) |
| [Neural network (machine learning)](https://en.wikipedia.org/w/index.php?oldid=1391272059) | [Q192776](https://www.wikidata.org/wiki/Q192776) |
| [Recurrent neural network](https://en.wikipedia.org/w/index.php?oldid=1383645247) | [Q1457734](https://www.wikidata.org/wiki/Q1457734) |
| [Attention (machine learning)](https://en.wikipedia.org/w/index.php?oldid=1389575947) | [Q103701642](https://www.wikidata.org/wiki/Q103701642) |
| [Transformer (deep learning)](https://en.wikipedia.org/w/index.php?oldid=1391276147) | [Q85810444](https://www.wikidata.org/wiki/Q85810444) |
| [Large language model](https://en.wikipedia.org/w/index.php?oldid=1391295006) | [Q115305900](https://www.wikidata.org/wiki/Q115305900) |
| [Word embedding](https://en.wikipedia.org/w/index.php?oldid=1391467987) | [Q18395344](https://www.wikidata.org/wiki/Q18395344) |
| [Prompt engineering](https://en.wikipedia.org/w/index.php?oldid=1391273337) | [Q108941486](https://www.wikidata.org/wiki/Q108941486) |
| [Fine-tuning (deep learning)](https://en.wikipedia.org/w/index.php?oldid=1384627410) | [Q117286419](https://www.wikidata.org/wiki/Q117286419) |
| [Retrieval-augmented generation](https://en.wikipedia.org/w/index.php?oldid=1391273987) | [Q121362277](https://www.wikidata.org/wiki/Q121362277) |
| [Information retrieval](https://en.wikipedia.org/w/index.php?oldid=1387555692) | [Q816826](https://www.wikidata.org/wiki/Q816826) |
| [Software design](https://en.wikipedia.org/w/index.php?oldid=1386016463) | [Q857102](https://www.wikidata.org/wiki/Q857102) |
| [KISS principle](https://en.wikipedia.org/w/index.php?oldid=1383884598) | [Q131560](https://www.wikidata.org/wiki/Q131560) |
| [You aren't gonna need it](https://en.wikipedia.org/w/index.php?oldid=1374076145) | [Q556987](https://www.wikidata.org/wiki/Q556987) |
| [Modular design](https://en.wikipedia.org/w/index.php?oldid=1387281459) | [Q1620158](https://www.wikidata.org/wiki/Q1620158) |
| [Neural radiance field](https://en.wikipedia.org/w/index.php?oldid=1372993670) | [Q121362472](https://www.wikidata.org/wiki/Q121362472) |
| [Spline (mathematics)](https://en.wikipedia.org/w/index.php?oldid=1376646065) | [Q735256](https://www.wikidata.org/wiki/Q735256) |
| [Polynomial](https://en.wikipedia.org/w/index.php?oldid=1384733644) | [Q43260](https://www.wikidata.org/wiki/Q43260) |
| [Interpolation](https://en.wikipedia.org/w/index.php?oldid=1383534684) | [Q187631](https://www.wikidata.org/wiki/Q187631) |
| [Numerical integration](https://en.wikipedia.org/w/index.php?oldid=1388403696) | [Q753445](https://www.wikidata.org/wiki/Q753445) |
| [Least squares](https://en.wikipedia.org/w/index.php?oldid=1383927548) | [Q74304](https://www.wikidata.org/wiki/Q74304) |
| [Fourier transform](https://en.wikipedia.org/w/index.php?oldid=1390412627) | [Q6520159](https://www.wikidata.org/wiki/Q6520159) |
| [Vector space](https://en.wikipedia.org/w/index.php?oldid=1386235292) | [Q125977](https://www.wikidata.org/wiki/Q125977) |
| [Matrix (mathematics)](https://en.wikipedia.org/w/index.php?oldid=1390355055) | [Q44337](https://www.wikidata.org/wiki/Q44337) |
| [Eigenvalues and eigenvectors](https://en.wikipedia.org/w/index.php?oldid=1391556562) | [Q190524](https://www.wikidata.org/wiki/Q190524) |
| [Heat equation](https://en.wikipedia.org/w/index.php?oldid=1382273952) | [Q6510488](https://www.wikidata.org/wiki/Q6510488) |
| [Wave equation](https://en.wikipedia.org/w/index.php?oldid=1384628041) | [Q193846](https://www.wikidata.org/wiki/Q193846) |
| [Classical mechanics](https://en.wikipedia.org/w/index.php?oldid=1382006987) | [Q11397](https://www.wikidata.org/wiki/Q11397) |
| [Game theory](https://en.wikipedia.org/w/index.php?oldid=1390623367) | [Q44455](https://www.wikidata.org/wiki/Q44455) |
| [Supply and demand](https://en.wikipedia.org/w/index.php?oldid=1390736486) | [Q166656](https://www.wikidata.org/wiki/Q166656) |
| [Linear regression](https://en.wikipedia.org/w/index.php?oldid=1389194225) | [Q10861030](https://www.wikidata.org/wiki/Q10861030) |
| [Econometrics](https://en.wikipedia.org/w/index.php?oldid=1391463757) | [Q160039](https://www.wikidata.org/wiki/Q160039) |
