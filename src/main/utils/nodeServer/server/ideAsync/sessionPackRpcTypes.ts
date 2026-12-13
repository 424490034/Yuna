/**
 * 会话包 RPC 类型声明
 *
 * 口径：
 * - 请求与响应只包含可序列化结构；
 * - 依赖集中在同一接口，便于路由装配与单测注入。
 */

import type { SessionPackStorage } from '../../../aiRuntime/ide/session/sessionPackStorage';
import type {
  SessionPackPayload,
  SessionPackWarning,
} from '../../../aiRuntime/ide/session/sessionPackTypes';
import type { SubSessionTranscriptCollection } from '../../../aiRuntime/ide/session/subSessionTranscriptTypes';
import type {
  SubSessionChildPolicy,
  SubSessionLifecycleAction,
  SubSessionTree,
} from '../../../aiRuntime/ide/session/subSessionTreeTypes';
import type {
  ForeignImportBreadcrumb,
  ForeignSessionInfo,
  ForeignSessionSource,
  ForeignSkippedRecord,
} from '../../../aiRuntime/ide/session/foreignSessionTypes';
import type { ArchiveSearchHit } from '../../../aiRuntime/ide/session/sessionArchiveSearchCore';
import type {
  ArchiveTranscriptView,
  TranscriptDetailRequest,
  TranscriptTurns,
} from '../../../aiRuntime/ide/session/sessionArchiveTranscriptTypes';

/** RPC 依赖 */
export interface SessionPackRpcDeps {
  /** 存储适配层 */
  storage: SessionPackStorage;
  /** 包文件目录 */
  packsDirectory: string;
  /** 本地会话存储根 */
  sessionRoot: string;
  /** Claude 外部会话根 */
  foreignClaudeRoot: string;
  /** Codex 外部会话根 */
  foreignCodexRoot: string;
  /** Antigravity 应用数据根（可选，缺省取默认位置） */
  foreignAgyRoot?: string;
  /** 子会话/顾问转录根（缺省由会话根派生） */
  transcriptsRoot?: string;
}

/** RPC 请求体 */
export interface SessionPackRpcReq {
  /** 动作 */
  action?: string;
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
  /** 工作目录（相对路径） */
  cwd?: string;
  /** 包文件名 */
  fileName?: string;
  /** 包格式（text=既有文本包，tar=tar 归档） */
  format?: string;
  /** 归档是否 gzip 压缩（缺省不压缩） */
  compress?: boolean;
  /** 附件描述 */
  attachments?: unknown;
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
  /** 子会话记录 */
  records?: unknown;
  /** 父会话线程 id */
  parentThreadId?: string;
  /** 生命周期动作 */
  lifecycleAction?: SubSessionLifecycleAction;
  /** 子会话处置策略 */
  childPolicy?: SubSessionChildPolicy;
  /** 树深度上限 */
  maxDepth?: number;
  /** 是否包含顾问转录 */
  includeAdvisors?: boolean;
  /** 外部会话来源 */
  source?: ForeignSessionSource;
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
  detail?: TranscriptDetailRequest;
  /** 转录字符预算 */
  budget?: number;
  /** 转录轮次选择 */
  turns?: TranscriptTurns;
}

/** RPC 响应 */
export interface SessionPackRpcResp {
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
  /** 导入载荷 */
  payload?: SessionPackPayload;
  /** 导入告警 */
  warnings?: SessionPackWarning[];
  /** 载荷字节数 */
  payloadBytes?: number;
  /** 载荷校验值 */
  checksum?: string;
  /** 包格式版本 */
  formatVersion?: number;
  /** 子会话树 */
  tree?: SubSessionTree;
  /** 子会话/顾问转录收集结果 */
  transcripts?: SubSessionTranscriptCollection;
  /** 受影响的会话 id */
  affectedThreadIds?: string[];
  /** 外部会话列表 */
  sessions?: ForeignSessionInfo[];
  /** 导入后的本地线程 id */
  threadId?: string;
  /** 导入后的标题 */
  title?: string;
  /** 导入的消息条数 */
  messageCount?: number;
  /** 外部记录跳过明细 */
  skipped?: ForeignSkippedRecord[];
  /** 导入面包屑 */
  breadcrumb?: ForeignImportBreadcrumb;
  /** 归档会话 id */
  id?: string;
  /** 归档附件数 */
  artifactCount?: number;
  /** 归档 blob 数 */
  blobCount?: number;
  /** 本地缺失的 blob 摘要 */
  missingBlobs?: string[];
  /** 是否执行 gzip 压缩 */
  compressed?: boolean;
  /** 归档文件 sha256 摘要（压缩时返回） */
  archiveSha256?: string;
  /** 归档文件字节数（压缩时返回） */
  archiveBytes?: number;
  /** 解包命中去重的 blob 数 */
  dedupedBlobs?: number;
  /** 解包落位方式 */
  unpackMode?: string;
  /** 归档检索命中会话 */
  records?: ArchiveSearchHit[];
  /** 归档检索可读文本渲染 */
  text?: string;
  /** 归档索引是否已追平磁盘 */
  caughtUp?: boolean;
  /** 预算化转录视图 */
  transcript?: ArchiveTranscriptView;
}
