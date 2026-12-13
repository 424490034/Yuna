/** 会话包 RPC 渲染层契约（与主进程 sessionPackRpc 请求/响应形状保持一致） */

/** 外部会话来源 */
export type SessionPackForeignSource = 'claude' | 'codex' | 'agy';

/** 归档命中来源：标题 / 用户消息 / 助手消息 */
export type ArchiveSearchMatchSource = 'title' | 'user' | 'assistant';

/** 归档会话内的一条命中 */
export interface ArchiveSearchMatch {
  /** 来源 */
  source: ArchiveSearchMatchSource;
  /** 标题全文或消息命中附近片段 */
  text: string;
  /** 消息时间（毫秒）；标题为 null */
  at: number | null;
}

/** 归档命中的会话 */
export interface ArchiveSearchHit {
  /** 线程 id */
  threadId: string;
  /** 会话文件路径 */
  file: string;
  /** 工作区键 */
  workspaceKey: string;
  /** 会话标题 */
  title: string;
  /** 创建时间 */
  createdAt: number;
  /** 最近修改时间 */
  updatedAt: number;
  /** 消息记录数 */
  messages: number;
  /** 命中标题与消息 */
  matches: ArchiveSearchMatch[];
}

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

/** 转录记录种类 */
export type ArchiveTranscriptKind = 'user' | 'assistant' | 'thinking' | 'call' | 'result';

/** 转录单类展示级别 */
export type ArchiveTranscriptDetail = 'omit' | 'brief' | 'normal' | 'full';

/** 转录展示级别请求 */
export type ArchiveTranscriptDetailRequest =
  | ArchiveTranscriptDetail
  | 'auto'
  | Partial<Record<ArchiveTranscriptKind, ArchiveTranscriptDetail | 'auto'>>;

/** 预算化转录视图 */
export interface ArchiveTranscriptView {
  /** 会话线程 id */
  threadId: string;
  /** 会话文件路径 */
  file: string;
  /** 会话标题 */
  title: string;
  /** 视图轮次数 */
  turns: number;
  /** 渲染记录数 */
  records: number;
  /** 中段省略记录数 */
  omitted: number;
  /** 实际展示级别 */
  detail: Record<ArchiveTranscriptKind, ArchiveTranscriptDetail>;
  /** 渲染文本 */
  text: string;
  /** 是否未覆盖整个文件 */
  truncated: boolean;
  /** 实际读取字节数 */
  bytesRead: number;
  /** 文件总字节数 */
  totalBytes: number;
  /** 估算 token 数 */
  estimatedTokens: number;
  /** 损坏行数 */
  corruptLines: number;
}

/** 会话包 RPC 请求体 */
export interface SessionPackRpcBody {
  /** 动作 */
  action?:
    | 'export'
    | 'import'
    | 'foreign-list'
    | 'foreign-import'
    | 'archive-search'
    | 'archive-transcript';
  /** 会话 id（转录查看；缺省取 threadId） */
  id?: string;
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
  /** 归档检索词 */
  query?: string;
  /** 归档检索返回会话数上限 */
  limit?: number;
  /** 归档检索每会话消息命中数上限 */
  perSessionMessages?: number;
  /** 转录展示级别 */
  detail?: ArchiveTranscriptDetailRequest;
  /** 转录字符预算 */
  budget?: number;
  /** 转录轮次选择 */
  turns?: number | readonly [number, number];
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
  /** 归档检索命中会话 */
  records?: ArchiveSearchHit[];
  /** 归档检索可读文本渲染 */
  text?: string;
  /** 归档索引是否已追平磁盘 */
  caughtUp?: boolean;
  /** 预算化转录视图 */
  transcript?: ArchiveTranscriptView;
}
