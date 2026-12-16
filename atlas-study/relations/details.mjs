import { pager } from "./pages.mjs";
import { compare, intensity, modeNames, paints, states, verbs } from "./graph.mjs";
import { levelLabel } from "./filters.mjs";

export const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const icon = (k) => '<svg aria-hidden="true"><use href="#i-' + k + '"/></svg>';
export const dot = (color) => '<i class="r-dot" style="--swatch:' + color + '"></i>';
const ext = (href, label) =>
  '<a rel="noopener noreferrer" target="_blank" href="' +
  esc(href) +
  '">' +
  esc(label) +
  icon("ext") +
  "</a>";
const article = (t, rev = t.revision) =>
  rev
    ? "https://en.wikipedia.org/w/index.php?oldid=" + rev
    : "https://en.wikipedia.org/wiki/" + encodeURIComponent(t.title.replaceAll(" ", "_"));
const name = (t) => (t.id === "Q2083109" ? "B 样条" : t.label);
const topicIssue = {
  Q2083109: [
    "parametric",
    "B 样条可以描述曲线。“以参数定义曲线”和“用参数约束设计方案”含义不同，暂不把前者归入参数化设计。",
  ],
  Q121362277: [
    "prompt",
    "检索结果可以写入提示。检索、排序和生成还有各自的机制，暂不判定整个 RAG 都属于提示工程。",
  ],
};
export function sheets(scene, ctx, mode, origin) {
  const { items, groups, model, data, matches: selected } = scene;
  const pages = pager();
  const title = (key) => esc(model.title(key));
  const nav = (eyebrow, heading, subtitle) =>
    '<div class="r-top"><button class="icon" aria-label="返回上一项" data-back>' +
    icon("arrow") +
    "</button><span>" +
    eyebrow +
    '</span><button id="close-panel" class="icon" aria-label="关闭详情" data-close>' +
    icon("close") +
    '</button></div><div class="r-name"><h2 id="term">' +
    esc(heading) +
    "</h2><p>" +
    esc(subtitle) +
    "</p></div>";
  const row = (attr, label, note, ink) =>
    '<button class="r-row" ' +
    attr +
    ">" +
    (ink ? dot(ink) : "") +
    "<span>" +
    esc(label) +
    "</span><small>" +
    esc(note) +
    "</small>" +
    icon("right") +
    "</button>";
  const termLink = (i, note = "", key = null) => {
    const t = items[i];
    if (t.slot) return groupLink(t.path[1], "学科");
    return row(
      'data-term="' + t.id + '"',
      name(t),
      note || t.title,
      key ? model.ink(key, i, data.domains[key]?.depth ?? model.detail) : model.ink(t.plates.at(-1)[0], i),
    );
  };
  const groupLink = (key, note = "") =>
    row(
      'data-group="' + key + '"',
      model.title(key),
      note || (groups[key].articles.length ? groups[key].articles.length + " 个知识点" : "暂无记录"),
      model.colors[key],
    );
  function overlapping(key) {
    const field = !!data.domains[key];
    const matches = Object.keys(groups)
      .filter(
        (k) =>
          k !== key && !!data.domains[k] === field && data.domains[k]?.depth === data.domains[key]?.depth,
      )
      .map((k) => ({ k, ...compare(groups, key, k) }))
      .filter((p) => p.grade)
      .sort((a, b) => b.grade - a.grade || b.shared.length - a.shared.length);
    const rows = matches.map(
      ({ k, grade, amount, shared }) =>
        '<details class="r-match"><summary>' +
        dot(model.colors[k]) +
        "<span>" +
        title(k) +
        "</span>" +
        '<i class="bars b' +
        grade +
        '"><i></i><i></i><i></i></i><small>' +
        amount +
        " · " +
        shared.length +
        "</small>" +
        icon("right") +
        '</summary><div class="r-inset">' +
        pages.rows(shared, (i) => termLink(i, "共有", key)) +
        groupLink(k, "转到该区域") +
        "</div></details>",
    );
    return (
      rows.slice(0, 4).join("") +
      (rows.length > 4
        ? '<details class="r-more"><summary>另有 ' +
          (rows.length - 4) +
          " 处交集 " +
          icon("right") +
          "</summary>" +
          rows.slice(4).join("") +
          "</details>"
        : "")
    );
  }
  function directory(key) {
    const { depth, parent } = data.domains[key];
    const { name, articles } = groups[key];
    const children = Object.keys(groups).filter(
      (k) =>
        data.domains[k]?.parent === key ||
        (depth === 2 && data.palette[k]?.domain === key && data.palette[k]?.layer === "分支"),
    );
    children.sort((a, b) => groups[b].articles.length - groups[a].articles.length);
    const countText = articles.length ? articles.length + " 个知识点" : "暂无个人记录";
    const subtitle =
      depth === 0
        ? children.length + " 门学科" + (articles.length ? " · " + countText : "")
        : depth === 1 && children.length
          ? children.length + " 个子学科 · " + countText
          : countText;
    const label = model.scales[depth];
    const matches = articles.length && overlapping(key);
    return (
      nav(label + "  /  知识目录", name, selected ? articles.length + " 个词条符合筛选" : subtitle) +
      '<div class="r-section intro">' +
      (parent ? groupLink(parent, "上一级") : "") +
      (depth === 0 || articles.length
        ? '<button class="r-request" data-dive="' +
          key +
          '">在地图上展开' +
          model.scales[depth + 1] +
          " " +
          icon("right") +
          "</button>"
        : "<p>这里保留学科的位置。出现相关个人记录后，地图会展开相应的子学科和知识点。</p>") +
      "</div>" +
      (children.length
        ? '<div class="r-section"><h3>' +
          model.scales[depth + 1] +
          " <b>" +
          children.length +
          "</b></h3>" +
          children.map((k) => groupLink(k, articles.length ? "" : "学科")).join("") +
          "</div>"
        : "") +
      (matches
        ? '<div class="r-section"><h3>与其他' +
          label +
          "的交集</h3><p>点开可看双方共有的词条。</p>" +
          matches +
          "</div>"
        : "") +
      (articles.length
        ? '<details class="r-section r-members"' +
          (depth === 2 ? " open" : "") +
          (selected ? "><summary>符合筛选 · " : "><summary>全部词条 · ") +
          articles.length +
          " " +
          icon("right") +
          "</summary>" +
          pages.rows(articles, (i) =>
            termLink(i, ctx.personal[items[i].id] ? levelLabel(ctx.personal[items[i].id]) : "", key),
          ) +
          "</details>"
        : "") +
      '<div class="r-section r-small">公共底图采用 OpenAlex 的大领域和学科。子学科随记录展开。同一个知识点可属于多门学科。</div>'
    );
  }
  function region(key, patch) {
    if (data.domains[key]?.depth != null) return directory(key);
    const group = groups[key],
      topic = data.palette[key];
    const { patches, members } = group;
    const anchor = items.find((t) => t.id === topic?.subject && !t.hidden);
    const scope =
      topic?.scope ??
      (patches.length > 1
        ? "同一领域有几片不相连的地块。选中的一片保留原色，其他区域淡显。"
        : "点地名查看各自归属。同一词条只占一块地。");
    const location = (index) => {
      const original = patches[index].original ?? index;
      return original ? "飞地 " + original : "主体";
    };
    const jumps = pages.rows(
      patches,
      ({ ids }, n) =>
        '<button data-patch="' +
        n +
        '" aria-pressed="' +
        (n === patch) +
        '">' +
        location(n) +
        " · <b>" +
        ids.length +
        " 块</b></button>",
      patch,
    );
    const matches = overlapping(key);
    const ids = patches[patch].ids;
    const hint = selected
      ? " · 符合筛选"
      : patches.length > 1
        ? " · " + patches.length + " 片区域"
        : " · 连成一片";
    const list = pages.rows(ids, (i) => {
      const t = items[i],
        r = t.claims.find((r) => r.topic === key && paints(r));
      return termLink(
        i,
        t === anchor
          ? "同名地块"
          : r
            ? verbs[r.kind] + " · " + intensity[r.strength]
            : t.topics
                .filter((k) => data.palette[k].domain === key)
                .map((k) => model.title(k))
                .join("、"),
        key,
      );
    });
    return (
      nav(
        (topic ? "专题" : "领域") + "  /  " + modeNames[mode],
        group.name,
        members.length + " 块地" + hint,
      ) +
      '<div class="r-section intro"><p>' +
      dot(model.colors[key]) +
      " " +
      esc(scope) +
      "</p>" +
      (patches.length > 1 ? '<div class="islands">' + jumps + "</div>" : "") +
      "</div>" +
      '<div class="r-section"><h3>与其他' +
      (topic ? "专题" : "领域") +
      "的交集</h3>" +
      (matches
        ? (selected
            ? "<p>只统计符合筛选的共有词条。</p>"
            : "<p>按整个" + (topic ? "专题" : "领域") + "统计。数字为共有地块数，点开看词条。</p>") + matches
        : selected
          ? "<p>当前筛选下没有共同地块。</p>"
          : "<p>当前记录没有共同地块。</p>") +
      "</div>" +
      '<div class="r-section"><h3>' +
      (patches.length > 1 || patches[patch].original ? location(patch) + " · " : "") +
      "地块 " +
      ids.length +
      "</h3>" +
      list +
      "</div>" +
      '<div class="r-section r-small">按当前记录统计。每个词条在同一组内只算一次，同名地块作为专题的定位点。</div>'
    );
  }
  function statement(r, i) {
    const t = items[i],
      key = data.domains[r.topic.replace(/^subfield-/, "")] ? r.topic.replace(/^subfield-/, "") : r.topic,
      paint = paints(r),
      layer = data.domains[key]?.depth ?? model.detail,
      pos = t.plates[layer].indexOf(key);
    const ink = paint ? model.ink(key, i, layer) : null;
    const more = paint && pos < 0 ? " · 并入灰色" : "";
    const category = t.categories.includes(r.ref);
    const review =
      mode === "hybrid" && !ctx.history[t.id]?.length && ctx.graph.references?.[t.id + "/" + key];
    const ref =
      (r.ref
        ? '<div class="ref-note">' +
          (category ? "百科分类" : r.ref.includes(" → ") ? "分类路径" : "原文线索") +
          " · " +
          esc(r.ref) +
          " " +
          ext(article(t, r.revision), "核对词条") +
          "</div>"
        : "") +
      (review ? '<div class="ref-note">复核资料 · ' + ext(review.url, review.source) + "</div>" : "");
    const caption =
      r.status === "disputed" ? "暂不着色" : verbs[r.kind] + (paint ? " · " + intensity[r.strength] : "");
    return (
      '<section class="r-statement"><div class="r-head">' +
      (groups[key]
        ? '<button data-group="' +
          key +
          '">' +
          (ink ? dot(ink) : "") +
          title(key) +
          icon("right") +
          "</button>"
        : "<b>" + title(key) + "</b>") +
      "<span>" +
      caption +
      "</span></div><p>" +
      esc(r.reason) +
      "</p>" +
      (ref
        ? '<details class="r-proof"><summary>' +
          states[r.status] +
          (review ? " · 已复核" : "") +
          more +
          " " +
          icon("right") +
          "</summary>" +
          ref +
          "</details>"
        : "<small>" + states[r.status] + more + "</small>") +
      "</section>"
    );
  }
  function entry(i) {
    const t = items[i],
      personal = ctx.personal[t.id],
      versions = ctx.history[t.id] ?? [];
    const marked = t.claims.filter(paints),
      other = t.claims.filter((c) => !paints(c));
    const issue = mode === "hybrid" && !versions.length ? topicIssue[t.id] : null;
    const special = t.named === "rag" ? "prompt" : t.named === "prompt" ? "rag" : null;
    const common = special && groups[t.named] && groups[special] && compare(groups, t.named, special);
    const members = selected ? t.members.filter(([j]) => selected.has(j)) : t.members;
    const reading = common
      ? '<div class="r-section r-see"><h3>与' +
        title(special) +
        "的交集 <b>" +
        common.amount +
        "</b></h3>" +
        (common.grade
          ? (selected ? "<p>当前筛选中共有 " : "<p>这一版共有 ") +
            common.shared.length +
            " 块地，涉及" +
            common.shared.map((j) => esc(name(items[j]))).join("、") +
            "。</p>"
          : selected
            ? "<p>当前筛选下没有共同地块。</p>"
            : "<p>本次没有记录到共有地块。</p>") +
        (issue ? "<p>" + esc(issue[1]) + "</p>" : "") +
        (mode === "hybrid" &&
        common.shared.some(
          (j) =>
            items[j].id === "Q108941486" &&
            items[j].claims.some((c) => c.topic === "rag" && c.kind === "use" && paints(c)),
        )
          ? "<p>提示工程可用于组织 RAG 的输入。这条方法应用关系让两者相交。</p>"
          : "") +
        groupLink(t.named, "查看全部交集") +
        "</div>"
      : "";
    const printed = t.plates.at(-1);
    const extra = t.topics.filter((k) => k !== "pending" && !printed.includes(k));
    const version = versions.length && mode === "hybrid" ? "本地修订 " + versions.length : modeNames[mode];
    const hasArticle = t.title && t.title !== t.id;
    const trail =
      mode !== "agent" &&
      t.parents?.map(([a, b]) => '<p class="r-chain">' + esc(a) + " → " + esc(b) + "</p>").join("");
    const label = personal ? levelLabel(personal) : "";
    const old = versions.length
      ? '<details class="r-section r-history"><summary>关系修订记录 · ' +
        versions.length +
        " " +
        icon("right") +
        "</summary>" +
        [{ at: ctx.graph.date, claims: ctx.graph.profiles.hybrid[t.id] ?? [] }, ...versions]
          .map(
            (v, j) =>
              "<details><summary>" +
              (j ? "本地修订 " + j + " · " + esc(v.at.slice(0, 10)) : "初始归属") +
              " " +
              icon("right") +
              "</summary>" +
              (v.claims
                .map(
                  (c) =>
                    "<p><b>" +
                    title(c.topic) +
                    "</b> · " +
                    verbs[c.kind] +
                    " · " +
                    states[c.status] +
                    (paints(c) ? "" : " · 不着色") +
                    "<br>" +
                    esc(c.reason) +
                    (c.ref ? "<br>" + esc(c.ref) + " " + ext(article(t, c.revision), "核对原文") : "") +
                    "</p>",
                )
                .join("") || "<p>没有额外关系。</p>") +
              "</details>",
          )
          .reverse()
          .join("") +
        "</details>"
      : "";
    const swatches = printed
      .map(
        (k) =>
          "<button " +
          (groups[k] ? 'data-group="' + k + '"' : k === "other" ? "data-overflow" : "disabled") +
          ">" +
          dot(model.ink(k, i)) +
          (k === "other" ? "其余 " + extra.length + " 项" : title(k)) +
          "</button>",
      )
      .join("");
    const fields = (t.path ?? t.fields).filter((k) => groups[k]);
    const path = fields
      .map((k) => {
        const patches = groups[k].patches;
        const part = patches.findIndex((p) => p.ids.includes(i));
        return (
          '<button data-group="' +
          k +
          '" data-part="' +
          part +
          '">' +
          dot(model.colors[k]) +
          title(k) +
          (!t.path && part > 0 ? " · 飞地 " + part : "") +
          icon("right") +
          "</button>"
        );
      })
      .join("");
    return (
      nav("知识点  /  " + version, name(t), t.title) +
      '<div class="r-section r-colour"><div class="r-path">' +
      path +
      "</div>" +
      (t.paths?.length > 1
        ? '<div class="r-path">也属于 ' +
          t.paths
            .slice(1)
            .map(
              (p) => '<button data-group="' + p.at(-1) + '">' + title(p.at(-1)) + icon("right") + "</button>",
            )
            .join("") +
          "</div>"
        : "") +
      '<div class="r-swatches">' +
      swatches +
      "</div>" +
      (extra.length
        ? '<p class="r-rest" id="r-rest">灰色合并了' + extra.map(title).join("、") + "。</p>"
        : "") +
      (!t.fields.length ? "<p>当前来源没有给出归属。这里仅给词条留一个位置。</p>" : "") +
      (ctx.pending?.includes(t.id) ? "<p>已收录，待补充专题关系。</p>" : "") +
      (origin === "personal" && ctx.pending.includes(t.id)
        ? '<button class="r-request" data-request="' +
          t.id +
          '" title="仅包含词条编号和本机路径">复制分类请求</button>'
        : "") +
      (personal && !origin
        ? "<p>" + esc(label) + " · 离线快照不含对话原文</p>"
        : personal
          ? '<button data-evidence="' +
            esc(t.id) +
            '" aria-haspopup="dialog" aria-controls="evidence">' +
            esc(label) +
            " · 回看证据" +
            icon("right") +
            "</button>"
          : "") +
      "</div>" +
      reading +
      '<div class="r-section"><h3>着色关系 <b>' +
      marked.length +
      "</b></h3>" +
      (t.named && groups[t.named] ? groupLink(t.named, "同名专题") : "") +
      (marked.map((r) => statement(r, i)).join("") || "<p>本次没有给出额外归属。</p>") +
      "</div>" +
      (other.length
        ? '<div class="r-section"><h3>其他联系 · 不着色</h3>' +
          other.map((r) => statement(r, i)).join("") +
          "</div>"
        : "") +
      (issue && !reading && !t.claims.some((r) => r.topic === issue[0] && r.kind === "kind")
        ? '<div class="r-section r-issue"><h3>待辨析 · 未计作下位种类</h3><p>' +
          esc(issue[1]) +
          "</p><small>本次建图时提出的问题</small></div>"
        : "") +
      '<div class="r-section r-foot"><h3>地块面积</h3>' +
      (members.length
        ? '<details class="r-members"><summary>查看 ' +
          members.length +
          (selected ? " 个符合筛选的直接成员 " : " 个直接成员 ") +
          icon("right") +
          "</summary>" +
          pages.rows(members, ([j, kind]) => termLink(j, verbs[kind])) +
          "</details><p>按直接成员去重分配面积。成员增加时，地块会随之扩大。</p>"
        : t.descendants
          ? "<p>直接成员均在筛选范围外。筛选不改变原有面积。</p>"
          : "<p>尚未记录直接成员，保留基础面积。</p>") +
      "<p>方法应用、提及次数和个人等级都不增加面积。</p>" +
      (t.reference
        ? "<p>" + ext(t.reference.url, t.reference.source) + "</p>"
        : hasArticle
          ? "<p>" +
            ext(article(t), t.revision ? "英文维基百科 · 版本 " + t.revision : "英文维基百科") +
            "</p>"
          : "") +
      (trail ? "<details><summary>查看百科上级分类</summary>" + trail + "</details>" : "") +
      (origin === "personal"
        ? "<details><summary>更新关系 " +
          icon("right") +
          "</summary><p>把请求交给本机 Codex。只处理这个公开编号，保留历史版本。请求中含本机路径，不含对话。</p><code>./fog relations --concept " +
          t.id +
          '</code><button class="r-request" data-request="' +
          t.id +
          '">复制分类请求</button></details>'
        : "") +
      "</div>" +
      old
    );
  }
  return { entry, region, termLink, groupLink, pages };
}

export function guide(ctx, data, origin) {
  const records = origin === "demo" ? "示例记录" : "我的记录";
  const mine = data.concepts.filter((t) => !t.slot).length;
  const subfields = Object.values(data.domains).filter((d) => d.depth === 2).length;
  const fields = data.fieldKeys.length;
  return (
    '<div class="dialog-head"><h2 id="guide-title">如何读这张图</h2><button data-dismiss aria-label="关闭" class="icon">' +
    icon("close") +
    '</button></div><article class="r-guide">' +
    "<h3>世界骨架</h3><p>每个人从相同的 4 个大领域、" +
    fields +
    " 门学科开始。学科只用来定位，不计入个人知识。点球面上的地名放大，点图例中的名称查看目录。</p>" +
    '<button class="r-request" data-catalog>浏览 ' +
    fields +
    " 门学科 " +
    icon("right") +
    "</button>" +
    "<h3>个人知识</h3><p>" +
    (mine
      ? "当前有 <b>" +
        mine.toLocaleString("zh-CN") +
        "</b> 个已定位知识点，涉及 " +
        subfields +
        " 个子学科。每个编号只占一个位置，跨学科的知识点在各自分区中分别计数。"
      : "目前还没有已定位的个人知识点。加入相关记录后，对应学科会展开子学科和具体知识点。") +
    "学科下没有记录也无法判断你的认知程度。</p>" +
    (ctx.unplaced ? "<p>另有 " + ctx.unplaced + " 项记录尚未定位，未计入上图数量。</p>" : "") +
    (mine
      ? "<h3>按认知程度筛选</h3><p>顶栏可选仅看我的记录、理解及以上、应用及以上或单个等级。彩色地块符合筛选，浅灰网点帮助定位。选择「全图」恢复。</p>" +
        "<p>L1 表示本人提及，只有助手讲解时本人未定级。L2 至 L6 依次是理解、应用、分析、评价和创造。等级只说明你在当前范围的对话表现。</p>" +
        "<h3>多重归属</h3><p>一种墨色对应一个归属。点击图例色标，单独查看这一种墨色。超过四类时，灰点合并更多归属。前置依赖、普通关联和有争议的判断不着色。网点深浅和面积不代表掌握程度。</p>" +
        "<p>空心圆表示仅提及，实心圆表示已有理解或以上的个人证据。位置相邻不能单独证明两个概念相关。</p>"
      : "") +
    (origin
      ? "<h3>回到对话</h3><p>「" +
        records +
        "」可搜原话和表现范围，含未定位的线索。点击记录核对证据，点击定位图标前往地块。地图按每个概念的代表范围筛选，历史筛选会查看所有范围。</p><p>自评与证据分开保存。仅在术语与原话不符时，使用「对应错了」。</p>"
      : "") +
    "<h3>转动与阅读</h3><p>全图空闲时自转。悬停地名或图例、锁定颜色、放大或打开详情都会暂停。按空格可暂停或继续，Home 回到全图。</p>" +
    "<h3>分类依据</h3><p>本机采用 OpenAlex 的学科目录，其中 252 个子学科仅供按需归类。公共词库用于识别名称和归属，不会自动点亮知识点。</p>" +
    (mine
      ? "<p>具体归属综合英文维基百科和 AI 判断。英文词条与分类来自 Wikipedia contributors，出处见各词条。" +
        ext("https://creativecommons.org/licenses/by-sa/4.0/", "CC BY-SA 4.0") +
        "</p>"
      : "") +
    "</article>"
  );
}
