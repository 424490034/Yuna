/**
 * systemPromptGovernanceCore — system 提示上下文治理纯函数集
 * 技能索引渲染、段落级包含去重、溢出预算分类与告警块、usage 背书检测。
 * 纯函数无 IO：技能/规则清单由 Service 层动态扫描后喂入。
 */

import type { AgentPrepRule, AgentPrepSkill } from './agentMessagePrepCore';
import { computeCompactTokenLimit } from '../../../../../shared/ai/ideContextWindow';
import { truncateSkillDescription } from './skillDescriptionCore';
import { buildHintKey } from './skillRoutingHintCore';
import { SKILL_INDEX_POLICY, SkillsIndexOptions } from './skillIndexPolicy';

// info 预算/条目上限自 skillIndexPolicy（口径唯一真源）re-export，
// 保留原导出名以免破坏既有引用
export const SKILLS_INDEX_BUDGET_BYTES = SKILL_INDEX_POLICY.budgetBytes;
export const SKILLS_INDEX_MAX_ITEMS = SKILL_INDEX_POLICY.maxItems;
export type { SkillsIndexOptions };

/** 索引渲染明细：主索引块文本 + 被截断的尾部技能清单（W3 溢出补发数据源） */
export interface SkillsIndexRenderResult {
  /** 索引块文本；无技能或全部条目被护栏截除时为 null */
  block: string | null;
  /** 超条目上限/字节预算被截断的可见技能（按原顺序；主索引隐藏条目不列入） */
  omittedSkills: AgentPrepSkill[];
}

/**
 * 技能索引块明细渲染：与 renderSkillsIndexBlock 同逻辑，额外回传被截断的尾部技能清单。
 * 省略计数 = omittedSkills.length（逐字节等价），供溢出补发免二次渲染直取。
 * @param skills 技能清单（磁盘/插件/设置域合并结果）
 * @param options 索引预算/条数/描述上限（缺省走 SKILL_INDEX_POLICY 策略默认）
 * @returns 索引块文本与被截断的尾部可见技能清单
 */
export function renderSkillsIndexBlockDetailed(
  skills: AgentPrepSkill[],
  options: SkillsIndexOptions = {},
): SkillsIndexRenderResult {
  // info hide 技能不进模型清单：清单是模型可自主调用的技能面；
  // 隐藏技能经显式调用仍可 skill:// 寻址，由 handler 侧清单保留
  const visible = skills.filter((skill) => skill.hide !== true);
  if (visible.length === 0) {
    return { block: null, omittedSkills: [] };
  }
  const maxItems = options.maxItems ?? SKILL_INDEX_POLICY.maxItems;
  const budgetBytes = options.budgetBytes ?? SKILL_INDEX_POLICY.budgetBytes;
  // info 描述上限缺省走策略默认（原调用点字面量 80 已收敛进 SKILL_INDEX_POLICY）
  const descriptionCap = options.descriptionCap ?? SKILL_INDEX_POLICY.descriptionCap;
  const lines: string[] = [];
  const omittedSkills: AgentPrepSkill[] = [];
  let used = 0;
  for (const skill of visible) {
    if (lines.length >= maxItems) {
      omittedSkills.push(skill);
      continue;
    }
    // info description 折叠为单行（frontmatter 值可能含换行/制表符）；
    // 路由提示命中时以 hint 替代原描述（压缩结果已单行，仍走同一截断护栏兜底）；
    // hint 键与缓存一致：buildHintKey(展示名, 原描述)，无 hints 时不计算键零开销
    const hint = options.hints?.get(
      buildHintKey(skill.name || skill.slug, skill.description ?? ''),
    );
    const rawDesc = (hint ?? skill.description ?? '').replace(/\s+/g, ' ').trim();
    const cappedDesc =
      descriptionCap !== undefined && rawDesc.length > descriptionCap
        ? truncateSkillDescription(rawDesc, descriptionCap)
        : rawDesc;
    // info 读取入口统一 skill://（插件/工作区外技能模型无法 glob 定位，
    // skill:// 由协议 handler 按装配清单寻址，覆盖全部来源）
    const line = `- ${skill.slug}${cappedDesc ? `: ${cappedDesc}` : ''}`;
    const cost = Buffer.byteLength(line, 'utf8') + 1;
    if (used + cost > budgetBytes) {
      omittedSkills.push(skill);
      continue;
    }
    lines.push(line);
    used += cost;
  }
  if (lines.length === 0) {
    return { block: null, omittedSkills };
  }
  // info S8 契约句与蓝本逐字等价：Matching skill → MUST read `skill://<name>` first.
  const head = 'Matching skill → MUST read `skill://<name>` first.【可用技能】';
  // info 省略提示条数与截断清单严格一致（omittedSkills.length 即省略计数）
  const tail =
    omittedSkills.length > 0
      ? `\n…（其余 ${omittedSkills.length} 条技能省略，可用 read skill://<slug> 按名读取）`
      : '';
  return { block: `${[head, ...lines].join('\n')}${tail}`, omittedSkills };
}

/**
 * 技能索引块渲染（兼容包装）：等价于 renderSkillsIndexBlockDetailed().block，
 * 对外返回值逐字节不变；需要被截断清单的调用方（W3 溢出补发）改用明细版。
 * @param skills 技能清单（磁盘/插件/设置域合并结果）
 * @param options 索引预算/条数/描述上限（缺省走 SKILL_INDEX_POLICY 策略默认）
 * @returns 索引块文本；无技能或全部条目被护栏截除时为 null
 */
export function renderSkillsIndexBlock(
  skills: AgentPrepSkill[],
  options: SkillsIndexOptions = {},
): string | null {
  return renderSkillsIndexBlockDetailed(skills, options).block;
}

/** 围栏标记行检测（``` 或 ~~~ 开头切换围栏状态） */
function isFenceLine(line: string): boolean {
  return /^\s*(```|~~~)/.test(line);
}

/** 段落内行规范化（空白折叠 + trim）供精确比较 */
function normalizeBlockLine(line: string): string {
  return line.replace(/\s+/g, ' ').trim();
}

/**
 * 按空行分段并规范化：围栏代码块内空行不分段（防代码示例被拆段误判）；
 * 空输入返回空数组。供段落级包含判定消费。
 * @param source 待分段文本
 * @returns 规范化段落数组（每段内部行已空白折叠）
 */
export function splitComparablePromptBlocks(source: string | null | undefined): string[] {
  if (!source || !source.trim()) {
    return [];
  }
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];
  let current: string[] = [];
  let inFence = false;
  for (const line of lines) {
    if (isFenceLine(line)) {
      inFence = !inFence;
    }
    // info 非围栏区空行且当前段非空时分段（连续空行合并为一次分段）
    if (!inFence && line.trim() === '' && current.length > 0 && current[current.length - 1].trim() !== '') {
      const block = current.map(normalizeBlockLine).join('\n').trim();
      if (block) {
        blocks.push(block);
      }
      current = [];
      continue;
    }
    current.push(line);
  }
  const tail = current.map(normalizeBlockLine).join('\n').trim();
  if (tail) {
    blocks.push(tail);
  }
  return blocks;
}

/**
 * 连续子序列精确包含判定：ruleBlocks 逐段与 sourceBlocks 某连续窗口完全相等。
 * 段落顺序交错或仅部分重叠均不构成包含。
 * @param sourceBlocks 注入源的分段结果
 * @param ruleBlocks 规则正文的分段结果
 */
export function promptBlocksContain(sourceBlocks: string[], ruleBlocks: string[]): boolean {
  if (sourceBlocks.length === 0 || ruleBlocks.length === 0 || ruleBlocks.length > sourceBlocks.length) {
    return false;
  }
  for (let start = 0; start <= sourceBlocks.length - ruleBlocks.length; start += 1) {
    if (ruleBlocks.every((block, offset) => sourceBlocks[start + offset] === block)) {
      return true;
    }
  }
  return false;
}

/**
 * 追加块相对基准块的段级去重：基准为权威来源（先到），剔除追加块中与基准任一段落完全相同的段落，
 * 保留追加块独有段。用于系统提示词并列块（如 base 与 ide-core）的语义重复消除。
 * @param baseText 基准（权威）文本
 * @param appendText 追加文本
 * @returns 去重后的追加文本（全部被基准包含时为空串）
 */
export function dedupeAppendedBlocksAgainstBase(baseText: string, appendText: string): string {
  const baseBlocks = splitComparablePromptBlocks(baseText);
  const kept = splitComparablePromptBlocks(appendText).filter(
    (block) => !promptBlocksContain(baseBlocks, [block]),
  );
  return kept.join('\n\n');
}

/**
 * 恒注入规则去重（先到先得）：正文被外部注入源或先序已保留规则完整包含的规则剔除。
 * 部分重叠或段落交错不剔除（精确包含，非模糊去重）；空正文规则剔除。
 * @param rules 恒注入规则列表（调用方保证顺序即注入优先级）
 * @param externalSources 其他注入源正文（身份预设/既有系统提示已注入内容等）
 */
export function dedupeAlwaysApplyRulesWithSources(
  rules: AgentPrepRule[],
  externalSources: Array<string | null | undefined>,
): AgentPrepRule[] {
  if (rules.length === 0) {
    return [];
  }
  const kept: AgentPrepRule[] = [];
  const keptContents: Array<string | null | undefined> = [...externalSources];
  for (const rule of rules) {
    const blocks = splitComparablePromptBlocks(rule.content);
    if (blocks.length === 0) {
      continue;
    }
    if (keptContents.some((source) => promptBlocksContain(splitComparablePromptBlocks(source), blocks))) {
      continue;
    }
    kept.push(rule);
    keptContents.push(rule.content);
  }
  return kept;
}

/** system tokens 保守估算：字节数除 3 向上取整（中文多字节按 UTF-8 占用放大，宁高勿低） */
export function estimateSystemTokens(totalBytes: number): number {
  return Math.ceil(totalBytes / 3);
}

// ─── 装配层窗口预算（GAP-5：预防式逃逸「超限即死路」） ───

/** 死路公式：保留区常量（与 ideChatService compactHistoryForModelSend 的 incompressible 判定同源） */
const INCOMPRESSIBLE_RECENT_KEEP_TOKENS = 20_000;
/** 死路公式：摘要开销常量（同源） */
const INCOMPRESSIBLE_SUMMARY_OVERHEAD_TOKENS = 1_000;
/** system 段占「死路不可达前缀安全上限」的份额（余量留给工具定义，工具预算裁剪另步实施） */
const SYSTEM_PREFIX_SHARE_RATIO = 0.7;

/**
 * system 提示窗口派生 token 预算（装配层预防，逃逸超限死路）。
 *
 * 死路公式（compactHistoryForModelSend）：前缀 P + min(RECENT, 0.4·limit) + SUMMARY > limit 即不可压缩。
 * 反推「死路不可达」的前缀安全上限 P_safe = limit − min(RECENT, 0.4·limit) − SUMMARY；
 * 再取 system 应占份额（其余留给工具定义），使 system 段不至独占前缀。
 * limit 与死路判定同源（computeCompactTokenLimit 同参），预算恰好贴合阈值不至死路。
 *
 * @param contextWindowTokens 模型上下文窗口（缺省/非正数返回 undefined，调用方回退固定预算）
 * @param maxOutputTokens 输出上限（透传 computeCompactTokenLimit，与死路判定同参）
 * @returns system 段 token 预算；窗口未知时 undefined
 */
export function resolveSystemPromptTokenBudget(
  contextWindowTokens?: number,
  maxOutputTokens?: number,
): number | undefined {
  if (!contextWindowTokens || contextWindowTokens <= 0) {
    return undefined;
  }
  const limit = computeCompactTokenLimit(contextWindowTokens, maxOutputTokens);
  const recent = Math.min(INCOMPRESSIBLE_RECENT_KEEP_TOKENS, Math.floor(limit * 0.4));
  const prefixSafe = Math.max(0, limit - recent - INCOMPRESSIBLE_SUMMARY_OVERHEAD_TOKENS);
  return Math.max(0, Math.floor(prefixSafe * SYSTEM_PREFIX_SHARE_RATIO));
}

/** system token 预算 → 字节预算（estimateSystemTokens 的逆；字节/3 口径） */
export function systemTokenBudgetToBytes(tokenBudget: number): number {
  return tokenBudget * 3;
}

/** 预算告警比例阈值（预留对话历史与输出空间） */
export const CONTEXT_BUDGET_WARN_RATIO = 0.6;

/**
 * system 预算分类：ok=低于告警比例；warn=超告警比例未超窗；over=超窗；unknown=窗口未知跳过检测。
 * @param estimatedTokens system 估算 tokens
 * @param windowTokens 模型上下文窗口（未知/null/0 跳过）
 */
export function classifySystemBudget(
  estimatedTokens: number,
  windowTokens: number | null | undefined,
): 'ok' | 'warn' | 'over' | 'unknown' {
  if (!windowTokens || windowTokens <= 0) {
    return 'unknown';
  }
  if (estimatedTokens > windowTokens) {
    return 'over';
  }
  return estimatedTokens > windowTokens * CONTEXT_BUDGET_WARN_RATIO ? 'warn' : 'ok';
}

/**
 * 模型侧受限上下文告警块（模型可感知自身处于受限/降级上下文）。
 * @param level warn=接近窗口；over=超窗已降级
 */
export function buildContextBudgetNotice(level: 'warn' | 'over'): string {
  if (level === 'warn') {
    return '<system-notice>当前 system 提示已接近模型上下文窗口的 60%。规则与技能细节可能已按需索引化：执行相关领域任务前，先用 read_file 读取索引中列出的规则/技能文件全文，再继续。</system-notice>';
  }
  return '<system-notice>当前 system 提示已超出模型上下文窗口。已自动降级注入：恒注入规则与次要块已转为索引或省略。请基于当前可见核心指令谨慎执行，相关细节用 read_file 按需读取，并向用户建议切换更大窗口的模型。</system-notice>';
}

/**
 * usage 背书溢出检测：provider 回报的输入侧 token 总量超已知窗口即权威溢出。
 * 窗口未知或非正数时不判定（防误报）。
 * @param usage 响应 usage（input 必填，cacheRead/cacheWrite 可选）
 * @param windowTokens 模型上下文窗口
 */
export function isUsageBackedOverflow(
  usage: { input: number; cacheRead?: number; cacheWrite?: number },
  windowTokens: number | null | undefined,
): boolean {
  if (!windowTokens || windowTokens <= 0) {
    return false;
  }
  const total = (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
  return total > windowTokens;
}

// ─── 尾部 project-context 块与 system 缓存断点 ───

/** 尾部 project-context 块起始标记（cwd 派生内容统一并入该唯一块） */
export const PROJECT_CONTEXT_TAG = 'project-context';

/** 动态块识别：project-context 或 memories（用于定位 system 缓存断点） */
const DYNAMIC_BLOCK_TAG_RE = new RegExp(`<\\s*(?:${PROJECT_CONTEXT_TAG}|memories)\\b`, 'i');

/**
 * 尾部 project-context 块合并：把全部 cwd 派生段落并入唯一尾部块，块内以空行分隔。
 * 段落全部为空/空白时返回 null 不注入（避免产生空块破坏缓存前缀稳定性）。
 * @param sections cwd 派生段落（workstation 数据、context 文件、目录指针、工作区树等）
 * @returns 形如 `<project-context>…</project-context>` 的唯一尾部块；无内容时为 null
 */
export function buildProjectContextFooterBlock(
  sections: readonly (string | null | undefined)[],
): string | null {
  const parts = sections.map((section) => (section ?? '').trim()).filter((part) => part.length > 0);
  if (parts.length === 0) {
    return null;
  }
  return [`<${PROJECT_CONTEXT_TAG}>`, ...parts, `</${PROJECT_CONTEXT_TAG}>`].join('\n');
}

/**
 * system 缓存断点下标：落在首个 project-context（或 memories）块之前的最后一块。
 * 同一 agent 在不同目录（如每个任务一个 worktree）共享该静态前缀，命中提供方前缀缓存。
 * 无此类动态块时落在最后一块；空数组返回 -1。
 * @param blocks system 提示块数组（按序）
 */
export function resolveSystemCacheBreakpointIndex(blocks: readonly string[]): number {
  if (blocks.length === 0) {
    return -1;
  }
  const firstDynamic = blocks.findIndex((block) => DYNAMIC_BLOCK_TAG_RE.test(block));
  // info 首个动态块之前的最后一块即断点；动态块位于首块时无静态前缀，回落最后一块
  return firstDynamic > 0 ? firstDynamic - 1 : blocks.length - 1;
}
