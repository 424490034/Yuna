/**
 * streamingHtmlTypes — 流式 HTML 提取的公共类型
 */

/** 流式提取上限 */
export interface StreamingHtmlLimits {
  /** 正文字符上限，超出即截断并停止 */
  maxChars: number;
  /** 处理时长上限（毫秒） */
  maxDurationMs: number;
  /** 单个未完成标签的最大保留长度，超出按普通文本处理 */
  maxPendingTagChars?: number;
  /** 时钟注入，便于测试时间上限 */
  now?: () => number;
}

/** 流式提取结果 */
export interface StreamingHtmlExtractResult {
  /** 提取到的正文 */
  text: string;
  /** 提取到的标题 */
  title?: string;
  /** 是否因字符上限截断 */
  truncated: boolean;
  /** 是否因时间上限停止 */
  timedOut: boolean;
  /** 是否处理失败，需要整页回退 */
  failed: boolean;
  /** 失败原因 */
  reason?: string;
  /** 正文字符数 */
  chars: number;
}

/** 增量提取器 */
export interface StreamingHtmlExtractor {
  /** 追加一个已解码文本块 */
  feed(chunk: string): void;
  /** 结束输入并返回最终结果 */
  finish(): StreamingHtmlExtractResult;
  /** 是否已因上限或失败停止 */
  readonly stopped: boolean;
}

/** 流式读取上限 */
export interface StreamingHtmlReadLimits {
  /** 正文字符上限 */
  maxChars: number;
  /** 原始字节保留上限，用于回退 */
  maxBytes: number;
  /** 单次读取时长上限（毫秒） */
  maxDurationMs: number;
}

/** 流式读取结果 */
export interface StreamingHtmlReadResult {
  /** stream 表示可直接用正文，fallback 表示需整页解析 */
  mode: 'stream' | 'fallback';
  /** stream 模式下的正文 */
  text: string;
  /** 提取到的标题 */
  title?: string;
  /** 有界原始 HTML，供回退整页解析 */
  rawHtml: string;
  /** 是否截断 */
  truncated: boolean;
  /** 保留的原始 HTML 是否因字节上限被截断 */
  rawTruncated?: boolean;
  /** 是否超时 */
  timedOut: boolean;
  /** 回退原因 */
  reason?: string;
  /** 已读取字节数 */
  bytesRead: number;
}
