/**
 * Headless Server 结构化日志
 * 每行输出一个 JSON 对象，默认包含 time、level、msg，可选业务上下文字段
 */

/** 日志级别 */
export type LogLevel = 'info' | 'warn' | 'error';

/** 结构化日志上下文 */
export interface LogContext {
  /** 请求标识 */
  requestId?: string;
  /** 请求方法 */
  method?: string;
  /** 脱敏后的请求路径 */
  path?: string;
  /** 响应状态码 */
  status?: number;
  /** 请求耗时（毫秒） */
  durationMs?: number;
  /** 任务 GID */
  taskGid?: string;
  /** 插件标识 */
  pluginId?: string;
}

/** 日志输出函数，测试可注入以捕获 JSON 行 */
export type LogSink = (line: string) => void;

/** 上下文字段输出顺序 */
const CONTEXT_KEYS: Array<keyof LogContext> = [
  'requestId',
  'method',
  'path',
  'status',
  'durationMs',
  'taskGid',
  'pluginId',
];

/** 敏感文本脱敏规则，避免日志携带令牌、密钥或 Cookie */
const REDACTION_RULES: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, replacement: '$1[REDACTED]' },
  {
    pattern:
      /((?:token|secret|password|access_token|id_token|code|state)=)[^&\s"']+/gi,
    replacement: '$1[REDACTED]',
  },
  {
    pattern: /(x-yuna-token["':\s]+)[^\s"',]+/gi,
    replacement: '$1[REDACTED]',
  },
  { pattern: /(yuna_session=)[^;,\s"']+/gi, replacement: '$1[REDACTED]' },
  { pattern: /(cookie["':\s]+)[^\s"',]+/gi, replacement: '$1[REDACTED]' },
];

/** 测试注入的输出函数，设置后优先于控制台 */
let customSink: LogSink | null = null;

/**
 * 设置日志输出函数
 * @param sink 输出函数，传入 null 恢复默认控制台
 */
export const setLogSink = (sink: LogSink | null): void => {
  customSink = sink;
};

/**
 * 脱敏日志文本
 * @param text 原始文本
 * @returns 脱敏文本
 */
export const redactLogText = (text: string): string => {
  return REDACTION_RULES.reduce(
    (result, rule) => result.replace(rule.pattern, rule.replacement),
    text,
  );
};

/**
 * 判断当前是否测试环境静默
 * @returns 是否静默
 */
const isSilent = (): boolean => process.env.NODE_ENV === 'test';

/**
 * 构造结构化日志行
 * @param level 日志级别
 * @param message 日志内容
 * @param context 可选上下文
 * @returns JSON 行
 */
const buildLine = (
  level: LogLevel,
  message: string,
  context?: LogContext,
): string => {
  const entry: Record<string, string | number> = {
    time: new Date().toISOString(),
    level,
    msg: redactLogText(message),
  };
  for (const key of CONTEXT_KEYS) {
    const value = context?.[key];
    if (typeof value === 'string') {
      if (value) {
        entry[key] = redactLogText(value);
      }
      continue;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      entry[key] = value;
    }
  }
  return JSON.stringify(entry);
};

/**
 * 归一化日志上下文，兼容历史调用传入的附加参数
 * @param value 任意附加参数
 * @returns 上下文对象或 undefined
 */
const normalizeContext = (value: unknown): LogContext | undefined => {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  return value as LogContext;
};

/**
 * 写出日志行
 * @param level 日志级别
 * @param line JSON 行
 */
const emit = (level: LogLevel, line: string): void => {
  if (customSink) {
    customSink(line);
    return;
  }
  if (isSilent()) {
    return;
  }
  if (level === 'error') {
    console.error(line);
    return;
  }
  if (level === 'warn') {
    console.warn(line);
    return;
  }
  console.log(line);
};

/**
 * 输出普通日志
 * @param message 日志内容
 * @param context 可选上下文，兼容历史附加参数
 */
export const logInfo = (message: string, context?: unknown): void => {
  emit('info', buildLine('info', message, normalizeContext(context)));
};

/**
 * 输出警告日志
 * @param message 日志内容
 * @param context 可选上下文，兼容历史附加参数
 */
export const logWarn = (message: string, context?: unknown): void => {
  emit('warn', buildLine('warn', message, normalizeContext(context)));
};

/**
 * 输出错误日志
 * @param message 日志内容
 * @param context 可选上下文，兼容历史附加参数
 */
export const logError = (message: string, context?: unknown): void => {
  emit('error', buildLine('error', message, normalizeContext(context)));
};
