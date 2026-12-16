// Match names consistently in the globe and in the local collection. Quoted
// speech is searched literally so that a short alias never rewrites a quote.
const aliases: Record<string, string> = {
  llm: "大语言模型",
  rag: "检索增强生成",
  rnn: "循环神经网络",
  nerf: "神经辐射场",
  nurbs: "非均匀有理b样条",
  物理学: "物理",
};

export const normalizeName = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\s_\u0300-\u036f-]/g, "");

export function nameQuery(input: string) {
  const phrase = normalizeName(input);
  return Object.hasOwn(aliases, phrase) ? aliases[phrase] : phrase;
}
