// info 运行时抽象层类型定义
// info 将具体 runtime（claudeCode / dsh 等）与 AgentSessionRuntimeService 解耦
// info 服务层仅依赖本文件的接口，具体实现由 registry 按类型分发

import type { UIMessageChunk } from 'ai';
import type { McpServerConfig } from '../mcp/types';
import type { AgentRuntimeUserInput, RuntimeEventExt } from './claudeCode/types';

// info reconcile 协调结果类型
export type AgentRuntimeReconcileResult =
  | 'current'
  | 'patched'
  | 'rebuild'
  | 'invalid'
  | 'failed';

// info 驱动实例构造选项（回调桥接）
export interface AgentRuntimeDriverInstanceOptions {
  // info 会话 ID，用于日志追踪
  sessionId: string;
  // info 流式块回调
  onChunk: (chunk: UIMessageChunk) => void;
  // info 完成回调
  onDone?: () => void;
  // info 错误回调
  onError?: (error: Error) => void;
  // info 运行时事件回调（steer-boundary / compaction 等）
  onEvent?: (event: RuntimeEventExt) => void;
  // info 外部中止信号
  abortSignal?: AbortSignal;
}

// info 构建连接选项的上下文
// info 由服务层从 entry 与持久化层汇聚后传给驱动
export interface AgentRuntimeConnectContext {
  // info 会话 ID
  sessionId: string;
  // info Agent ID
  agentId: string;
  // info 工作目录（参考项目路径）
  cwd: string;
  // info 技能白名单（skill 名列表）
  skills?: string[];
  // info 插件贡献技能目录列表（dsh 专用；目录含 SKILL.md，挂载 composition customSkillDirs）
  pluginSkillDirs?: string[];
  // info 连接目标模型 ID（用于模型 pinning）
  modelId?: string;
  // info 恢复令牌（冷启动恢复）
  resumeToken?: string;
  // info 权限模式（由调用方解析后传入）
  permissionMode: string;
  // info MCP 服务器配置（内置 + 用户自定义）
  mcpConfigs: McpServerConfig[];
}

// info 驱动实例接口
// info 一个实例对应一个活跃连接，由服务层持有在 entry 中
export interface AgentRuntimeDriverInstance {
  // info 建立连接（注入连接选项）
  connect?(options: unknown): Promise<void>;
  // info 发送用户消息
  send(input: AgentRuntimeUserInput): Promise<void>;
  // info 启动查询循环
  runQueryLoop(): Promise<void>;
  // info 中途转向注入（steer），返回是否成功注入
  redirect(input: AgentRuntimeUserInput): boolean;
  // info 热更新协调（权限模式 / 禁用工具 / SDK 选项变化时）
  reconcile(
    permissionMode: string,
    options?: {
      disabledTools?: string[];
      sdkOptions?: Record<string, unknown>;
    },
  ): Promise<AgentRuntimeReconcileResult>;
  // info 断开连接并释放资源
  disconnect(): Promise<void>;
  // info 查询上下文使用情况
  getContextUsage(): Promise<Record<string, unknown> | null>;
  // info 查询支持的 slash 命令列表
  getSupportedCommands(): Promise<string[] | null>;
}

// info 会话级运行时驱动描述符
// info 每种 runtime（claudeCode / dsh）实现一份并注册到 registry
export interface AgentSessionRuntimeDriver {
  // info 运行时类型标识（主键，如 'claude-code'）
  readonly type: string;
  // info 类型别名（如 'claudeCode'，用于兼容历史数据）
  readonly aliases?: readonly string[];
  // info 创建驱动实例（每个活跃连接一个实例）
  createInstance(
    options: AgentRuntimeDriverInstanceOptions,
  ): AgentRuntimeDriverInstance;
  // info 构建该 runtime 的连接选项
  buildConnectOptions(
    context: AgentRuntimeConnectContext,
  ): Promise<{ options: unknown }>;
}
