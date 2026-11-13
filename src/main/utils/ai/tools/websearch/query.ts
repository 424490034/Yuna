/**
 * 结构化搜索查询解析
 * 将原始查询中的操作符（site:/-site:/after:/before:/lang:/引号短语/-词/OR）
 * 解析为结构化字段（方言回拼见 format.ts）
 */
import { renderTerms } from './format';

// 查询词条（自由文本的最小单元）
export interface QueryTerm {
  // 词条文本（不含引号与否定前缀）
  text: string;
  // 引号精确短语
  phrase?: boolean;
  // 否定词条（-词）
  negated?: boolean;
  // OR 分组编号（同组词条互为备选）
  group?: number;
}

// 结构化查询结果
export interface StructuredQuery {
  // 原始查询串
  raw: string;
  // 去除操作符后的自由文本（保留引号短语/否定/OR 分组）
  text: string;
  // 有序词条列表
  terms: QueryTerm[];
  // site: 限定站点（多值 OR）
  sites: string[];
  // -site: 排除站点
  excludedSites: string[];
  // inurl: 路径限定（多值 OR）
  inUrl?: string[];
  // -inurl: 路径排除
  excludedInUrl?: string[];
  // filetype:/ext: 文件类型限定
  fileTypes?: string[];
  // -filetype: 文件类型排除
  excludedFileTypes?: string[];
  // filetype: 限定文件类型（多值 OR）
  filetypes?: string[];
  // -filetype: 排除文件类型
  excludedFiletypes?: string[];
  // after: 起始日期（ISO YYYY-MM-DD）
  after?: string;
  // before: 截止日期（ISO YYYY-MM-DD）
  before?: string;
  // lang: 语言标签（小写，如 zh-cn）
  lang?: string;
  // 是否识别到任一操作符
  hasDirectives: boolean;
}

// 查询方言（回拼时启用的语法开关，缺省全关=纯关键词）
export interface QuerySyntax {
  // 回拼引号短语
  phrases?: boolean;
  // 回拼 -词 否定
  negation?: boolean;
  // 回拼 OR 分组
  or?: boolean;
  // 回拼 site:/-site:
  site?: boolean;
  // 回拼 inurl:/-inurl: 与 filetype:/-filetype:
  pathOperators?: boolean;
  // 回拼 filetype:/-filetype:
  filetype?: boolean;
  // 回拼 after:/before: 日期边界
  dateRange?: boolean;
  // 路径型操作符不可用时降级为关键词（HTML 引擎兜底）
  demotePathOperators?: boolean;
}

// 引号字符集合
const QUOTE_CHARS = new Set(['"', '\u201c', '\u201d']);

// 操作符匹配模式（可选 - 前缀 + 名称 + 值）
const DIRECTIVE_PATTERN = /^(-?)([a-zA-Z][a-zA-Z-]*):(.*)$/;

// 已识别的操作符名称集合
const DIRECTIVE_NAMES = new Set([
  'site',
  'domain',
  'after',
  'since',
  'before',
  'until',
  'lang',
  'language',
  'inurl',
  'filetype',
  'ext',
]);

// 判断字符是否为引号
function isQuote(ch: string): boolean {
  return QUOTE_CHARS.has(ch);
}

// 分词结果（quoted 标记引号短语整体）
interface RawToken {
  // 词元文本
  text: string;
  // 是否为引号包裹的短语
  quoted: boolean;
}

// 按空白切分查询串并保留引号短语整体
function tokenize(raw: string): RawToken[] {
  const tokens: RawToken[] = [];
  let current = '';
  let quoted = false;
  // 逐字符扫描：引号内内容累积为一个词元
  for (const ch of raw) {
    if (quoted) {
      if (isQuote(ch)) {
        if (current.trim().length > 0) tokens.push({ text: current.trim(), quoted: true });
        current = '';
        quoted = false;
        continue;
      }
      current += ch;
      continue;
    }
    if (isQuote(ch)) {
      if (current.trim().length > 0) tokens.push({ text: current.trim(), quoted: false });
      current = '';
      quoted = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.trim().length > 0) tokens.push({ text: current.trim(), quoted: false });
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim().length > 0) tokens.push({ text: current.trim(), quoted });
  return tokens;
}

// 将年月日组合为合法 ISO 日期（非法返回 undefined）
function isoDate(year: number, month: number, day: number): string | undefined {
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// 解析日期值为 ISO YYYY-MM-DD（支持 YYYY / YYYY-MM / YYYY-MM-DD，分隔符兼容 / 与 .）
export function parseDateValue(value: string): string | undefined {
  const text = value.trim();
  const match = /^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?$/.exec(text);
  if (!match) return undefined;
  return isoDate(Number(match[1]), match[2] ? Number(match[2]) : 1, match[3] ? Number(match[3]) : 1);
}

// 规范化站点值（小写、去协议头、去 *.* 通配前缀、去结尾斜杠点）
function normalizeSite(value: string): string {
  let site = value.trim().toLowerCase();
  site = site.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  if (site.startsWith('*.')) site = site.slice(2);
  site = site.replace(/[/.]+$/, '');
  return site;
}

// 规范化文件类型值（小写、去前导点，仅保留字母数字）
function normalizeFiletype(value: string): string | undefined {
  const ext = value.trim().toLowerCase().replace(/^\./, '');
  return /^[a-z0-9]+$/.test(ext) ? ext : undefined;
}

// 取语言标签的主子标签（zh-cn → zh）
export function primaryLang(lang: string | undefined): string | undefined {
  if (!lang) return undefined;
  const primary = lang.toLowerCase().split('-')[0];
  return primary || undefined;
}
// 解析原始查询为结构化查询（容错：非法操作符值降级为普通词）
export function parseSearchQuery(raw: string): StructuredQuery {
  const query: StructuredQuery = {
    raw,
    text: '',
    terms: [],
    sites: [],
    excludedSites: [],
    fileTypes: [],
    excludedFileTypes: [],
    filetypes: [],
    excludedFiletypes: [],
    hasDirectives: false,
  };
  const tokens = tokenize(raw);
  // 待否定标记（-词 作用于下一个词条）
  let negateNext = false;
  // 待 OR 标记（与前一个词条成组）
  let orPending = false;
  // 分组编号序列
  let groupSeq = 0;

  // 追加词条并处理 OR 分组
  const pushTerm = (text: string, phrase: boolean): void => {
    const negated = negateNext;
    negateNext = false;
    const term: QueryTerm = { text };
    if (phrase) term.phrase = true;
    if (negated) term.negated = true;
    // OR 标记挂起时与前一词条成组
    if (orPending) {
      const prev = query.terms[query.terms.length - 1];
      if (prev && prev.group === undefined) {
        prev.group = ++groupSeq;
      }
      if (prev) term.group = prev.group;
    }
    orPending = false;
    query.terms.push(term);
  };

  for (const token of tokens) {
    // 引号短语直接成词
    if (token.quoted) {
      pushTerm(token.text, true);
      continue;
    }
    // 裸 OR 操作符
    if (token.text === 'OR') {
      orPending = true;
      query.hasDirectives = true;
      continue;
    }
    // 剥离 - 前缀（-site: 与 -词 两种形态）
    let text = token.text;
    let negated = false;
    if (text.startsWith('-') && text.length > 1) {
      negated = true;
      negateNext = false;
      text = text.slice(1);
    } else if (text === '-') {
      // 独立 - 号：否定下一个词条
      negateNext = true;
      query.hasDirectives = true;
      continue;
    }
    // 操作符识别
    const match = DIRECTIVE_PATTERN.exec(text);
    const name = match?.[2].toLowerCase();
    if (match && name && DIRECTIVE_NAMES.has(name)) {
      const value = match[3].trim();
      // 值为空：降级为普通词（容错）
      if (!value) {
        pushTerm(text, false);
        continue;
      }
      query.hasDirectives = true;
      switch (name) {
        // site 域：多值 OR / 排除
        case 'site':
        case 'domain': {
          const site = normalizeSite(value);
          if (site) (negated ? query.excludedSites : query.sites).push(site);
          break;
        }
        // 日期域：非法值降级为普通词
        case 'after':
        case 'since': {
          const iso = parseDateValue(value);
          if (!iso) {
            pushTerm(text, false);
            break;
          }
          query.after = iso;
          break;
        }
        case 'before':
        case 'until': {
          const iso = parseDateValue(value);
          if (!iso) {
            pushTerm(text, false);
            break;
          }
          query.before = iso;
          break;
        }
        // 文件类型域：去掉前导点并按扩展名存储，非法值降级为普通词（同时兼容 fileTypes/filetypes 两套字段）
        case 'filetype':
        case 'ext': {
          const ext = normalizeFiletype(value);
          if (!ext) {
            pushTerm(text, false);
            break;
          }
          if (negated) {
            (query.excludedFileTypes ??= []).push(ext);
            (query.excludedFiletypes ??= []).push(ext);
          } else {
            (query.fileTypes ??= []).push(ext);
            (query.filetypes ??= []).push(ext);
          }
          break;
        }
        // 语言域：小写存储（方言回拼时取主子标签）
        case 'lang':
        case 'language':
          query.lang = value.toLowerCase();
          break;
        // 路径域：HTML 引擎可降级为关键词
        case 'inurl':
          if (negated) {
            (query.excludedInUrl ??= []).push(value);
          } else {
            (query.inUrl ??= []).push(value);
          }
          break;
        default:
          break;
      }
      continue;
    }
    // 普通词条（保留 -词 否定语义）
    if (negated) {
      negateNext = true;
    }
    pushTerm(text, false);
  }

  query.text = renderTerms(query.terms, { phrases: true, negation: true, or: true });
  return query;
}
