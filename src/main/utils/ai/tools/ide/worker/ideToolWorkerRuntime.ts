// info IDE worker 运行时：会话表、工具实例缓存与帧分发装配（无进程副作用，可单测）
// info 能力工具（外置浏览器）与常驻文件套件走独立处理器与独立会话设置

import {
  BUILTIN_TOOLS,
  HIDDEN_TOOLS,
  Settings,
  type IdeToolVendorTool,
  type IdeToolVendorToolSession,
} from '@oh-my-pi/pi-coding-agent';

import {
  type IdeCapabilityToolName,
  type IdeToolName,
  type IdeToolWorkerToMainFrame,
} from '../protocol';

import { createBrowserCapabilityTool } from './browserCapabilityTool';
import { createCapabilitySession } from './capabilitySession';
import type { CapabilityToolHandler } from './capabilityToolTypes';
import { createEvalAsyncJobRuntime, createEvalSessionShim } from './evalAsyncJobRuntime';
import { createFrameHandlers } from './ideToolWorkerFrames';
import {
  createLspCapability,
  isYunaLspEnabled,
  type LspCapability,
  type YunaLspOverrides,
} from './lspCapability';
import { PendingPreviewQueue, type DescribeBucket, type WorkerSession } from './ideToolWorkerSession';

/** 会话 LRU 上限（主进程 dispose 显式清理，此为兜底防泄漏） */
const MAX_SESSIONS = 32;

/** describe 桶 LRU 上限（模型数有限，防泄漏兜底） */
const MAX_DESCRIBE_BUCKETS = 8;

/** 能力工具名清单（随握手帧上报，供主进程侧日志与调试核对） */
export const CAPABILITY_TOOL_NAMES: readonly IdeCapabilityToolName[] = ['browser'];
/** worker 运行时对外能力 */
export interface WorkerRuntime {
  /** 处理主进程帧 */
  dispatch: (frame: Parameters<ReturnType<typeof createFrameHandlers>['dispatch']>[0]) => void;
  /** 握手帧工具清单（常驻文件套件 + 能力工具） */
  readyTools: () => string[];
  /** 内核 LSP 能力域（管理帧分派与延迟诊断回推） */
  getLspCapability: () => LspCapability;
}

/** 创建 worker 运行时（帧写出由宿主注入，便于单测观测） */
export function createWorkerRuntime(
  send: (frame: IdeToolWorkerToMainFrame) => void,
  /** yuna lsp overrides 读取器（设置变更后返回新值；缺省为 omp 默认值） */
  getLspOverrides:
    | (() => YunaLspOverrides | undefined)
    | {
        /** yuna lsp overrides 读取器 */
        getLspOverrides?: () => YunaLspOverrides | undefined;
        /** 能力工具工厂（测试/扩展注入；force 值随调用变化） */
        createCapabilityTool?: (input: { forceBuiltinBrowser: boolean }) => CapabilityToolHandler;
      } = () => undefined,
): WorkerRuntime {
  /** 展开兼容参数：老调用传函数，新调用传依赖对象 */
  const runtimeOptions = typeof getLspOverrides === 'function'
    ? { getLspOverrides, createCapabilityTool: undefined }
    : {
        getLspOverrides: getLspOverrides.getLspOverrides ?? (() => undefined),
        createCapabilityTool: getLspOverrides.createCapabilityTool,
      };
  /** 内核 LSP 能力域（管理操作/共享开关/事件回推） */
  const lspCapability = createLspCapability({
    send,
    getOverrides: runtimeOptions.getLspOverrides,
  });
  /** eval 后台作业运行时（会话级管理器 + 结算结果回推帧） */
  const evalJobs = createEvalAsyncJobRuntime(send);
  /** 会话表（Map 插入序即 LRU 序） */
  const sessions = new Map<string, WorkerSession>();
  /** describe 会话桶表 */
  const describeBuckets = new Map<string, DescribeBucket>();
  /** 取指定模型的 describe 会话桶（含工具实例缓存，跨帧复用 EditTool 等带管线的工厂产物） */
  const getDescribeBucket = (model: string | undefined): DescribeBucket => {
    const key = model ?? '';
    const existing = describeBuckets.get(key);
    if (existing) {
      describeBuckets.delete(key);
      describeBuckets.set(key, existing);
      return existing;
    }
    const bucket: DescribeBucket = {
      session: {
        cwd: process.cwd(),
        hasUI: false,
        getSessionFile: () => null,
        getSessionSpawns: () => null,
        // info 描述面与执行会话同口径：overrides 仅注入 lsp.*（后台窗口由内核统一管理）
        settings: Settings.isolated(lspCapability.getOmpOverrides()),
        // info 闭包捕获本桶模型：IDE resolveEditMode/classifyModel 据此分档，与真实 agent 的 per-session 语义一致
        getActiveModelString: () => model,
      },
      tools: new Map(),
    };
    describeBuckets.set(key, bucket);
    while (describeBuckets.size > MAX_DESCRIBE_BUCKETS) {
      const oldestKey = describeBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      describeBuckets.delete(oldestKey);
    }
    return bucket;
  };

  /** 释放会话内的能力工具资源（桌面原生会话与浏览器实例） */
  const releaseCapabilityResources = (entry: WorkerSession): void => {
    /** 释放失败诊断（写入 stderr，不让失败冒泡为未处理拒绝） */
    const reportReleaseFailure = (error: unknown): void => {
      const reason = error instanceof Error ? error.message : String(error);
      process.stderr.write(`[ide-tool-worker][release] 能力工具释放失败: ${reason}\n`);
    };
    for (const handler of entry.capabilityTools.values()) {
      try {
        // info 释放路径兜底：能力工具释放失败既不阻断会话释放，也不产生未处理拒绝
        // info 未处理拒绝会终止常驻 worker 进程，使在途与后续调用一并失败
        void Promise.resolve(handler.close?.()).catch(reportReleaseFailure);
      } catch (error) {
        reportReleaseFailure(error);
      }
    }
    entry.capabilityTools.clear();
  };

  /** 触碰会话（LRU 刷新 + 懒创建 + 超限淘汰最旧） */
  const touchSession = (
    sessionKey: string,
    cwd: string,
    model?: string,
  ): WorkerSession => {
    const existing = sessions.get(sessionKey);
    if (existing) {
      sessions.delete(sessionKey);
      sessions.set(sessionKey, existing);
      if (model !== undefined) existing.activeModel = model;
      return existing;
    }
    // info 模型分档挂点：activeModel 由 call/describe 帧刷新，IDE 内部 classifyModel 据此自动分档
    const created: WorkerSession = {
      activeModel: model,
      tools: new Map(),
      capabilityTools: new Map(),
      pendingQueue: new PendingPreviewQueue(),
      session: {
        ...createEvalSessionShim(sessionKey, evalJobs),
        cwd,
        hasUI: false,
        // info 暂存预览队列：ast_edit 等工具注册待应用动作，xd://resolve/reject 经帧消费
        getToolChoiceQueue: () => created.pendingQueue,
        peekPendingInvoker: () => created.pendingQueue.peekPendingInvoker(),
        clearPendingInvokers: () => created.pendingQueue.clearPendingInvokers(),
        getSessionFile: () => null,
        getSessionSpawns: () => null,
        // info 内核 LSP：overrides 注入 lsp.* 设置键（enabled/lazy/formatOnWrite 等 8 项）
        // info 后台窗口由内核统一管理，不再注入 eval 自动转后台键
        settings: Settings.isolated(lspCapability.getOmpOverrides()),
        // info 内核 LSP 工具与 edit/write writethrough 的总开关（与能力域同口径判定）
        enableLsp: isYunaLspEnabled(runtimeOptions.getLspOverrides()),
        // info 延迟诊断入队：omp writethrough 延迟通道 → lsp-event 帧回推主进程（携带会话键供线程路由）
        queueDeferredDiagnostics: (entry) => {
          lspCapability.emitDeferredDiagnostics({ sessionKey, entry });
        },
        getActiveModelString: () => created.activeModel,
      } as IdeToolVendorToolSession & {
        getToolChoiceQueue: () => PendingPreviewQueue;
        peekPendingInvoker: () => ((input: unknown) => Promise<unknown> | unknown) | undefined;
        clearPendingInvokers: () => void;
      },
      // info 能力会话与常驻会话共享同一份可变模型状态（会话中途切换模型后实时生效）
      capabilitySession: createCapabilitySession({
        cwd,
        sessionKey,
        getActiveModel: () => created.activeModel,
      }),
    };
    sessions.set(sessionKey, created);
    while (sessions.size > MAX_SESSIONS) {
      const oldestKey = sessions.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = sessions.get(oldestKey);
      if (oldest) {
        releaseCapabilityResources(oldest);
      }
      evalJobs.release(oldestKey);
      sessions.delete(oldestKey);
    }
    return created;
  };

  /** 取会话内工具实例（工厂产物缓存；edit 的 mode/description 每次 getter 动态求值） */
  const getTool = async (
    entry: { session: IdeToolVendorToolSession; tools: Map<IdeToolName, IdeToolVendorTool> },
    toolName: IdeToolName,
  ): Promise<IdeToolVendorTool> => {
    const cached = entry.tools.get(toolName);
    if (cached) return cached;
    // info 内核 LSP 工具渲染面依赖 omp theme 全局（无头 worker 未初始化会抛运行时异常）
    if (toolName === 'lsp') {
      await lspCapability.ensureOmpThemePublic();
    }
    // info 隐藏工具（think 等）不在 BUILTIN_TOOLS 中，回退 HIDDEN_TOOLS
    const factory = BUILTIN_TOOLS[toolName] ?? HIDDEN_TOOLS[toolName];
    if (typeof factory !== 'function') {
      throw new Error(`IDE 工具工厂缺失: ${toolName}`);
    }
    const tool = await factory(entry.session);
    if (!tool) {
      throw new Error(`IDE 工具工厂返回空: ${toolName}`);
    }
    entry.tools.set(toolName, tool);
    return tool;
  };

  /** 取会话内能力工具实例（按会话缓存：浏览器实例随会话复用） */
  const getCapabilityTool = (
    entry: WorkerSession,
    _toolName: IdeCapabilityToolName,
    forceBuiltinBrowser = false,
  ): CapabilityToolHandler => {
    const cacheKey = forceBuiltinBrowser ? 'browser:forced' : 'browser';
    const cached = entry.capabilityTools.get(cacheKey);
    if (cached) return cached;
    const handler = runtimeOptions.createCapabilityTool
      ? runtimeOptions.createCapabilityTool({ forceBuiltinBrowser })
      : createBrowserCapabilityTool(entry.capabilitySession, undefined, { forceBuiltinBrowser });
    entry.capabilityTools.set(cacheKey, handler);
    return handler;
  };

  /** 释放会话（dispose 帧与淘汰路径共用） */
  const disposeSession = (sessionKey: string): void => {
    const entry = sessions.get(sessionKey);
    if (entry) {
      releaseCapabilityResources(entry);
    }
    evalJobs.release(sessionKey);
    sessions.delete(sessionKey);
  };

  const frames = createFrameHandlers({
    send,
    touchSession,
    getTool,
    getCapabilityTool: (entry, _toolName, forceBuiltinBrowser) =>
      getCapabilityTool(entry, 'browser', forceBuiltinBrowser),
    getDescribeBucket,
    disposeSession,
    getLspCapability: () => lspCapability,
  });

  return {
    dispatch: frames.dispatch,
    readyTools: () => [...Object.keys(BUILTIN_TOOLS), ...CAPABILITY_TOOL_NAMES],
    getLspCapability: () => lspCapability,
  };
}
