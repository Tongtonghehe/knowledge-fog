import type { Activity, Level, LegacyLevel, MapNode } from "../../src/types.ts";

export const reasons = {
  unresolved: "尚未对齐公开词条",
  type: "类型待核或不在地图范围",
  position: "缺少可靠位置",
  uncertain: "术语对应待核对",
};

const labels: Record<Level, string> = {
  mentioned: "提及",
  understood: "理解",
  applied: "应用",
  analyzed: "分析",
  evaluated: "评价",
  created: "创造",
};
export const levelMeaning: Record<Level, string> = {
  mentioned: "仅点名、说用途或追问",
  understood: "用自己的话解释关键关系",
  applied: "亲自把方法用于具体任务",
  analyzed: "拆解各环节，说明相互影响",
  evaluated: "按标准比较方案，说明取舍",
  created: "提出新方案并说明设计原理",
};
export const levels = Object.keys(labels) as Level[];
export const levelName = (level: Level) => labels[level];
export const grade = (level: Level) => "L" + (levels.indexOf(level) + 1);
export const levelLabel = (level: Level) => grade(level) + " " + levelName(level);
export const oldLevel = (level: LegacyLevel) =>
  ({ mentioned: "提过", discussed: "探讨", applied: "应用", mastered: "熟练" })[level];
export const activityLabel = (activity: Activity | "mention" | "demonstrate") =>
  ({
    mention: "提及",
    demonstrate: "有表现",
    explore: "追问",
    conflict: "说法不同",
    forgotten: "自述遗忘",
  })[activity];
export function stateLabel(n: MapNode) {
  if (n.state === "fringe") return "关联词条";
  if (n.state === "reference") return "公共词条";
  if (n.legacy) return "旧版待核";
  return n.level ? levelLabel(n.level) : "仅助手提及";
}
