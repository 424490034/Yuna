/**
 * 自定义分享脚本
 *
 * 口径：
 * - 脚本定位与加载由独立模块负责，执行方只关心调用与超时；
 * - 模块加载与脚本调用纳入同一次超时竞速，任一步挂起都按时失败；
 * - 加载、执行与超时失败均返回失败结论，由调用方回退默认分享流程。
 */

import {
  loadCustomShareScript,
  type CustomShareImporter,
  type CustomShareResult,
} from './customShareLoad';

export {
  CUSTOM_SHARE_CANDIDATES,
  CUSTOM_SHARE_DIR_NAME,
  MAX_CUSTOM_SHARE_BYTES,
  loadCustomShareScript,
  resolveCustomShareScript,
} from './customShareLoad';
export type {
  CustomShareFn,
  CustomShareImporter,
  CustomShareResult,
  LoadedCustomShare,
} from './customShareLoad';

/** 默认执行超时（毫秒） */
export const DEFAULT_CUSTOM_SHARE_TIMEOUT_MS = 15_000;

/** 提示文本上限 */
const MAX_MESSAGE_CHARS = 2000;

/** 执行选项 */
export interface RunCustomShareOptions {
  /** 受控目录 */
  dir: string;
  /** 待分享文件路径 */
  filePath: string;
  /** 自定义导入器（缺省动态导入） */
  importer?: CustomShareImporter;
  /** 执行超时（毫秒） */
  timeoutMs?: number;
}

/** 执行结论 */
export interface CustomShareRunResult extends CustomShareResult {
  /** 是否由自定义脚本处理 */
  handled: boolean;
  /** 失败原因 */
  error?: string;
}

/** 单次调用结论 */
interface CustomShareInvocation {
  /** 是否命中脚本 */
  loaded: boolean;
  /** 脚本原始返回值 */
  result?: unknown;
}

/** 判断字符串是否为可展示的 http(s) 地址 */
function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * 归一化脚本返回值
 *
 * @param result 脚本返回值
 * @returns 仅保留可展示地址与提示文本
 */
export function normalizeCustomShareResult(result: unknown): CustomShareResult {
  if (result === undefined || result === null) return {};
  if (typeof result === 'string') {
    const text = result.trim();
    if (!text) return {};
    return isHttpUrl(text)
      ? { url: text }
      : { message: text.slice(0, MAX_MESSAGE_CHARS) };
  }
  if (typeof result !== 'object') return {};
  const record = result as { url?: unknown; message?: unknown };
  const url =
    typeof record.url === 'string' && isHttpUrl(record.url.trim()) ? record.url.trim() : undefined;
  const message =
    typeof record.message === 'string' && record.message.trim()
      ? record.message.trim().slice(0, MAX_MESSAGE_CHARS)
      : undefined;
  return { ...(url ? { url } : {}), ...(message ? { message } : {}) };
}

/** 为 Promise 增加超时约束 */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    /** 超时定时器 */
    const timer = setTimeout(() => {
      reject(new Error(`分享脚本加载或执行超时（${timeoutMs}ms）`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * 加载并调用自定义分享脚本
 *
 * @param options 执行选项
 * @returns 是否命中和原始返回值；无脚本时 loaded 为 false
 */
async function invokeCustomShare(options: RunCustomShareOptions): Promise<CustomShareInvocation> {
  const loaded = await loadCustomShareScript({
    dir: options.dir,
    importer: options.importer,
  });
  if (!loaded) return { loaded: false };
  const result = await loaded.fn(options.filePath);
  return { loaded: true, result };
}

/**
 * 执行自定义分享脚本
 *
 * @param options 执行选项
 * @returns 执行结论；任何失败均不抛出，交由调用方回退默认流程
 */
export async function runCustomShare(
  options: RunCustomShareOptions,
): Promise<CustomShareRunResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_CUSTOM_SHARE_TIMEOUT_MS;
  try {
    const invocation = await withTimeout(invokeCustomShare(options), timeoutMs);
    if (!invocation.loaded) return { handled: false };
    return { handled: true, ...normalizeCustomShareResult(invocation.result) };
  } catch (error) {
    return {
      handled: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
