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

// info 二进制工具变更事件载荷（install/upgrade/remove 成功后主进程广播，渲染层据此刷新版本状态）
// info 跨进程契约类型：主进程 BinaryManager 广播、渲染层 useCliVersionStatuses 订阅，双方共引
export interface BinaryToolChangeEvent {
  toolId: string;
  action: 'install' | 'upgrade' | 'remove';
  version?: string;
}

// info 二进制/编码 CLI 安装下载源设置（镜像源 + GitHub 加速 + 签名校验开关）
// info 存储于 AIControl.feature.binary.install_settings（BINARY_INSTALL_PREFERENCE_KEY）
// info 与 cherry-studio 的 BinaryInstallSettings 对齐，字段留空表示不覆盖、走自动选择
export interface BinaryInstallSettings {
  // npm registry 镜像（如 https://registry.npmmirror.com；留空自动选择）
  npmRegistry: string;
  // GitHub releases 下载镜像前缀（如 https://ghfast.top；留空不加速，GitHub API 仍直连）
  githubMirror: string;
  // pip index 镜像（如 https://pypi.tuna.tsinghua.edu.cn/simple；留空自动选择）
  pipIndexUrl: string;
  // GitHub API token（提升未认证 60 req/h 限额；仅在显式配置时注入，不透传 ambient）
  githubToken: string;
  // 是否校验下载签名（关闭时注入 MISE_AQUA_*=false）
  verifySignatures: boolean;
}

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