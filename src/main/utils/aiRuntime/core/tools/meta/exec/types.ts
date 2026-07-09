// info tool_exec 沙箱执行通信类型定义
// info 主线程 ↔ Worker 双向通信消息契约

import type { ModelMessage } from 'ai';
import type { WorkerResourceLimits } from './constants';

// info Worker 资源限制配置（重命名导出便于外部引用）
export type { WorkerResourceLimits };

// info tool_exec 执行上下文
// info 由 toolExec.execute 传入，描述父级调用环境
export interface ToolExecContext {
  // info 父级工具调用 ID（用于子工具调用追溯）
  parentToolCallId: string;
  // info 父级 abortSignal（用于取消信号透传）
  parentAbortSignal?: AbortSignal;
  // info 父级消息历史（用于 isToolApprovalGated 决策，类型对齐 SDK ToolExecutionOptions.messages）
  parentMessages?: ModelMessage[];
}

// info tool_exec 执行结果（内部结构）
// info 由 ToolExecRuntime.run() 返回，由 toolExec.execute 转换为外部输出
export interface ExecResult {
  // info 执行结果（成功时）
  result: unknown;
  // info 日志列表（worker 内 console 输出）
  logs?: string[];
  // info 错误信息（失败时）
  error?: string;
  // info 是否为错误
  isError?: boolean;
}

// info 主线程 → Worker 消息
export type MainToWorkerMessage =
  // info 执行代码（每次 tool_exec 调用发送一次）
  | { type: 'exec'; code: string; requestId: string }
  // info 工具调用结果回传（对应 callTool 的 requestId）
  | {
      type: 'toolResult';
      requestId: string;
      result: unknown;
    }
  // info 工具调用错误回传（对应 callTool 的 requestId）
  | {
      type: 'toolError';
      requestId: string;
      error: string;
    }
  // info 终止当前执行（abortSignal 触发）
  | { type: 'abort'; requestId: string };

// info Worker → 主线程消息
export type WorkerToMainMessage =
  // info 工具调用请求（worker 内 tools.invoke 触发）
  | {
      type: 'callTool';
      requestId: string;
      name: string;
      params: Record<string, unknown>;
    }
  // info 日志推送（worker 内 console 输出实时推送）
  | { type: 'log'; entry: string }
  // info 执行完成（用户代码 return）
  | {
      type: 'result';
      result: unknown;
      logs?: string[];
    }
  // info 执行失败（用户代码抛出错误）
  | {
      type: 'error';
      error: string;
      logs?: string[];
    };

// info Worker 池配置
export interface WorkerPoolOptions {
  // info 空闲超时（毫秒），默认 300000（5 分钟）
  idleTimeoutMs?: number;
  // info worker 资源限制
  resourceLimits?: WorkerResourceLimits;
}

// info ToolExecRuntime 配置
export interface ToolExecRuntimeOptions {
  // info 执行超时时间（毫秒），默认 60000
  timeoutMs?: number;
  // info worker 池配置
  pool?: WorkerPoolOptions;
}

// info ToolCallProxy 配置
export interface ToolCallProxyOptions {
  // info 工具注册表（默认使用全局单例）
  // info 测试场景可注入 mock registry
  registry?: {
    getByName: (name: string) => {
      namespace: string;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      tool: any;
    } | undefined;
  };
}
