/**
 * toolResultShapeDetectCore — 工具结果形态探测纯核心（洋葱圈 Core 层）
 * 职责：基于有限采样识别 diff/源码/测试/JSON/表格/二进制载荷等形态特征；
 * 所有探测只看前缀或限定行数，避免对大结果整串切分。
 */

/** JSON 解析体积上限（字符）：超过时不做结构解析，防大结果 OOM */
export const JSON_PARSE_MAX_CHARS = 1_000_000;

/** 文本采样长度 */
const PROBE_CHARS = 8_000;

/** 二进制采样长度 */
const BINARY_PROBE_CHARS = 64_000;

/** 采样前缀（超长文本只取头部） */
export function samplePrefix(text: string, chars: number = PROBE_CHARS): string {
  return text.length <= chars ? text : text.slice(0, chars);
}

/** unified diff 检测（hunk 头 + 文件头） */
export function looksLikeDiff(probe: string): boolean {
  return /^@@ -\d/m.test(probe) && /^(?:diff --git |\+\+\+ |--- a\/)/m.test(probe);
}

/** 测试运行输出检测 */
export function looksLikeTestRun(probe: string): boolean {
  return /^(?:Tests?:\s+\d+|\d+ (?:passing|failing)\b|Test Suites?:\s+\d+|(?:PASS|FAIL)\s+\S)/m.test(
    probe,
  );
}

/** 源码投影检测（行号投影 + 代码特征） */
export function looksLikeSource(text: string, isSourceTool: boolean): boolean {
  if (isSourceTool) {
    return true;
  }
  const probe = samplePrefix(text);
  if (/\[outline\]/.test(probe)) {
    return true;
  }
  return (
    /^\s*\d+\|/m.test(probe) &&
    /(?:function |const |class |def |import |#include|=>|\);)/.test(probe)
  );
}

/** JSON 检测（体积过大不解析，防大结果 OOM） */
export function looksLikeJson(text: string, probe: string): boolean {
  const trimmed = probe.trimStart();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return false;
  }
  if (text.length > JSON_PARSE_MAX_CHARS) {
    return false;
  }
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** 长 base64 载荷行 */
const BASE64_LINE = /^[A-Za-z0-9+/]{60,}={0,2}$/;
/** data URL 载荷行 */
const DATA_URL_LINE = /^data:[\w/+.-]+;base64,/i;

/** 是否为二进制载荷行 */
export function isBinaryLine(line: string): boolean {
  const trimmed = line.trim();
  return DATA_URL_LINE.test(trimmed) || (trimmed.length >= 80 && BASE64_LINE.test(trimmed));
}

/** 二进制摘要检测（摘要标记或大量载荷行） */
export function looksLikeBinarySummary(probe: string): boolean {
  if (/(?:^|\n)(?:Binary file|\[binary|binary data)/i.test(probe)) {
    return true;
  }
  const lines = probe
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(0, 200);
  if (lines.length === 0) {
    return false;
  }
  if (lines.length === 1 && lines[0].trim().length >= 2_000 && isBinaryLine(lines[0])) {
    return true;
  }
  const binary = lines.filter(isBinaryLine).length;
  return lines.length >= 2 && binary >= Math.max(2, Math.floor(lines.length * 0.4));
}

/** 表格行判定：分隔符一致且首列非空，避免把缩进代码误判为表格 */
function isTableRow(line: string, kind: 'tab' | 'pipe' | 'spaces'): boolean {
  if (kind === 'tab') {
    const parts = line.split('\t');
    return parts.length >= 3 && parts[0].trim().length > 0 && parts[1].trim().length > 0;
  }
  if (kind === 'pipe') {
    const parts = line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|');
    return parts.length >= 2 && parts[0].trim().length > 0;
  }
  return /\S\s{2,}\S/.test(line);
}

/** 表格检测：同一分隔符覆盖 70% 以上非空行 */
export function looksLikeTable(probe: string): boolean {
  const lines = probe
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(0, 40);
  if (lines.length < 3) {
    return false;
  }
  const kinds: Array<'tab' | 'pipe' | 'spaces'> = ['tab', 'pipe', 'spaces'];
  const threshold = Math.ceil(lines.length * 0.7);
  return kinds.some(
    (kind) => lines.filter((line) => isTableRow(line, kind)).length >= threshold,
  );
}

/** 二进制采样长度（供分类器取前缀） */
export const BINARY_PROBE_LIMIT = BINARY_PROBE_CHARS;
