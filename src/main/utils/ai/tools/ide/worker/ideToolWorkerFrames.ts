// info IDE worker 帧处理：call / describe / dispose / cancel / ping 分发
// info 能力工具（外置浏览器）与常驻文件套件走独立处理器与独立会话设置

import { toolWireSchema } from '@oh-my-pi/pi-ai';
import type { IdeToolVendorTool } from '@oh-my-pi/pi-coding-agent';

import type { BrowserInvocationPreferences } from '../../../../../../shared/ide/capabilitySettings';

import {
  BROWSER_CAPABILITY_DESCRIPTION,
  BROWSER_CAPABILITY_PARAMETERS,
} from '../capabilityToolCatalog';
import {
  isIdeCapabilityToolName,
  isIdeToolName,
  type IdeCapabilityToolName,
  type IdeCapabilityHostInvokeResultFrame,
  type IdeLspManageFrame,
  type IdeSnapcompactFrame,
  type IdeSnapcompactResult,
  type IdeToolCallFrame,
  type IdeToolMainToWorkerFrame,
  type IdeToolName,
  type IdeToolResolvePendingFrame,
  type IdeToolRpcErrorCode,
  type IdeToolWorkerToMainFrame,
} from '../protocol';

import type { CapabilityToolHandler } from './capabilityToolTypes';
import { ensureYunaBrowserRelay } from './browserRelayHost';
import type { LspCapability } from './lspCapability';
import type { DescribeBucket, WorkerSession } from './ideToolWorkerSession';

/** 安全读取主进程帧 op（未知形状返回 unknown，仅用于诊断输出） */
function readFrameOp(frame: unknown): string {
  if (typeof frame !== 'object' || frame === null) {
    return 'unknown';
  }
  const op = (frame as Record<string, unknown>).op;
  return typeof op === 'string' ? op : 'unknown';
}

/** 判定反向主机应答帧：与 op 帧使用不同判别字段，需显式收窄 */
function isHostInvokeResultFrame(
  frame: IdeToolMainToWorkerFrame,
): frame is IdeCapabilityHostInvokeResultFrame {
  return (frame as Record<string, unknown>).type === 'host-invoke-result';
}

/** 能力工具静态契约（描述 + 参数 schema） */
interface CapabilityToolContract {
  /** 工具描述（模型可见） */
  description: string;
  /** 参数 wire JSON Schema */
  parameters: Record<string, unknown>;
}

/**
 * 取能力工具静态契约（只读引用能力目录常量，不复制）。
 * info 描述与参数为静态契约，不随会话变化，故无需构造能力处理器。
 */
function getCapabilityToolContract(_toolName: IdeCapabilityToolName): CapabilityToolContract {
  return {
    description: BROWSER_CAPABILITY_DESCRIPTION,
    parameters: BROWSER_CAPABILITY_PARAMETERS,
  };
}

/**
 * 冻结指定会话的外部浏览器标签页（回合结束触发）。
 * info 上游语义：冻结后标签页停止动画与后台活动，再次使用时自动解冻。
 */
async function freezeSessionTabs(sessionKey: string): Promise<number> {
  try {
    const { freezeTabsForOwner } = await import(
      '@oh-my-pi/pi-coding-agent/tools/browser/tab-supervisor'
    );
    return await freezeTabsForOwner(sessionKey);
  } catch {
    // info 冻结失败不阻断回合收尾（上游冻结为尽力而为）
    return 0;
  }
}

/** 帧处理依赖（会话表与工具实例由运行时提供） */
export interface WorkerFrameContext {
  /** 写出帧 */
  send: (frame: IdeToolWorkerToMainFrame) => void;
  /** 触碰会话（LRU 刷新 + 懒创建） */
  touchSession: (
    sessionKey: string,
    cwd: string,
    model?: string,
  ) => WorkerSession;
  /** 取常驻工具实例 */
  getTool: (
    entry: { session: WorkerSession['session']; tools: Map<IdeToolName, IdeToolVendorTool> },
    toolName: IdeToolName,
  ) => Promise<IdeToolVendorTool>;
  /** 取能力工具实例 */
  getCapabilityTool: (
    entry: WorkerSession,
    toolName: IdeCapabilityToolName,
    forceBuiltinBrowser?: boolean,
  ) => CapabilityToolHandler;
  /** 取 describe 会话桶 */
  getDescribeBucket: (model: string | undefined) => DescribeBucket;
  /** 释放会话 */
  disposeSession: (sessionKey: string) => void;
  /** 内核 LSP 能力域（lsp-manage 帧分派与延迟诊断回推） */
  getLspCapability: () => LspCapability;
}

/** 归一化单次调用偏好，兼容尚未发送新字段的旧帧 */
function resolveInvocationPreferences(
  preferences: BrowserInvocationPreferences | undefined,
  legacyMode: 'auto' | 'dedicated' | undefined,
): BrowserInvocationPreferences {
  // info 新帧完整携带实时快照，旧帧按专用资料目录旧策略降级
  if (
    preferences &&
    (preferences.relayBrowser === 'auto' ||
      ['chrome', 'chromium', 'edge', 'brave', 'helium'].includes(preferences.relayBrowser)) &&
    typeof preferences.useDedicatedProfile === 'boolean'
  ) {
    return preferences;
  }
  return {
    relayBrowser: 'auto',
    useDedicatedProfile: legacyMode === 'dedicated',
  };
}

/** 创建帧处理器 */
export function createFrameHandlers(context: WorkerFrameContext): {
  dispatch: (frame: IdeToolMainToWorkerFrame) => void;
} {
  /** 进行中调用的中止控制器（cancel 帧透传） */
  const pending = new Map<number, AbortController>();
  /** 反向主机请求等待表（按 invokeId 收口） */
  const pendingHostInvokes = new Map<
    string,
    (result: IdeCapabilityHostInvokeResultFrame) => void
  >();
  /** 反向主机调用自增器 */
  let nextHostInvokeId = 1;

  /** 发送错误帧（统一收口） */
  const sendError = (
    id: number,
    code: IdeToolRpcErrorCode,
    message: string,
    recoverable: boolean,
  ): void => {
    context.send({ type: 'error', id, code, message, recoverable });
  };

  /** 处理单工具调用：执行 + update 流式透传 + 结果/错误回帧 */
  const handleCall = async (frame: IdeToolCallFrame): Promise<void> => {
    if (!isIdeToolName(frame.tool) && !isIdeCapabilityToolName(frame.tool)) {
      sendError(frame.id, 'UNKNOWN_TOOL', `未知工具: ${String(frame.tool)}`, false);
      return;
    }
    const entry = context.touchSession(frame.sessionKey, frame.cwd, frame.model);
    const preferences = resolveInvocationPreferences(frame.browserPreferences, frame.browserMode);
    const controller = new AbortController();
    pending.set(frame.id, controller);
    try {
      // info 能力工具走独立处理器（宿主动作桥），不经上游工具工厂
      if (isIdeCapabilityToolName(frame.tool)) {
        const handler = context.getCapabilityTool(entry, frame.tool, frame.forceBuiltinBrowser);
        /** 当前调用的反向主机桥（按主调用 id 生成唯一 invokeId） */
        const bridge = {
          requestHost: (target: 'restore' | 'builtin' | 'cua', request: unknown): Promise<unknown> =>
            requestHostInvoke(
              target,
              request,
              `browser-${frame.id}-${nextHostInvokeId++}`,
              frame.sessionKey,
              preferences,
            ),
        };
        const result = await handler.invoke(
          frame.params,
          controller.signal,
          preferences,
          bridge,
        );
        context.send({ type: 'ok', id: frame.id, result });
        return;
      }
      const tool = await context.getTool(entry, frame.tool);
      const result = await tool.execute(
        `yuan-${frame.id}`,
        frame.params,
        controller.signal,
        (partial) => {
          context.send({ type: 'update', id: frame.id, partial });
        },
      );
      context.send({ type: 'ok', id: frame.id, result });
    } catch (error) {
      if (controller.signal.aborted) {
        // info 中止语义：CANCELLED 码让主进程上抛而非转为模型可见的 isError 结果
        sendError(frame.id, 'CANCELLED', '调用已中止', false);
        return;
      }
      // info 工具级抛错对模型即真实结果：TOOL_ERROR 不降级，主进程转为 isError 结果
      sendError(frame.id, 'TOOL_ERROR', error instanceof Error ? error.message : String(error), false);
    } finally {
      pending.delete(frame.id);
    }
  };

  /** 发起反向主机请求并等待主进程应答 */
  const requestHostInvoke = (
    target: 'restore' | 'builtin' | 'cua',
    request: unknown,
    invokeId: string,
    sessionKey: string,
    preferences: BrowserInvocationPreferences,
  ): Promise<unknown> =>
    new Promise<unknown>((resolve, reject) => {
      pendingHostInvokes.set(invokeId, (frame) => {
        if (frame.ok) {
          resolve(frame.result);
          return;
        }
        reject(new Error(frame.error ?? '主机调用失败'));
      });
      context.send({
        type: 'host-invoke',
        id: Date.now(),
        invokeId,
        sessionKey,
        target,
        request,
        preferences,
      });
    });

  /** 处理主进程反向主机应答：按 invokeId 收口；未知应答忽略 */
  const handleHostInvokeResult = (frame: IdeCapabilityHostInvokeResultFrame): void => {
    const settle = pendingHostInvokes.get(frame.invokeId);
    if (!settle) return;
    pendingHostInvokes.delete(frame.invokeId);
    settle(frame);
  };

  /** 处理 describe：取工具动态描述与参数 schema（edit 按活跃模型分档产出对应变体） */
  const handleDescribe = async (
    id: number,
    model: string | undefined,
    toolName: IdeToolName,
  ): Promise<void> => {
    if (isIdeCapabilityToolName(toolName)) {
      // info 能力工具描述与参数为静态契约：直接取目录常量
      // info 不构造能力处理器（外部资源会被遗弃泄漏，且 describe 每次刷新都会发生）
      const contract = getCapabilityToolContract(toolName);
      context.send({
        type: 'ok',
        id,
        result: { description: contract.description, parameters: contract.parameters },
      });
      return;
    }
    if (!isIdeToolName(toolName)) {
      sendError(id, 'UNKNOWN_TOOL', `未知工具: ${String(toolName)}`, false);
      return;
    }
    try {
      // info 分桶取工具实例：edit 描述/参数为动态 getter，按本桶模型分档求值（并发帧互不污染）
      const bucket = context.getDescribeBucket(model);
      const tool = await context.getTool(bucket, toolName);
      // info parameters 是 ArkType 可调用校验器，须经 toolWireSchema 转 JSON Schema 才能过 JSONL
      context.send({
        type: 'ok',
        id,
        result: { description: tool.description, parameters: toolWireSchema(tool) },
      });
    } catch (error) {
      sendError(id, 'TOOL_ERROR', error instanceof Error ? error.message : String(error), false);
    }
  };

  /** 处理内核 LSP 管理操作：分派能力域并回 lsp-manage-result 帧 */
  const handleLspManage = async (frame: IdeLspManageFrame): Promise<void> => {
    try {
      const result = await context.getLspCapability().handleManage(frame.manageOp, frame.cwd);
      context.send({ type: 'lsp-manage-result', id: frame.id, ok: true, result });
    } catch (error) {
      context.send({
        type: 'lsp-manage-result',
        id: frame.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  /** 处理落盘后 LSP 直写同步：分派能力域并回 lsp-manage-result 帧（格式化重写/诊断或 null） */
  const handleLspSync = async (frame: {
    id: number;
    cwd: string;
    absPath: string;
    content: string;
    sessionKey: string;
    kind: 'write' | 'edit';
    flush: boolean;
  }): Promise<void> => {
    try {
      // info flush=false 时仅直写同步（批量写延迟采集）；flush=true 内联诊断直回，超时转延迟通道
      const result = await context
        .getLspCapability()
        .handleSyncWithDeferral(frame.cwd, frame.absPath, frame.content, frame.sessionKey, frame.kind, frame.flush);
      context.send({ type: 'lsp-manage-result', id: frame.id, ok: true, result });
    } catch (error) {
      context.send({
        type: 'lsp-manage-result',
        id: frame.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  /** 处理格式化重写后的保存通知（didSave；失败回 ok 但带 saved:false，不让 rejection 逃逸） */
  const handleLspSave = async (frame: { id: number; cwd: string; absPath: string }): Promise<void> => {
    let saved = true;
    try {
      await context.getLspCapability().handleSave(frame.cwd, frame.absPath);
    } catch {
      saved = false;
    }
    context.send({ type: 'lsp-manage-result', id: frame.id, ok: true, result: { saved } });
  };

  /** 处理暂存预览决议：调用 ast_edit 等工具注册的待应用动作 */
  const handleResolvePending = async (frame: IdeToolResolvePendingFrame): Promise<void> => {
    const entry = context.touchSession(frame.sessionKey, frame.cwd);
    const invoker = entry.pendingQueue.peekPendingInvoker();
    if (!invoker) {
      sendError(frame.id, 'TOOL_ERROR', '没有待应用的预览（可能已应用或已丢弃）', false);
      return;
    }
    const result = await invoker({ action: frame.action, reason: frame.reason });
    context.send({ type: 'ok', id: frame.id, result });
  };

  /** 帧分发（异步处理器 fire-and-forget，异常兜底回 PROTOCOL 帧） */
  /** 执行一次本地位图帧归档压缩（无 LLM、无网络，仅原生渲染） */
  const handleSnapcompact = async (frame: IdeSnapcompactFrame): Promise<void> => {
    try {
      const snapcompact = await import('@oh-my-pi/snapcompact');
      const result = await snapcompact.compact(
        {
          firstKeptEntryId: frame.firstKeptEntryId,
          messagesToSummarize: frame.messages,
          turnPrefixMessages: [],
          tokensBefore: frame.tokensBefore,
          ...(frame.previousSummary ? { previousSummary: frame.previousSummary } : {}),
          ...(frame.previousPreserveData
            ? { previousPreserveData: frame.previousPreserveData }
            : {}),
          fileOps: {
            read: new Set(frame.fileOps.read),
            written: new Set(frame.fileOps.written),
            edited: new Set(frame.fileOps.edited),
          },
        },
        {
          ...(frame.model ? { model: frame.model } : {}),
          ...(frame.maxFrames ? { maxFrames: frame.maxFrames } : {}),
        },
      );
      const archive = result.preserveData
        ? snapcompact.getPreservedArchive(result.preserveData)
        : undefined;
      const blocks = archive ? snapcompact.historyBlocks(archive) : [];
      // info 读取方无图像输入时改用归档文本视图（帧以文本替代，摘要去掉帧图例）
      const textView = archive
        ? snapcompact.viewWithoutFrames(result.summary, archive)
        : undefined;
      const textBlocks = textView ? snapcompact.historyBlocks(textView.archive) : [];
      const payload: IdeSnapcompactResult = {
        summary: result.summary,
        preserveData: result.preserveData ?? {},
        blocks,
        textBlocks,
        ...(textView ? { textSummary: textView.summary } : {}),
        estimatedImageTokens: archive
          ? archive.frames.length * snapcompact.FRAME_TOKEN_ESTIMATE
          : 0,
      };
      context.send({ type: 'ok', id: frame.id, result: payload });
    } catch (error) {
      sendError(
        frame.id,
        'TOOL_ERROR',
        error instanceof Error ? error.message : String(error),
        false,
      );
    }
  };

  const dispatch = (frame: IdeToolMainToWorkerFrame): void => {
    // info 反向主机应答先于 op 分发：host-invoke-result 使用 type 判别，与 op 帧类型不同
    if (isHostInvokeResultFrame(frame)) {
      handleHostInvokeResult(frame);
      return;
    }
    switch (frame.op) {
      case 'call':
        void handleCall(frame).catch((error: unknown) => {
          sendError(frame.id, 'PROTOCOL', `call 处理异常: ${String(error)}`, true);
        });
        break;
      case 'describe':
        void handleDescribe(frame.id, frame.model, frame.tool).catch((error: unknown) => {
          sendError(frame.id, 'PROTOCOL', `describe 处理异常: ${String(error)}`, true);
        });
        break;
      case 'lsp-manage':
        void handleLspManage(frame);
        break;
      case 'lsp-sync':
        void handleLspSync(frame);
        break;
      case 'lsp-save':
        void handleLspSave(frame);
        break;
      case 'snapcompact':
        void handleSnapcompact(frame);
        break;
      case 'dispose':
        context.disposeSession(frame.sessionKey);
        context.send({ type: 'ok', id: frame.id, result: { disposed: frame.sessionKey } });
        break;
      case 'freeze':
        // info 回合结束冻结：停止该会话外部浏览器标签页的动画占用（上游同款语义）
        void freezeSessionTabs(frame.sessionKey).then((frozen) => {
          context.send({ type: 'ok', id: frame.id, result: { frozen } });
        });
        break;
      case 'cancel':
        // info 中断后台化：detachTools=true 时保留执行（结果照常回帧），不按取消终止
        if (frame.detachTools === true) {
          process.stderr.write(
            `[ide-tool-worker][detach] 工具转后台继续执行: id=${frame.targetId}\n`,
          );
          break;
        }
        pending.get(frame.targetId)?.abort();
        break;
      case 'ping':
        context.send({ type: 'ok', id: frame.id, result: { pong: true, bunVersion: Bun.version } });
        break;
      case 'browser-relay-ensure':
        void ensureYunaBrowserRelay()
          .then((result) => {
            context.send({ type: 'ok', id: frame.id, result });
          })
          .catch((error: unknown) => {
            sendError(frame.id, 'TOOL_ERROR', `Browser Relay 启动失败: ${String(error)}`, false);
          });
        break;
      case 'resolve-pending':
        void handleResolvePending(frame).catch((error: unknown) => {
          sendError(frame.id, 'PROTOCOL', `resolve-pending 处理异常: ${String(error)}`, false);
        });
        break;
      default:
        // info 未知帧 op 防御：忽略并留诊断输出，不让分发循环崩溃
        process.stderr.write(
          `[ide-tool-worker][ignore-unknown-op] ${readFrameOp(frame)}\n`,
        );
        break;
    }
  };

  return { dispatch };
}
