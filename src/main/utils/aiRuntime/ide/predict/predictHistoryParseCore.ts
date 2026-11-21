/**
 * 预测历史解析核心：格式识别、记录形状解析、归一化、占位符清理与长度裁剪。
 */

/** 默认单条提示字符上限 */
export const DEFAULT_HISTORY_PROMPT_CHARS = 2_000;

/** 历史文件格式 */
export type PredictHistoryFormat = 'jsonl' | 'text';

/** 历史文件来源 */
export interface PredictHistorySource {
  /** 文件路径 */
  path: string;
  /** 显式格式（缺省按扩展名识别） */
  format?: PredictHistoryFormat;
}

/** 单行解析结果 */
export interface ParsedPredictHistoryLine {
  /** 提取到的提示（无有效内容时为 null） */
  prompt: string | null;
  /** 是否为畸形记录 */
  malformed: boolean;
}

/** JSONL 文件扩展名集合 */
const JSONL_EXTENSIONS: ReadonlySet<string> = new Set<string>(['.jsonl', '.ndjson']);

/** 已剥离的粘贴/图片占位符 */
const PLACEHOLDER_PATTERN = /\[(?:Pasted text|Image) #\d+[^\]]*\]/g;

/** 连续空白模式 */
const WHITESPACE_PATTERN = /\s+/g;

/** 斜杠命令前缀（含全角） */
const COMMAND_PATTERN = /^[/／]/;

/** 支持的记录文本字段顺序 */
const TEXT_KEYS = ['display', 'text', 'prompt', 'message'] as const;

/** 扩展名匹配模式 */
const EXTENSION_PATTERN = /\.[^./\\]+$/;

/**
 * 判断值是否为普通对象。
 * @param value 原始值
 * @returns 是否为普通对象
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 识别历史文件格式。
 * @param source 历史文件来源
 * @returns 解析格式
 */
export function detectHistoryFormat(source: PredictHistorySource): PredictHistoryFormat {
  if (source.format) {
    return source.format;
  }
  /** 小写扩展名 */
  const extension = EXTENSION_PATTERN.exec(source.path.toLowerCase())?.[0] ?? '';
  return JSONL_EXTENSIONS.has(extension) ? 'jsonl' : 'text';
}

/**
 * 归一化提示文本：去占位符、折叠空白、去首尾、裁剪长度并丢弃命令。
 * @param raw 原始文本
 * @param maxChars 字符上限
 * @returns 归一化提示（无效时为 null）
 */
export function normalizeHistoryPrompt(raw: string, maxChars: number): string | null {
  /** 去占位符并折叠空白后的文本 */
  const collapsed = raw.replace(PLACEHOLDER_PATTERN, ' ').replace(WHITESPACE_PATTERN, ' ').trim();
  if (collapsed.length === 0 || COMMAND_PATTERN.test(collapsed)) {
    return null;
  }
  if (maxChars > 0 && collapsed.length > maxChars) {
    return collapsed.slice(0, maxChars).trim();
  }
  return collapsed;
}

/**
 * 从 JSON 值中提取提示文本。
 * @param value 解析后的 JSON 值
 * @returns 原始提示文本（无可用字段时为 null）
 */
function extractRecordText(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }
  if (!isRecord(value)) {
    return null;
  }
  for (const key of TEXT_KEYS) {
    /** 当前字段值 */
    const field = value[key];
    if (typeof field === 'string') {
      return field;
    }
  }
  return null;
}

/**
 * 解析一行历史记录。
 * @param line 原始行（不含换行符）
 * @param format 文件格式
 * @param maxChars 字符上限
 * @returns 解析结果
 */
export function parseHistoryLine(
  line: string,
  format: PredictHistoryFormat,
  maxChars: number,
): ParsedPredictHistoryLine {
  /** 去首尾的原始行 */
  const trimmed = line.replace(/\r$/, '');
  if (trimmed.trim().length === 0) {
    return { prompt: null, malformed: false };
  }
  if (format === 'text') {
    return { prompt: normalizeHistoryPrompt(trimmed, maxChars), malformed: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { prompt: null, malformed: true };
  }
  /** 原始提示文本 */
  const text = extractRecordText(parsed);
  if (text === null) {
    return { prompt: null, malformed: false };
  }
  return { prompt: normalizeHistoryPrompt(text, maxChars), malformed: false };
}
