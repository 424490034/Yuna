/**
 * jsonQueryCore — read_file 的 JSON 查询子集（纯函数，无 IO）
 *
 * 路径形态 `xxx.json?q=<filter>`：在本地用内置 jq 子集求值，不依赖外部 jaq/jq 二进制。
 * 支持的过滤器：`.`、`.foo`、`.foo.bar`、`.foo[]`、`.[]`、`.[N]`、`["key"]`、`|` 管道、
 * `select(.field == "x")`（含 ==/!=/</>/<=/>= 与裸字段真值判定）。
 * 不支持的语法一律抛 {@link JsonQueryError}（调用方转成 error 文本），绝不静默返回空。
 */
import { assertBoundedJsonSize, BoundedJsonReadError } from '../../../../boundedJson';

/** JSON 查询源文本字节上限（超出直接拒绝，避免一次性解析超大文件） */
export const JSON_QUERY_MAX_SOURCE_BYTES = 16 * 1024 * 1024;

/** JSON 值（查询子集只处理 JSON 数据模型内的值） */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

/** 查询结果分页（offset 从 0 起；limit 为单页条目上限） */
export interface JsonQueryPage {
  offset: number;
  limit: number;
}

/** 从查询串解析出的选择器 */
export interface JsonSelector {
  query: string;
  raw: boolean;
  compact: boolean;
  page?: JsonQueryPage;
}

/** 一次 JSON 查询读取请求（路径 + 选择器 + 可选行选择器区间） */
export interface JsonReadRequest {
  jsonPath: string;
  selector: JsonSelector;
  /** `:N-M` 行选择器在查询输出上的切片区间（解析失败为空） */
  lineSelector?: string;
}

/** 默认单页条目数 */
export const DEFAULT_JSON_QUERY_LIMIT = 100;

/** 单页条目数硬上限 */
export const MAX_JSON_QUERY_LIMIT = 1000;

/** JSON 文件名模式（含备份/日期副本：config.json.bak、data.jsonl~） */
const JSON_NAME_RE = /\.(?:jsonl?|ndjson)(?:[.~][^/\\]*)?$/i;

/** 查询不支持时的错误（消息已带 error 前缀，可直接作为工具结果返回） */
export class JsonQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JsonQueryError';
  }
}

/** 是否 JSON 系文件名 */
export function isJsonLikeName(filePath: string): boolean {
  return JSON_NAME_RE.test(filePath);
}

/**
 * 内容是否以对象/数组开头（跳过 UTF-8 BOM 与空白）
 * @param text 文件文本（可只取头部）
 */
export function opensLikeJson(text: string): boolean {
  let index = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (index < text.length) {
    const code = text.charCodeAt(index);
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      index += 1;
      continue;
    }
    return text[index] === '{' || text[index] === '[';
  }
  return false;
}

/**
 * 判定查询目标是否按 JSON 处理
 *
 * 文件名是 .json/.jsonl/.ndjson 直接准入；其他名字（备份、无扩展名）要求内容像 JSON，
 * 这样 `photo.png?q=` 之类仍走原图片通道，不会被查询路由吞掉。
 * @param basePath 去掉查询串后的路径
 * @param text 文件文本
 */
export function isJsonQueryCandidate(basePath: string, text: string): boolean {
  return isJsonLikeName(basePath) || opensLikeJson(text);
}

/** 按首个 `?` 拆分路径与查询串 */
export function splitJsonQueryTarget(readPath: string): {
  jsonPath: string;
  queryString: string;
} | null {
  const index = readPath.indexOf('?');
  if (index === -1) {
    return null;
  }
  return {
    jsonPath: readPath.slice(0, index),
    queryString: readPath.slice(index + 1),
  };
}

/** 查询串参数名白名单（未命中白名单的查询串不认作 JSON 查询） */
const SELECTOR_PARAM_NAMES: ReadonlySet<string> = new Set([
  'q',
  'query',
  'raw',
  'compact',
  'offset',
  'limit',
]);

/** 百分号解码（非法编码按原文保留：jq 的 `%` 取模不是合法编码） */
function decodeLoose(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** 解析非负整数参数（非法/越界返回 undefined） */
function parseCount(value: string | null, min: number): number | undefined {
  if (value === null) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : undefined;
}

/**
 * 解析查询串为选择器
 *
 * 只带修饰符或空过滤器时等价于 `.`；整串没有白名单参数时返回 null（视为普通路径）。
 * @param queryString `?` 之后的查询串
 */
export function parseJsonSelector(queryString: string): JsonSelector | null {
  const params = new Map<string, string>();
  for (const pair of queryString.split('&')) {
    if (pair === '') {
      continue;
    }
    const eq = pair.indexOf('=');
    const name = eq === -1 ? pair : pair.slice(0, eq);
    const rawValue = eq === -1 ? '' : pair.slice(eq + 1);
    if (!params.has(name)) {
      params.set(name, rawValue);
    }
  }
  const matched = [...params.keys()].some((name) => SELECTOR_PARAM_NAMES.has(name));
  if (!matched) {
    return null;
  }
  const rawQuery = params.get('q') ?? params.get('query') ?? '.';
  const query = decodeLoose(rawQuery).trim() === '' ? '.' : decodeLoose(rawQuery);
  const flag = (name: string): boolean => {
    const value = params.get(name)?.toLowerCase();
    return value === 'true' || value === '1';
  };
  // info offset/limit 各自独立解析：只给 limit 时 offset 取 0，只给 offset 时 limit 取默认值
  const offset = parseCount(params.get('offset') ?? null, 0);
  const limit = parseCount(params.get('limit') ?? null, 1);
  return {
    query,
    raw: flag('raw'),
    compact: flag('compact'),
    page:
      offset === undefined && limit === undefined
        ? undefined
        : {
            offset: offset ?? 0,
            limit: Math.min(limit ?? DEFAULT_JSON_QUERY_LIMIT, MAX_JSON_QUERY_LIMIT),
          },
  };
}

/** 行选择器尾部片段（`:1-20`、`:3`、`:-5`；不含 `=`/`]` 等查询串字符） */
const TRAILING_LINE_SELECTOR_RE = /:((?:\d+[+-]?\d*(?:\.\.\d*)?|-\d+)(?:,(?:\d+[+-]?\d*(?:\.\.\d*)?|-\d+))*)$/;

/**
 * 解析 `path.json?q=...` 读取请求（末尾可带 `:1-20` 行选择器）
 * @param readPath 工具入参路径
 * @returns 非 JSON 查询形态返回 null（调用方走原文件管道）
 */
export function parseJsonReadRequest(readPath: string): JsonReadRequest | null {
  const tail = TRAILING_LINE_SELECTOR_RE.exec(readPath);
  const lineSelector = tail ? (tail[1] as string) : undefined;
  const withoutSelector = tail ? readPath.slice(0, readPath.length - (tail[0] as string).length) : readPath;
  const target = splitJsonQueryTarget(withoutSelector);
  if (!target || target.jsonPath === '') {
    return null;
  }
  const selector = parseJsonSelector(target.queryString);
  if (!selector) {
    return null;
  }
  return lineSelector === undefined
    ? { jsonPath: target.jsonPath, selector }
    : { jsonPath: target.jsonPath, selector, lineSelector };
}

/** 路径片段：字段取值 */
interface KeySegment {
  kind: 'key';
  key: string;
}

/** 路径片段：下标取值（负数自尾部计） */
interface IndexSegment {
  kind: 'index';
  index: number;
}

/** 路径片段：数组元素/对象值展开 */
interface IterateSegment {
  kind: 'iterate';
}

type PathSegment = KeySegment | IndexSegment | IterateSegment;

/** select 条件：路径取值与字面量比较（无字面量时按真值判定） */
interface SelectCondition {
  path: PathSegment[];
  operator?: '==' | '!=' | '<' | '>' | '<=' | '>=';
  value?: JsonValue;
}

/** 过滤器阶段：路径转换或 select 判定 */
type FilterStage = { kind: 'path'; segments: PathSegment[] } | { kind: 'select'; condition: SelectCondition };

/** 不支持的过滤器（内部抛出，边界统一包成 JsonQueryError） */
class UnsupportedFilter extends Error {}

/** 构造不支持的过滤器错误 */
function unsupported(reason: string): UnsupportedFilter {
  return new UnsupportedFilter(reason);
}

/** 标识符字符判定（jq 字段名允许字母数字下划线） */
function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

/**
 * 解析路径表达式（`.[]`、`.a.b`、`.a[0]`、`["k"]` 组合）
 * @param text 表达式文本
 * @returns 路径片段序列（空序列表示恒等 `.`）
 */
function parsePathExpression(text: string): PathSegment[] {
  const source = text.trim();
  if (source === '' || source === '.') {
    return [];
  }
  if (source[0] !== '.' && source[0] !== '[') {
    throw unsupported(`path must start with "." or "[" (got ${JSON.stringify(source)})`);
  }
  const segments: PathSegment[] = [];
  let index = 0;
  while (index < source.length) {
    const ch = source[index];
    if (ch === '.') {
      index += 1;
      if (index < source.length && source[index] === '[') {
        continue;
      }
      const start = index;
      while (index < source.length && isIdentChar(source[index] as string)) {
        index += 1;
      }
      if (start === index) {
        // 单个 `.`（后缀位置）为恒等，允许 `. | .` 这类写法
        if (index >= source.length) {
          return segments;
        }
        throw unsupported(`expected a field name after "." at ${index} in ${JSON.stringify(source)}`);
      }
      segments.push({ kind: 'key', key: source.slice(start, index) });
      continue;
    }
    if (ch === '[') {
      const close = source.indexOf(']', index);
      if (close === -1) {
        throw unsupported(`unbalanced "[" in ${JSON.stringify(source)}`);
      }
      const inner = source.slice(index + 1, close).trim();
      index = close + 1;
      if (inner === '') {
        segments.push({ kind: 'iterate' });
        continue;
      }
      if (/^-?\d+$/.test(inner)) {
        segments.push({ kind: 'index', index: Number.parseInt(inner, 10) });
        continue;
      }
      if (inner.length >= 2 && inner[0] === '"' && inner[inner.length - 1] === '"') {
        segments.push({ kind: 'key', key: parseStringLiteral(inner) });
        continue;
      }
      throw unsupported(`unsupported bracket expression [${inner}] in ${JSON.stringify(source)}`);
    }
    throw unsupported(`unexpected ${JSON.stringify(ch)} at ${index} in ${JSON.stringify(source)}`);
  }
  return segments;
}

/** 解析 JSON 字符串字面量（含引号；字面量非法时明确报错） */
function parseStringLiteral(literal: string): string {
  try {
    const parsed: unknown = JSON.parse(literal);
    if (typeof parsed === 'string') {
      return parsed;
    }
  } catch {
    /* 落到下方统一报错 */
  }
  throw unsupported(`invalid string literal ${literal}`);
}

/**
 * 解析比较字面量（字符串/数字/true/false/null）
 * @param text 字面量文本
 */
function parseLiteral(text: string): JsonValue {
  const trimmed = text.trim();
  if (trimmed === 'null') return null;
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed.startsWith('"')) {
    return parseStringLiteral(trimmed);
  }
  if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }
  throw unsupported(`unsupported literal ${JSON.stringify(trimmed)} (only strings, numbers, true/false/null)`);
}

/** 顶层分隔符切分（跳过字符串与括号内部） */
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inString = false;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (inString) {
      if (ch === '\\') {
        index += 1;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth -= 1;
    } else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** 解析 select 参数为条件 */
function parseSelectCondition(argument: string): SelectCondition {
  const text = argument.trim();
  if (text === '') {
    throw unsupported('select(...) requires a condition');
  }
  if (/\b(?:and|or)\b/.test(text)) {
    throw unsupported('select(...) does not support and/or; use separate pipes');
  }
  const comparison = /^(.*?)(==|!=|<=|>=|<|>)(.*)$/.exec(text);
  if (comparison) {
    const left = (comparison[1] as string).trim();
    const operator = comparison[2] as SelectCondition['operator'];
    const right = (comparison[3] as string).trim();
    return {
      path: parsePathExpression(left),
      operator,
      value: parseLiteral(right),
    };
  }
  return { path: parsePathExpression(text) };
}

/**
 * 解析过滤器为阶段序列（`|` 管道）
 * @param query 过滤器文本
 */
function parseFilter(query: string): FilterStage[] {
  const stages = splitTopLevel(query, '|');
  const parsed: FilterStage[] = [];
  for (const stageText of stages) {
    const text = stageText.trim();
    if (text === '') {
      throw unsupported('empty pipeline stage');
    }
    if (text.startsWith('select(')) {
      if (!text.endsWith(')')) {
        throw unsupported(`unbalanced select( in ${JSON.stringify(text)}`);
      }
      parsed.push({ kind: 'select', condition: parseSelectCondition(text.slice('select('.length, -1)) });
      continue;
    }
    parsed.push({ kind: 'path', segments: parsePathExpression(text) });
  }
  return parsed;
}

/** jq 类型名（错误话术按 jq 习惯） */
function jsonTypeOf(value: JsonValue): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/**
 * 按路径片段取值（jq 语义：缺失字段与 null 上取字段得 null；类型不符报错）
 * @param value 起始值
 * @param segments 路径片段
 * @returns 取值结果（迭代片段会展开为多值）
 */
function applyPath(value: JsonValue, segments: readonly PathSegment[]): JsonValue[] {
  let current: JsonValue[] = [value];
  for (const segment of segments) {
    const next: JsonValue[] = [];
    for (const item of current) {
      if (segment.kind === 'iterate') {
        if (Array.isArray(item)) {
          next.push(...item);
          continue;
        }
        if (item !== null && typeof item === 'object') {
          next.push(...Object.values(item));
          continue;
        }
        throw new JsonQueryError(`error: cannot iterate over ${jsonTypeOf(item)}`);
      }
      if (segment.kind === 'key') {
        if (item === null) {
          next.push(null);
          continue;
        }
        if (typeof item === 'object' && !Array.isArray(item)) {
          next.push(Object.prototype.hasOwnProperty.call(item, segment.key) ? item[segment.key] : null);
          continue;
        }
        throw new JsonQueryError(`error: cannot index ${jsonTypeOf(item)} with "${segment.key}"`);
      }
      if (item === null) {
        next.push(null);
        continue;
      }
      if (Array.isArray(item)) {
        const resolved = segment.index < 0 ? item.length + segment.index : segment.index;
        next.push(resolved >= 0 && resolved < item.length ? item[resolved] : null);
        continue;
      }
      throw new JsonQueryError(`error: cannot index ${jsonTypeOf(item)} with number`);
    }
    current = next;
  }
  return current;
}

/** jq 真值语义：false 与 null 为假，其余（含 0、""）为真 */
function isTruthy(value: JsonValue): boolean {
  return value !== false && value !== null;
}

/** 值相等（JSON 深度相等） */
function jsonEquals(left: JsonValue, right: JsonValue): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** 比较运算（数字与字符串可比；其余组合为 false） */
function compareValues(left: JsonValue, right: JsonValue): number | null {
  if (typeof left === 'number' && typeof right === 'number') {
    return left - right;
  }
  if (typeof left === 'string' && typeof right === 'string') {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  return null;
}

/** 求值 select 条件 */
function evaluateCondition(condition: SelectCondition, value: JsonValue): boolean {
  const targets = applyPath(value, condition.path);
  if (condition.operator === undefined) {
    return targets.some((target) => isTruthy(target));
  }
  const expected = condition.value as JsonValue;
  return targets.some((target) => {
    switch (condition.operator) {
      case '==':
        return jsonEquals(target, expected);
      case '!=':
        return !jsonEquals(target, expected);
      default:
        break;
    }
    const diff = compareValues(target, expected);
    if (diff === null) {
      return false;
    }
    if (condition.operator === '<') return diff < 0;
    if (condition.operator === '>') return diff > 0;
    if (condition.operator === '<=') return diff <= 0;
    return diff >= 0;
  });
}

/**
 * 解析输入文档（.json 单文档；.jsonl/.ndjson 逐行多文档）
 * @param text 文件文本
 * @param filePath 目标路径（决定是否按行解析）
 */
export function parseJsonDocuments(text: string, filePath: string): JsonValue[] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  try {
    assertBoundedJsonSize(source, JSON_QUERY_MAX_SOURCE_BYTES);
  } catch (error) {
    if (error instanceof BoundedJsonReadError) {
      throw new JsonQueryError(
        `error: ${filePath} is too large for JSON query (limit ${JSON_QUERY_MAX_SOURCE_BYTES} bytes); ` +
          'narrow the file or query a smaller document',
      );
    }
    throw error;
  }
  if (/\.(?:jsonl|ndjson)(?:[.~][^/\\]*)?$/i.test(filePath)) {
    const documents: JsonValue[] = [];
    const lines = source.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = (lines[index] as string).trim();
      if (line === '') {
        continue;
      }
      try {
        documents.push(JSON.parse(line) as JsonValue);
      } catch (error) {
        throw new JsonQueryError(
          `error: line ${index + 1} of ${filePath} is not valid JSON (${error instanceof Error ? error.message : String(error)})`,
        );
      }
    }
    return documents;
  }
  if (source.trim() === '') {
    return [];
  }
  try {
    return [JSON.parse(source) as JsonValue];
  } catch (error) {
    throw new JsonQueryError(
      `error: ${filePath} is not valid JSON (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

/** 单值渲染（`-r` 只影响字符串；`-c` 走紧凑输出） */
function renderValue(value: JsonValue, selector: JsonSelector): string {
  if (selector.raw && typeof value === 'string') {
    return value;
  }
  return selector.compact ? JSON.stringify(value) : JSON.stringify(value, null, 2);
}

/** 续读提示（与页参数同一过滤器，可直接拼接继续） */
function continuationHint(
  selector: JsonSelector,
  page: JsonQueryPage,
  nextOffset: number,
  remaining?: number,
): string {
  const flags = `${selector.raw ? '&raw=true' : ''}${selector.compact ? '&compact=true' : ''}`;
  const count = remaining === undefined ? 'more results' : `${remaining} more items`;
  const query = selector.query.replaceAll('%', '%25').replaceAll('&', '%26');
  return `[${count}; append ?q=${query}${flags}&limit=${page.limit}&offset=${nextOffset} to continue]`;
}

/**
 * 执行 JSON 查询（纯函数：输入文本 → 渲染结果）
 *
 * 无分页时输出全部结果；带分页时单数组结果按元素翻页，其余按结果流翻页。
 * 不支持的过滤器抛 {@link JsonQueryError}（明确报错，不返回空串）。
 * @param text 文件文本
 * @param filePath 目标路径（决定 .jsonl 逐行解析）
 * @param selector 查询选择器
 */
export function executeJsonQuery(text: string, filePath: string, selector: JsonSelector): string {
  let stages: FilterStage[];
  try {
    stages = parseFilter(selector.query);
  } catch (error) {
    if (error instanceof UnsupportedFilter) {
      throw new JsonQueryError(
        `error: unsupported JSON filter \`${selector.query}\`: ${error.message}. ` +
          'Supported subset: `.`, `.field`, `.a.b`, `.a[]`, `.[]`, `.[N]`, `|` pipes, and `select(.field == "x")` (==/!=/</>/<=/>=).',
      );
    }
    throw error;
  }

  const documents = parseJsonDocuments(text, filePath);
  let values: JsonValue[] = documents;
  for (const stage of stages) {
    const next: JsonValue[] = [];
    for (const value of values) {
      if (stage.kind === 'path') {
        next.push(...applyPath(value, stage.segments));
      } else if (evaluateCondition(stage.condition, value)) {
        next.push(value);
      }
    }
    values = next;
  }

  const { page } = selector;
  if (!page) {
    if (values.length === 0) {
      return `[no values matched filter \`${selector.query}\`]`;
    }
    return values.map((value) => renderValue(value, selector)).join('\n');
  }

  // info 单个数组结果按元素翻页（页仍是数组），与 jq 管道行为一致
  if (values.length === 1 && Array.isArray(values[0])) {
    const items = values[0];
    const slice = items.slice(page.offset, page.offset + page.limit);
    const remaining = items.length - page.offset - slice.length;
    const rendered = renderValue(slice, selector);
    return remaining > 0
      ? `${rendered}\n${continuationHint(selector, page, page.offset + slice.length, remaining)}`
      : rendered;
  }

  const slice = values.slice(page.offset, page.offset + page.limit);
  const lines = slice.map((value) => renderValue(value, selector));
  const more = values.length > page.offset + slice.length;
  if (more) {
    lines.push(continuationHint(selector, page, page.offset + slice.length));
  } else if (slice.length === 0 && page.offset > 0) {
    lines.push(`[offset ${page.offset} is past the last result (${values.length} total)]`);
  }
  return lines.length === 0 ? `[no values matched filter \`${selector.query}\`]` : lines.join('\n');
}
