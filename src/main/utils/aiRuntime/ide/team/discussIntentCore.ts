/**
 * discussIntentCore — 团队讨论意图判定纯核心（洋葱圈 Core 层）
 * 参考 Yuna 讨论型降级启发式：分析/评估/建议类请求在计划解析失败时降级为多专家讨论任务
 */

/** 明确交付/改动类信号（命中则视为交付意图，不降级讨论） */
const DELIVERY_INTENT_PATTERNS: RegExp[] = [
  /实现|开发|编写|编码|修复|重构|部署|创建|删除|改造|搭建|构建|上线|安装|配置/,
  /\b(implement|build|create|write|code|fix|refactor|deploy|delete|install|setup|develop)\b/i,
];

/** 讨论类信号（分析/观点/建议/调研类请求） */
const DISCUSS_INTENT_PATTERNS: RegExp[] = [
  /分析|评估|对比|比较|建议|思路|方案|优缺点|优劣|调研|探讨|梳理|解读|看法|怎么样|如何看|可行吗|值得吗|哪个好/,
  /\b(analyz|assess|evaluat|compare|review|opinion|thoughts|pros\s+and\s+cons|recommend)/i,
];

/** 讨论意图检测长度上限（超长视为复杂交付请求） */
const DISCUSS_INTENT_MAX_LENGTH = 500;

/**
 * 判定请求是否为讨论型意图（无明确交付物，适合多专家并行讨论降级）
 * 需同时满足：长度 ≤500、不含交付/改动类信号、含讨论类信号
 */
export function isDiscussIntentGoal(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > DISCUSS_INTENT_MAX_LENGTH) {
    return false;
  }
  if (DELIVERY_INTENT_PATTERNS.some((re) => re.test(t))) {
    return false;
  }
  return DISCUSS_INTENT_PATTERNS.some((re) => re.test(t));
}
