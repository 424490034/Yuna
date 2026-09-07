/**
 * simpleGoalCore — 团队简单目标短路判定纯核心（洋葱圈 Core 层）
 * 参考 Yuna simpleGoalDetector 启发式：明显单轮单动作的请求跳过完整 Planning
 */

/** 指示需要多专家协作的复杂度信号正则 */
const COMPLEXITY_PATTERNS: RegExp[] = [
  // 显式顺序（英/中）
  /\bfirst\b.{3,60}\bthen\b/i,
  /\bstep\s*\d/i,
  /\bphase\s*\d/i,
  /\bstage\s*\d/i,
  /^\s*\d+[.)]/m,
  /先.{1,30}再/,
  /第[一二三四五六七八九十\d]步/,

  // 协调语言
  /\bcollaborat(?:e|ing)\b\s+(?:with|on|to)\b/i,
  /\bcoordinat(?:e|ing)\b\s+(?:with|on|across|between|the\s+(?:team|agents?|workers?|effort|work))\b/i,
  /\breview\s+each\s+other/i,
  /\bwork\s+together\b/i,
  /一起.{0,10}(?:协作|合作|完成|做)/,
  /协作.{0,10}(?:完成|做)/,

  // 并行执行
  /\bin\s+parallel\b/i,
  /\bconcurrently\b/i,
  /\bat\s+the\s+same\s+time\b/i,
  /同时.{0,10}(?:做|进行|执行|完成)/,
  /并行.{0,10}(?:做|进行|执行|完成)/,

  // 多交付物连词
  /\b(?:build|create|implement|design|write|develop)\b.{5,80}\b(?:and|then)\b.{5,80}\b(?:build|create|implement|design|write|develop|test|review|deploy)\b/i,
  /\b(?:build|create|implement|design|write|develop)\b.{0,30}\b(?:and|then)\b.{0,30}\b(?:build|create|implement|design|write|develop|test|review|deploy)\b/i,
];

/** 简单目标最大长度（超长视为复杂请求） */
const SIMPLE_GOAL_MAX_LENGTH = 200;

/**
 * 判定目标是否简单到可短路（lead 直答，跳过 Planning/拆分/审批全流程）
 * 需同时满足：长度 ≤200 且不命中任何复杂度模式
 */
export function isSimpleGoal(goal: string): boolean {
  if (goal.length > SIMPLE_GOAL_MAX_LENGTH) {
    return false;
  }
  return !COMPLEXITY_PATTERNS.some((re) => re.test(goal));
}
