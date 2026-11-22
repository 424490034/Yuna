/**
 * Headless Server 结构化日志
 * 每行输出一个 JSON 对象，默认包含 time、level、msg，可选业务上下文字段
 */

import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import path from 'node:path';

/** 日志级别 */
export type LogLevel = 'info' | 'warn' | 'error';

/** 单个日志文件默认上限 10 MiB */
export const DEFAULT_LOG_MAX_BYTES = 10 * 1024 * 1024;

/** 默认保留的轮转日志文件数量 */
export const DEFAULT_LOG_MAX_FILES = 5;

/** 文件日志配置 */
export interface FileLogOptions {
  /** 日志文件路径 */
  file: string;
  /** 单文件字节上限 */
  maxBytes?: number;
  /** 保留的轮转文件数量 */
  maxFiles?: number;
}

/** 日志尾部读取配置 */
export interface LogTailOptions {
  /** 最多返回行数 */
  maxLines?: number;
  /** 最多读取字节数 */
  maxBytes?: number;
}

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

/** 文件日志配置，null 表示不写文件 */
let fileLogConfig: Required<FileLogOptions> | null = null;

/** 当前日志文件字节数，-1 表示需要重新探测 */
let fileBytes = -1;

/** 是否已告警文件写入失败，避免重复刷屏 */
let fileFailureReported = false;

/**
 * 设置日志输出函数
 * @param sink 输出函数，传入 null 恢复默认控制台
 */
export const setLogSink = (sink: LogSink | null): void => {
  customSink = sink;
};

/**
 * 配置文件日志，传入 null 关闭文件输出
 * @param options 文件日志配置
 */
export const configureFileLogging = (options: FileLogOptions | null): void => {
  if (!options || !options.file.trim()) {
    fileLogConfig = null;
    fileBytes = -1;
    fileFailureReported = false;
    return;
  }
  fileLogConfig = {
    file: options.file,
    maxBytes: Math.max(
      1024,
      Math.floor(options.maxBytes ?? DEFAULT_LOG_MAX_BYTES),
    ),
    maxFiles: Math.max(1, Math.floor(options.maxFiles ?? DEFAULT_LOG_MAX_FILES)),
  };
  fileBytes = -1;
  fileFailureReported = false;
};

/**
 * 报告文件写入失败并降级到控制台
 * @param error 写入异常
 */
const reportFileFailure = (error: unknown): void => {
  fileBytes = -1;
  if (fileFailureReported) {
    return;
  }
  fileFailureReported = true;
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[logger] 文件日志写入失败，已降级控制台输出：${message}`);
};

/**
 * 按保留数量轮转日志文件
 * @param config 文件日志配置
 */
const rotateLogFile = (config: Required<FileLogOptions>): void => {
  rmSync(`${config.file}.${config.maxFiles}`, { force: true });
  for (let index = config.maxFiles - 1; index >= 1; index -= 1) {
    const source = `${config.file}.${index}`;
    if (existsSync(source)) {
      renameSync(source, `${config.file}.${index + 1}`);
    }
  }
  if (existsSync(config.file)) {
    renameSync(config.file, `${config.file}.1`);
  }
  fileBytes = 0;
};

/**
 * 写入单行文件日志，失败时降级且不抛出异常
 * @param line 日志行
 */
const writeFileLine = (line: string): void => {
  const config = fileLogConfig;
  if (!config) {
    return;
  }
  try {
    if (fileBytes < 0) {
      mkdirSync(path.dirname(config.file), { recursive: true });
      fileBytes = existsSync(config.file) ? statSync(config.file).size : 0;
    }
    const data = `${line}\n`;
    const size = Buffer.byteLength(data);
    if (fileBytes > 0 && fileBytes + size > config.maxBytes) {
      rotateLogFile(config);
    }
    appendFileSync(config.file, data, { encoding: 'utf8' });
    fileBytes += size;
  } catch (error) {
    reportFileFailure(error);
  }
};

/**
 * 读取日志文件尾部并脱敏
 * @param filePath 日志文件路径
 * @param options 读取配置
 * @returns 脱敏后的日志行
 */
export const readLogTail = (
  filePath: string,
  options: LogTailOptions = {},
): string[] => {
  const target = (filePath || '').trim();
  if (!target || !existsSync(target)) {
    return [];
  }
  const maxLines = Math.max(1, Math.floor(options.maxLines ?? 200));
  const maxBytes = Math.max(1024, Math.floor(options.maxBytes ?? 64 * 1024));
  try {
    const stat = statSync(target);
    if (!stat.isFile() || stat.size === 0) {
      return [];
    }
    const start = Math.max(0, stat.size - maxBytes);
    const length = stat.size - start;
    const buffer = Buffer.alloc(length);
    const fd = openSync(target, 'r');
    try {
      readSync(fd, buffer, 0, length, start);
    } finally {
      closeSync(fd);
    }
    let text = buffer.toString('utf8');
    if (start > 0) {
      const firstBreak = text.indexOf('\n');
      text = firstBreak >= 0 ? text.slice(firstBreak + 1) : '';
    }
    return text
      .split(/\r?\n/)
      .filter((line) => line.length > 0)
      .slice(-maxLines)
      .map(redactLogText);
  } catch {
    return [];
  }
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
  writeFileLine(line);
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
