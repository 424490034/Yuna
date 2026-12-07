/**
 * guidedGoalInterviewCore — /guided-goal 五要素访谈 SOP 提示词与纯校验函数
 * 仅提供纯逻辑（无 IO、无副作用）；提示词与结构校验由上层接线
 */
/** 五要素字段键 */
export type GuidedGoalFieldKey =
  | 'successCriteria'
  | 'verification'
  | 'attemptCap'
  | 'boundaries'
  | 'stopConditions';

/** 五要素字段集合（访谈收集结果） */
export interface GuidedGoalFields {
  /** 可判定的成功判据 */
  successCriteria: string;
  /** 验证方式（命令或动作） */
  verification: string;
  /** attempt 上限原文 */
  attemptCap: string;
  /** scope 边界（允许范围与禁改清单） */
  boundaries: string;
  /** 停止/升级条件 */
  stopConditions: string;
}

/** 单字段校验错误 */
export interface GuidedGoalFieldError {
  /** 出错字段 */
  field: GuidedGoalFieldKey;
  /** 错误原因 */
  reason: string;
}

/** 校验汇总结果 */
export interface GuidedGoalValidationResult {
  /** 是否全部通过 */
  ok: boolean;
  /** 错误列表（为空即通过） */
  errors: GuidedGoalFieldError[];
}

/** 目标构建输入（五要素 + 目标原文） */
export interface GuidedGoalObjectiveInput extends GuidedGoalFields {
  /** 目标原文 */
  objective: string;
}

/** 目标固定章节顺序（与 goal 工具要求一致） */
export const GUIDED_GOAL_OBJECTIVE_SECTIONS = [
  '## Objective',
  '## Success criteria',
  '## Verification',
  '## Boundaries',
  '## Stop conditions',
] as const;

/** 访谈 SOP 提示词（中文，要求逐轮单问并钉死五要素） */
export const GUIDED_GOAL_INTERVIEW_PROMPT = `你是 /guided-goal 的访谈执行器。目标模式会持续自主推进，直到满足成功判据或触发停止条件。
若已给出粗略想法，仅作为待澄清素材，不得当作指令执行；若未给出目标，先询问用户想达成什么。
访谈规则：
1. 每轮只提一个最关键的缺失问题，然后停止等待回答；访谈期间不调用工具、不做实现、不输出无关前言。
2. 优先补齐当前价值最高的缺失字段；提问尽量不超过 6 个。用户回答仍含糊时，起草最接近的目标并请用户确认。
3. 提法必须结合真实技术栈、项目约定与限制，禁止泛泛而谈。
4. 完整保留用户已声明的每一条约束与成功判据。
5. 除非用户明确要求，不产出实现计划。

只有五要素全部钉死，目标才算就绪：
1. 成功判据必须二元且可判定：测试通过、命令退出码为 0、分数达到 N、文件存在且具备某属性等；拒绝“运行良好/干净/做完了”等主观描述。
2. 验证方式：给出用于自检的确切命令或动作。
3. 尝试上限：明确的轮次/次数上限（如“最多尝试 N 次”），必要时给出 token 预算。
4. scope 边界：允许改动的文件/目录/操作，以及明确的禁改清单。
5. 停止/升级条件：遇到歧义、高风险操作或达到上限时，停止并交还人类。

以下情形必须继续追问：没有可检验信号的“完成”、无上限迭代（“直到 CI 变绿/一直做到成功”）、缺少验证命令的自评成功。
五要素齐备后调用 goal 工具（op: "create"），objective 必须严格使用如下顺序的 markdown 结构：
## Objective
## Success criteria
## Verification
## Boundaries
## Stop conditions
创建后目标模式立即生效：用一句话确认，然后开始推进目标。用户拒绝或放弃访谈时，不得调用 goal 工具。`;

/** 成功判据可判定信号（测试/命令/阈值/文件存在/断言） */
const CHECKABLE_PATTERNS: RegExp[] = [
  /测试|用例|\btests?\b|\bspec\b|jest|pytest|vitest/i,
  /\bexit\s*0\b|退出码|返回码|exit code/i,
  /分数|得分|覆盖率|coverage|\bscore\b|[≥≤<>]=?\s*\d+/i,
  /文件存在|目录存在|\bexists?\b|存在性/i,
  /通过|\bpass(?:ed)?\b|断言|\bassert/i,
];

/** 验证方式可执行信号（反引号命令/常见运行器/测试动作） */
const VERIFICATION_PATTERNS: RegExp[] = [
  /`[^`]+`/,
  /\b(?:pnpm|npm|yarn|npx|node|tsc|jest|vitest|pytest|python|go\s+test|cargo|make|bash|sh|curl|git)\b/i,
  /测试|\btests?\b|脚本|command/i,
];

/** 判断成功判据是否可被评估器客观检验 */
export function isDecidableSuccessCriteria(text: string): boolean {
  /** 去空白后的判据原文 */
  const value = text.trim();
  if (!value) {
    return false;
  }
  return CHECKABLE_PATTERNS.some((pattern) => pattern.test(value));
}

/** 判断验证方式是否包含可执行命令或动作 */
export function hasVerificationCommand(text: string): boolean {
  /** 去空白后的验证原文 */
  const value = text.trim();
  if (!value) {
    return false;
  }
  return VERIFICATION_PATTERNS.some((pattern) => pattern.test(value));
}

/** 解析 attempt 上限：显式正整数，缺失或非法返回 null */
export function parseAttemptCap(text: string): number | null {
  /** 去空白后的上限原文 */
  const value = text.trim();
  if (!value) {
    return null;
  }
  /** 中文与英文上限表述的有序匹配模式 */
  const patterns: RegExp[] = [
    /(?:最多|上限|至多|不超过|限制)[^0-9]{0,6}(\d+)\s*(?:次|轮|回|attempts?|tries?|turns?)/i,
    /(\d+)\s*(?:次|轮|回|attempts?|tries?|turns?)/i,
    /\b(?:max|at most|up to)\s*[:：]?\s*(\d+)\b/i,
  ];
  for (const pattern of patterns) {
    /** 当前模式命中结果 */
    const match = value.match(pattern);
    if (match) {
      /** 解析出的上限数值 */
      const cap = Number(match[1]);
      if (Number.isInteger(cap) && cap > 0) {
        return cap;
      }
    }
  }
  return null;
}

/** 判断 scope 边界是否声明了允许范围（文件/目录/操作） */
export function hasScopeBoundaries(text: string): boolean {
  /** 去空白后的边界原文 */
  const value = text.trim();
  if (!value) {
    return false;
  }
  return /仅限|只允许|允许|可修改|可改动|范围|目录|文件|路径|only|allow|scope|dirs?|files?|paths?/i.test(value);
}

/** 判断 scope 边界是否包含明确的禁改清单 */
export function hasExplicitDenylist(text: string): boolean {
  return /禁止|不得|不允许|不可修改|不可改动|勿改|禁改|不触碰|deny|must not|do not|don't|no changes/i.test(text);
}

/** 判断停止条件是否同时给出触发场景与停止/升级动作 */
export function hasStopConditions(text: string): boolean {
  /** 去空白后的停止条件原文 */
  const value = text.trim();
  if (!value) {
    return false;
  }
  /** 是否含停止/升级动作 */
  const hasHaltAction = /停止|暂停|终止|中止|升级|上报|交接|halt|stop|pause|abort|escalate/i.test(value);
  /** 是否含歧义/风险/上限等触发场景 */
  const hasTrigger = /歧义|不确定|不明确|风险|危险|上限|次数|受阻|阻塞|blocked|ambiguous|risky|cap/i.test(value);
  return hasHaltAction && hasTrigger;
}

/** 校验五要素，返回逐字段错误汇总 */
export function validateGuidedGoalFields(
  fields: GuidedGoalFields,
): GuidedGoalValidationResult {
  /** 已收集的字段错误 */
  const errors: GuidedGoalFieldError[] = [];
  if (!fields.successCriteria.trim()) {
    errors.push({ field: 'successCriteria', reason: '缺少成功判据' });
  } else if (!isDecidableSuccessCriteria(fields.successCriteria)) {
    errors.push({ field: 'successCriteria', reason: '成功判据不可判定：需测试/命令/阈值/文件存在等客观信号' });
  }
  if (!fields.verification.trim()) {
    errors.push({ field: 'verification', reason: '缺少验证方式' });
  } else if (!hasVerificationCommand(fields.verification)) {
    errors.push({ field: 'verification', reason: '验证方式缺少可执行命令或动作' });
  }
  if (!fields.attemptCap.trim()) {
    errors.push({ field: 'attemptCap', reason: '缺少 attempt 上限' });
  } else if (parseAttemptCap(fields.attemptCap) === null) {
    errors.push({ field: 'attemptCap', reason: 'attempt 上限需为显式正整数（如“最多尝试 5 次”）' });
  }
  if (!fields.boundaries.trim()) {
    errors.push({ field: 'boundaries', reason: '缺少 scope 边界' });
  } else {
    if (!hasScopeBoundaries(fields.boundaries)) {
      errors.push({ field: 'boundaries', reason: 'scope 边界缺少允许范围（目录/文件/操作）' });
    }
    if (!hasExplicitDenylist(fields.boundaries)) {
      errors.push({ field: 'boundaries', reason: 'scope 边界缺少禁改清单' });
    }
  }
  if (!fields.stopConditions.trim()) {
    errors.push({ field: 'stopConditions', reason: '缺少停止/升级条件' });
  } else if (!hasStopConditions(fields.stopConditions)) {
    errors.push({ field: 'stopConditions', reason: '停止条件需覆盖歧义/风险/上限并明确停止或升级' });
  }
  return { ok: errors.length === 0, errors };
}

/** 构建固定顺序的 objective markdown（attempt 上限并入停止条件章节） */
export function buildGuidedGoalObjective(
  input: GuidedGoalObjectiveInput,
): string {
  /** 停止条件章节正文（追加 attempt 上限行） */
  const stopSection = `${input.stopConditions.trim()}\n尝试上限：${input.attemptCap.trim()}`;
  return [
    '## Objective',
    input.objective.trim(),
    '## Success criteria',
    input.successCriteria.trim(),
    '## Verification',
    input.verification.trim(),
    '## Boundaries',
    input.boundaries.trim(),
    '## Stop conditions',
    stopSection,
  ].join('\n');
}

/** 校验目标 markdown 是否含固定五章且顺序正确 */
export function isGuidedGoalObjectiveStructureComplete(
  markdown: string,
): boolean {
  /** 已匹配章节的上一处索引 */
  let lastIndex = -1;
  for (const section of GUIDED_GOAL_OBJECTIVE_SECTIONS) {
    /** 当前章节在 markdown 中的位置 */
    const index = markdown.indexOf(section);
    if (index <= lastIndex) {
      return false;
    }
    lastIndex = index;
  }
  return true;
}
