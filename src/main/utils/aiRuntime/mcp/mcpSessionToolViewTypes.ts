/**
 * mcpSessionToolViewTypes — MCP 会话级工具视图的类型与键工具
 *
 * 口径：每个会话持有自己的工具可见集合；连接时已存在的工具对所有会话可见；
 * 调用进行中新增的工具只授予该调用窗口的归属会话；
 * 无调用在飞时的工具增减与服务器整体增删按策略刷新并记录来源。
 */

/** 工具视图变更来源 */
export type McpToolViewChangeSource =
  /** 会话首次开启或恢复视图 */
  | 'session-open'
  /** 用户新增服务器，全部会话刷新 */
  | 'server-added'
  /** 用户移除服务器，全部会话刷新 */
  | 'server-removed'
  /** 本会话调用返回后授予的工具增量 */
  | 'session-call'
  /** 调用租约超时后清理并释放的工具增量 */
  | 'call-timeout'
  /** 服务器自行宣告的工具增减（无调用在飞） */
  | 'server-announce';

/** 单个服务器的工具目录项 */
export interface McpServerToolCatalogEntry {
  /** 服务器名（视图内归属键） */
  readonly serverName: string;
  /** 该服务器当前提供的工具名 */
  readonly toolNames: readonly string[];
}

/** 会话可见工具引用 */
export interface McpVisibleToolRef {
  /** 服务器名 */
  readonly serverName: string;
  /** 服务器内工具名 */
  readonly toolName: string;
}

/** 会话工具授权：关闭视图时生成，恢复时按 entry/issuer 精确重放 */
export interface McpToolGrant {
  /** 服务器名 */
  readonly serverName: string;
  /** 服务器内工具名 */
  readonly toolName: string;
  /** 工具作用域 entry 标识（服务器删减后同名工具会换新 entry） */
  readonly entry: number;
  /** 签发视图的 issuer（跨 store/进程隔离） */
  readonly issuer: string;
}

/** 工具视图变更记录 */
export interface McpToolViewChangeRecord {
  /** 受影响会话；全局刷新时为 '*' */
  readonly sessionId: string;
  /** 变更来源 */
  readonly source: McpToolViewChangeSource;
  /** 变更所属服务器；会话开启记录为空串 */
  readonly serverName: string;
  /** 新增可见的工具名 */
  readonly added: readonly string[];
  /** 移除可见的工具名 */
  readonly removed: readonly string[];
  /** 记录时间戳 */
  readonly at: number;
}

/** 打开会话视图入参 */
export interface McpOpenSessionInput {
  /** 会话视图键 */
  readonly sessionId: string;
  /** 派生来源会话键（首次开启时继承其已授予的工具） */
  readonly seedSessionId?: string;
}

/** 调用开始入参 */
export interface McpToolCallBeginInput {
  /** 发起调用的会话视图键 */
  readonly sessionId: string;
  /** 被调用的服务器名 */
  readonly serverName: string;
  /** 调用开始前该服务器的工具名快照 */
  readonly toolNames: readonly string[];
}

/** 调用结束入参 */
export interface McpToolCallEndInput {
  /** 发起调用的会话视图键 */
  readonly sessionId: string;
  /** 被调用的服务器名 */
  readonly serverName: string;
  /** 调用结束后该服务器的工具名快照 */
  readonly toolNames: readonly string[];
}

/** 会话视图选项 */
export interface McpSessionToolViewOptions {
  /** 时钟注入（便于测试） */
  readonly now?: () => number;
  /** 变更记录保留上限 */
  readonly maxChangeRecords?: number;
  /** 会话视图保留上限（超出后淘汰最久未使用项） */
  readonly maxSessions?: number;
  /** 调用租约时长；超过后清理在飞标记并释放新增工具 */
  readonly callLeaseMs?: number;
  /** 视图 issuer；缺省时自动生成，测试可注入固定值 */
  readonly issuer?: string;
}

/** 会话级工具视图存储 */
export interface McpSessionToolViewStore {
  /** 开启会话视图；已存在时保留原视图（恢复会话语义） */
  openSession(input: McpOpenSessionInput): void;
  /** 关闭会话视图并返回其作用域授予（供 parked 会话持久化） */
  closeSession(sessionKey: string): McpToolGrant[];
  /** 恢复会话时重放授权；只接受相同 issuer 与 entry 的授予 */
  grantSession(sessionKey: string, grants: readonly McpToolGrant[]): McpToolGrant[];
  /** 读取视图 issuer */
  getIssuer(): string;
  /** 同步服务器目录：结构增删刷新全部会话，工具增减按调用归属分类 */
  syncCatalog(catalog: readonly McpServerToolCatalogEntry[]): McpToolViewChangeRecord[];
  /** 标记会话对某服务器的调用开始 */
  beginCall(input: McpToolCallBeginInput): void;
  /** 标记调用结束；把该调用窗口内新增的工具授予本会话 */
  endCall(input: McpToolCallEndInput): McpToolViewChangeRecord | null;
  /** 读取会话当前可见工具（已按服务器名、工具名稳定排序） */
  getVisibleTools(sessionId: string): McpVisibleToolRef[];
  /** 读取变更记录快照 */
  getChangeRecords(): readonly McpToolViewChangeRecord[];
}

/** 默认变更记录保留上限 */
export const DEFAULT_MCP_VIEW_CHANGE_LIMIT = 200;

/** 默认会话视图保留上限 */
export const DEFAULT_MCP_VIEW_SESSION_LIMIT = 256;

/** 默认调用租约时长（5 分钟） */
export const DEFAULT_MCP_VIEW_CALL_LEASE_MS = 5 * 60_000;

/** 全局刷新记录使用的会话键 */
export const GLOBAL_MCP_VIEW_SESSION = '*';

/**
 * 组装会话视图键：同一线程内主子代理互相隔离
 *
 * @param input 线程与子代理标识
 * @returns 视图键
 */
export function resolveMcpSessionViewKey(input: {
  readonly threadId: string;
  readonly agentId?: string;
}): string {
  return `${input.threadId}|${input.agentId ?? 'main'}`;
}

/** 会话视图作用域解析入参 */
export interface McpSessionViewScopeInput {
  /** 会话线程 id */
  readonly threadId: string;
  /** 当前子代理 id；主轮不传 */
  readonly agentId?: string;
  /** 直接派生者子代理 id；嵌套派生时传，缺省回落到主会话 */
  readonly parentAgentId?: string;
}

/** 会话视图作用域：自身视图键与首次开启时的派生来源 */
export interface McpSessionViewScope {
  /** 当前会话的视图键 */
  readonly viewKey: string;
  /** 首次开启视图时继承的来源键；主会话不设 */
  readonly seedKey?: string;
}

/**
 * 解析会话视图作用域。
 * 子代理首次开启时从直接派生者继承已授予工具；主会话不继承任何来源。
 *
 * @param input 线程、子代理与直接派生者标识
 * @returns 视图键与派生来源键
 */
export function resolveMcpSessionViewScope(
  input: McpSessionViewScopeInput,
): McpSessionViewScope {
  const viewKey = resolveMcpSessionViewKey({
    threadId: input.threadId,
    agentId: input.agentId,
  });
  if (!input.agentId) return { viewKey };
  const parentAgentId = input.parentAgentId?.trim() || undefined;
  const seedKey = resolveMcpSessionViewKey({
    threadId: input.threadId,
    agentId: parentAgentId,
  });
  return { viewKey, seedKey };
}
