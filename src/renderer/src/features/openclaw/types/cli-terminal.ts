/**
 * OpenClaw CLI 终端相关类型定义
 */

/** 环境检测结果 */
export interface OpenClawEnvStatus {
  /** 是否可用 */
  available: boolean;
  /** CLI 路径 */
  cliPath: string | null;
  /** 版本信息 */
  version: string | null;
  /** 错误信息 */
  error?: string;
  /** 检测时间 */
  checkedAt: number;
}

/** CLI 输出类型 */
export type CliOutputType = 'stdout' | 'stderr';

/** CLI 输出事件 */
export interface CliOutputEvent {
  /** 会话 ID */
  sessionId: string;
  /** 输出类型 */
  type: CliOutputType;
  /** 输出内容 */
  content: string;
}

/** CLI 退出事件 */
export interface CliExitEvent {
  /** 会话 ID */
  sessionId: string;
  /** 退出码 */
  code: number | null;
  /** 退出信号 */
  signal: string | null;
}

/** 命令历史项 */
export interface CommandHistoryItem {
  /** 命令内容 */
  command: string;
  /** 执行时间 */
  timestamp: number;
  /** 执行状态 */
  status: 'success' | 'error';
}

/** 常用命令配置 */
export interface QuickCommand {
  /** 命令标签 */
  label: string;
  /** 命令内容 */
  command: string;
  /** 命令描述 */
  description: string;
}
