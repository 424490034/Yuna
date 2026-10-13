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

/** 分级前缀匹配（`nit:` / `- concern:` / `blocker :` 等宽松形态） */
const SEVERITY_LINE_RE = /^\s*[-*•]?\s*(nit|concern|blocker)\s*[:：]\s*(.+)$/i;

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
  // info 按字符近似切分（头 2/3 + 尾 1/3），并留出省略标记的余量
  const budget = Math.max(0, maxBytes - 64);
  const headChars = Math.floor((budget * 2) / 3);
  const tailChars = budget - headChars;
  const head = text.slice(0, headChars);
  const tail = tailChars > 0 ? text.slice(-tailChars) : '';
  return `${head}\n…（中段省略）…\n${tail}`;
}

/**
 * 旁注正文指纹（用于跨轮去重）：折叠空白 + 去首尾 + 转小写。
 * @param text 旁注正文
 */
export function fingerprintAdvisorNote(text: string): string {
  return (text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** 消息内容转文本（string 直取；数组取 text 部分拼接；其余空串） */
export function modelMessageToText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        const shaped = part as { type?: string; text?: string };
        return shaped?.type === 'text' && typeof shaped.text === 'string' ? shaped.text : '';
      })
      .filter((text) => text !== '')
      .join('\n');
  }
  return '';
}

/**
 * 装配主轮审阅 transcript：取最近若干消息（role: text）拼接，末尾追加本轮助手最终输出。
 * 结果经 buildAdvisorReviewInput 做有界截断。
 * @param messages 主轮模型消息（宽松形状，仅取 role/content）
 * @param assistantText 本轮助手最终输出
 * @param maxMessages 取用的最近消息条数（默认 10）
 */
export function buildAdvisorTranscript(
  messages: ReadonlyArray<{ role?: string; content?: unknown }>,
  assistantText: string,
  maxMessages = 10,
): string {
  const recent = messages.slice(-maxMessages);
  const lines = recent
    .map((message) => `${message.role ?? 'unknown'}: ${modelMessageToText(message.content)}`.trim())
    .filter((line) => line.length > 0);
  if (assistantText.trim()) {
    lines.push(`assistant: ${assistantText.trim()}`);
  }
  return buildAdvisorReviewInput(lines.join('\n\n'));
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
    const text = match[2].trim();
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
