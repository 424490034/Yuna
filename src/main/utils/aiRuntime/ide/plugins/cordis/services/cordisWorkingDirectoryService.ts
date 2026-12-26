/**
 * cordisWorkingDirectoryService — cordis `ctx.workingDirectory` 服务（宿主实现）。
 *
 * 职责：
 *   1. 对外暴露 DSH 兼容目录面：defaultDirectory / get / ensure / set
 *   2. `ensure` / `set` 派发 `working-directory/access` 瀑布，让插件能协调
 *      「目录校验/发布」与「目录上的资源操作」（如检出目录被移除）
 *   3. 目录按会话对象保存在进程内（IDE 会话不是事件溯源日志）
 *
 * 约束：
 *   - `get` 无文件系统 IO：只读已提交值，缺失时回落部署缺省目录
 *   - `set` 只接受存在目录；空路径 / 不存在路径 fail-loud
 *   - 瀑布任一监听器拒绝即整体拒绝（默认放行由终端 next 提供）
 */
import fs from 'node:fs';
import path from 'node:path';

/** 目录服务错误（带稳定错误码） */
export class CordisWorkingDirectoryError extends Error {
  /** 稳定错误码 */
  readonly code: string;

  /**
   * 构造错误
   *
   * @param message 错误说明
   * @param code 错误码
   */
  constructor(message: string, code: string) {
    super(message);
    this.name = 'CordisWorkingDirectoryError';
    this.code = code;
  }
}

/** 目录访问瀑布请求 */
export interface CordisWorkingDirectoryAccessRequest {
  /** 发起方代理 */
  agent: unknown;
  /** 目标目录（null 表示仅校验当前目录） */
  path: string | null;
  /** 取消信号 */
  signal: AbortSignal;
}

/** 远程执行宿主句柄（本地执行宿主返回 undefined） */
export interface CordisWorkingDirectoryHost {
  /** 执行宿主标识 */
  readonly id: string;
  /** 该宿主上的绝对工作目录 */
  readonly cwd: string;
}

/** 目录服务对象形状 */
export interface CordisWorkingDirectoryService {
  /** 部署缺省目录（无记录会话的回落） */
  readonly defaultDirectory: string;
  /** 读取已提交目录 */
  get(session: unknown): string;
  /** 读取会话选中的远程执行宿主句柄；本地宿主返回 undefined */
  host(session: unknown): CordisWorkingDirectoryHost | undefined;
  /** 校验并（必要时恢复）目录 */
  ensure(agent: { session?: unknown } | unknown, signal?: AbortSignal): Promise<string>;
  /** 移动到指定目录（第 4 参为远程执行宿主；本地宿主为 null/缺省） */
  set(
    agent: { session?: unknown } | unknown,
    target: string,
    signal?: AbortSignal,
    host?: CordisWorkingDirectoryHost | null,
  ): Promise<string>;
  /** 选择后续工具调用使用的执行宿主（本地宿主为 null；IDE 仅支持本地） */
  setHost(
    agent: unknown,
    host: CordisWorkingDirectoryHost | null,
    signal?: AbortSignal,
  ): Promise<void>;
}

/** cordis 事件派发的最小结构契约 */
export interface CordisWorkingDirectoryContext {
  /** 瀑布式派发（最后一位为最内层 next） */
  waterfall: (name: string, ...args: unknown[]) => unknown;
}

import { getSharedPluginState } from '../../sharedPluginState';

/** 会话目录登记与解析器（跨 chunk 共享单例） */
const workingDirectoryState = getSharedPluginState('cordisWorkingDirectoryService.state', () => ({
  /** 会话目录登记（按会话对象标识） */
  directoryBySession: new WeakMap<object, string>(),
  /** 模块级会话目录解析器 */
  sessionDirectoryResolver: (() => null) as CordisSessionDirectoryResolver,
}));
const directoryBySession = workingDirectoryState.directoryBySession;

/** 模块级会话目录解析器 */
export type CordisSessionDirectoryResolver = (session: unknown) => string | null;

/**
 * 配置宿主会话目录解析器（宿主初始化时注入）
 *
 * @param resolver 目录解析器
 */
export function configureCordisSessionDirectoryResolver(
  resolver: CordisSessionDirectoryResolver,
): void {
  workingDirectoryState.sessionDirectoryResolver = resolver;
}

/**
 * 清空宿主会话目录解析器（运行时关闭时调用）
 */
export function resetCordisSessionDirectoryResolver(): void {
  workingDirectoryState.sessionDirectoryResolver = () => null;
}

/**
 * 从 agent 上取会话对象
 *
 * @param agent 代理对象
 * @returns 会话对象；缺失 undefined
 */
function sessionOf(agent: unknown): object | undefined {
  const session = (agent as { session?: unknown } | null)?.session;
  return session && typeof session === 'object' ? (session as object) : undefined;
}

/**
 * 从会话门面 header.cwd 读取该会话的工作区根
 *
 * pre-step 等事件派发不在工具交互作用域内，不能依赖临时目录解析器；
 * 会话 header 自带线程工作区根，可作为无状态兜底，避免回落到应用 cwd。
 */
function readSessionHeaderDirectory(session: object | undefined): string | null {
  if (!session) {
    return null;
  }
  const header = (session as { header?: { cwd?: unknown } }).header;
  if (typeof header?.cwd !== 'string' || !header.cwd.trim()) {
    return null;
  }
  const raw = header.cwd.trim();
  // info 兼容历史门面缓存：folder:<path> 是工作区身份键，不是真实目录，需还原后再解析
  if (/^folder:/i.test(raw)) {
    const stripped = raw.slice('folder:'.length);
    if (!stripped) {
      return null;
    }
    const windowsDrive = /^[a-zA-Z]:[\\/]/.test(stripped) || stripped.startsWith('\\\\');
    return windowsDrive ? path.win32.resolve(stripped) : path.posix.resolve(stripped);
  }
  return raw;
}

/**
 * 判断路径是否为已存在目录
 *
 * @param target 绝对路径
 * @returns 是否存在
 */
function isExistingDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 创建 workingDirectory 服务实例
 *
 * @param ctx cordis 根 Context（派发 working-directory/access 瀑布）
 * @param options 部署缺省目录与误判钩子
 * @returns 目录服务对象
 */
export function createCordisWorkingDirectoryService(
  ctx: CordisWorkingDirectoryContext,
  options: {
    /** 部署缺省目录（缺省取进程当前目录） */
    defaultDirectory?: string;
    /** 当前目录是否仍可用（缺省走文件系统探测） */
    isDirectoryAvailable?: (target: string) => boolean;
    /** 会话目录实时解析器（宿主会话工作区根；返回 null 表示无可用根） */
    resolveSessionDirectory?: (session: unknown) => string | null;
  } = {},
): CordisWorkingDirectoryService {
  /** 部署缺省目录（绝对路径） */
  const defaultDirectory = path.resolve(options.defaultDirectory ?? process.cwd());
  /** 目录可用性探测 */
  const available = options.isDirectoryAvailable ?? isExistingDirectory;

  /**
   * 读取会话已提交目录（已登记优先 → 宿主解析 → 缺省）
   *
   * @param session 会话对象
   * @returns 目录绝对路径
   */
  const readCommitted = (session: object | undefined): string => {
    const registered = session ? directoryBySession.get(session) : undefined;
    if (registered) {
      return registered;
    }
    // info 宿主会话目录优先于部署缺省：插件读到的应是当前工作区根
    // info pre-step 等非工具交互阶段无临时解析器时，回落到会话 header.cwd
    const fromHost =
      options.resolveSessionDirectory?.(session)
      ?? (session ? readSessionHeaderDirectory(session) : null)
      ?? workingDirectoryState.sessionDirectoryResolver(session);
    if (typeof fromHost === 'string' && fromHost.trim()) {
      return path.resolve(fromHost);
    }
    return defaultDirectory;
  };

  /**
   * 派发目录访问瀑布（拒绝即抛出）
   *
   * @param request 访问请求
   * @returns 瀑布最终返回的目录
   */
  const dispatchAccess = async (
    request: CordisWorkingDirectoryAccessRequest,
  ): Promise<string> => {
    let outcome: unknown;
    try {
      outcome = await ctx.waterfall(
        'working-directory/access',
        request,
        () => Promise.resolve(request.path ?? readCommitted(sessionOf(request.agent))),
      );
    } catch (error) {
      // info 监听器拒绝：按统一错误码抛出，供调用方区分「被外部协调拒绝」
      throw new CordisWorkingDirectoryError(
        error instanceof Error ? error.message : 'working directory access rejected',
        'WORKING_DIRECTORY_UNAVAILABLE',
      );
    }
    return typeof outcome === 'string' && outcome ? outcome : readCommitted(sessionOf(request.agent));
  };

  return {
    defaultDirectory,

    get(session: unknown): string {
      return readCommitted(session && typeof session === 'object' ? (session as object) : undefined);
    },

    host(session: unknown): CordisWorkingDirectoryHost | undefined {
      // info IDE 宿主只支持本地执行宿主，与官方服务在本地工作区时返回 undefined 的契约一致
      void session;
      return undefined;
    },

    async ensure(agent: unknown, signal?: AbortSignal): Promise<string> {
      if (signal?.aborted) {
        throw new CordisWorkingDirectoryError('working directory ensure aborted', 'WORKING_DIRECTORY_UNAVAILABLE');
      }
      const session = sessionOf(agent);
      const current = readCommitted(session);
      const resolved = await dispatchAccess({
        agent,
        path: null,
        signal: signal ?? new AbortController().signal,
      });
      // info 已记录目录仍在：直接复用（零额外 IO）
      if (available(resolved)) {
        if (session) {
          directoryBySession.set(session, resolved);
        }
        return resolved;
      }
      // info 目录消失：尝试恢复部署缺省，两者都不可用则 fail-loud
      if (available(defaultDirectory) && current !== defaultDirectory) {
        if (session) {
          directoryBySession.set(session, defaultDirectory);
        }
        return defaultDirectory;
      }
      throw new CordisWorkingDirectoryError(
        `working directory "${resolved}" is unavailable`,
        'WORKING_DIRECTORY_UNAVAILABLE',
      );
    },

    async set(
      agent: unknown,
      target: string,
      signal?: AbortSignal,
      host?: CordisWorkingDirectoryHost | null,
    ): Promise<string> {
      // info IDE 仅支持本地执行宿主：显式指定远程宿主时 fail-loud，避免静默在本地执行
      if (host !== undefined && host !== null) {
        throw new CordisWorkingDirectoryError(
          'remote execution host is not supported in IDE',
          'WORKING_DIRECTORY_UNAVAILABLE',
        );
      }
      if (!target?.trim()) {
        throw new CordisWorkingDirectoryError('working directory path is empty', 'WORKING_DIRECTORY_INVALID');
      }
      if (signal?.aborted) {
        throw new CordisWorkingDirectoryError('working directory set aborted', 'WORKING_DIRECTORY_UNAVAILABLE');
      }
      const session = sessionOf(agent);
      const resolvedTarget = path.resolve(readCommitted(session), target);
      if (!available(resolvedTarget)) {
        throw new CordisWorkingDirectoryError(
          `working directory "${resolvedTarget}" does not exist`,
          'WORKING_DIRECTORY_NOT_FOUND',
        );
      }
      const published = await dispatchAccess({
        agent,
        path: resolvedTarget,
        signal: signal ?? new AbortController().signal,
      });
      if (session) {
        directoryBySession.set(session, published);
      }
      return published;
    },

    async setHost(
      agent: unknown,
      host: CordisWorkingDirectoryHost | null,
      signal?: AbortSignal,
    ): Promise<void> {
      if (signal?.aborted) {
        throw new CordisWorkingDirectoryError('working directory setHost aborted', 'WORKING_DIRECTORY_UNAVAILABLE');
      }
      // info IDE 仅支持本地执行宿主：选择本地（null/缺省）与已记录状态一致，不写事件
      if (host !== undefined && host !== null) {
        throw new CordisWorkingDirectoryError(
          'remote execution host is not supported in IDE',
          'WORKING_DIRECTORY_UNAVAILABLE',
        );
      }
      void agent;
    },
  };
}
