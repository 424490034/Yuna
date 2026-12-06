/**
 * builtinRules — 内置默认规则解析（frontmatter + 正文 → 规则对象）
 *
 * 口径：
 * - 内置规则以最低优先级 provider（builtin-defaults）参与分桶，同名用户/项目规则覆盖；
 * - frontmatter 支持标量与块序列（condition / astCondition / globs 等），
 *   以及 scope 逗号串（括号/花括号/引号内的逗号不切分）；
 * - 解析失败或无有效触发字段的条目丢弃，不向调用方抛出。
 */

import {
  BUILTIN_DEFAULTS_PROVIDER_ID,
  parseRuleAgents,
  type Rule,
} from './ruleTypes';
import { BUILTIN_RULE_SOURCES } from './builtinRuleSources';

/** frontmatter 解析值（标量字符串或字符串列表） */
type FrontmatterValue = string | string[];

/** 内置规则来源前缀（用于 _source.path 展示与 rule:// 索引） */
const BUILTIN_RULE_PATH_PREFIX = 'builtin-rules/';

/** 合法中断模式 */
const INTERRUPT_MODES: ReadonlySet<string> = new Set(['never', 'prose-only', 'tool-only', 'always']);

/** 合法重复模式 */
const REPEAT_MODES: ReadonlySet<string> = new Set(['once', 'after-gap', 'always']);

/** 中断模式类型 */
type RuleInterruptMode = NonNullable<Rule['interruptMode']>;

/** 重复模式类型 */
type RuleRepeatMode = NonNullable<Rule['repeatMode']>;

/** 解析标量值：双引号走 JSON（失败回退去引号），单引号去包裹并还原 '' */
function parseScalar(raw: string): string {
  const value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return String(JSON.parse(value));
    } catch {
      return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

/** 拆分 frontmatter：返回元数据行与正文（无 frontmatter 时元数据为空、正文为原文） */
function splitFrontmatter(content: string): { metaLines: string[]; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  if (!match) {
    return { metaLines: [], body: content };
  }
  return { metaLines: match[1].split(/\r?\n/), body: content.slice(match[0].length) };
}

/** 块序列项匹配（`- value`） */
const LIST_ITEM = /^\s*-\s*(.*)$/;

/** 解析 frontmatter 元数据（标量键值与块序列） */
function parseFrontmatterValues(metaLines: readonly string[]): Map<string, FrontmatterValue> {
  const meta = new Map<string, FrontmatterValue>();
  let index = 0;
  while (index < metaLines.length) {
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(metaLines[index].trim());
    if (!match) {
      index += 1;
      continue;
    }
    const key = match[1].toLowerCase();
    const inline = match[2].trim();
    if (inline.length > 0) {
      meta.set(key, parseScalar(inline));
      index += 1;
      continue;
    }
    const items: string[] = [];
    let cursor = index + 1;
    while (cursor < metaLines.length) {
      const rawLine = metaLines[cursor];
      const trimmedLine = rawLine.trim();
      // info 块序列内允许注释与空行，避免多条件规则被注释中断
      if (trimmedLine === '' || trimmedLine.startsWith('#')) {
        cursor += 1;
        continue;
      }
      const item = LIST_ITEM.exec(rawLine);
      if (!item) {
        break;
      }
      items.push(parseScalar(item[1]));
      cursor += 1;
    }
    // info 空块序列（无 `-` 项）保留为空列表，交由下游判定无有效条件
    meta.set(key, items);
    index = cursor;
  }
  return meta;
}

/** 取字符串列表字段（标量转单元素） */
function readStringList(value: FrontmatterValue | undefined): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  const raw = typeof value === 'string' ? [value] : value;
  const items = raw.map((item) => item.trim()).filter((item) => item.length > 0);
  return items.length > 0 ? items : undefined;
}

/** 取布尔字段（仅 true/false 字符串生效） */
function readBoolean(value: FrontmatterValue | undefined): boolean | undefined {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  return undefined;
}

/** 按顶层逗号切分 scope（括号/方括号/花括号/引号内的逗号不切分） */
function splitScopeTokens(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let quote: '"' | "'" | undefined;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    // info 引号段内原样保留
    if (quote) {
      current += char;
      if (char === quote && value[index - 1] !== '\\') {
        quote = undefined;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === '(') {
      parenDepth += 1;
    } else if (char === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (char === '[') {
      bracketDepth += 1;
    } else if (char === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (char === '{') {
      braceDepth += 1;
    } else if (char === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
    } else if (char === ',' && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      const token = current.trim();
      if (token.length > 0) {
        tokens.push(token);
      }
      current = '';
      continue;
    }
    current += char;
  }
  const tail = current.trim();
  if (tail.length > 0) {
    tokens.push(tail);
  }
  return tokens;
}

/** 解析 scope 字段为 token 列表（逗号串展开，去重） */
function readScope(value: FrontmatterValue | undefined): string[] | undefined {
  const raw = readStringList(value);
  if (!raw) {
    return undefined;
  }
  const tokens = raw.flatMap(splitScopeTokens).filter((token) => token.length > 0);
  return tokens.length > 0 ? Array.from(new Set(tokens)) : undefined;
}

/** 校验枚举字段（值不在允许集合时返回 undefined） */
function readEnum<T extends string>(
  value: FrontmatterValue | undefined,
  allowed: ReadonlySet<string>,
): T | undefined {
  if (typeof value !== 'string' || !allowed.has(value)) {
    return undefined;
  }
  return value as T;
}

/**
 * 解析单条内置规则 markdown。
 * @param name 规则名
 * @param content 原始 markdown（frontmatter + 正文）
 * @returns 规则对象；无有效触发字段返回 null
 */
export function parseBuiltinRuleMarkdown(name: string, content: string): Rule | null {
  const { metaLines, body } = splitFrontmatter(content);
  const meta = parseFrontmatterValues(metaLines);
  const condition = readStringList(meta.get('condition'));
  const astCondition = readStringList(meta.get('astcondition'));
  const questionRaw = meta.get('question');
  const question = typeof questionRaw === 'string' ? questionRaw.trim() : undefined;
  if (!condition && !astCondition && !question) {
    return null;
  }
  const descriptionRaw = meta.get('description');
  const description = typeof descriptionRaw === 'string' ? descriptionRaw.trim() : undefined;
  const globs = readStringList(meta.get('globs'));
  const alwaysApply = readBoolean(meta.get('alwaysapply'));
  const scope = readScope(meta.get('scope'));
  const agents = parseRuleAgents(meta.get('agents'));
  const interruptMode = readEnum<RuleInterruptMode>(meta.get('interruptmode'), INTERRUPT_MODES);
  const repeatMode = readEnum<RuleRepeatMode>(meta.get('repeatmode'), REPEAT_MODES);
  const trimmedBody = body.replace(/^\r?\n/, '');
  return {
    name,
    path: `${BUILTIN_RULE_PATH_PREFIX}${name}.md`,
    content: trimmedBody,
    ...(globs ? { globs } : {}),
    ...(alwaysApply !== undefined ? { alwaysApply } : {}),
    ...(description ? { description } : {}),
    ...(condition ? { condition } : {}),
    ...(astCondition ? { astCondition } : {}),
    ...(question ? { question } : {}),
    ...(scope ? { scope } : {}),
    ...(agents ? { agents } : {}),
    ...(interruptMode ? { interruptMode } : {}),
    ...(repeatMode ? { repeatMode } : {}),
    _source: { provider: BUILTIN_DEFAULTS_PROVIDER_ID, path: `${BUILTIN_RULE_PATH_PREFIX}${name}.md` },
  };
}

/** 内置规则 rule:// 元数据（与 UrlRuleMeta 结构兼容；无源文件） */
export interface BuiltinRuleUrlMeta {
  /** 规则名（rule://<name> 寻址键） */
  name: string;
  /** 规则正文（frontmatter 已剥离） */
  content: string;
  /** 规则描述（补全候选展示用） */
  description?: string;
}

/** 已解析内置规则缓存 */
let cachedRules: readonly Rule[] | undefined;

/**
 * 获取全部内置默认规则（按规则名排序；解析失败条目跳过）。
 * @returns 规则快照
 */
export function getBuiltinRules(): readonly Rule[] {
  if (cachedRules) {
    return cachedRules;
  }
  const parsed: Rule[] = [];
  for (const source of BUILTIN_RULE_SOURCES) {
    const rule = parseBuiltinRuleMarkdown(source.name, source.content);
    if (rule) {
      parsed.push(rule);
    }
  }
  parsed.sort((left, right) => (left.name < right.name ? -1 : 1));
  cachedRules = parsed;
  return cachedRules;
}

/**
 * 构造内置规则的 rule:// 元数据清单。
 * 口径与 streamRules 开关一致：`builtinRules === false` 时整体剔除，`disabledRules` 命中项剔除。
 * @param settings streamRules 设置块（未知形状时按默认启用处理）
 * @returns rule:// 元数据清单（无源文件）
 */
export function buildBuiltinRuleUrlMetas(settings: unknown): BuiltinRuleUrlMeta[] {
  const record =
    settings && typeof settings === 'object' && !Array.isArray(settings)
      ? (settings as Record<string, unknown>)
      : undefined;
  if (record?.builtinRules === false) {
    return [];
  }
  const disabled = new Set<string>();
  if (Array.isArray(record?.disabledRules)) {
    for (const name of record.disabledRules) {
      if (typeof name === 'string' && name.trim().length > 0) {
        disabled.add(name.trim());
      }
    }
  }
  return getBuiltinRules()
    .filter((rule) => !disabled.has(rule.name))
    .map((rule) => ({
      name: rule.name,
      content: rule.content,
      ...(rule.description ? { description: rule.description } : {}),
    }));
}
