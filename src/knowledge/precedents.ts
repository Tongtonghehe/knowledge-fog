// Narrow methods without a suitable entry in the offline Wikipedia snapshot.
// Public sources are curated here. Ingested text cannot supply URLs or new identities.
export const precedents = [
  {
    id: "K1",
    title: "State-driven UI",
    label: "状态驱动界面",
    scope: "界面从显式状态决定呈现，输入改变状态后相应更新。",
    subfieldId: "1712",
    source: "React · Reacting to Input with State",
    url: "https://react.dev/learn/reacting-to-input-with-state",
  },
  {
    id: "K2",
    title: "Sub-agent context isolation",
    label: "子智能体上下文隔离",
    scope: "让独立任务使用隔离的上下文，减少无关信息干扰。",
    subfieldId: "1702",
    source: "Anthropic · Effective context engineering for AI agents",
    url: "https://www.anthropic.com/research/effective-context-engineering-for-ai-agents",
  },
  {
    id: "K3",
    title: "Co-occurrence analysis",
    label: "共现分析",
    scope: "观察词项在指定单位中共同出现的频率，研究它们的关联。",
    subfieldId: "1710",
    source: "Church & Hanks · Word Association Norms, Mutual Information, and Lexicography",
    url: "https://aclanthology.org/J90-1003/",
  },
  {
    id: "K4",
    title: "Correlation does not imply causation",
    label: "相关不等于因果",
    scope: "仅凭两个变量相关，无法断定一个变量导致另一个变化。",
    subfieldId: "2613",
    source: "Australian Bureau of Statistics · Correlation and causation",
    url: "https://www.abs.gov.au/statistics/understanding-statistics/statistical-terms-and-concepts/correlation-and-causation",
  },
  {
    id: "K5",
    title: "Web cache",
    label: "网页缓存",
    scope: "在适用的条件下复用已存储的 HTTP 响应，减少重复请求。",
    subfieldId: "1710",
    source: "RFC 9111 · HTTP Caching",
    url: "https://www.rfc-editor.org/rfc/rfc9111.html",
  },
  {
    id: "K6",
    title: "Aliasing",
    label: "采样混叠",
    scope: "信号采样后不同频率无法区分，例如高频呈现为低频。",
    subfieldId: "1711",
    source: "MIT · Signals and Systems, Lecture 16: Sampling",
    url: "https://ocw.mit.edu/courses/res-6-007-signals-and-systems-spring-2011/8708ec068ebdea2c4ee2f38fad39fb83_MITRES_6_007S11_lec16.pdf",
  },
  {
    id: "K7",
    title: "SCQA framework",
    label: "SCQA 表达结构",
    scope: "从情境与冲突出发，提出需要解答的问题，再给出答案。",
    subfieldId: "3315",
    source: "Monash University · Business paper using the Minto approach",
    url: "https://www.monash.edu/student-academic-success/excel-at-writing/annotated-assessment-samples/business-and-economics/business-paper-using-the-minto-approach",
  },
  {
    id: "K8",
    title: "F5-TTS",
    label: "F5-TTS 语音合成",
    scope: "一种基于流匹配的非自回归语音合成方法，可以参考语音样本生成新语音。",
    subfieldId: "1702",
    source: "Chen et al. · F5-TTS",
    url: "https://arxiv.org/abs/2410.06885",
  },
];

export const precedent = (id: string) => precedents.find((item) => item.id === id);
export function matchPrecedent(term: string, title: string) {
  const key = term.trim().toLowerCase();
  return key === title.trim().toLowerCase()
    ? precedents.find((item) => item.title.toLowerCase() === key)
    : undefined;
}
