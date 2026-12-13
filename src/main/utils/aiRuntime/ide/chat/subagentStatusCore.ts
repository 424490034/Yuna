/**
 * subagentStatusCore — 子代理轻量完成契约纯核心
 *
 * 子代理系统提示要求末行输出 `[status: done|partial|blocked]`；主进程解析为结构化态，
 * 在把子代理结果回灌主模型时前置一行机器可读状态，供主模型判断是否需要 resume/续推。
 * 不改变子代理文本输出契约（仅追加/解析约定行），零运行时依赖。
 */

/** 子代理完成状态（轻量三态） */
export type SubagentResultStatus = 'done' | 'partial' | 'blocked';

/** 子代理自动重试进行态（运行行展示数据源） */
export interface SubagentRetryState {
  /** 当前第几次重试（1 起） */
  attempt: number;
  /** 重试上限 */
  maxAttempts: number;
  /** 本次重试恢复截止时刻（epoch 毫秒） */
  until: number;
  /** 触发重试的错误摘要（单行，可选） */
  errorMessage?: string;
}

/** 重试错误摘要最大展示宽度 */
const RETRY_ERROR_MAX_WIDTH = 80;

/**
 * 归一重试错误摘要：单行化并截断，供运行行展示。
 * @param text 原始错误文本
 * @returns 单行摘要
 */
export function summarizeRetryError(text: string): string {
  return text.trim().replace(/\s+/g, ' ').slice(0, RETRY_ERROR_MAX_WIDTH);
}

/**
 * 生成运行行重试文案：等待期显示剩余秒数，到期显示重试进行中。
 * @param retry 重试状态
 * @param now 当前时刻（测试注入）
 */
export function formatSubagentRetryText(
  retry: SubagentRetryState,
  now = Date.now(),
): string {
  const remainingSeconds = Math.max(0, Math.ceil((retry.until - now) / 1000));
  const head =
    remainingSeconds > 0
      ? `重试 ${retry.attempt}/${retry.maxAttempts}（${remainingSeconds} 秒后）`
      : `重试 ${retry.attempt}/${retry.maxAttempts} 中`;
  const detail = retry.errorMessage ? summarizeRetryError(retry.errorMessage) : '';
  return detail ? `${head}：${detail}` : head;
}

/** 回传主线程的字符硬上限（与子任务输出上限同量级；无 artifact 指针时的兜底） */
export const SUBAGENT_RESULT_MAX_CHARS = 500_000;

/** 回传主线程的行数硬上限（与子任务输出上限同量级；无 artifact 指针时的兜底） */
export const SUBAGENT_RESULT_MAX_LINES = 5_000;

/** 有 artifact 指针时的内联字符上限（约 12K，预留状态行与指针空间） */
export const SUBAGENT_RESULT_INLINE_MAX_CHARS = 11_500;

/** 有 artifact 指针时的预览字符上限 */
export const SUBAGENT_RESULT_PREVIEW_CHARS = 5_000;

/** 子代理系统提示追加的完成契约指令（中英并列，模型可依语言遵循） */
export const SUBAGENT_STATUS_INSTRUCTION =
  '收尾约定：在最终回复的最后一行输出完成状态标记，格式严格为 ' +
  '`[status: done]`（已完成）/`[status: partial]`（部分完成，仍有未做项）/`[status: blocked]`（受阻，需外部介入）。' +
  '该行仅此三选一，不要附加其他内容。';

/** 末行状态标记匹配（容忍空白与大小写） */
const STATUS_LINE_RE = /\[\s*status\s*:\s*(done|partial|blocked)\s*\]/i;

/**
 * 确保子代理结果带完成状态标记：
 * - 已有合法标记时原样返回（不覆盖模型自评）；
 * - 缺失时追加指定状态，供预算强制收尾等系统路径兜底。
 * @param text 子代理结果文本
 * @param status 缺失时补写的状态
 * @returns 带状态标记的结果文本
 */
export function ensureSubagentStatus(
  text: string,
  status: SubagentResultStatus,
): string {
  if (parseSubagentStatus(text)) {
    return text;
  }
  const body = text.trim();
  return `${body}\n\n[status: ${status}]`;
}

/**
 * 解析子代理输出中的完成状态标记（取最后一次出现；无则 undefined）。
 */
export function parseSubagentStatus(text: string): SubagentResultStatus | undefined {
  if (!text) {
    return undefined;
  }
  const matches = text.match(new RegExp(STATUS_LINE_RE.source, 'gi'));
  if (!matches || matches.length === 0) {
    return undefined;
  }
  const last = matches[matches.length - 1];
  const inner = STATUS_LINE_RE.exec(last);
  return (inner?.[1]?.toLowerCase() as SubagentResultStatus | undefined) ?? undefined;
}

/** 进度点/省略号行：模型或流式进度产生的纯噪声行 */
const PROGRESS_NOISE_LINE = /^\s*[.…·]{3,}\s*$/;

/**
 * 清理子代理结果中的纯进度噪声：
 * - 删除整行只有点/省略号的行；
 * - 去掉结果开头的点/省略号；
 * - 保留正文中的正常标点。
 */
export function stripSubagentProgressNoise(text: string): string {
  return text
    .split('\n')
    .filter((line) => !PROGRESS_NOISE_LINE.test(line))
    .join('\n')
    .replace(/^[.…·\s]+/, '')
    // 标题前的点串通常是进度噪声，不删除正文中的正常省略号
    .replace(/\.{3,}(?=#{1,6}\s)/g, '')
    .trim();
}

/** 超过字符/行数上限时保留尾部，避免主线程上下文被单个结果撑爆 */
export function truncateSubagentResultForModel(
  text: string,
  options?: { maxChars?: number; maxLines?: number },
): string {
  const maxChars = options?.maxChars ?? SUBAGENT_RESULT_MAX_CHARS;
  const maxLines = options?.maxLines ?? SUBAGENT_RESULT_MAX_LINES;
  const lineCount = text.split('\n').length;
  if (text.length <= maxChars && lineCount <= maxLines) {
    return text;
  }
  let tail = text.length > maxChars ? text.slice(-maxChars) : text;
  const tailLines = tail.split('\n');
  if (tailLines.length > maxLines) {
    tail = tailLines.slice(-maxLines).join('\n');
  }
  return `[...truncated; showing last ${tail.length} chars]\n${tail}`;
}

/** 子代理结果回灌选项 */
export interface SubagentResultFormatOptions {
  /** 子代理 id；提供时超限结果输出 agent:// 指针而非整段内联 */
  agentId?: string;
  /** 内联字符上限（缺省约 12K） */
  inlineMaxChars?: number;
  /** 预览字符上限（缺省 5K） */
  previewChars?: number;
}

/** 按换行边界截取预览，避免把 Markdown 行截断成半行 */
function previewHead(text: string, maxChars: number): string {
  const slice = text.slice(0, maxChars);
  const lastNewline = slice.lastIndexOf('\n');
  return lastNewline >= maxChars / 2 ? slice.slice(0, lastNewline) : slice;
}

/**
 * 把子代理结果整理为回灌主模型的文本：
 * - 解析到状态标记 → 前置一行 `[subagent status: X]`（机器可读），原文保留；
 * - 未解析到 → 原样返回（不伪造状态）；
 * - 提供 agentId 且超限 → 只回传预览 + `agent://<id>` 指针，完整结果留在 sidecar；
 * - 未提供 agentId 且超限 → 保留尾部并标记截断（兼容旧调用）。
 */
export function formatSubagentResultForModel(
  text: string,
  options?: SubagentResultFormatOptions,
): string {
  const status = parseSubagentStatus(text);
  const withStatus = (body: string): string =>
    status ? `[subagent status: ${status}]\n${body}` : body;
  const agentId = options?.agentId?.trim();
  if (!agentId) {
    return withStatus(truncateSubagentResultForModel(text));
  }
  const inlineMax = options?.inlineMaxChars ?? SUBAGENT_RESULT_INLINE_MAX_CHARS;
  const previewChars = options?.previewChars ?? SUBAGENT_RESULT_PREVIEW_CHARS;
  const lineCount = text.split('\n').length;
  if (text.length <= inlineMax && lineCount <= SUBAGENT_RESULT_MAX_LINES) {
    return withStatus(text);
  }
  const preview = previewHead(text, previewChars);
  const pointer =
    `\n\n[...truncated; full result: agent://${agentId}` +
    ` (${text.length} chars, ${lineCount} lines)]`;
  return withStatus(`${preview}${pointer}`);
}
