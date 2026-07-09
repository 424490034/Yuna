// info tool_exec 沙箱执行常量定义
// info 提供超时、资源限制、require 白名单等运行时常量

// info Worker 资源限制配置
// info 对应 Node.js Worker resourceLimits 字段
export interface WorkerResourceLimits {
  // info 最大老生代堆大小（MB）
  maxOldGenerationSizeMb?: number;
  // info 最大年轻代堆大小（MB）
  maxYoungGenerationSizeMb?: number;
  // info 最大代码堆大小（MB）
  codeRangeSizeMb?: number;
  // info 最大栈大小（MB）
  stackSizeMb?: number;
}

// info tool_exec 默认配置常量
export const TOOL_EXEC_CONSTANTS = {
  // info 默认执行超时时间（毫秒，60s）
  EXECUTION_TIMEOUT_MS: 60_000,

  // info 日志条数上限（防止恶意代码日志爆炸导致 IPC 拥塞）
  MAX_LOGS: 1000,

  // info worker 空闲回收时间（毫秒，5 分钟）
  // info 长期空闲后自动 terminate 释放 V8 实例
  IDLE_TIMEOUT_MS: 5 * 60 * 1000,

  // info worker 资源限制
  // info 通过 Worker resourceLimits 注入，超限自动终止
  RESOURCE_LIMITS: {
    // info 最大老生代堆大小（MB）— 256MB 保守值，防止 OOM 拖垮主进程
    maxOldGenerationSizeMb: 256,
    // info 最大年轻代堆大小（MB）
    maxYoungGenerationSizeMb: 32,
    // info 最大代码堆大小（MB）
    codeRangeSizeMb: 16,
    // info 最大栈大小（MB）
    stackSizeMb: 8,
  },

  // info 受控 require 白名单模块
  // info 仅暴露无副作用、无文件系统访问的纯计算模块
  ALLOWED_MODULES: ['crypto', 'path', 'url', 'querystring'],
} as const;

// info tool_exec 错误码
export type ToolExecErrorCode =
  // info 执行超时（worker.terminate 强制终止）
  | 'TOOL_EXEC_TIMEOUT'
  // info require 非白名单模块
  | 'TOOL_EXEC_MODULE_NOT_ALLOWED'
  // info 工具需用户审批（沙箱无法等待）
  | 'TOOL_EXEC_TOOL_REQUIRES_APPROVAL'
  // info 工具未注册
  | 'TOOL_EXEC_TOOL_NOT_FOUND'
  // info 返回值不可序列化（Function/Class/Proxy）
  | 'TOOL_EXEC_OUTPUT_NOT_SERIALIZABLE'
  // info worker OOM 被 resourceLimits 终止
  | 'TOOL_EXEC_OUT_OF_MEMORY'
  // info worker 异常退出
  | 'TOOL_EXEC_WORKER_CRASHED'
  // info 用户代码运行时错误
  | 'TOOL_EXEC_RUNTIME_ERROR'
  // info 禁止递归调用 meta-tools
  | 'TOOL_EXEC_META_RECURSION_BLOCKED';
