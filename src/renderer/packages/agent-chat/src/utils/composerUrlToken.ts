// info composer internal-URL 令牌解析与模糊打分（scheme:// 补全菜单数据源）

// info 光标前 scheme:// 令牌（边界字符类与编辑器触发一致）
export const URL_TOKEN_RE = /(?:^|[\s"'`(<=])([a-z][a-z0-9+.-]*:\/{1,2}[^\s"'`()<>]*)$/i;

// info scheme 拆分
const SCHEME_SPLIT_RE = /^([a-z][a-z0-9+.-]*):\/{1,2}(.*)$/i;

// info 下拉候选上限
export const MAX_URL_SUGGESTIONS = 25;

// info 解析出的令牌上下文
export interface InternalUrlContext {
  // info 小写 scheme
  scheme: string;
  // info 斜杠后已键入文本（host + path）
  query: string;
  // info 从边界到光标的原始令牌（补全替换前缀）
  token: string;
}

// info 补全候选（RPC 供给形状）
export interface UrlCompletionCandidate {
  // info 斜杠后跟随文本
  value: string;
  // info 展示标签（缺省用 value）
  label?: string;
  // info 一行描述
  description?: string;
}

// info 下拉条目
export interface UrlCompletionItem {
  // info 插入值（含 scheme://）
  value: string;
  // info 展示标签
  label: string;
  // info 一行描述
  description?: string;
}

// info 匹配用解码（插入值可能百分号编码，如 ssh host alice%40prod）；非法编码原样返回
export function decodeUrlCompletionValue(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// info 提取光标前的 scheme:// 令牌；knownSchemes 提供时未注册 scheme 返回 null
export function extractInternalUrlContext(
  textBeforeCursor: string,
  knownSchemes?: readonly string[],
): InternalUrlContext | null {
  const tokenMatch = URL_TOKEN_RE.exec(textBeforeCursor);
  if (!tokenMatch) {
    return null;
  }
  const token = tokenMatch[1];
  const parts = SCHEME_SPLIT_RE.exec(token);
  if (!parts) {
    return null;
  }
  const scheme = parts[1].toLowerCase();
  if (knownSchemes && !knownSchemes.includes(scheme)) {
    return null;
  }
  return { scheme, query: parts[2] ?? '', token };
}

// info 子序列匹配（"wig" ~ "skill:wig"）
export function subsequenceMatch(query: string, target: string): boolean {
  if (query.length === 0) return true;
  if (query.length > target.length) return false;
  let qi = 0;
  for (let ti = 0; ti < target.length && qi < query.length; ti += 1) {
    if (query[qi] === target[ti]) qi += 1;
  }
  return qi === query.length;
}

// info 分层子序列打分（100/80/60/40−gaps·5；0 为不匹配）
export function subsequenceScore(query: string, target: string): number {
  if (query.length === 0) return 1;
  if (target === query) return 100;
  if (target.startsWith(query)) return 80;
  if (target.includes(query)) return 60;
  let qi = 0;
  let gaps = 0;
  let lastMatchIdx = -1;
  for (let ti = 0; ti < target.length && qi < query.length; ti += 1) {
    if (query[qi] === target[ti]) {
      if (lastMatchIdx >= 0 && ti - lastMatchIdx > 1) gaps += 1;
      lastMatchIdx = ti;
      qi += 1;
    }
  }
  if (qi !== query.length) return 0;
  return Math.max(1, 40 - gaps * 5);
}

// info 目录候选判定（trailing 斜杠/反斜杠，可带闭合引号）
export function isDirectoryCompletionValue(value: string): boolean {
  return /[\\/]["']?$/.test(value);
}

// info 对候选做模糊过滤 + 打分排序 + 上限截断（无匹配返回 null）
export function scoreUrlCompletions(
  context: InternalUrlContext,
  candidates: readonly UrlCompletionCandidate[],
): { items: UrlCompletionItem[]; prefix: string } | null {
  const query = context.query.toLowerCase();
  const scored: Array<{ item: UrlCompletionItem; score: number }> = [];
  for (const candidate of candidates) {
    const target = decodeUrlCompletionValue(candidate.value).toLowerCase();
    if (!subsequenceMatch(query, target)) continue;
    scored.push({
      item: {
        value: `${context.scheme}://${candidate.value}`,
        label: candidate.label ?? candidate.value,
        ...(candidate.description ? { description: candidate.description } : {}),
      },
      score: subsequenceScore(query, target),
    });
  }
  if (scored.length === 0) {
    return null;
  }
  scored.sort((a, b) => b.score - a.score);
  return { items: scored.slice(0, MAX_URL_SUGGESTIONS).map((entry) => entry.item), prefix: context.token };
}
