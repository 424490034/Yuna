// logger.ts
import log from 'electron-log';
import path from 'node:path';
import { LOG_PATH } from '../config/folderAssets';
import { getElectronRuntime } from './electronRuntime';
import {
  activeFileLevel,
  isLogLevelEnabled,
  sanitizeLogValue,
  stringifyLogValue,
} from './loggerSanitize';

export {
  LOG_ARRAY_MAX_ITEMS,
  LOG_OBJECT_MAX_KEYS,
  LOG_VALUE_MAX_CHARS,
  isDebugLogEnabled,
  sanitizeLogValue,
} from './loggerSanitize';

/** 为 logger 应用统一文件级别 */
function applyFileLevel(target: {
  transports: { file: { level: unknown } };
}): void {
  target.transports.file.level = activeFileLevel;
}

/** 为 logger 挂载凭据清洗钩子 */
function attachCredentialRedaction(logger: { hooks: unknown[] }): void {
  // info 测试替身可能不实现 hooks，缺失时跳过（真实运行必存在）
  if (!Array.isArray(logger.hooks)) {
    return;
  }
  logger.hooks.push((message: { data: unknown[] }) => ({
    ...message,
    data: message.data.map((item) => sanitizeLogValue(item)),
  }));
}

import {
  formatErrorForLog,
  formatErrorForJson,
  isAuthError,
  isAppError,
  extractErrorCode,
  type AppError,
} from './ai/errors';

// info debug 默认关闭：仅 YUNA_LOG_DEBUG=1 时打开 debug 级别，避免热路径产生格式化成本
log.transports.file.level = activeFileLevel;

// 关闭控制台打印
log.transports.console.level = false;

log.transports.file.maxSize = 10024300; // 文件最大不超过 10M

const date = new Date();

const dateStr =
  date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate();

const logFolder = path.join(LOG_PATH, dateStr);

// info 文件位置及命名方式
// info 文件名为：年-月-日.log
// info 自定义文件保存位置为安装目录下 \log\年-月-日.log
log.transports.file.fileName = `run_error_${dateStr}.log`;
log.transports.file.resolvePathFn = (variables) =>
  path.join(logFolder, variables.fileName as string);
log.info('[Yuna-basics] Logger init');

// info 调试用日志文件
const debugLogger = log.create({ logId: 'debugLogger' });
applyFileLevel(debugLogger);
debugLogger.transports.file.resolvePathFn = () =>
  path.join(logFolder, `debug_${dateStr}.log`);
debugLogger.info('[Yuna-debug] debugLogger init');

// info 其他错误的日志文件
const errorLogger = log.create({ logId: 'errorLogger' });
applyFileLevel(errorLogger);
errorLogger.transports.file.resolvePathFn = () =>
  path.join(logFolder, 'error.log');
errorLogger.info('[Yuna-error] errorLogger init');

// info ffmpeg的日志文件
const ffmpegLogger = log.create({ logId: 'ffmpegLogger' });
applyFileLevel(ffmpegLogger);
ffmpegLogger.transports.file.resolvePathFn = () =>
  path.join(logFolder, 'ffmpeg.log');
ffmpegLogger.info('[Yuna-ffmpeg] ffmpegLogger init');

// info aria2的日志文件
const aria2Logger = log.create({ logId: 'aria2' });
applyFileLevel(aria2Logger);
// 关闭控制台打印
// aria2Logger.transports.console.level = false;
aria2Logger.transports.file.resolvePathFn = () =>
  path.join(logFolder, 'aria2.log');
aria2Logger.info('[Yuna-Aria2] aria2Logger init');

// info ai的日志文件
const aiLogger = log.create({ logId: 'ai' });
applyFileLevel(aiLogger);
aiLogger.transports.file.resolvePathFn = () => path.join(logFolder, 'ai.log');
aiLogger.info('[Yuna-ai] aiLogger init');

// info ai工具的日志文件
const aiToolsLogger = log.create({ logId: 'aiTools' });
applyFileLevel(aiToolsLogger);
aiToolsLogger.transports.console.level = false;
aiToolsLogger.transports.file.resolvePathFn = () =>
  path.join(logFolder, 'aiTools.log');
aiToolsLogger.info('[Yuna-aiTools] aiToolsLogger init');

// info 渲染进程内存遥测日志（每窗口周期采样落盘，供渲染进程 OOM 崩溃回溯定位）
const rendererMemoryLogger = log.create({ logId: 'rendererMemory' });
applyFileLevel(rendererMemoryLogger);
rendererMemoryLogger.transports.file.resolvePathFn = () =>
  path.join(logFolder, 'renderer_memory.log');
rendererMemoryLogger.info('[Yuna-rendererMemory] rendererMemoryLogger init');

// info 日志出口统一脱敏：凭据形态在写入文件前替换，避免密钥出现在日志明文
attachCredentialRedaction(log);
attachCredentialRedaction(aiLogger);
attachCredentialRedaction(debugLogger);
attachCredentialRedaction(errorLogger);
attachCredentialRedaction(ffmpegLogger);
attachCredentialRedaction(aria2Logger);
attachCredentialRedaction(aiToolsLogger);
attachCredentialRedaction(rendererMemoryLogger);

const electronLog = log;
// info error 错误日志打印
// info warn 警告日志
// info info 详情日志
// info verbose 长日志
// info debug debug日志
// info silly 基础使用
// info 默认是silly
export {
  aiLogger,
  debugLogger,
  errorLogger,
  ffmpegLogger,
  electronLog,
  aria2Logger,
  aiToolsLogger,
  rendererMemoryLogger,
};

// 动态 logger 的对外调用接口
type DynamicLogApi = {
  info<T = unknown>(...param: (T | unknown)[]): void;
  warn<T = unknown>(...param: (T | unknown)[]): void;
  error<T = unknown>(...param: (T | unknown)[]): void;
  debug<T = unknown>(...param: (T | unknown)[]): void;
  verbose<T = unknown>(...param: (T | unknown)[]): void;
  silly<T = unknown>(...param: (T | unknown)[]): void;
};

// 动态 logger 缓存，按 name 去重，同名只创建一个实例
const dynamicLogCache = new Map<string, DynamicLogApi>();

export const dynamicLogCreate = (name: string) => {
  // 同名 logger 已创建过，直接返回既有实例，避免重复 log.create() 与重复打印 init 日志
  const cached = dynamicLogCache.get(name);
  if (cached) {
    return cached;
  }

  // info aria2的日志文件
  const dynamicLogger = log.create({ logId: name });
  applyFileLevel(dynamicLogger);
  attachCredentialRedaction(dynamicLogger);

  const dynamicFolder = path.join(logFolder, 'dynamic');

  dynamicLogger.transports.file.resolvePathFn = () =>
    path.join(dynamicFolder, `${name}_${dateStr}.log`);
  dynamicLogger.info(`[Yuna-${name}] ${name} init`);
  const wrapper: DynamicLogApi = {
    info<T = unknown>(...param: (T | unknown)[]) {
      dynamicLogger.info(param);
    },
    warn<T = unknown>(...param: (T | unknown)[]) {
      dynamicLogger.warn(param);
    },
    error<T = unknown>(...param: (T | unknown)[]) {
      dynamicLogger.error(param);
    },
    debug<T = unknown>(...param: (T | unknown)[]) {
      dynamicLogger.debug(param);
    },
    verbose<T = unknown>(...param: (T | unknown)[]) {
      dynamicLogger.verbose(param);
    },
    silly<T = unknown>(...param: (T | unknown)[]) {
      dynamicLogger.silly(param);
    },
  };
  // 缓存当前 logger 实例，后续同名调用直接复用
  dynamicLogCache.set(name, wrapper);
  return wrapper;
};

export const processErrorListen = () => {
  // Headless 进程没有 Electron app，跳过桌面进程监听
  const app = getElectronRuntime().app;
  if (!app) {
    return;
  }

  // 渲染进程结束
  app.on('render-process-gone', async (event, webContents, details) => {
    log.error(
      `APP-ERROR:render-process-gone; event: ${stringifyLogValue(
        event,
      )}; webContents:${stringifyLogValue(
        webContents,
      )}; details:${stringifyLogValue(details)}`,
    );
  });

  // 子进程结束
  app.on('child-process-gone', async (event, details) => {
    log.error(
      `APP-ERROR:child-process-gone; event: ${stringifyLogValue(
        event,
      )}; details:${stringifyLogValue(details)}`,
    );
  });
};

/**
 * 记录错误日志（使用标准化错误格式）
 * @param error 错误对象
 * @param context 上下文信息
 */
export const logError = (error: unknown, context?: string): void => {
  if (!isLogLevelEnabled('error')) {
    return;
  }
  const formattedError = formatErrorForLog(error);
  const contextPrefix = context ? `[${context}] ` : '';
  errorLogger.error(`${contextPrefix}${formattedError}`);
};

/**
 * 记录警告日志（使用标准化错误格式）
 * @param error 错误对象
 * @param context 上下文信息
 */
export const logWarning = (error: unknown, context?: string): void => {
  if (!isLogLevelEnabled('warn')) {
    return;
  }
  const formattedError = formatErrorForLog(error);
  const contextPrefix = context ? `[${context}] ` : '';
  errorLogger.warn(`${contextPrefix}${formattedError}`);
};

/**
 * 记录认证错误
 * @param error 错误对象
 * @param context 上下文信息
 */
export const logAuthError = (error: unknown, context?: string): void => {
  if (!isLogLevelEnabled('error')) {
    return;
  }
  if (isAuthError(error)) {
    const formattedError = formatErrorForLog(error);
    const contextPrefix = context ? `[${context}] ` : '';
    errorLogger.error(`${contextPrefix}[AUTH_ERROR] ${formattedError}`);
  } else {
    logError(error, context);
  }
};

/**
 * 记录工具错误
 * @param error 错误对象
 * @param toolName 工具名称
 */
export const logToolError = (error: unknown, toolName?: string): void => {
  if (!isLogLevelEnabled('error')) {
    return;
  }
  // info 工具错误与非工具错误同样落到工具日志，前缀标记来源
  const formattedError = formatErrorForLog(error);
  const toolPrefix = toolName ? `[Tool:${toolName}] ` : '[Tool] ';
  aiToolsLogger.error(`${toolPrefix}${formattedError}`);
};

/**
 * 记录工具调用日志
 * @param toolName 工具名称
 * @param status 调用状态 ('success' | 'error')
 * @param params 调用参数
 * @param result 调用结果
 * @param duration 调用耗时(ms)
 */
export const logToolCall = (
  toolName: string,
  status: 'success' | 'error',
  params?: Record<string, unknown>,
  result?: unknown,
  duration?: number,
): void => {
  // info 序列化前先判断级别，关闭时不为参数/结果付出格式化成本
  if (!isLogLevelEnabled(status === 'success' ? 'info' : 'error')) {
    return;
  }
  const timestamp = new Date().toISOString();
  const durationStr = duration !== undefined ? ` duration=${duration}ms` : '';
  const paramsStr = params ? ` params=${stringifyLogValue(params)}` : '';
  const resultStr =
    result !== undefined ? ` result=${stringifyLogValue(result)}` : '';

  if (status === 'success') {
    aiToolsLogger.info(
      `[ToolCall] [${timestamp}] tool=${toolName} status=${status}${durationStr}${paramsStr}${resultStr}`,
    );
  } else {
    aiToolsLogger.error(
      `[ToolCall] [${timestamp}] tool=${toolName} status=${status}${durationStr}${paramsStr}${resultStr}`,
    );
  }
};

/**
 * 记录技能调用日志
 * @param skillName 技能名称
 * @param status 调用状态 ('success' | 'error')
 * @param params 调用参数
 * @param result 调用结果
 * @param duration 调用耗时(ms)
 */
export const logSkillCall = (
  skillName: string,
  status: 'success' | 'error',
  params?: Record<string, unknown>,
  result?: unknown,
  duration?: number,
): void => {
  // info 序列化前先判断级别，关闭时不为参数/结果付出格式化成本
  if (!isLogLevelEnabled(status === 'success' ? 'info' : 'error')) {
    return;
  }
  const timestamp = new Date().toISOString();
  const durationStr = duration !== undefined ? ` duration=${duration}ms` : '';
  const paramsStr = params ? ` params=${stringifyLogValue(params)}` : '';
  const resultStr =
    result !== undefined ? ` result=${stringifyLogValue(result)}` : '';

  if (status === 'success') {
    aiToolsLogger.info(
      `[SkillCall] [${timestamp}] skill=${skillName} status=${status}${durationStr}${paramsStr}${resultStr}`,
    );
  } else {
    aiToolsLogger.error(
      `[SkillCall] [${timestamp}] skill=${skillName} status=${status}${durationStr}${paramsStr}${resultStr}`,
    );
  }
};

/**
 * 格式化错误为 JSON 字符串（用于 API 响应）
 * @param error 错误对象
 * @returns JSON 格式的错误字符串
 */
export const errorToJson = (error: unknown): string => {
  return formatErrorForJson(error);
};

/**
 * 获取错误码
 * @param error 错误对象
 * @returns 错误码
 */
export const getErrorCode = (error: unknown): string => {
  return extractErrorCode(error);
};

/**
 * 判断是否为应用错误
 * @param error 错误对象
 * @returns 是否为应用错误
 */
export const checkIsAppError = (error: unknown): error is AppError => {
  return isAppError(error);
};
