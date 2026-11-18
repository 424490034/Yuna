/** 会话包 RPC 渲染层契约（与主进程 sessionPackRpc 请求/响应形状保持一致） */

/** 外部会话来源 */
export type SessionPackForeignSource = 'claude' | 'codex';

/** 外部会话列表条目 */
export interface SessionPackForeignSession {
  /** 来源 */
  source: SessionPackForeignSource;
  /** 来源会话 id */
  id: string;
  /** 来源文件绝对路径 */
  path: string;
  /** 来源会话工作目录 */
  cwd: string;
  /** 标题 */
  title?: string;
  /** 创建时间 */
  createdAt: number;
  /** 修改时间 */
  modifiedAt: number;
  /** 首条用户消息摘要 */
  firstMessage?: string;
}

/** 会话包 RPC 请求体 */
export interface SessionPackRpcBody {
  /** 动作 */
  action?: 'export' | 'import' | 'foreign-list' | 'foreign-import';
  /** 线程 id */
  threadId?: string;
  /** 工作区键 */
  workspaceKey?: string;
  /** 会话标题 */
  title?: string;
  /** 创建时间 */
  createdAt?: number;
  /** 工作目录 */
  cwd?: string;
  /** 包文件名 */
  fileName?: string;
  /** 包格式 */
  format?: 'tar' | 'ypack';
  /** 外部会话来源 */
  source?: SessionPackForeignSource;
  /** 外部会话文件路径 */
  sourcePath?: string;
  /** 外部会话列表条数上限 */
  maxSessions?: number;
}

/** 会话包 RPC 响应体 */
export interface SessionPackRpcResult {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 稳定错误码 */
  code?: string;
  /** 导出文件路径 */
  path?: string;
  /** 导入文件路径 */
  filePath?: string;
  /** 是否已还原为本地会话 */
  restored?: boolean;
  /** 还原后的本地会话文件路径 */
  sessionFilePath?: string;
  /** 载荷字节数 */
  payloadBytes?: number;
  /** 载荷校验值 */
  checksum?: string;
  /** 包格式版本 */
  formatVersion?: number;
  /** 告警文案 */
  warnings?: Array<{ code?: string; message?: string }>;
  /** 外部会话列表 */
  sessions?: SessionPackForeignSession[];
  /** 导入后的本地线程 id */
  threadId?: string;
  /** 导入后的标题 */
  title?: string;
  /** 导入的消息条数 */
  messageCount?: number;
}
