/**
 * cordisResolveHook — ESM 解析 hook：宿主 node_modules 兜底（最后防线）。
 *
 * 生态背景：DSH 官方引擎对宿主作用域 peer 包（@deepseek-ai/* 等）以宿主内置副本
 * 重映射解析。本宿主的主防线是安装期物化（依赖安装 + peer 链接），本模块提供
 * 进程级 resolve hook 作为最后防线：裸 specifier 标准解析失败时，以宿主应用根为
 * 解析锚点重试（沿用 import 条件，保持模块身份一致）。
 *
 * 实现：运行时把 hook 源码写入可写目录（打包后 asar 不可写），经 node:module
 * register 挂进 ESM hooks 线程；注册失败只降级（记录告警），不阻断启动。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';

import { aiLogger } from '../../../../logger';

/** 注册器签名（可注入，测试用） */
type ResolveHookRegistrar = (url: string) => Promise<void>;

/** 注册入参 */
export interface CordisResolveHookOptions {
  /** 宿主解析锚点目录（兜底重试的解析基准） */
  anchorDir: string;
  /** hook 文件落盘目录（缺省 userData/cordis-hooks，不可用时回落系统临时目录） */
  hookDir?: string;
  /** 注册器（缺省 node:module register） */
  registerFn?: ResolveHookRegistrar;
}

/** 进程级注册标记（module.register 每进程仅一次） */
let registered = false;

/**
 * 生成 hook 源码（内嵌宿主锚点，供 hooks 线程加载）
 *
 * @param anchorDir 宿主解析锚点目录
 * @returns hook 源码
 */
export function buildResolveHookSource(anchorDir: string): string {
  return `/**
 * 宿主兜底解析 hook（由 IDE 运行时生成；裸 specifier 标准解析失败时按宿主锚点重试）
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ANCHOR_DIR = ${JSON.stringify(anchorDir)};

const RETRY_CODES = new Set([
  'ERR_MODULE_NOT_FOUND',
  'ERR_PACKAGE_PATH_NOT_EXPORTED',
  'ERR_UNSUPPORTED_DIR_IMPORT',
]);

function isBareSpecifier(specifier) {
  if (specifier.startsWith('.') || specifier.startsWith('#') || specifier.startsWith('file:')) return false;
  if (path.isAbsolute(specifier)) return false;
  return !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(specifier);
}

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (!isBareSpecifier(specifier) || !RETRY_CODES.has(error?.code)) throw error;
    try {
      const parentURL = pathToFileURL(path.join(ANCHOR_DIR, 'anchor.mjs')).href;
      return await nextResolve(specifier, { ...context, parentURL });
    } catch {
      throw error;
    }
  }
}
`;
}

/**
 * 读取 hook 文件落盘目录（userData 优先，系统临时目录回落）
 *
 * @returns 落盘目录绝对路径
 */
function defaultHookDir(): string {
  try {
    const userData = app?.getPath?.('userData');
    if (userData) {
      return path.join(userData, 'cordis-hooks');
    }
  } catch {
    // info 非 Electron 环境回落临时目录
  }
  return path.join(os.tmpdir(), 'yuna-cordis-hooks');
}

/**
 * 注册宿主兜底解析 hook（幂等；失败仅告警不抛出）
 *
 * @param options 注册选项
 */
export async function registerCordisResolveHook(options: CordisResolveHookOptions): Promise<void> {
  if (registered) {
    return;
  }
  const source = buildResolveHookSource(options.anchorDir);
  const hookDir = options.hookDir ?? defaultHookDir();
  const hookPath = path.join(hookDir, 'resolve-hooks.mjs');
  try {
    fs.mkdirSync(hookDir, { recursive: true });
    // info 内容变化时覆盖（同版本复用旧文件，避免 hooks 线程持有句柄时写冲突）
    if (!fs.existsSync(hookPath) || fs.readFileSync(hookPath, 'utf8') !== source) {
      fs.writeFileSync(hookPath, source, 'utf8');
    }
  } catch (error) {
    aiLogger.warn(
      `[cordis] resolve hook 文件写入失败: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }
  try {
    const registerFn = options.registerFn ?? (async (url: string) => register(url));
    await registerFn(pathToFileURL(hookPath).href);
    registered = true;
    aiLogger.info(`[cordis] resolve hook registered (anchor=${options.anchorDir})`);
  } catch (error) {
    aiLogger.warn(
      `[cordis] resolve hook 注册失败（依赖物化为主防线）: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

/**
 * 读取 hook 是否已在本进程注册
 *
 * @returns 是否已注册
 */
export function isCordisResolveHookRegistered(): boolean {
  return registered;
}

/**
 * 重置注册标记（测试用）
 */
export function resetCordisResolveHookRegistration(): void {
  registered = false;
}
