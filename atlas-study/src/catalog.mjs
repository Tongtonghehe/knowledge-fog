// Build-time additions to the shared hand-off. The personal index and the
// original 31-entry comparison set remain untouched.
import { readFileSync } from "node:fs";
import { inks } from "./halftone.mjs";

export function readAtlas() {
  const local = new URL("../knowledge-map.json", import.meta.url);
  const data = JSON.parse(readFileSync(local, "utf8"));
  const { concepts, palette, sources, evidence } = data;
  for (const [key, color] of Object.entries(inks)) palette[key].color = color;

  Object.assign(sources, {
    nerf: {
      label: "Mildenhall 等 · NeRF 原论文",
      url: "https://arxiv.org/abs/2003.08934",
      note: "作者训练深度网络来表示场景，再用体渲染合成新视角。",
    },
    neuralGraphics: {
      label: "哥伦比亚大学 · COMS W4995 神经渲染",
      url: "https://coreytolerfranklin.com/course/neural-rendering-for-computer-graphics-comsw4995-spring-2025/",
      note: "这门图形学课程专门讲解用神经辐射场做体渲染。",
    },
    promptSystems: {
      label: "卡内基梅隆大学 · 软件工程 17-630",
      url: "https://mse.s3d.cmu.edu/courses/0_syllabi/17-630-prompt-engineering.pdf",
      note: "软件工程课程把提示工程作为构建和评估可靠软件系统的方法讲授。",
    },
    retrievalSystems: {
      label: "新罕布什尔大学 · 信息检索",
      url: "https://www.cs.unh.edu/~dietz/teaching/ir/index.html",
      note: "课程把构建检索增强生成系统列为信息检索的学习目标。",
    },
    ragSoftware: {
      label: "威斯康星大学麦迪逊分校 · AI 辅助软件开发",
      url: "https://aicoding.cs.wisc.edu/fa26/syllabus.html",
      note: "软件开发课程要求学生构建和优化应用中的检索增强生成流程。",
    },
  });
  const id = "Q121362472";
  concepts.push({
    id,
    label: "神经辐射场",
    title: "Neural radiance field",
    wiki: "https://en.wikipedia.org/wiki/Neural_radiance_field",
    home: "1704",
    topics: ["ml", "graphics"],
    excluded: [],
    demoArea: 9,
    demoLevel: null,
  });
  palette.ml.scope = "选取神经网络、神经场和语言模型的训练与使用。";
  palette.graphics.scope = "从几何建模到图像合成，包括神经渲染。";
  evidence.push([id, "ml", true, ["nerf"]], [id, "graphics", true, ["neuralGraphics", "nerf"]]);

  // Only this curated evidence can add a second field to a plot. A link,
  // proximity, and even a course mentioning a tool grant no extra colour.
  const cross = {
    Q816826: { 1702: "ir" },
    Q121362277: { 1710: "retrievalSystems", 1712: "ragSoftware" },
    Q108941486: { 1712: "promptSystems" },
    [id]: { 1702: "nerf" },
  };
  for (const [term, fields] of Object.entries(cross)) {
    const item = concepts.find((c) => c.id === term);
    for (const [key, ref] of Object.entries(fields)) {
      if (!item?.topics.length || item.home === key || !data.paths[key] || !sources[ref])
        throw Error("Invalid field evidence " + term + " / " + key);
    }
    item.also = fields;
  }
  return data;
}
