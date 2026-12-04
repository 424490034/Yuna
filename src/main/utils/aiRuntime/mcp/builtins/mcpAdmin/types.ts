// info MCP 管理工具（审批档）类型定义
// info 承载模型侧 mcp_install/mcp_uninstall 的入参、计划、结果与审计结构

import type {
  CreateMcpServerParams,
  McpServerConfig,
  McpServerRuntimeInfo,
  McpServerRuntimeState,
  McpTool,
} from '../../types';

// info 安装工具名
export const MCP_INSTALL_TOOL_NAME = 'mcp_install';

// info 卸载工具名
export const MCP_UNINSTALL_TOOL_NAME = 'mcp_uninstall';

// info 模型侧允许的传输类型（禁止模型自造 inMemory 内置）
export type McpAdminTransport = 'stdio' | 'sse' | 'streamableHttp';

// info 安装作用域（当前版本仅支持 user，project 为后续预留）
export type McpAdminScope = 'user' | 'project';

// info 风险等级
export type McpAdminRiskLevel = 'low' | 'medium' | 'high';

// info 安装动作
export type McpAdminAction = 'install' | 'uninstall';

// info 审批方式：用户审批 或 全自主白名单免审
export type McpAdminApprovalMode = 'user' | 'autonomous';

// info 审计结果分类
export type McpAdminAuditOutcome =
  | 'success'
  | 'idempotent'
  | 'failure'
  | 'rejected'
  | 'throttled';

// info 可读错误码（供模型与前端区分处理）
export type McpAdminErrorCode =
  | 'invalid_name'
  | 'reserved_name'
  | 'name_conflict'
  | 'invalid_transport'
  | 'invalid_command'
  | 'invalid_args'
  | 'invalid_url'
  | 'invalid_scope'
  | 'credentials_not_accepted'
  | 'rate_limited'
  | 'approval_denied'
  | 'not_found'
  | 'protected_server'
  | 'connect_failed'
  | 'timeout'
  | 'rollback_failed'
  | 'uninstall_failed';

// info 安装入参（字段由校验器收敛为合法计划）
export interface McpAdminInstallInput {
  // info server 名称
  name?: string;
  // info 传输类型
  transport?: string;
  // info stdio 命令（必须是白名单可执行名）
  command?: string;
  // info stdio 参数（禁止静默确认与脚本执行参数）
  args?: string[];
  // info stdio 环境变量（禁止承载密钥）
  env?: Record<string, string>;
  // info 远程地址（https 或本机回环）
  url?: string;
  // info 远程请求头（禁止承载密钥）
  headers?: Record<string, string>;
  // info 作用域（仅 user 生效）
  scope?: string;
  // info 安装后是否自动握手，缺省 true
  autoStart?: boolean;
  // info 握手/刷新超时毫秒
  timeoutMs?: number;
}

// info 卸载入参（名称或 serverId 二选一）
export interface McpAdminUninstallInput {
  // info server 名称
  name?: string;
  // info server 唯一 ID
  serverId?: string;
}

// info 风险分级
export interface McpAdminRisk {
  // info 风险等级
  level: McpAdminRiskLevel;
  // info 风险原因（可读，不含凭证）
  reasons: string[];
  // info 是否需要审批
  requiresApproval: boolean;
}

// info 校验通过后的安装计划
export interface McpAdminInstallPlan {
  // info 归一后的名称
  name: string;
  // info 传输类型
  transport: McpAdminTransport;
  // info stdio 命令
  command?: string;
  // info stdio 参数
  args: string[];
  // info stdio 环境变量
  env: Record<string, string>;
  // info 远程地址
  url?: string;
  // info 远程请求头
  headers: Record<string, string>;
  // info 作用域
  scope: McpAdminScope;
  // info 是否自动握手
  autoStart: boolean;
  // info 超时毫秒
  timeoutMs: number;
  // info 风险分级
  risk: McpAdminRisk;
}

// info 校验结果（成功携带计划，失败携带可读错误）
export type McpAdminValidationResult =
  | { ok: true; plan: McpAdminInstallPlan }
  | { ok: false; errorCode: McpAdminErrorCode; error: string };

// info 工具统一返回体（不含任何凭证）
export interface McpAdminResult {
  // info 是否成功
  ok: boolean;
  // info 动作
  action: McpAdminAction;
  // info 名称
  name?: string;
  // info serverId
  serverId?: string;
  // info 审批方式
  approvalMode?: McpAdminApprovalMode;
  // info 握手后状态
  status?: McpServerRuntimeState;
  // info 工具数量
  toolCount?: number;
  // info 风险分级
  risk?: McpAdminRisk;
  // info 是否需要审批
  needsApproval?: boolean;
  // info 错误码
  errorCode?: McpAdminErrorCode;
  // info 可读错误
  error?: string;
  // info 审计记录 ID
  auditId: string;
  // info 耗时毫秒
  durationMs: number;
}

// info 审计记录（只记录非敏感字段，凭证永不进入本结构）
export interface McpAdminAuditEntry {
  // info 审计记录 ID
  auditId: string;
  // info 动作
  action: McpAdminAction;
  // info server 名称
  name: string;
  // info 传输类型
  transport?: string;
  // info 白名单内的可执行名
  command?: string;
  // info 已脱敏的地址
  url?: string;
  // info 作用域
  scope?: string;
  // info 风险等级
  riskLevel?: McpAdminRiskLevel;
  // info 审批方式（用户审批 / 全自主免审）
  approvalMode?: McpAdminApprovalMode;
  // info 审计结果
  outcome: McpAdminAuditOutcome;
  // info 错误码
  errorCode?: McpAdminErrorCode;
  // info serverId
  serverId?: string;
  // info 工具数量
  toolCount?: number;
  // info 耗时毫秒
  durationMs: number;
  // info 时间戳
  timestamp: number;
}

// info 核心编排依赖（由工具入口注入真实 McpService，测试注入替身）
export interface McpAdminDeps {
  // info 读取全部 server 配置
  listServers: () => Promise<McpServerConfig[]>;
  // info 写入 server 配置
  addServer: (params: CreateMcpServerParams) => Promise<McpServerConfig>;
  // info 删除 server 配置并清理运行时
  removeServer: (serverId: string) => Promise<void>;
  // info 启动握手
  connectServer: (serverId: string) => Promise<McpServerRuntimeInfo>;
  // info 刷新工具注册表
  refreshTools: () => Promise<void>;
  // info 读取 server 工具列表
  listTools: (serverId: string) => Promise<McpTool[]>;
  // info 读取 server 运行时状态
  getRuntimeInfo: (serverId: string) => McpServerRuntimeInfo;
  // info 写入审计日志（实现方负责脱敏）
  audit: (entry: McpAdminAuditEntry) => void;
  // info 当前时间（测试可注入）
  now?: () => number;
  // info 审批确认提供者（若注入则为审批档链路已放行，否则注入拒绝或验证写库）
  confirm?: (plan: McpAdminInstallPlan) => Promise<boolean>;
  // info 全自主白名单判定（缺省或返回 false 时仍需用户审批）
  isAutonomousAllowed?: (plan: McpAdminInstallPlan) => boolean;
}

// info 运行时状态（并发去重与安装节流共享）
export interface McpAdminRuntimeState {
  // info 进行中的安装任务别名 → Promise
  inflight: Map<string, Promise<McpAdminResult>>;
  // info 名称别名 → 最近一次安装尝试时间
  lastAttemptAt: Map<string, number>;
}
