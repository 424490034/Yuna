/** 特性类型（决定Yuna特性上下文归属） */
export type FeatureType = 'app' | 'terminal' | 'wallpaper' | 'browser';

/** 特性上下文（仅白名单字段允许透传给下游） */
export interface FeatureContext {
  /** 运行模式 */
  mode?: 'resident' | 'claude' | 'opencode';
  /** 终端快照文本 */
  terminalSnapshot?: string;
  /** 快捷动作文案列表 */
  quickActions?: string[];
  /** 浏览器标签页信息 */
  browserTab?: { url: string; title: string };
  /** 截图标识 */
  screenshotId?: string;
  /** 终端会话寻址（工作目录 / 标签名 / 会话标识） */
  cwd?: string;
  terminalTitle?: string;
  sessionKey?: string;
  /** 智能体标识（AgentManager 入口按此加载提示词/工具/MCP/模型） */
  agentId?: string;
  /** 智能体运行时类型（与智能体标识一同透传，仅用于身份识别） */
  agentType?: string;
}
/** 特性信封（chatRpc解析后的契约载体） */
export interface FeatureEnvelope {
  /** 特性类型 */
  featureType: FeatureType;
  /** 特性上下文 */
  featureContext?: FeatureContext;
}
/** 信封解析错误码 */
export type FeatureEnvelopeError = 'invalid_feature_type' | 'invalid_context';

/** 信封解析结果 */
export type FeatureEnvelopeResult =
  | { ok: true; value: FeatureEnvelope }
  | { ok: false; error: FeatureEnvelopeError };

/** 上下文解析结果 */
type ContextParseResult = { ok: true; value: FeatureContext } | { ok: false; error: FeatureEnvelopeError };

/** 浏览器标签页解析结果 */
type BrowserTabParseResult = { url: string; title: string } | null;

/** 白名单字符串字段（仅允许字符串取值的上下文字段） */
type StringContextField =
  | 'terminalSnapshot'
  | 'screenshotId'
  | 'cwd'
  | 'terminalTitle'
  | 'sessionKey'
  | 'agentId'
  | 'agentType';

/** 合法特性类型集合 */
const FEATURE_TYPES: ReadonlySet<string> = new Set<FeatureType>(['app', 'terminal', 'wallpaper', 'browser']);

/** 合法运行模式集合 */
const MODES: ReadonlySet<string> = new Set(['resident', 'claude', 'opencode']);

/** 信封顶层白名单键名 */
const ENVELOPE_KEYS: ReadonlySet<string> = new Set(['featureType', 'featureContext']);

/** 上下文白名单键名 */
const CONTEXT_KEYS: ReadonlySet<string> = new Set([
  'mode',
  'terminalSnapshot',
  'quickActions',
  'browserTab',
  'screenshotId',
  'cwd',
  'terminalTitle',
  'sessionKey',
  'agentId',
  'agentType',
]);

/** 字符串字段长度上限（字段名 → 最大字符数） */
const STRING_FIELDS: ReadonlyArray<readonly [StringContextField, number]> = [
  ['terminalSnapshot', 200_000],
  ['screenshotId', 200],
  ['cwd', 2_000],
  ['terminalTitle', 500],
  ['sessionKey', 500],
  ['agentId', 500],
  ['agentType', 100],
];

/** 浏览器标签页白名单键名 */
const BROWSER_TAB_KEYS: ReadonlySet<string> = new Set(['url', 'title']);

/** 原型污染危险键名 */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

/** 字段长度与数量上限 */
const LIMITS: Readonly<Record<string, number>> = {
  /** 快捷动作最大项数 */
  quickActions: 20,
  /** 快捷动作单项最大字符数 */
  quickActionItem: 200,
  /** 浏览器标签页字段最大字符数 */
  browserTabText: 2_000,
};

/** 判断值是否为普通对象（仅接受对象字面量与null原型对象，拒绝Date/Map/类实例） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
/** 读取对象自有键名（含不可枚举键，不含Symbol键） */
function ownKeys(target: Record<string, unknown>): string[] {
  return Object.getOwnPropertyNames(target);
}
/** 判断键名列表是否命中危险键 */
function hasForbiddenKey(keys: string[]): boolean {
  return keys.some((key) => FORBIDDEN_KEYS.has(key));
}
/** 判断键名列表是否超出白名单 */
function hasOutOfWhitelistKey(keys: string[], whitelist: ReadonlySet<string>): boolean {
  return keys.some((key) => !whitelist.has(key));
}
/** 判断字段是否被视为已提供（自有键且值非undefined；undefined裁决为缺省，JSON通道不会产生undefined） */
function isProvided(target: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key) && target[key] !== undefined;
}
/** 判断值是否为长度受限的字符串 */
function isBoundedText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

/** 解析浏览器标签页，非法返回null */
function parseBrowserTab(raw: unknown): BrowserTabParseResult {
  if (!isPlainObject(raw)) {
    return null;
  }

  /** 标签页自有键名（Symbol键不参与白名单，出现即拒绝） */
  const keys = ownKeys(raw);
  /** 标签页是否携带Symbol键 */
  const hasSymbolKey = Object.getOwnPropertySymbols(raw).length > 0;
  if (hasForbiddenKey(keys) || hasOutOfWhitelistKey(keys, BROWSER_TAB_KEYS) || hasSymbolKey) {
    return null;
  }

  const { url, title } = raw;
  if (!isBoundedText(url, LIMITS.browserTabText) || !isBoundedText(title, LIMITS.browserTabText)) {
    return null;
  }

  return { url, title };
}

/** 解析快捷动作列表，非法返回null */
function parseQuickActions(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > LIMITS.quickActions) {
    return null;
  }

  /** 收集通过校验的快捷动作副本 */
  const actions: string[] = [];
  for (const item of raw) {
    if (!isBoundedText(item, LIMITS.quickActionItem)) {
      return null;
    }
    actions.push(item);
  }

  return actions;
}

/** 解析上下文，返回深拷贝的白名单字段对象 */
function parseFeatureContext(raw: unknown): ContextParseResult {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'invalid_context' };
  }

  /** 上下文自有键名 */
  const keys = ownKeys(raw);
  if (hasForbiddenKey(keys) || hasOutOfWhitelistKey(keys, CONTEXT_KEYS)) {
    return { ok: false, error: 'invalid_context' };
  }

  /** 深拷贝后的上下文结果 */
  const context: FeatureContext = {};

  if (isProvided(raw, 'mode')) {
    /** 待校验的运行模式 */
    const mode = raw.mode;
    if (typeof mode !== 'string' || !MODES.has(mode)) {
      return { ok: false, error: 'invalid_context' };
    }
    context.mode = mode as NonNullable<FeatureContext['mode']>;
  }

  /** 白名单字符串字段（快照 / 截图标识 / 终端会话寻址） */
  for (const [field, maxLength] of STRING_FIELDS) {
    if (!isProvided(raw, field)) continue;
    /** 字段原始值 */
    const fieldValue = raw[field];
    if (!isBoundedText(fieldValue, maxLength)) {
      return { ok: false, error: 'invalid_context' };
    }
    context[field] = fieldValue;
  }

  if (isProvided(raw, 'quickActions')) {
    /** 校验并复制的快捷动作列表 */
    const actions = parseQuickActions(raw.quickActions);
    if (actions === null) {
      return { ok: false, error: 'invalid_context' };
    }
    context.quickActions = actions;
  }

  if (isProvided(raw, 'browserTab')) {
    /** 校验并复制的标签页信息 */
    const tab = parseBrowserTab(raw.browserTab);
    if (tab === null) {
      return { ok: false, error: 'invalid_context' };
    }
    context.browserTab = tab;
  }

  return { ok: true, value: context };
}

/** 解析featureEnvelope契约，非法输入统一返回ok:false，不抛异常 */
export function parseFeatureEnvelope(input: unknown): FeatureEnvelopeResult {
  try {
    if (!isPlainObject(input)) {
      return { ok: false, error: 'invalid_context' };
    }

    /** 信封顶层自有键名 */
    const keys = ownKeys(input);
    if (hasForbiddenKey(keys) || hasOutOfWhitelistKey(keys, ENVELOPE_KEYS)) {
      return { ok: false, error: 'invalid_context' };
    }

    /** 原始特性类型（缺省回落app；undefined按缺省裁决） */
    const rawType = isProvided(input, 'featureType') ? input.featureType : 'app';
    if (typeof rawType !== 'string' || !FEATURE_TYPES.has(rawType)) {
      return { ok: false, error: 'invalid_feature_type' };
    }
    const featureType = rawType as FeatureType;

    if (!isProvided(input, 'featureContext')) {
      return { ok: true, value: { featureType } };
    }

    /** 上下文解析结果 */
    const contextResult = parseFeatureContext(input.featureContext);
    if (!contextResult.ok) {
      return { ok: false, error: contextResult.error };
    }

    return { ok: true, value: { featureType, featureContext: contextResult.value } };
  } catch {
    return { ok: false, error: 'invalid_context' };
  }
}
