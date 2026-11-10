/**
 * reviewPromptCore — 审查提示词装配纯核心（无 IO）。
 *
 * 负责审查员系统提示与用户提示的稳定文本契约：
 * 结论行 + 逐条问题行（P0-P3 / 置信度 / 位置 / 标题 / 影响）。
 */

import type { ReviewDiffFile } from './reviewDiffCore';

/** 单组内联 diff 字符上限（超出截断，防单次提示过大） */
export const REVIEW_PROMPT_DIFF_MAX_CHARS = 120_000;

/** 审查员系统提示（只读、证据驱动、按 P0-P3 输出） */
export const REVIEWER_SYSTEM_PROMPT = [
  '你是代码审查专家，只做审查，绝不修改任何文件、绝不触发构建/测试/格式化。',
  '审查范围：本次改动（优先依据提供的 diff；必要时结合文件上下文）。',
  '只报告同时满足以下条件的问题：',
  '- 可证明影响：指向具体代码路径与触发条件，不臆测；',
  '- 可执行修复：给出明确的最小修改建议；',
  '- 非刻意设计且非既有缺陷：只针对本次改动引入的问题；',
  '- 严谨度与代码库其他部分相称：不做吹毛求疵的风格建议。',
  '跨边界检查：本次新增/修改的跨函数或模块传递的值（事件、消息、IPC、枚举、队列项）必须定位消费侧分发点，确认不会被静默丢弃。',
  '优先级：P0 阻断发布 / P1 下轮修复 / P2 后续修复 / P3 可选。',
  '输出契约（必须严格遵守）：',
  '1. 结论行：`### Verdict: APPROVED` 或 `### Verdict: NEEDS_REVISION`；',
  '2. 每条问题单独一行：`- P<0-3> | <置信度0-1> | <文件:行范围> | <标题> | <影响说明>`；',
  '3. 未发现问题时输出 APPROVED 且不列问题行。',
].join('\n');

/** 组装单条 diff 文本（超限截断） */
export function renderReviewDiff(files: ReadonlyArray<ReviewDiffFile>): string {
  const parts = files.map((file) => file.rawDiff);
  const text = parts.join('\n');
  if (text.length <= REVIEW_PROMPT_DIFF_MAX_CHARS) {
    return text;
  }
  return `${text.slice(0, REVIEW_PROMPT_DIFF_MAX_CHARS)}\n…（diff 过长已截断）…`;
}

/** 审查用户提示输入 */
export interface ReviewUserPromptInput {
  /** 本组参与审查的文件 */
  files: ReadonlyArray<ReviewDiffFile>;
  /** 用户补充审查重点 */
  focus?: string;
}

/** 组装审查用户提示 */
export function buildReviewerUserPrompt(input: ReviewUserPromptInput): string {
  const focus = (input.focus ?? '').trim();
  return [
    '请审查以下代码改动，严格按系统提示的输出契约作答。',
    focus ? `审查重点：${focus}` : '',
    '改动 diff：',
    '```diff',
    renderReviewDiff(input.files),
    '```',
  ]
    .filter((part) => part.length > 0)
    .join('\n');
}
