// info 工具调用代理（主进程侧）
// info 接收 worker 发来的 callTool 消息，在主进程执行后回传结果
// info 关键职责：
//   1. 工具查找（getByName）
//   2. 命名空间检查（拒绝 meta 递归调用）
//   3. 审批门禁检查（needsApproval → 拒绝）
//   4. 工具执行 + 错误捕获

import type { Worker } from 'worker_threads';
import type { Tool } from 'ai';
import type { ToolCallProxyOptions, ToolExecContext } from './types';
import type { WorkerToMainMessage } from './types';
import { isToolApprovalGated } from '../../isApprovalGated';
import { aiLogger } from '../../../../../logger';

// info 懒加载全局工具注册表
// info 动态 import 打破 meta/exec → tools/index 静态循环依赖：
// info 原静态导入会让 esbuild 打乱环上模块初始化顺序，导致 index$2 在 const META_TOOL_NAMES
// info 初始化前读取其值（CJS 下抛 "Cannot access 'META_TOOL_NAMES' before initialization"）
// info 改为首次 handleCallTool 调用时解析，模块加载期不依赖 tools/index
// info 返回类型收窄为非空（getToolRegistry 实际返回非空 ToolRegistry），消除可选 registry 的 undefined
let registryLoaderPromise: Promise<NonNullable<ToolCallProxyOptions['registry']>> | null = null;
function getGlobalRegistryLoader(): Promise<NonNullable<ToolCallProxyOptions['registry']>> {
  if (!registryLoaderPromise) {
    registryLoaderPromise = import('../../index').then(
      (m) => m.getToolRegistry() as unknown as NonNullable<ToolCallProxyOptions['registry']>,
    );
  }
  return registryLoaderPromise;
}

// info 工具调用代理 — 主进程执行 worker 请求的工具调用
export class ToolCallProxy {
  // info 工具注册表（构造注入优先，未注入时首次调用懒加载全局单例）
  private readonly registry: ToolCallProxyOptions['registry'] | null;

  constructor(options?: ToolCallProxyOptions) {
    this.registry = options?.registry ?? null;
  }

  // info 处理 worker 的 callTool 消息
  // info 流程：查找 → meta 检查 → 审批检查 → 执行 → 回传结果/错误
  async handleCallTool(
    message: Extract<WorkerToMainMessage, { type: 'callTool' }>,
    worker: Worker,
    ctx: ToolExecContext,
  ): Promise<void> {
    const { requestId, name, params } = message;
    // info 首次调用时解析全局注册表（懒加载打破循环依赖）
    const registry = this.registry ?? (await getGlobalRegistryLoader());

    try {
      const entry = registry.getByName(name);
      if (!entry) {
        throw new Error(`Tool not found: ${name}`);
      }

      // info 禁止递归调用 meta-tools（防 tool_exec(tool_exec) 死循环）
      if (entry.namespace === 'meta') {
        throw new Error('禁止在 tool_exec 沙箱中调用 meta-tools');
      }

      // info 审批门禁检查（异步版 — 支持 Tool.needsApproval 函数）
      // info 需审批的工具在沙箱中拒绝（worker 无法等待用户审批）
      // info 用 isToolApprovalGated 替换同步版 isApprovalGated，让 tool_exec 路径也支持异步 needsApproval 检查
      // info 同步版仅检查策略快照；异步版优先检查 Tool.needsApproval（含函数），未定义时回退策略快照
      const needsApproval = await isToolApprovalGated(
        entry.tool as Tool,
        {
          toolName: name,
          input: params,
          toolCallId: `${ctx.parentToolCallId}::exec::${requestId}`,
          // info 传原值（可能 undefined），由 isToolApprovalGated 内部统一 `?? []` 兜底
          // info 与 toolInvoke.ts:73 风格一致，避免双重兜底
          messages: ctx.parentMessages,
        },
      );
      if (needsApproval) {
        throw new Error(
          `Tool ${name} requires user approval; call it directly instead of via tool_exec.`,
        );
      }

      // info 执行工具
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const toolAny = entry.tool as any;
      if (typeof toolAny?.execute !== 'function') {
        throw new Error(`Tool ${name} has no execute function`);
      }

      const result = await toolAny.execute(params ?? {}, {
        toolCallId: `${ctx.parentToolCallId}::exec::${requestId}`,
        abortSignal: ctx.parentAbortSignal,
        messages: ctx.parentMessages ?? [],
      });

      worker.postMessage({
        type: 'toolResult',
        requestId,
        result,
      });

      aiLogger.info(`[tool_exec] 子工具调用成功: ${name}`);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      worker.postMessage({
        type: 'toolError',
        requestId,
        error: errorMsg,
      });
      aiLogger.warn(
        `[tool_exec] 子工具调用失败: ${name}, error=${errorMsg}`,
      );
    }
  }
}
