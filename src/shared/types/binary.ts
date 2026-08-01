// info 二进制工具共享类型定义
// info 与 cherry-studio 的 src/shared/types/binary.ts 对齐
// info 定义 BinaryTool 安装、移除、可用性等跨进程契约类型

// info 自定义工具定义（从 preferenceTypes 内联，保持跨进程类型契约）
export interface CustomToolDefinition {
  name: string;
  tool: string;
  requestedVersion?: string;
}

// info 主进程维护的瞬时操作状态，跨渲染窗口共享
export type BinaryOperation =
  | { status: 'installing' }
  | { status: 'removing' }
  // info targetVersion 保留用于失败的一次性更新重试
  | { status: 'failed'; action: 'install' | 'remove'; error: string; targetVersion?: string };

export type BinaryOperations = Record<string, BinaryOperation>;

// info 按名称安装请求
export type BinaryInstallByNameRequest = {
  name: string;
  targetVersion?: string;
};

// info 按名称移除请求
export type BinaryRemoveRequest = {
  name: string;
  definitionOnly?: boolean;
};

// info 移除结果类型
export type BinaryRemoveResult =
  | { status: 'removed' }
  | {
      status: 'cleanup_blocked';
      reason: 'backend_unavailable' | 'query_failed' | 'conflict' | 'dependency_blocked' | 'cleanup_failed';
      message?: string;
      dependents?: string[];
    };

// info BinaryManager 独立观察的运行时可用性
export type BinaryAvailability =
  | { source: 'mise'; path: string; version?: string }
  | { source: 'bundled'; path: string; version?: string }
  | { source: 'system'; path: string }
  | { source: 'none' };

// info 精确安装状态（独立于可用性）
export type BinaryApplication =
  | { status: 'applied'; version?: string }
  | { status: 'broken'; version?: string }
  | { status: 'absent' }
  | { status: 'conflict' }
  | { status: 'unknown'; reason: 'backend_unavailable' | 'query_failed' };

// info 主进程计算的单个二进制运行时事实
export type BinaryToolSnapshot = {
  name: string;
  // info 用户自定义定义（固定工具为 absent）
  definition?: CustomToolDefinition;
  // info 精确后端安装事实（独立于 availability）
  application?: BinaryApplication;
  availability: BinaryAvailability;
  operation?: BinaryOperation;
};