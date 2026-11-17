/**
 * streamingHtmlCore — 流式 HTML 正文提取纯核心（无 IO）
 *
 * 逐块消费已解码的 HTML 文本，按标签边界推进状态机：
 * - 跨块保留未完成的标签、注释、实体与原始文本节点；
 * - 跳过 script/style/nav 等非正文节点，未闭合标签在 EOF 按容忍语义丢弃；
 * - 超出字符/时间上限即停止，供上层提前结束读取并回退整页解析。
 */
import {
  classifyTag,
  decodeEntities,
  DEFAULT_PENDING_TAG_CHARS,
  isTagStart,
  normalizeText,
  splitEntityTail,
} from './streamingHtmlTokens';
import type {
  StreamingHtmlExtractResult,
  StreamingHtmlExtractor,
  StreamingHtmlLimits,
} from './streamingHtmlTypes';

/** 创建增量提取器 */
export function createStreamingHtmlExtractor(
  options: StreamingHtmlLimits,
): StreamingHtmlExtractor {
  // 正文字符上限
  const maxChars = Math.max(1, Math.floor(options.maxChars));
  // 处理时长上限
  const maxDurationMs = Math.max(1, Math.floor(options.maxDurationMs));
  // 未完成标签保留上限
  const maxPending = Math.max(64, Math.floor(options.maxPendingTagChars ?? DEFAULT_PENDING_TAG_CHARS));
  // 时钟函数
  const now = options.now ?? Date.now;

  // 未消费的尾部缓冲
  let pending = '';
  // 已提取正文
  let out = '';
  // 标题缓冲
  let titleText = '';
  // 提取到的标题
  let title: string | undefined;
  // 当前解析阶段
  let phase: 'text' | 'raw' | 'title' = 'text';
  // 当前跳过的原始文本标签
  let rawTag = '';
  // 停止标记
  let stopped = false;
  // 截断标记
  let truncated = false;
  // 超时标记
  let timedOut = false;
  // 失败标记
  let failed = false;
  // 失败原因
  let reason: string | undefined;
  // 起始时间
  let startedAt: number | undefined;

  // 向正文追加文本并执行字符上限
  function emit(text: string): void {
    if (!text || stopped) {
      return;
    }
    out += text;
    if (out.length > maxChars) {
      out = out.slice(0, maxChars);
      truncated = true;
      stopped = true;
    }
  }

  // 处理跳过节点的剩余内容，只保留可能成为关闭标签的尾部
  function processSkip(): void {
    const lower = pending.toLowerCase();
    const close = lower.indexOf(`</${rawTag}`);
    if (close >= 0) {
      const end = lower.indexOf('>', close);
      if (end >= 0) {
        pending = pending.slice(end + 1);
        phase = 'text';
        rawTag = '';
        return;
      }
      pending = pending.slice(close);
      return;
    }
    const keep = rawTag.length + 3;
    if (pending.length > keep) {
      pending = pending.slice(pending.length - keep);
    }
  }

  // 处理标题内容，直到遇到闭合标签
  function processTitle(): void {
    const lower = pending.toLowerCase();
    const close = lower.indexOf('</title');
    if (close >= 0) {
      titleText += pending.slice(0, close);
      const end = lower.indexOf('>', close);
      if (end >= 0) {
        title = normalizeText(decodeEntities(titleText)) || undefined;
        pending = pending.slice(end + 1);
        phase = 'text';
        titleText = '';
        return;
      }
      pending = pending.slice(close);
      return;
    }
    const keep = Math.min(pending.length, '</title'.length);
    titleText += pending.slice(0, pending.length - keep);
    pending = pending.slice(pending.length - keep);
  }

  // 处理正文文本与标签
  function processText(): void {
    while (!stopped) {
      const lt = pending.indexOf('<');
      if (lt < 0) {
        const { body, tail } = splitEntityTail(pending);
        emit(decodeEntities(body));
        pending = tail;
        return;
      }
      if (lt > 0) {
        emit(decodeEntities(pending.slice(0, lt)));
        pending = pending.slice(lt);
        if (stopped) {
          return;
        }
        continue;
      }
      if (!isTagStart(pending.charCodeAt(1))) {
        emit('<');
        pending = pending.slice(1);
        continue;
      }
      if (pending.startsWith('<!--')) {
        const end = pending.indexOf('-->');
        if (end < 0) {
          if (pending.length > maxPending) {
            pending = '';
          }
          return;
        }
        pending = pending.slice(end + 3);
        continue;
      }
      const gt = pending.indexOf('>');
      if (gt < 0) {
        if (pending.length > maxPending) {
          emit('<');
          pending = pending.slice(1);
          continue;
        }
        return;
      }
      const tag = pending.slice(0, gt + 1);
      pending = pending.slice(gt + 1);
      handleTag(tag);
      if (phase !== 'text') {
        return;
      }
    }
  }

  // 处理单个完整标签
  function handleTag(tag: string): void {
    const action = classifyTag(tag);
    if (action.kind === 'skip') {
      phase = 'raw';
      rawTag = action.name;
      return;
    }
    if (action.kind === 'title') {
      phase = 'title';
      titleText = '';
      return;
    }
    if (action.kind === 'newline') {
      emit('\n');
    }
  }

  // 追加文本块
  function feed(chunk: string): void {
    if (stopped || !chunk) {
      return;
    }
    try {
      if (startedAt === undefined) {
        startedAt = now();
      }
      if (now() - startedAt > maxDurationMs) {
        timedOut = true;
        stopped = true;
        return;
      }
      pending += chunk;
      while (!stopped) {
        const beforeLength = pending.length;
        const beforePhase = phase;
        if (phase === 'raw') {
          processSkip();
        } else if (phase === 'title') {
          processTitle();
        } else {
          processText();
        }
        if (pending.length === beforeLength && phase === beforePhase) {
          break;
        }
      }
    } catch (error) {
      failed = true;
      reason = error instanceof Error ? error.message : String(error);
      stopped = true;
    }
  }

  // 结束输入并输出结果
  function finish(): StreamingHtmlExtractResult {
    if (!stopped) {
      try {
        if (phase === 'title') {
          const rest = pending.startsWith('<') ? '' : pending;
          title = normalizeText(decodeEntities(titleText + rest)) || undefined;
        } else if (pending && !pending.startsWith('<')) {
          emit(decodeEntities(pending));
        }
      } catch (error) {
        failed = true;
        reason = error instanceof Error ? error.message : String(error);
      }
    }
    const text = normalizeText(out);
    return { text, title, truncated, timedOut, failed, reason, chars: text.length };
  }

  return {
    feed,
    finish,
    get stopped() {
      return stopped;
    },
  };
}
