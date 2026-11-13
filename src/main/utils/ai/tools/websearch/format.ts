/**
 * 查询方言回拼
 * 按各搜索源语法能力将结构化查询重建为查询串
 */
import type { QueryTerm, StructuredQuery, QuerySyntax } from './query';

// 经典搜索引擎方言（支持 site:/日期/否定/OR 的完整操作符集）
export const GOOGLE_QUERY_SYNTAX: QuerySyntax = {
  phrases: true,
  negation: true,
  or: true,
  site: true,
  pathOperators: true,
  filetype: true,
  dateRange: true,
};

// HTML 免密引擎方言：路径型操作符降级为关键词，否定式保留，避免整页零结果
export const HTML_QUERY_SYNTAX: QuerySyntax = {
  phrases: true,
  negation: true,
  or: true,
  demotePathOperators: true,
};

// 渲染单个词条（按方言决定引号/否定）
function renderTerm(term: QueryTerm, syntax: QuerySyntax): string | undefined {
  if (term.negated && !syntax.negation) return undefined;
  const body = term.phrase && syntax.phrases ? `"${term.text}"` : term.text;
  return term.negated ? `-${body}` : body;
}

// 渲染词条序列（含 OR 分组；供解析器计算 text 字段与方言回拼复用）
export function renderTerms(terms: readonly QueryTerm[], syntax: QuerySyntax): string {
  const parts: string[] = [];
  for (let i = 0; i < terms.length; i++) {
    const term = terms[i];
    // 同组词条按方言渲染为 (a OR b) 或空格连接
    if (term.group !== undefined && syntax.or) {
      const members: string[] = [];
      let j = i;
      for (; j < terms.length && terms[j].group === term.group; j++) {
        const rendered = renderTerm(terms[j], syntax);
        if (rendered) members.push(rendered);
      }
      i = j - 1;
      if (members.length > 1) parts.push(`(${members.join(' OR ')})`);
      else if (members.length === 1) parts.push(members[0]);
      continue;
    }
    const rendered = renderTerm(term, syntax);
    if (rendered) parts.push(rendered);
  }
  return parts.join(' ');
}

// 按方言回拼查询串（空结果兜底：约束值作关键词，再兜底原始串）
export function formatQuery(query: StructuredQuery, syntax: QuerySyntax = {}): string {
  const parts: string[] = [];
  const text = renderTerms(query.terms, syntax);
  if (text) parts.push(text);
  // site 域回拼：多值 + OR 方言时括号分组
  if (syntax.site) {
    if (query.sites.length > 1 && syntax.or) parts.push(`(${query.sites.map((s) => `site:${s}`).join(' OR ')})`);
    else parts.push(...query.sites.map((s) => `site:${s}`));
    parts.push(...query.excludedSites.map((s) => `-site:${s}`));
  } else if (syntax.demotePathOperators) {
    // info 正向 site 降级为关键词（HTML 引擎常把 site: 当字面量导致零结果）
    parts.push(...query.sites);
    // info 否定式保留，继续表达排除意图
    parts.push(...query.excludedSites.map((s) => `-site:${s}`));
  }
  // path 域回拼：正向可降级为关键词，否定式始终保留
  const inUrl = query.inUrl ?? [];
  const fileTypes = query.fileTypes ?? query.filetypes ?? [];
  const excludedFileTypes = query.excludedFileTypes ?? query.excludedFiletypes ?? [];
  if (syntax.pathOperators) {
    parts.push(...inUrl.map((value) => `inurl:${value}`));
    if (fileTypes.length > 1 && syntax.or) parts.push(`(${fileTypes.map((ext) => `filetype:${ext}`).join(' OR ')})`);
    else parts.push(...fileTypes.map((ext) => `filetype:${ext}`));
  } else if (syntax.filetype) {
    if (fileTypes.length > 1 && syntax.or) parts.push(`(${fileTypes.map((ext) => `filetype:${ext}`).join(' OR ')})`);
    else parts.push(...fileTypes.map((ext) => `filetype:${ext}`));
  } else if (syntax.demotePathOperators) {
    parts.push(...inUrl);
    parts.push(...fileTypes);
  }
  parts.push(...(query.excludedInUrl ?? []).map((value) => `-inurl:${value}`));
  parts.push(...excludedFileTypes.map((ext) => `-filetype:${ext}`));
  if (syntax.dateRange) {
    if (query.after) parts.push(`after:${query.after}`);
    if (query.before) parts.push(`before:${query.before}`);
  }
  let result = parts.join(' ').trim();
  // 仅含操作符且方言未启用时：约束值降级为关键词
  if (!result) {
    result = [
      ...query.sites,
      ...query.excludedSites,
      ...(query.fileTypes ?? query.filetypes ?? []),
      ...(query.excludedFileTypes ?? query.excludedFiletypes ?? []),
    ]
      .join(' ')
      .trim();
  }
  return result || query.raw.trim();
}
