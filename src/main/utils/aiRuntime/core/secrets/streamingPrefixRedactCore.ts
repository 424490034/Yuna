/**
 * 流式半截凭据前缀脱敏。
 *
 * 模型逐帧输出时，一帧可能只带出凭据前缀的一部分（如 `sk`、`ghp`），
 * 等到下一帧才补齐正文。逐帧独立脱敏会漏掉这种跨帧拆分，因此这里维护
 * 极小状态：命中前缀后吞掉后续正文直到分隔符，确保半截凭据不落屏。
 */
import { CREDENTIAL_PATTERNS } from '../credentialPatternsCore';
import { redactCredentialPrefixes } from '../credentialPrefixCore';

/** 缺省占位符 */
const DEFAULT_PLACEHOLDER = '***';

/** 半截前缀最小可识别长度（过短会误伤普通单词） */
const MIN_PARTIAL_PREFIX_LENGTH = 3;

/** 分隔符集合：命中分隔符即认为凭据正文结束 */
const SEPARATOR_RE = /[\s"'`<>,;)\]}。，；：！？]/;

/** 叶子文本视为标识符字符 */
const IDENTIFIER_CHAR_RE = /[A-Za-z0-9_-]/;

/** 流式脱敏器 */
export interface StreamingPrefixRedactor {
  /** 推送一帧，返回可安全展示的文本 */
  push(chunk: string): string;
  /** 结束流并清空状态 */
  flush(): string;
}

/** 收集可用作前缀匹配的字面量（排除含空白或以符号开头的噪声前缀） */
function collectLiteralPrefixes(): string[] {
  const values = new Set<string>();
  for (const pattern of CREDENTIAL_PATTERNS) {
    for (const prefix of pattern.literalPrefixes ?? []) {
      if (prefix.length < MIN_PARTIAL_PREFIX_LENGTH) {
        continue;
      }
      if (prefix.startsWith('-') || /\s/.test(prefix)) {
        continue;
      }
      values.add(prefix);
    }
  }
  return [...values].sort((left, right) => right.length - left.length);
}

/** 模块级字面前缀表 */
const LITERAL_PREFIXES = collectLiteralPrefixes();

/** 判定位置前的字符是否构成标识符边界 */
function hasBoundary(text: string, start: number): boolean {
  if (start <= 0) {
    return true;
  }
  return !IDENTIFIER_CHAR_RE.test(text.charAt(start - 1));
}

/** 查找结尾处完整前缀开头的凭据 token 起点（未完结时按半截处理） */
function findTrailingTokenStart(text: string): number {
  for (const prefix of LITERAL_PREFIXES) {
    if (!text.endsWith(prefix) && !text.includes(prefix)) {
      continue;
    }
    let index = text.lastIndexOf(prefix);
    while (index >= 0) {
      const after = text.slice(index + prefix.length);
      if (hasBoundary(text, index) && !SEPARATOR_RE.test(after)) {
        return index;
      }
      index = index === 0 ? -1 : text.lastIndexOf(prefix, index - 1);
    }
  }
  return -1;
}

/** 查找结尾处只出现前缀片段的起点（跨帧拆分场景） */
function findTrailingPartialStart(text: string): number {
  for (const prefix of LITERAL_PREFIXES) {
    const max = Math.min(prefix.length - 1, text.length);
    for (let length = max; length >= MIN_PARTIAL_PREFIX_LENGTH; length -= 1) {
      const fragment = prefix.slice(0, length);
      if (!text.endsWith(fragment)) {
        continue;
      }
      const start = text.length - fragment.length;
      if (hasBoundary(text, start)) {
        return start;
      }
    }
  }
  return -1;
}

/**
 * 创建流式半截前缀脱敏器。
 *
 * @param placeholder 替换占位符（缺省 `***`）
 * @returns 推帧与收尾接口
 */
export function createStreamingPrefixRedactor(
  placeholder = DEFAULT_PLACEHOLDER,
): StreamingPrefixRedactor {
  /** 是否正在吞掉上一帧未完结的凭据正文 */
  let swallowing = false;

  return {
    push(chunk: string): string {
      if (chunk.length === 0) {
        return '';
      }
      let text = chunk;
      if (swallowing) {
        const separatorIndex = [...text].findIndex((char) => SEPARATOR_RE.test(char));
        if (separatorIndex < 0) {
          return '';
        }
        swallowing = false;
        text = text.slice(separatorIndex);
      }
      // info 先处理完整前缀命中（含中间位置的多段凭据）
      let output = redactCredentialPrefixes(text, placeholder).text;
      // info 再处理结尾未完结：完整前缀 token 或仅前缀片段
      const tokenStart = findTrailingTokenStart(text);
      const partialStart =
        tokenStart >= 0 ? -1 : findTrailingPartialStart(text);
      const cut = tokenStart >= 0 ? tokenStart : partialStart;
      if (cut >= 0) {
        swallowing = true;
        output = `${text.slice(0, cut)}${placeholder}`;
      }
      return output;
    },
    flush(): string {
      swallowing = false;
      return '';
    },
  };
}
