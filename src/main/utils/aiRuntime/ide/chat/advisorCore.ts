/**
 * advisorCore — 旁路第二模型审阅的纯核（无 IO）。
 *
 * 职责：把本轮 transcript 装配为有界的审阅输入；解析第二模型产出的分级旁注
 * （nit/concern/blocker）；指纹去重与非 blocker 条数上限。
 * 接线（调用第二模型 → 注入主轮 / UI）在 Service 层完成，本模块保持可单测。
 */

/** 旁注分级：nit（非紧急改进）/ concern（可能走错）/ blocker（必须停下） */
export type AdvisorSeverity = 'nit' | 'concern' | 'blocker';

/** 单条旁注 */
export interface AdvisorNote {
  /** 分级 */
  severity: AdvisorSeverity;
  /** 旁注正文（单行，已 trim） */
  text: string;
}

/** 非 blocker 旁注条数上限（blocker 不受限，防淹没关键项） */
export const ADVISOR_MAX_NOTES = 4;

/** 审阅输入字节上限（防超长 transcript 撑爆第二模型上下文） */
export const ADVISOR_INPUT_MAX_BYTES = 16 * 1024;

/** 分级前缀匹配（宽容：`nit:` / `- concern:` / `1. blocker:` / `**nit:**` 等形态） */
const SEVERITY_LINE_RE = /^\s*(?:[-*•]|\d+[.)])?\s*\*{0,2}\s*(nit|concern|blocker)\s*\*{0,2}\s*[:：]\s*\*{0,2}\s*(.+)$/i;

/**
 * 有界装配审阅输入：超预算时保留头 2/3 与尾 1/3（头含任务与早期决策，尾含最新动作）。
 * @param transcript 本轮 transcript 文本
 * @param maxBytes 字节上限（默认 ADVISOR_INPUT_MAX_BYTES）
 */
export function buildAdvisorReviewInput(
  transcript: string,
  maxBytes: number = ADVISOR_INPUT_MAX_BYTES,
): string {
  const text = transcript ?? '';
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) {
    return text;
  }
  // info 按 UTF-8 字节切分（头 2/3 + 尾 1/3），并留出省略标记余量；
  // info 头尾各自回退到字符边界，防多字节字符（中文）被截半
  const budget = Math.max(0, maxBytes - 64);
  const headBudget = Math.floor((budget * 2) / 3);
  const tailBudget = budget - headBudget;
  const head = sliceUtf8Head(text, headBudget);
  const tail = tailBudget > 0 ? sliceUtf8Tail(text, tailBudget) : '';
  return `${head}\n…（中段省略）…\n${tail}`;
}

/** 取 UTF-8 前 maxBytes 字节（回退到字符边界，防截断多字节字符） */
export function sliceUtf8Head(text: string, maxBytes: number): string {
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.length <= maxBytes) {
    return text;
  }
  let end = Math.max(0, maxBytes);
  // info 0b10xxxxxx 为 UTF-8 续字节：回退到起始字节，避免产生替换字符
  while (end > 0 && (buffer[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return buffer.subarray(0, end).toString('utf8');
}

/** 取 UTF-8 末尾 maxBytes 字节（前移到字符边界，防截断多字节字符） */
export function sliceUtf8Tail(text: string, maxBytes: number): string {
  const buffer = Buffer.from(text, 'utf8');
  if (buffer.length <= maxBytes) {
    return text;
  }
  let start = buffer.length - maxBytes;
  while (start < buffer.length && (buffer[start] & 0xc0) === 0x80) {
    start += 1;
  }
  return buffer.subarray(start).toString('utf8');
}

/**
 * 旁注正文指纹（用于跨轮去重）：折叠空白 + 去首尾 + 转小写。
 * @param text 旁注正文
 */
export function fingerprintAdvisorNote(text: string): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** 推理分片类型（仅用于审阅证据装配，不参与模型请求投影） */
const REASONING_PART_TYPES = new Set(['reasoning', 'thinking', 'reasoning-delta']);

/** 消息内容转文本（string 直取；数组按开关取 text/reasoning 分片；其余空串） */
export function modelMessageToText(content: unknown, includeReasoning = true): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        const shaped = part as { type?: string; text?: string };
        if (typeof shaped?.text !== 'string') {
          return '';
        }
        if (shaped.type === 'text') {
          return shaped.text;
        }
        return includeReasoning && REASONING_PART_TYPES.has(shaped.type ?? '') ? shaped.text : '';
      })
      .filter((text) => text !== '')
      .join('\n');
  }
  return '';
}

/** transcript 装配选项 */
export interface AdvisorTranscriptOptions {
  /** 取用的最近消息条数（默认 10） */
  maxMessages?: number;
  /** 是否纳入主模型推理（false=只读证据模式），默认 true */
  includeReasoning?: boolean;
}

/** 取出消息级推理文本（兼容 reasoning / reasoning_content 字段） */
function messageReasoningText(message: { reasoning?: unknown; reasoning_content?: unknown }): string {
  const reasoning = typeof message.reasoning === 'string' ? message.reasoning.trim() : '';
  const reasoningContent =
    typeof message.reasoning_content === 'string' ? message.reasoning_content.trim() : '';
  return [reasoning, reasoningContent].filter(Boolean).join('\n');
}

/**
 * 装配主轮审阅 transcript：取最近若干消息（role: text）拼接，末尾追加本轮助手最终输出。
 * 仅拼接不截断，有界截断由审阅体（runAdvisorReview 经 buildAdvisorReviewInput）单次完成。
 * @param messages 主轮模型消息（宽松形状，仅取 role/content/reasoning）
 * @param assistantText 本轮助手最终输出
 * @param options 最近消息窗口与推理纳入开关
 */
export function buildAdvisorTranscript(
  messages: ReadonlyArray<{
    role?: string;
    content?: unknown;
    reasoning?: unknown;
    reasoning_content?: unknown;
  }>,
  assistantText: string,
  options: AdvisorTranscriptOptions = {},
): string {
  const maxMessages = options.maxMessages ?? 10;
  const includeReasoning = options.includeReasoning !== false;
  const recent = messages.slice(-maxMessages);
  const lines = recent
    .map((message) => {
      const text = modelMessageToText(message.content, includeReasoning);
      const reasoning = includeReasoning ? messageReasoningText(message) : '';
      const body = [reasoning, text].filter(Boolean).join('\n');
      return `${message.role ?? 'unknown'}: ${body}`.trim();
    })
    .filter((line) => line.length > 0);
  if (assistantText.trim()) {
    lines.push(`assistant: ${assistantText.trim()}`);
  }
  return lines.join('\n\n');
}

/**
 * 解析第二模型产出的分级旁注：
 * - 逐行匹配 `severity: text`（宽容前缀符号/冒号全半角）；
 * - 非 blocker 超过 ADVISOR_MAX_NOTES 时丢弃多余；blocker 恒定保留；
 * - 相邻/重复正文按指纹去重（先到先得）；
 * - 无匹配行返回空数组。
 * @param raw 第二模型输出文本
 * @param previouslySeen 历史已注入的指纹集合（跨轮防重复注入）
 */
export function parseAdvisorNotes(
  raw: string,
  previouslySeen: ReadonlySet<string> = new Set(),
): AdvisorNote[] {
  const notes: AdvisorNote[] = [];
  const seen = new Set<string>(previouslySeen);
  let nonBlockerCount = 0;
  for (const line of (raw ?? '').split(/\r?\n/)) {
    const match = SEVERITY_LINE_RE.exec(line);
    if (!match) {
      continue;
    }
    const severity = match[1].toLowerCase() as AdvisorSeverity;
    // info 去掉行尾可能残留的加粗标记（`**`）
    const text = match[2].trim().replace(/\*{1,2}\s*$/, '').trim();
    if (!text) {
      continue;
    }
    const fingerprint = fingerprintAdvisorNote(text);
    if (seen.has(fingerprint)) {
      continue;
    }
    if (severity !== 'blocker' && nonBlockerCount >= ADVISOR_MAX_NOTES) {
      continue;
    }
    seen.add(fingerprint);
    if (severity !== 'blocker') {
      nonBlockerCount += 1;
    }
    notes.push({ severity, text });
  }
  return notes;
}
