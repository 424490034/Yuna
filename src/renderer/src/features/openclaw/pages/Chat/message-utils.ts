/**
 * 消息内容提取辅助函数
 * 从 OpenClaw 的 message-extract.ts 移植，处理 Gateway 返回的各种消息内容格式
 */
import type { RawMessage, ContentBlock } from '../../stores/chat';

/**
 * 去除 OpenClaw 入站图片视觉信封
 * 运行时将上传的图片展开为：
 *   [Image]
 *   User text:
 *   <消息 或 "Process the attached file(s).">
 *   Description:
 *   <自动生成描述>
 */
function stripInboundMediaVisionEnvelope(text: string): string {
  if (!/\[Image\]/i.test(text) && !/^User text:/im.test(text) && !/\nDescription:\s*\n/i.test(text)) {
    return text;
  }

  const stripped = text.replace(/^\s*\[Image\]\s*\n?/i, '');

  const userTextBlock = stripped.match(/^User text:\s*\n([\s\S]*?)(?:\n\s*Description:\s*\n[\s\S]*)?\s*$/i);
  if (userTextBlock) {
    const userText = userTextBlock[1].trim();
    return /^Process the attached file\(s\)\.\s*$/i.test(userText) ? '' : userText;
  }

  return stripped.replace(/\n\s*Description:\s*\n[\s\S]*$/i, '').trim();
}

/**
 * 清理用户消息文本中的 Gateway 元数据
 * 去除: [media attached: ... | ...], [message_id: ...],
 * 和时间戳前缀 [Day Date Time Timezone]
 */
function cleanUserText(text: string): string {
  return stripInboundMediaVisionEnvelope(
    text
      // 去除 [media attached: path (mime) | path] 引用
      .replace(/\s*\[media attached:[^\]]*\]/g, '')
      // 去除 [message_id: uuid]
      .replace(/\s*\[message_id:\s*[^\]]+\]/g, '')
      // 去除 Gateway 注入的发件人元数据块 "Sender (untrusted):"
      .replace(/^Sender\s*\([^)]*\)\s*:\s*```[a-z]*\n[\s\S]*?```\s*/i, '')
      .replace(/^Sender\s*\([^)]*\)\s*:\s*\{[\s\S]*?\}\s*/i, '')
      .replace(/^Sender\s*\([^)]*\)\s*:\s*[^\n]*(?:\n\s*)*/i, '')
      .replace(/^Sender\s*:\s*```[a-z]*\n[\s\S]*?```\s*/i, '')
      .replace(/^Sender\s*:\s*\{[\s\S]*?\}\s*/i, '')
      .replace(/^Sender\s*:\s*[^\n]*(?:\n\s*)*/i, '')
      // 去除 Gateway 注入的 "Conversation info (untrusted metadata): ```json...```" 块
      .replace(
        /^Conversation info\s*\([^)]*\):\s*```[a-z]*\n[\s\S]*?```\s*/i,
        '',
      )
      // 回退：去除不带代码块包装的 "Conversation info (...): {...}"
      .replace(/^Conversation info\s*\([^)]*\):\s*\{[\s\S]*?\}\s*/i, '')
      // 去除 Gateway 时间戳前缀，如 [Fri 2026-02-13 22:39 GMT+8]
      .replace(
        /^\[(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s+[^\]]+\]\s*/i,
        '',
      )
      .trim(),
  );
}

/**
 * 去除助手文本中的 MEDIA:/path 制品标记
 * 使聊天气泡中的文件路径不会重复显示（文件卡片已展示）
 */
function stripAssistantMediaTags(text: string): string {
  if (!text) return text;
  const exts = 'png|jpe?g|gif|webp|bmp|avif|svg|pdf|docx?|xlsx?|pptx?|txt|csv|md|rtf|epub|zip|tar|gz|rar|7z|mp3|wav|ogg|aac|flac|m4a|mp4|mov|avi|mkv|webm|m4v';
  const tagged = new RegExp(`(^|[\\s(\\[{>])(?:MEDIA|media):(?:\\/|~\\/|[A-Za-z]:\\\\)[^\\n"'()\\[\\],<>]*?\\.(?:${exts})(?=$|[\\s\\n"'()\\[\\],<>]|[，。；;,.!?])`, 'g');
  const bareOpenClawMedia = new RegExp(`(^|[\\s(\\[{>])(?:(?:\\/|~\\/|[A-Za-z]:\\\\)[^\\n"'()\\[\\],<>]*?\\.openclaw[\\\\/]media[\\\\/][^\\n"'()\\[\\],<>]*?\\.(?:${exts}))(?=$|[\\s\\n"'()\\[\\],<>]|[，。；;,.!?])`, 'g');
  return text
    .replace(tagged, (_, lead: string) => lead)
    .replace(bareOpenClawMedia, (_, lead: string) => lead)
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 规范化渐进式文本，统一换行符并去除首尾空白 */
function normalizeProgressiveText(text: string | undefined): string {
  return typeof text === 'string' ? text.replace(/\r\n/g, '\n').trim() : '';
}

/** 压缩渐进式文本部分，去除重复的中间累积片段 */
function compactProgressiveParts(parts: string[]): string[] {
  const compacted: string[] = [];

  for (const part of parts) {
    const current = normalizeProgressiveText(part);
    if (!current) continue;

    const previous = compacted.at(-1);
    if (!previous) {
      compacted.push(part);
      continue;
    }

    const normalizedPrevious = normalizeProgressiveText(previous);
    if (!normalizedPrevious) {
      compacted[compacted.length - 1] = part;
      continue;
    }

    if (
      current === normalizedPrevious ||
      normalizedPrevious.startsWith(current)
    ) {
      continue;
    }

    if (current.startsWith(normalizedPrevious)) {
      compacted[compacted.length - 1] = part;
      continue;
    }

    compacted.push(part);
  }

  return compacted;
}

/** 将渐进式文本部分拆分为增量段 */
function splitProgressiveParts(parts: string[]): string[] {
  const segments: string[] = [];
  let previous = '';

  for (const part of parts) {
    const current = normalizeProgressiveText(part);
    if (!current) continue;

    if (!previous) {
      segments.push(current);
      previous = current;
      continue;
    }

    if (current === previous || previous.startsWith(current)) {
      continue;
    }

    if (current.startsWith(previous)) {
      const incremental = current.slice(previous.length).trim();
      if (incremental) {
        segments.push(incremental);
      }
      previous = current;
      continue;
    }

    segments.push(current);
    previous = current;
  }

  return segments;
}

/** 转义正则表达式特殊字符 */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 消费文本前导段，返回匹配的字符数 */
function consumeLeadingSegment(text: string, segment: string): number {
  const tokens = segment.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 0;
  const pattern = new RegExp(`^\\s*${tokens.map(escapeRegExp).join('\\s+')}\\s*`, 'u');
  const match = text.match(pattern);
  return match ? match[0].length : 0;
}

/** 判断是否为 OpenClaw 内部助手回复标记 */
export function isInternalAssistantReplyText(text: string): boolean {
  return /^(HEARTBEAT_OK|NO_REPLY)\s*$/i.test(text.trim());
}

/**
 * 去除独立的内置哨兵行（NO_REPLY / HEARTBEAT_OK）
 * 当模型在正常回复后附加这些标记时，从聊天气泡中移除
 */
function stripInternalSentinelLines(text: string): string {
  if (!text) return text;
  return text
    .replace(/(^|\n)[ \t]*(?:HEARTBEAT_OK|NO_REPLY)[ \t]*(?=\n|$)/gi, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 判断是否为图片生成过程状态文案 */
export function isGeneratingStatusNarration(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/失败|错误|取消|无法生成|不能生成|failed|error|cancel/i.test(trimmed)) return false;
  if (/^(?:图片(?:正在)?生成中|正在生成(?:图片|图像)|图像正在生成中)\s*[。.!！…]*$/i.test(trimmed)) return true;
  if (/^generating\s+(?:image|picture)\s*[。.!！…]*$/i.test(trimmed)) return true;
  if (/稍等(片刻|一下)?/.test(trimmed) && trimmed.length <= 40 && /(?:生成|generat).*(?:图片|图像|image|picture)/i.test(trimmed)) return true;
  return false;
}

/** OpenClaw 运行时内部异步事件提示，不应出现在聊天流中 */
export function isOpenClawRuntimeEventPrompt(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/^Continue the OpenClaw runtime event\.?\s*$/i.test(trimmed)) return true;
  return trimmed.split(/\n+/).some((line) => /^Continue the OpenClaw runtime event\.?\s*$/i.test(line.trim()));
}

/** 检测模型侧内部投递规划段落（不应出现在聊天气泡中） */
function isInternalDeliveryPlanningParagraph(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/message tool isn't suitable/i.test(trimmed)) return true;
  if (/visible-reply contract/i.test(trimmed)) return true;
  if (/final-reply MEDIA lines/i.test(trimmed)) return true;
  if (/writing the normal final reply with MEDIA directives/i.test(trimmed)) return true;
  if (/webchat isn't a valid channel for the message tool/i.test(trimmed)) return true;
  if (/fall back to writing the normal final reply/i.test(trimmed)) return true;
  return false;
}

/** 去除助手回复中的内部投递规划段落 */
function stripInternalDeliveryPlanning(text: string): string {
  if (!text) return text;
  const paragraphs = text.split(/\n{2,}/);
  const kept = paragraphs.filter((paragraph) => !isInternalDeliveryPlanningParagraph(paragraph));
  if (kept.length === paragraphs.length) return text;
  return kept
    .join('\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 清理助手回复文本：去除 MEDIA 标记 + 内部投递规划 + 哨兵行 */
export function sanitizeAssistantReplyText(text: string): string {
  if (!text) return text;
  return stripInternalSentinelLines(
    stripAssistantMediaTags(stripInternalDeliveryPlanning(text)),
  );
}

/** 内部过程旁白文本，不应出现在执行图或聊天流中 */
export function isInternalProcessNarration(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (isInternalAssistantReplyText(trimmed)) return true;
  if (isGeneratingStatusNarration(trimmed)) return true;
  if (isOpenClawRuntimeEventPrompt(trimmed)) return true;
  if (/^\[Inter-session message\]/i.test(trimmed)) return true;
  if (/OpenClaw runtime event/i.test(trimmed)) return true;
  if (/Handle the result internally/i.test(trimmed) && /Do not relay it to the user/i.test(trimmed)) {
    return true;
  }
  return false;
}

/** 判断图片 URL 是否无法直接获取（Gateway 代理或本地路径） */
export function isUnresolvableImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('data:')) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  if (trimmed.startsWith('/api/chat/media/')) return true;
  if (trimmed.startsWith('file://')) return true;
  if (trimmed.includes('.openclaw/media/')) return true;
  if (trimmed.startsWith('/') || trimmed.startsWith('~/')) return true;
  return false;
}

/**
 * 从消息的 content 字段提取可显示文本
 * 支持字符串内容和块数组内容
 * 对于用户消息，去除 Gateway 注入的元数据
 * 对于助手消息，过滤内部哨兵和制品标记
 */
export function extractText(message: RawMessage | unknown): string {
  if (!message || typeof message !== 'object') return '';
  const msg = message as Record<string, unknown>;
  const content = msg.content;
  const isUser = msg.role === 'user';

  let result = '';

  if (typeof content === 'string') {
    result = content.trim().length > 0 ? content : '';
  } else if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content as ContentBlock[]) {
      if (block.type === 'text' && block.text) {
        if (block.text.trim().length > 0) {
          parts.push(block.text);
        }
      }
    }
    const combined = compactProgressiveParts(parts).join('\n\n');
    result = combined.trim().length > 0 ? combined : '';
  } else if (typeof msg.text === 'string') {
    // 回退：尝试 .text 字段
    result = msg.text.trim().length > 0 ? msg.text : '';
  }

  // 去除用户消息中的 Gateway 元数据以获得干净的显示
  if (isUser && result) {
    result = cleanUserText(result);
  } else if (!isUser && result) {
    // 过滤内部哨兵文本（NO_REPLY / HEARTBEAT_OK）
    if (isInternalAssistantReplyText(result)) return '';
    if (isGeneratingStatusNarration(result)) return '';
    // 助手侧清理：去除 MEDIA 标记 + 内部投递规划 + 哨兵行
    result = sanitizeAssistantReplyText(result);
  }

  return result;
}

/** 从消息中提取文本段列表（增量式） */
export function extractTextSegments(message: RawMessage | unknown): string[] {
  if (!message || typeof message !== 'object') return [];
  const msg = message as Record<string, unknown>;
  const content = msg.content;
  const isUser = msg.role === 'user';

  let segments: string[] = [];

  if (typeof content === 'string') {
    const cleaned = content.trim();
    segments = cleaned ? [cleaned] : [];
  } else if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content as ContentBlock[]) {
      if (block.type === 'text' && block.text && block.text.trim()) {
        parts.push(block.text);
      }
    }
    segments = splitProgressiveParts(parts);
  } else if (typeof msg.text === 'string') {
    const cleaned = msg.text.trim();
    segments = cleaned ? [cleaned] : [];
  }

  // 非用户消息：清除内部哨兵和制品标记
  if (!isUser) {
    return segments
      .map((segment) => stripInternalSentinelLines(stripAssistantMediaTags(segment)))
      .filter((segment) => segment.length > 0);
  }

  return segments
    .map((segment) => cleanUserText(segment))
    .filter((segment) => segment.length > 0);
}

/**
 * 从消息中提取思考/推理内容
 * 如果没有思考内容则返回 null
 */
export function extractThinking(message: RawMessage | unknown): string | null {
  if (!message || typeof message !== 'object') return null;
  const msg = message as Record<string, unknown>;
  const content = msg.content;

  if (!Array.isArray(content)) return null;

  const parts: string[] = [];
  for (const block of content as ContentBlock[]) {
    if (block.type === 'thinking' && block.thinking) {
      const cleaned = block.thinking.trim();
      if (cleaned) {
        parts.push(cleaned);
      }
    }
  }

  const combined = compactProgressiveParts(parts).join('\n\n').trim();
  return combined.length > 0 ? combined : null;
}

/** 从消息中提取思考/推理内容段列表（增量式） */
export function extractThinkingSegments(message: RawMessage | unknown): string[] {
  if (!message || typeof message !== 'object') return [];
  const msg = message as Record<string, unknown>;
  const content = msg.content;

  if (!Array.isArray(content)) return [];

  const parts: string[] = [];
  for (const block of content as ContentBlock[]) {
    if (block.type === 'thinking' && block.thinking) {
      const cleaned = block.thinking.trim();
      if (cleaned) {
        parts.push(cleaned);
      }
    }
  }

  return splitProgressiveParts(parts);
}

/** 从文本中去除执行图中的过程消息前缀 */
export function stripProcessMessagePrefix(text: string, processSegments: string[]): string {
  let remaining = text;
  let strippedAny = false;

  for (const segment of processSegments) {
    const normalizedSegment = normalizeProgressiveText(segment);
    if (!normalizedSegment) continue;
    const consumed = consumeLeadingSegment(remaining, normalizedSegment);
    if (consumed === 0) break;
    remaining = remaining.slice(consumed);
    strippedAny = true;
  }

  const trimmed = remaining.trimStart();
  return strippedAny && trimmed ? trimmed : text;
}

/**
 * 从消息中提取内联图片附件
 * 返回: { mimeType, data } for base64 或 { mimeType, url } for 远程 URL
 */
export function extractImages(
  message: RawMessage | unknown,
): Array<{ mimeType: string; data?: string; url?: string }> {
  if (!message || typeof message !== 'object') return [];
  const msg = message as Record<string, unknown>;
  const content = msg.content;

  if (!Array.isArray(content)) return [];

  const images: Array<{ mimeType: string; data?: string; url?: string }> = [];
  for (const block of content as ContentBlock[]) {
    if (block.type !== 'image') continue;

    // Path 1: Anthropic source-wrapped format
    if (block.source) {
      const src = block.source;
      if (src.type === 'base64' && src.media_type && src.data) {
        images.push({ mimeType: src.media_type, data: src.data });
      } else if (src.type === 'url' && src.url && !isUnresolvableImageUrl(src.url)) {
        images.push({ mimeType: src.media_type || 'image/jpeg', url: src.url });
      }
      continue;
    }

    // Path 2: Flat format from Gateway tool results {data, mimeType}
    if (block.data) {
      images.push({
        mimeType: block.mimeType || 'image/jpeg',
        data: block.data,
      });
    }
  }

  return images;
}

/** 规范化 Gateway/OpenClaw 消息角色 */
export function normalizeMessageRole(role: unknown): string {
  return typeof role === 'string' ? role.trim().toLowerCase() : '';
}

/**
 * Extract tool use blocks from a message.
 * Handles both Anthropic format (tool_use in content array) and
 * OpenAI format (tool_calls array on the message object).
 */
export function extractToolUse(
  message: RawMessage | unknown,
): Array<{ id: string; name: string; input: unknown }> {
  if (!message || typeof message !== 'object') return [];
  const msg = message as Record<string, unknown>;
  const tools: Array<{ id: string; name: string; input: unknown }> = [];

  // Path 1: Anthropic/normalized format — tool_use / toolCall blocks inside content array
  const content = msg.content;
  if (Array.isArray(content)) {
    for (const block of content as ContentBlock[]) {
      if (
        (block.type === 'tool_use' || block.type === 'toolCall') &&
        block.name
      ) {
        tools.push({
          id: block.id || '',
          name: block.name,
          input: block.input ?? block.arguments,
        });
      }
    }
  }

  // Path 2: OpenAI format — tool_calls array on the message itself
  // Real-time streaming events from OpenAI-compatible models (DeepSeek, etc.)
  // use this format; the Gateway normalizes to Path 1 when storing history.
  if (tools.length === 0) {
    const toolCalls = msg.tool_calls ?? msg.toolCalls;
    if (Array.isArray(toolCalls)) {
      for (const tc of toolCalls as Array<Record<string, unknown>>) {
        const fn = (tc.function ?? tc) as Record<string, unknown>;
        const name = typeof fn.name === 'string' ? fn.name : '';
        if (!name) continue;
        let input: unknown;
        try {
          input =
            typeof fn.arguments === 'string'
              ? JSON.parse(fn.arguments)
              : (fn.arguments ?? fn.input);
        } catch {
          input = fn.arguments;
        }
        tools.push({
          id: typeof tc.id === 'string' ? tc.id : '',
          name,
          input,
        });
      }
    }
  }

  return tools;
}

/**
 * Format a Unix timestamp (seconds) to relative time string.
 */
export function formatTimestamp(timestamp: unknown): string {
  if (!timestamp) return '';
  const ts = typeof timestamp === 'number' ? timestamp : Number(timestamp);
  if (!ts || isNaN(ts)) return '';

  // OpenClaw timestamps can be in seconds or milliseconds
  const ms = ts > 1e12 ? ts : ts * 1000;
  const date = new Date(ms);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();

  if (diffMs < 60000) return 'just now';
  if (diffMs < 3600000) return `${Math.floor(diffMs / 60000)}m ago`;
  if (diffMs < 86400000) return `${Math.floor(diffMs / 3600000)}h ago`;

  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
