/**
 * credentialPrefixCore — 半截凭证前缀脱敏纯函数
 *
 * 与完整凭据形态识别互补：凭据尚未输入完整、或熵值/长度未达门槛时，
 * 只要命中厂商标识前缀（sk-/gh/glpat/xox 等）即整体脱敏，避免半截凭据外泄。
 */

import { CREDENTIAL_PREFIX_RULES, type RedactResult } from './credentialPatternsCore';

/** 前缀后取连续非空白字符的 token 规则（半截凭据仍整体脱敏） */
const PREFIX_TOKEN_RE = new RegExp(
  `(?<![A-Za-z0-9_-])(?:${CREDENTIAL_PREFIX_RULES.filter((rule) => rule.mode === 'token')
    .map((rule) => rule.source)
    .join('|')})\\S*`,
  'g',
);

/** Bearer 后长 token 门槛（与完整 Bearer 形态一致，避免普通词误伤） */
const BEARER_TOKEN_MIN_LENGTH = 20;

/** Bearer 后 token 规则：仅认足够长度的 token 正文 */
const PREFIX_BEARER_RE = new RegExp(
  `(?<=\\b(?:${CREDENTIAL_PREFIX_RULES.filter((rule) => rule.mode === 'bearer-token')
    .map((rule) => rule.source)
    .join('|')}))[A-Za-z0-9._~+/=-]{${BEARER_TOKEN_MIN_LENGTH},}`,
  'gi',
);

/** PEM 标签（私钥标准标签与 PGP 私钥块标签） */
const PEM_LABEL = '(?:[A-Z0-9 ]*PRIVATE KEY|PGP PRIVATE KEY BLOCK)';

/** 完整 PEM 私钥块：完整头 + 至少一行 base64 正文（缺尾行时脱敏到正文末尾） */
const PREFIX_PEM_BLOCK_RE = new RegExp(
  `-----BEGIN ${PEM_LABEL}-----[ \\t]*\\r?\\n[A-Za-z0-9+/=]{16,}[^\\r\\n]*(?:\\r?\\n[A-Za-z0-9+/=]{16,}[^\\r\\n]*)*(?:\\r?\\n[ \\t]*-----END ${PEM_LABEL}-----)?`,
  'g',
);

/** 本流水线生成的占位形态（可逆/静态/半截），前缀扫描必须跳过 */
const SECRET_PLACEHOLDER_SHAPE_RE = /<secret:[a-z0-9-]+(?::[a-z0-9]+)?>/g;

/** 用等长空白遮蔽占位符，保持下标不变且不参与前缀匹配 */
function maskSecretPlaceholders(text: string): string {
  return text.replace(SECRET_PLACEHOLDER_SHAPE_RE, (match) => ' '.repeat(match.length));
}

/** 收集前缀规则命中的区间 */
function collectPrefixSpans(text: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const regex of [PREFIX_TOKEN_RE, PREFIX_PEM_BLOCK_RE, PREFIX_BEARER_RE]) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (match[0].length > 0) {
        spans.push([match.index, match.index + match[0].length]);
      } else {
        regex.lastIndex += 1;
      }
    }
  }
  return spans;
}

/**
 * 半截凭证前缀脱敏：绕过完整 token 长度与熵门限，
 * 命中厂商标识前缀即把其后连续非空白内容整体替换。
 *
 * @param text 待脱敏文本
 * @param placeholder 替换占位符（缺省 `***`）
 * @returns 脱敏结论
 */
export function redactCredentialPrefixes(text: string, placeholder = '***'): RedactResult {
  const spans = collectPrefixSpans(maskSecretPlaceholders(text));
  if (spans.length === 0) {
    return { text, hits: 0, names: [] };
  }
  // info 按起点升序、同起点长者优先，再合并重叠区间
  spans.sort((left, right) => left[0] - right[0] || right[1] - left[1]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of spans) {
    const last = merged[merged.length - 1];
    if (last && start < last[1]) {
      last[1] = Math.max(last[1], end);
      continue;
    }
    merged.push([start, end]);
  }
  // info 从后向前替换，避免下标漂移
  let output = text;
  for (let index = merged.length - 1; index >= 0; index -= 1) {
    const [start, end] = merged[index];
    output = `${output.slice(0, start)}${placeholder}${output.slice(end)}`;
  }
  return { text: output, hits: merged.length, names: ['credential-prefix'] };
}
