/**
 * 自定义分享脚本
 *
 * 口径：
 * - 仅从受控目录读取固定候选文件，拒绝符号链接、非普通文件与超大文件；
 * - 脚本通过动态模块导入执行，不拼接 shell 命令，避免命令注入；
 * - 加载、执行与超时失败均返回失败结论，由调用方回退默认分享流程。
 */

import { lstat, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 受控目录名（位于应用数据目录下） */
export const CUSTOM_SHARE_DIR_NAME = 'yuna-share';

/** 候选脚本名（按优先级） */
export const CUSTOM_SHARE_CANDIDATES = ['share.mjs', 'share.cjs', 'share.js'] as const;

/** 脚本体积上限（字节） */
export const MAX_CUSTOM_SHARE_BYTES = 64 * 1024;

/** 默认执行超时（毫秒） */
export const DEFAULT_CUSTOM_SHARE_TIMEOUT_MS = 15_000;

/** 提示文本上限 */
const MAX_MESSAGE_CHARS = 2000;

/** 分享脚本返回结构 */
export interface CustomShareResult {
  /** 分享地址（可选） */
  url?: string;
  /** 附加提示（可选） */
  message?: string;
}

/** 分享脚本签名：入参为待分享文件的绝对路径 */
export type CustomShareFn = (filePath: string) => Promise<CustomShareResult | string | undefined>;

/** 模块导入器（可注入以便测试） */
export type CustomShareImporter = (url: string) => Promise<{ default?: unknown }>;

/** 加载结论 */
export interface LoadedCustomShare {
  /** 脚本绝对路径 */
  path: string;
  /** 脚本函数 */
  fn: CustomShareFn;
}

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

/** 基于当前模块解析脚本路径的 CommonJS 加载器 */
const requireScript = createRequire(__filename);

/** 默认模块导入器：mjs 走原生动态导入，其余按 CommonJS 加载 */
const defaultImporter: CustomShareImporter = async (url) => {
  if (url.toLowerCase().endsWith('.mjs')) {
    return (await import(/* @vite-ignore */ url)) as { default?: unknown };
  }
  const loaded: unknown = requireScript(fileURLToPath(url));
  return { default: loaded };
};

/** 判断子路径是否位于根目录内部 */
function isPathInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** 读取文件状态，不存在或不可访问时返回 null */
async function statIfExists(targetPath: string) {
  try {
    return await lstat(targetPath);
  } catch {
    return null;
  }
}

/**
 * 定位受控目录内的自定义分享脚本
 *
 * @param dir 受控目录
 * @returns 脚本真实路径；不存在或不满足安全边界时返回 null
 */
export async function resolveCustomShareScript(dir: string): Promise<string | null> {
  let root: string;
  try {
    root = await realpath(path.resolve(dir));
  } catch {
    return null;
  }
  for (const candidate of CUSTOM_SHARE_CANDIDATES) {
    const candidatePath = path.join(root, candidate);
    const info = await statIfExists(candidatePath);
    if (!info || info.isSymbolicLink() || !info.isFile()) continue;
    if (info.size > MAX_CUSTOM_SHARE_BYTES) continue;
    let realPath: string;
    try {
      realPath = await realpath(candidatePath);
    } catch {
      continue;
    }
    if (!isPathInside(root, realPath)) continue;
    return realPath;
  }
  return null;
}

/**
 * 提取模块默认导出的函数
 *
 * @param module 模块命名空间
 * @returns 可调用函数；无有效导出时返回 null
 */
function extractDefaultFn(module: { default?: unknown } | undefined): CustomShareFn | null {
  let candidate: unknown = module?.default;
  if (candidate && typeof candidate === 'object' && 'default' in candidate) {
    candidate = (candidate as { default?: unknown }).default;
  }
  if (typeof candidate !== 'function') return null;
  return candidate as CustomShareFn;
}

/**
 * 加载自定义分享脚本
 *
 * @param options 受控目录与可选导入器
 * @returns 加载结论；无脚本时返回 null
 */
export async function loadCustomShareScript(options: {
  dir: string;
  importer?: CustomShareImporter;
}): Promise<LoadedCustomShare | null> {
  const scriptPath = await resolveCustomShareScript(options.dir);
  if (!scriptPath) return null;
  const importer = options.importer ?? defaultImporter;
  const loadedModule = await importer(pathToFileURL(scriptPath).href);
  const fn = extractDefaultFn(loadedModule);
  if (!fn) {
    throw new Error('分享脚本必须默认导出一个函数');
  }
  return { path: scriptPath, fn };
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
      reject(new Error(`分享脚本执行超时（${timeoutMs}ms）`));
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
 * 执行自定义分享脚本
 *
 * @param options 执行选项
 * @returns 执行结论；任何失败均不抛出，交由调用方回退默认流程
 */
export async function runCustomShare(
  options: RunCustomShareOptions,
): Promise<CustomShareRunResult> {
  try {
    const loaded = await loadCustomShareScript({
      dir: options.dir,
      importer: options.importer,
    });
    if (!loaded) return { handled: false };
    const timeoutMs = options.timeoutMs ?? DEFAULT_CUSTOM_SHARE_TIMEOUT_MS;
    const raw = await withTimeout(
      Promise.resolve().then(() => loaded.fn(options.filePath)),
      timeoutMs,
    );
    return { handled: true, ...normalizeCustomShareResult(raw) };
  } catch (error) {
    return {
      handled: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
