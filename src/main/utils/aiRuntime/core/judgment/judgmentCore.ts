/**
 * judgmentCore — 统一判官纯核心（洋葱圈 Core 层）
 *
 * 三处判官消费方（auto-thinking 难度分类 / 意外停判定 / 续跑判定）共用的
 * 输入规范化与输出 schema 校验：输入 trim + 超长截断；输出按「枚举 + 等价写法 +
 * 概率阈值」校验归一，空白/越界/无法解析统一归一为非法结论。
 * 纯函数零运行时依赖，供判官 runner 与各消费方共享。
 */

/** 概率型回答默认阈值（≥ 阈值折算为正例） */
export const JUDGE_PROBABILITY_THRESHOLD = 0.5;

/** 输入截断省略标记（与 auto-thinking 分类器既有截断口径一致） */
export const JUDGE_TRUNCATION_SUFFIX = '\n…（超长部分已省略）';

/** 概率型回答特征（优先于分词枚举匹配，避免小数被拆成首 token） */
const JUDGE_PROBABILITY_PATTERN = /\b(0?\.\d+|1\.0+|0|1)\b/;

/** 回答分词分隔符（空白与常见标点） */
const JUDGE_TOKEN_SPLIT = /[\s,.;:!?]+/;

/** 判官回答 schema：合法枚举 + 等价写法 + 概率阈值 */
export interface JudgeAnswerSchema {
  /** 合法枚举值（小写比较；双选项时正例在前，概率 ≥ 阈值映射首项，否则映射次项） */
  options: readonly string[];
  /** 等价写法（小写别名）→ 规范枚举值 */
  aliases?: Readonly<Record<string, string>>;
  /** 概率阈值（缺省取 JUDGE_PROBABILITY_THRESHOLD） */
  probabilityThreshold?: number;
}

/** 判官回答校验结论：命中枚举 / 概率值 / 非法（空白、越界、无法解析） */
export type JudgeAnswerVerdict =
  | { kind: 'match'; value: string }
  | { kind: 'probability'; value: number }
  | { kind: 'invalid' };

/**
 * 输入规范化：trim 后按上限截断（防历史内容超预算送审）。
 *
 * @param text 原始输入
 * @param maxChars 截断上限
 * @returns 规范化输入
 */
export function normalizeJudgeInput(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  return trimmed.slice(0, maxChars) + JUDGE_TRUNCATION_SUFFIX;
}

/**
 * 输出 schema 校验：空白 → 非法；概率特征 → 概率值；首 token 命中枚举/别名 → 规范枚举；
 * 越界枚举与无法解析 → 非法。概率特征优先于分词（与既有判官解析口径一致）。
 *
 * @param raw 模型原始输出
 * @param schema 回答 schema
 * @returns 校验结论
 */
export function validateJudgeAnswer(raw: string, schema: JudgeAnswerSchema): JudgeAnswerVerdict {
  const text = raw.trim().toLowerCase();
  if (!text) {
    return { kind: 'invalid' };
  }
  const probability = text.match(JUDGE_PROBABILITY_PATTERN);
  if (probability) {
    const value = Number(probability[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 1) {
      return { kind: 'probability', value };
    }
  }
  const first = text.split(JUDGE_TOKEN_SPLIT).filter(Boolean)[0] ?? '';
  if (schema.options.includes(first)) {
    return { kind: 'match', value: first };
  }
  const alias = schema.aliases?.[first];
  if (alias !== undefined && schema.options.includes(alias)) {
    return { kind: 'match', value: alias };
  }
  return { kind: 'invalid' };
}

/**
 * 按 schema 解析为规范枚举值：概率按阈值折算到正/负例（仅双选项 schema 可折算），
 * 非法与无法折算返回 undefined（调用方按「未判定」处理）。
 *
 * @param raw 模型原始输出
 * @param schema 回答 schema
 * @returns 规范枚举值或 undefined
 */
export function resolveJudgeAnswer(raw: string, schema: JudgeAnswerSchema): string | undefined {
  const verdict = validateJudgeAnswer(raw, schema);
  if (verdict.kind === 'match') {
    return verdict.value;
  }
  if (verdict.kind === 'probability' && schema.options.length === 2) {
    const threshold = schema.probabilityThreshold ?? JUDGE_PROBABILITY_THRESHOLD;
    return verdict.value >= threshold ? schema.options[0] : schema.options[1];
  }
  return undefined;
}
