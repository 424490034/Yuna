import type {
  DownloadPluginDeclarativeRule,
  DownloadPluginFilenameTemplateRule,
  DownloadPluginRuleMatch,
  DownloadPluginRuleMatchType,
  DownloadPluginUrlRewriteRule,
} from '../types';

/** 规则标识格式 */
const RULE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

/** 最大规则数量 */
const MAX_RULES = 32;

/** 最大匹配长度 */
const MAX_MATCH_LENGTH = 256;

/** 最大替换长度 */
const MAX_REPLACEMENT_LENGTH = 2048;

/** 最大模板长度 */
const MAX_TEMPLATE_LENGTH = 256;

/** 文件名模板允许变量 */
const ALLOWED_TEMPLATE_VARS: ReadonlySet<string> = new Set([
  'name',
  'ext',
  'host',
  'date',
]);

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取非空字符串 */
const readString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  if (typeof value !== 'string') {
    throw new Error(`清单字段 ${field} 必须为字符串`);
  }
  if (!value.trim()) {
    throw new Error(`清单字段 ${field} 不能为空`);
  }
  if (value.length > maxLength) {
    throw new Error(`清单字段 ${field} 超过长度限制`);
  }
  if (value.includes('\0')) {
    throw new Error(`清单字段 ${field} 包含非法字符`);
  }
  return value;
};

/** 判断正则是否安全 */
export const assertSafeRegex = (pattern: string): void => {
  if (pattern.length > MAX_MATCH_LENGTH) {
    throw new Error('正则表达式超过长度限制');
  }
  if (
    [...pattern].some((character) => character.charCodeAt(0) < 0x20)
  ) {
    throw new Error('正则表达式包含控制字符');
  }
  if (/\\[1-9]/.test(pattern)) {
    throw new Error('正则表达式禁止使用反向引用');
  }
  if (/\(\?</.test(pattern) || /\\k</.test(pattern)) {
    throw new Error('正则表达式禁止使用后向断言或命名反向引用');
  }
  if (/(\([^)]*[+*][^)]*\))[+*{]/.test(pattern)) {
    throw new Error('正则表达式包含嵌套量词');
  }
  if (/(\[[^\]]*\][+*])[+*{]/.test(pattern)) {
    throw new Error('正则表达式包含嵌套量词');
  }
  if (/(\.\*){2,}/.test(pattern)) {
    throw new Error('正则表达式包含连续贪婪通配');
  }
  try {
    new RegExp(pattern);
  } catch {
    throw new Error('正则表达式无法编译');
  }
};

/** 解析匹配条件 */
const parseMatch = (value: unknown): DownloadPluginRuleMatch => {
  if (!isRecord(value)) {
    throw new Error('规则匹配条件必须为对象');
  }
  const type = value.type;
  const matchType: DownloadPluginRuleMatchType | null =
    type === 'prefix' || type === 'host' || type === 'regex' ? type : null;
  if (!matchType) {
    throw new Error('规则匹配方式不受支持');
  }
  const matchValue = readString(
    value.value,
    'rules.match.value',
    MAX_MATCH_LENGTH,
  );
  if (matchType === 'regex') {
    assertSafeRegex(matchValue);
  }
  return { type: matchType, value: matchValue };
};

/** 解析 URL 重写规则 */
const parseUrlRewriteRule = (
  value: Record<string, unknown>,
): DownloadPluginUrlRewriteRule => {
  const id = readString(value.id, 'rules.id', 64);
  if (!RULE_ID_PATTERN.test(id)) {
    throw new Error(`规则标识不合法：${id}`);
  }
  const replacement = readString(
    value.replacement,
    'rules.replacement',
    MAX_REPLACEMENT_LENGTH,
  );
  if (/[\r\n]/.test(replacement)) {
    throw new Error('规则替换内容不能包含换行');
  }
  return {
    id,
    type: 'urlRewrite',
    match: parseMatch(value.match),
    replacement,
  };
};

/** 校验模板变量 */
const assertTemplate = (template: string): void => {
  if (template.length > MAX_TEMPLATE_LENGTH) {
    throw new Error('文件名模板超过长度限制');
  }
  const matches = template.matchAll(/\{([^}]*)\}/g);
  for (const match of matches) {
    const key = match[1];
    if (!ALLOWED_TEMPLATE_VARS.has(key)) {
      throw new Error(`文件名模板变量不受支持：${key}`);
    }
  }
};

/** 解析文件名模板规则 */
const parseFilenameTemplateRule = (
  value: Record<string, unknown>,
): DownloadPluginFilenameTemplateRule => {
  const id = readString(value.id, 'rules.id', 64);
  if (!RULE_ID_PATTERN.test(id)) {
    throw new Error(`规则标识不合法：${id}`);
  }
  const template = readString(
    value.template,
    'rules.template',
    MAX_TEMPLATE_LENGTH,
  );
  assertTemplate(template);
  const rule: DownloadPluginFilenameTemplateRule = {
    id,
    type: 'filenameTemplate',
    template,
  };
  if (value.match !== undefined) {
    rule.match = parseMatch(value.match);
  }
  return rule;
};

/** 解析声明式规则 */
export const parseRules = (value: unknown): DownloadPluginDeclarativeRule[] => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('外部插件至少需要一条声明式规则');
  }
  if (value.length > MAX_RULES) {
    throw new Error(`声明式规则数量超过限制：${MAX_RULES}`);
  }
  const ids = new Set<string>();
  return value.map((item) => {
    if (!isRecord(item)) {
      throw new Error('声明式规则必须为对象');
    }
    const rule =
      item.type === 'urlRewrite'
        ? parseUrlRewriteRule(item)
        : item.type === 'filenameTemplate'
          ? parseFilenameTemplateRule(item)
          : null;
    if (!rule) {
      throw new Error('声明式规则类型不受支持');
    }
    if (ids.has(rule.id)) {
      throw new Error(`声明式规则标识重复：${rule.id}`);
    }
    ids.add(rule.id);
    return rule;
  });
};

/** 生成规则摘要 */
export const describeRule = (
  rule: DownloadPluginDeclarativeRule,
): string => {
  if (rule.type === 'urlRewrite') {
    return `${rule.match.type}:${rule.match.value} → ${rule.replacement}`;
  }
  return `${rule.match ? `${rule.match.type}:${rule.match.value} → ` : ''}${rule.template}`;
};
