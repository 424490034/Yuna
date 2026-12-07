/**
 * 决策记忆巩固纯核
 * 维护 architecture/product/style 三份决策文件（全量重写）；记忆由摩擦挣得（回归/微妙/重复），
 * 每条要点须通过具体化测试且只归属唯一文件，硬性行预算按上限裁剪。零 IO、零模型调用。
 */

/** 三份决策文件的键名（固定集合，顺序稳定） */
export const DECISION_CONSOLIDATE_FILES = ['architecture', 'product', 'style'] as const;

/** 决策文件键名类型 */
export type DecisionConsolidateFileKey = (typeof DECISION_CONSOLIDATE_FILES)[number];

/** 单文件默认行预算（上限而非目标） */
export const DEFAULT_DECISION_FILE_MAX_LINES = 200;

/** 三份决策文件的完整内容 */
export interface DecisionConsolidateFiles {
  /** 结构/运行时决策 */ architecture: string;
  /** 产品行为/范围/命名决策 */ product: string;
  /** 视觉/文案/语气决策 */ style: string;
}
/** 提示词构建选项 */
export interface DecisionConsolidatePromptOptions {
  /** 单文件行预算（缺省 200） */ maxFileLines?: number;
}
/** 用户提示构建入参 */
export interface DecisionConsolidateInputPromptParams {
  /** 当前三份文件内容 */ currentFiles: DecisionConsolidateFiles;
  /** 项目文档摘要（其中已覆盖的内容需排除） */ projectDocs: string;
  /** 队列中的决策 delta（按会话分组、最旧会话在前） */ sessions: string;
}
/** 行预算裁剪结果 */
export interface DecisionLineBudgetResult {
  /** 裁剪后正文 */ text: string;
  /** 实际行数 */ lineCount: number;
  /** 是否发生裁剪 */ trimmed: boolean;
}
/** 巩固计划（模型输出的规范化结果） */
export interface DecisionConsolidatePlan {
  /** 三份文件规范内容 */ files: DecisionConsolidateFiles;
  /** 各文件行数 */ lineCounts: Record<DecisionConsolidateFileKey, number>;
  /** 触发行预算裁剪的文件 */ trimmedFiles: DecisionConsolidateFileKey[];
}
/** 解析成功结果 */
export interface DecisionConsolidateParseSuccess {
  /** 成功标记 */ ok: true;
  /** 巩固计划 */ plan: DecisionConsolidatePlan;
  /** 非致命告警 */ warnings: string[];
}
/** 解析失败结果 */
export interface DecisionConsolidateParseFailure {
  /** 失败标记 */ ok: false;
  /** 失败原因 */ reason: 'invalid-json' | 'invalid-shape';
  /** 失败细节 */ detail: string;
}
/** 解析结果 */
export type DecisionConsolidateParseResult = DecisionConsolidateParseSuccess | DecisionConsolidateParseFailure;
/** 单文件合并入参（可直接交给写盘层） */
export interface DecisionFileMergeInput {
  /** 文件键名 */ key: DecisionConsolidateFileKey;
  /** 文件名 */ filename: string;
  /** 完整文件内容 */ content: string;
  /** 行数 */ lineCount: number;
}
/** 单一归属冲突记录 */
export interface DecisionSingleHomeConflict {
  /** 归一化后的要点正文 */ bullet: string;
  /** 同时出现该要点的文件 */ files: DecisionConsolidateFileKey[];
}

/** 构建决策巩固 system 提示（中文） */
export function buildDecisionConsolidateSystemPrompt(
  options: DecisionConsolidatePromptOptions = {},
): string {
  const maxFileLines = Math.max(1, options.maxFileLines ?? DEFAULT_DECISION_FILE_MAX_LINES);
  return [
    '你是项目决策记忆巩固器，维护 architecture.md、product.md、style.md 三份项目决策文件。',
    '这些文件会注入编码代理上下文：每一行都消耗注意力，错误的一行会导致错误行为。',
    '只输出一个 JSON 对象（禁止解释性文字或代码块标记）：{"architecture": string, "product": string, "style": string}。',
    '每个字段是该文件的完整最终内容（全量重写，不是补丁）。',
    '',
    '## 准入法则：记忆由摩擦挣得，而非决策存在',
    '仅当决策血缘满足以下至少一项才可写入：1) 回归：曾稳定的行为发生过破坏或漂移（一次观测即可）；2) 微妙：仅看代码无法看出的规则——隐形不变量、跨组件约定、“A 与 B 不同”的区分、代码无法自述的观感意图；3) 重复：跨会话两次及以上纠正触碰，或明确反转且被否决的替代方案仍是活的诱惑。',
    '一次性决策且实现后再未出错的不算记忆——代码已经体现它，存储单次交换的细节是错误记忆的源头。拿不准就省略。',
    '',
    '## 具体化测试',
    '每条要点都必须能改变新代理的行为。模糊表述（如“提供可配置、与既有兼容的交互”）不改变任何行为，属删除级；具体表述（如“状态栏：powerline 分段、右侧实边、向内左三角、不加粗、耗时≤3字符”）才能保留。',
    '细节上下限 = 实际被纠正的内容：只出现过一次的细节不要固化，反复被纠正的具体点不要抽象掉。',
    '',
    '## 单一归属',
    '每个决策只放一个文件：architecture.md——结构/运行时决策（组件边界、选定抽象、协议/存储方向、带理由的“X 而非 Y”）；product.md——产品行为、交互、默认值、范围、命名/术语、工作流；style.md——视觉/审美语言、展示与排版约定、文案/语气。',
    '',
    '## 硬性排除',
    '已被项目文档摘要覆盖的内容；不属于项目决策的全局用户偏好（语言偏好、通用工程哲学、提交习惯）；当前任务状态（进行中的 bug、进度、计划、TODO、“暂时”）；文件路径、行号、函数/类型名、提交/issue id（产品组件词汇允许）。',
    '',
    '## 更新语义',
    `最新优先：后出现的 delta 若与已采纳要点矛盾则替换；只有当被否决方案仍是活的诱惑时才记录被取代方向。跨会话同主题合并为一条；重复触碰只增强准入不增加长度。保留仍有效的既有要点（维护活文档，不是从零重写）。用简短的 ## 领域分节组织，尽量一行一条。硬预算：每个文件最多 ${maxFileLines} 行——上限而非目标，几乎为空或空文件是诚实可接受的结果。去时间性：每条要点都是无时态规范陈述，禁止“用户想要”“目前”“现在”“修复了”“回归了”“最近”。允许以简短摩擦标记（如“（反复回归）”）收尾强化，但请少用。`,
  ].join('\n');
}

/** 构建决策巩固用户提示（当前文件 + 文档摘要 + 待合并 delta） */
export function buildDecisionConsolidateInputPrompt(
  params: DecisionConsolidateInputPromptParams,
): string {
  const fileBlocks = DECISION_CONSOLIDATE_FILES.map((key) => `<${key}.md>\n${params.currentFiles[key]}\n</${key}.md>`);
  return [
    '## 当前记忆文件',
    ...fileBlocks,
    '',
    '## 项目文档摘要（已记录——排除其中覆盖的任何内容）',
    '<project-docs>',
    params.projectDocs,
    '</project-docs>',
    '',
    '## 队列中的决策 delta（按会话分组，最旧会话在前）',
    params.sessions,
    '',
    '按准入法则应用队列 delta，并输出包含三份完整文件的 JSON 对象。',
  ].join('\n');
}

/** 按行预算裁剪正文（保留前若干行，去掉首尾空行；空文件如实返回 0 行） */
export function applyDecisionLineBudget(text: string, maxLines: number): DecisionLineBudgetResult {
  const limit = Math.max(0, Math.floor(maxLines));
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  while (lines.length > 0 && lines[0].trim().length === 0) {
    lines.shift();
  }
  while (lines.length > 0 && lines[lines.length - 1].trim().length === 0) {
    lines.pop();
  }
  if (lines.length > limit) {
    return { text: lines.slice(0, limit).join('\n'), lineCount: limit, trimmed: true };
  }
  return { text: lines.join('\n'), lineCount: lines.length, trimmed: false };
}

/** 去除代码块包裹 */
function stripCodeFence(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

/** JSON 解析结果 */
type JsonParseOutcome = { ok: true; value: unknown } | { ok: false };
/** 解析 JSON 值（失败不抛出） */
function parseJsonValue(text: string): JsonParseOutcome {
  if (!text) {
    return { ok: false };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return { ok: true, value: parsed };
  } catch {
    return { ok: false };
  }
}

/** 解析模型输出为巩固计划（严格 JSON，缺省字段按空文件处理） */
export function parseDecisionConsolidateOutput(
  output: string,
  options: DecisionConsolidatePromptOptions = {},
): DecisionConsolidateParseResult {
  const maxFileLines = Math.max(1, options.maxFileLines ?? DEFAULT_DECISION_FILE_MAX_LINES);
  const parsed = parseJsonValue(stripCodeFence(output));
  if (!parsed.ok) {
    return { ok: false, reason: 'invalid-json', detail: '模型输出不是合法 JSON' };
  }
  const value = parsed.value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'invalid-shape', detail: '模型输出不是 JSON 对象' };
  }
  const record = value as Record<string, unknown>;
  const presentKeys = DECISION_CONSOLIDATE_FILES.filter((key) => key in record);
  if (presentKeys.length === 0) {
    return { ok: false, reason: 'invalid-shape', detail: '模型输出缺少三份决策文件字段' };
  }
  const files: DecisionConsolidateFiles = { architecture: '', product: '', style: '' };
  const lineCounts: Record<DecisionConsolidateFileKey, number> = { architecture: 0, product: 0, style: 0 };
  const trimmedFiles: DecisionConsolidateFileKey[] = [];
  const warnings: string[] = [];
  for (const key of DECISION_CONSOLIDATE_FILES) {
    const raw = record[key];
    let content = '';
    if (typeof raw === 'string') {
      content = raw;
    } else if (raw !== undefined) {
      warnings.push(`${key} 字段不是字符串，已按空文件处理`);
    }
    const budget = applyDecisionLineBudget(content, maxFileLines);
    files[key] = budget.text;
    lineCounts[key] = budget.lineCount;
    if (budget.trimmed) {
      trimmedFiles.push(key);
    }
  }
  return { ok: true, plan: { files, lineCounts, trimmedFiles }, warnings };
}

/** 提取 markdown 列表要点（`- ` / `* ` 开头，空白归一化） */
function extractDecisionBullets(text: string): string[] {
  const bullets: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const matched = /^\s*[-*]\s+(.+)$/.exec(raw);
    if (!matched) {
      continue;
    }
    const bullet = matched[1].replace(/\s+/g, ' ').trim();
    if (bullet) {
      bullets.push(bullet);
    }
  }
  return bullets;
}

/** 检测单一归属冲突（同一要点出现在多个文件；无冲突返回空数组） */
export function detectDecisionSingleHomeConflicts(
  files: DecisionConsolidateFiles,
): DecisionSingleHomeConflict[] {
  const owners = new Map<string, Set<DecisionConsolidateFileKey>>();
  for (const key of DECISION_CONSOLIDATE_FILES) {
    for (const bullet of extractDecisionBullets(files[key])) {
      const set = owners.get(bullet) ?? new Set<DecisionConsolidateFileKey>();
      set.add(key);
      owners.set(bullet, set);
    }
  }
  const conflicts: DecisionSingleHomeConflict[] = [];
  for (const [bullet, set] of owners) {
    if (set.size > 1) {
      conflicts.push({ bullet, files: DECISION_CONSOLIDATE_FILES.filter((key) => set.has(key)) });
    }
  }
  return conflicts;
}

/** 把巩固计划转换为逐文件合并入参（filename 为 `<key>.md`） */
export function buildDecisionFileMergeInputs(
  plan: DecisionConsolidatePlan,
): DecisionFileMergeInput[] {
  return DECISION_CONSOLIDATE_FILES.map((key) => ({
    key,
    filename: `${key}.md`,
    content: plan.files[key],
    lineCount: plan.lineCounts[key],
  }));
}
