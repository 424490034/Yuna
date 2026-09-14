/**
 * discussIntentCore — 团队讨论意图判定纯核心（洋葱圈 Core 层）
 * 分析/点子/头脑风暴类请求在计划解析失败时降级为多专家并行讨论任务；
 * 明确交付/改动类信号命中则不降级
 */

/** 明确交付/改动类信号（命中则视为交付意图，不降级讨论） */
const DELIVERY_INTENT_PATTERNS: RegExp[] = [
  /帮我实现/,
  /实现一下/,
  /写一下/,
  /加上/,
  /修一下/,
  /开发/,
  /落地/,
  /原型/,
  /\bbuild\b/i,
  /\bimplement\b/i,
  /\bship\b/i,
  /\bfix\b/i,
  /\brefactor\b/i,
  /\badd\b/i,
];

/** 讨论类信号（思路/点子/创意/头脑风暴/方案对比/观点征询类请求） */
const DISCUSS_INTENT_PATTERNS: RegExp[] = [
  /思路/,
  /想法/,
  /建议/,
  /方向/,
  /点子/,
  /创意/,
  /头脑风暴/,
  /脑暴/,
  /brainstorm/i,
  /\bideas?\b/i,
  /\boptions?\b/i,
  /\bpros?\s+and\s+cons\b/i,
  /方案对比/,
  /帮我想想/,
  /你觉得/,
  /有什么好的/,
];

/**
 * 判定请求是否为讨论型意图（无明确交付物，适合多专家并行讨论降级）
 * 需同时满足：不含交付/改动类信号、含讨论类信号
 */
export function isDiscussIntentGoal(text: string): boolean {
  const t = text.trim();
  if (!t) {
    return false;
  }
  if (DELIVERY_INTENT_PATTERNS.some((re) => re.test(t))) {
    return false;
  }
  return DISCUSS_INTENT_PATTERNS.some((re) => re.test(t));
}
