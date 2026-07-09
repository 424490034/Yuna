// info Meta-tool: tool_exec — 在隔离 worker 沙箱中执行 JS 代码编排多个工具调用
// info 提供 tools.invoke() / parallel() / settle() / console.log() API
// info 使用 worker_threads 进程级隔离（L7 升级，对齐 cherry-studio 实现）
// info 关键安全机制：
//   1. worker_thread 独立 V8 实例 + 资源限制（OOM 隔离）
//   2. require 白名单（fs/net/child_process 拒绝）
//   3. 输出序列化预检（Function/Class 实例拒绝）
//   4. 超时控制（worker.terminate() 兜底）
//   5. 工具调用代理（主进程执行 + 审批门禁）

import { tool as aiTool, type ModelMessage } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { ToolExecRuntime } from './exec/ToolExecRuntime';
import { aiLogger } from '../../../../logger';

// info tool_exec 输入 Schema（保持不变以兼容现有调用方）
const toolExecInputSchema = z.object({
  code: z
    .string()
    .min(1)
    .describe(
      '要执行的 JavaScript 代码。可用 API：\n' +
        '- tools.invoke(name, args): 调用工具（需审批的工具会拒绝）\n' +
        '- parallel(...promises): 并行执行多个工具调用\n' +
        '- settle(...promises): 等待所有 promise 完成，不因单个失败而中断\n' +
        '- console.log/info/warn/error: 日志输出\n' +
        '- require("crypto" | "path" | "url" | "querystring"): 受控白名单模块\n' +
        '代码必须 return 最终结果。',
    ),
});

// info tool_exec 返回结构（保持不变以兼容现有调用方）
interface ToolExecResult {
  success: boolean;
  result?: unknown;
  logs: Array<{ level: string; message: string }>;
  error?: string;
  durationMs?: number;
}

// info 全局单例 ToolExecRuntime（懒加载）
// info 复用 worker，避免每次调用启动 worker 的开销
let runtimeInstance: ToolExecRuntime | null = null;

// info 获取 ToolExecRuntime 单例
function getRuntime(): ToolExecRuntime {
  if (!runtimeInstance) {
    runtimeInstance = new ToolExecRuntime();
  }
  return runtimeInstance;
}

// info 销毁 ToolExecRuntime 单例（应用退出时调用）
// info 释放所有 worker，防止僵尸进程
export async function disposeToolExecRuntime(): Promise<void> {
  if (runtimeInstance) {
    await runtimeInstance.dispose();
    runtimeInstance = null;
  }
}

// info tool_exec 工具名常量（导出供 META_TOOL_NAMES 集合使用）
export const TOOL_EXEC_TOOL_NAME = 'tool_exec';

// info 创建 tool_exec meta-tool 的 ToolEntry
// info 命名空间 'meta'，defer: 'never'（始终内联）
export function createToolExecEntry(): ToolEntry {
  return {
    name: TOOL_EXEC_TOOL_NAME,
    namespace: 'meta',
    description:
      'Execute JavaScript code in an isolated worker sandbox to orchestrate multiple tool calls. ' +
      'Use this for complex workflows requiring conditional logic, loops, or parallel execution. ' +
      'Available APIs: tools.invoke(name, args), parallel(...promises), settle(...promises), console.log/info/warn/error, require("crypto"|"path"|"url"|"querystring"). ' +
      'NOTE: Tools requiring user approval cannot be called from this sandbox — use direct tool calls instead.',
    defer: 'never',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description:
        'Run JS code in a worker sandbox to orchestrate tools. ' +
        'Use for complex multi-step workflows. Process-isolated with resource limits.',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: toolExecInputSchema as any,
      execute: async (
        input: { code: string },
        options?: {
          toolCallId?: string;
          abortSignal?: AbortSignal;
          // info 类型对齐 SDK ToolExecutionOptions.messages（ModelMessage[]）
          // info 用于 isToolApprovalGated 决策（needsApproval 函数可能读取消息历史）
          messages?: ModelMessage[];
        },
      ): Promise<string> => {
        const startTime = Date.now();

        try {
          const result = await getRuntime().run(input.code, {
            parentToolCallId: options?.toolCallId ?? `tool_exec-${Date.now()}`,
            parentAbortSignal: options?.abortSignal,
            parentMessages: options?.messages,
          });

          const durationMs = Date.now() - startTime;
          const logs = (result.logs ?? []).map((entry) => {
            // info 解析 worker 端格式化的日志条目（形如 [level] message）
            const match = /^\[([^\]]+)\]\s*(.*)$/.exec(entry);
            return match
              ? { level: match[1], message: match[2] }
              : { level: 'log', message: entry };
          });

          const output: ToolExecResult = result.isError
            ? {
                success: false,
                logs,
                error: result.error,
                durationMs,
              }
            : {
                success: true,
                result: result.result ?? null,
                logs,
                durationMs,
              };

          if (result.isError) {
            aiLogger.error(
              `[tool_exec] 执行失败: durationMs=${durationMs}, error=${result.error}`,
            );
          } else {
            aiLogger.info(
              `[tool_exec] 执行成功: durationMs=${durationMs}, logs=${logs.length}`,
            );
          }

          return JSON.stringify(output);
        } catch (error) {
          // info 兜底错误处理（worker 启动失败、未知异常等）
          const durationMs = Date.now() - startTime;
          const errorMsg =
            error instanceof Error ? error.message : String(error);
          const output: ToolExecResult = {
            success: false,
            logs: [],
            error: errorMsg,
            durationMs,
          };

          aiLogger.error(
            `[tool_exec] 运行时异常: durationMs=${durationMs}, error=${errorMsg}`,
          );

          return JSON.stringify(output);
        }
      },
    }),
  };
}
