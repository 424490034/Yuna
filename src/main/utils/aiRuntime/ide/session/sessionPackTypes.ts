/**
 * 会话打包类型
 *
 * 口径：
 * - 会话包只承载可迁移的会话结构，附件默认以引用方式记录；
 * - 引用附件不写入包内，缺失时由导入方给出可读告警；
 * - 条目使用真实会话 entry 类型，路径字段统一按相对路径校验。
 */

import type { SessionEntry } from './sessionEntriesCore';

/** 包格式固定标识 */
export type SessionPackSchema = 'yuna-session-pack';

/** 附件承载模式 */
export type SessionPackAttachmentMode = 'reference' | 'inline';

/** 打包时的附件描述 */
export interface SessionPackAttachmentInput {
  /** 附件 id */
  id: string;
  /** 附件展示名 */
  name: string;
  /** 承载模式（缺省为引用） */
  mode?: SessionPackAttachmentMode;
  /** 引用地址（引用模式必填） */
  ref?: string;
  /** MIME 类型 */
  mimeType?: string;
  /** 字节数 */
  sizeBytes?: number;
  /** 内容摘要（sha256） */
  sha256?: string;
  /** 内联内容（base64；内联模式必填） */
  dataBase64?: string;
}

/** 读取后的附件描述（模式已归一） */
export interface SessionPackAttachment extends SessionPackAttachmentInput {
  /** 承载模式 */
  mode: SessionPackAttachmentMode;
}

/** 会话摘要 */
export interface SessionPackSession {
  /** 会话线程 id */
  threadId: string;
  /** 会话标题 */
  title: string;
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 工作区键 */
  workspaceKey?: string;
  /** 关联快照 id */
  snapshotId?: string;
  /** 打包时的工作目录 */
  cwd?: string;
}

/** 会话包载荷 */
export interface SessionPackPayload {
  /** 固定标识 */
  schema: SessionPackSchema;
  /** 载荷结构版本 */
  schemaVersion: number;
  /** 会话摘要 */
  session: SessionPackSession;
  /** 会话条目（真实 entry 结构） */
  entries: ReadonlyArray<SessionEntry>;
  /** 附件描述列表 */
  attachments: ReadonlyArray<SessionPackAttachment>;
}

/** 创建会话包入参 */
export interface CreateSessionPackInput {
  /** 会话摘要 */
  session: SessionPackSession;
  /** 会话条目 */
  entries: ReadonlyArray<SessionEntry>;
  /** 附件描述 */
  attachments?: ReadonlyArray<SessionPackAttachmentInput>;
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
}

/** 密封选项 */
export interface SessionPackSealOptions {
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
}

/** 导入选项 */
export interface SessionPackOpenOptions {
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
  /** 判断引用附件是否可用 */
  isAttachmentAvailable?: (attachment: SessionPackAttachment) => boolean;
}

/** 缺失附件告警 */
export interface SessionPackWarning {
  /** 告警码 */
  code: 'MISSING_ATTACHMENT';
  /** 可读说明 */
  message: string;
  /** 附件 id */
  attachmentId: string;
}

/** 密封结论 */
export interface SessionPackSealResult {
  /** 密封包文本 */
  text: string;
  /** 载荷 */
  payload: SessionPackPayload;
  /** 载荷字节数 */
  payloadBytes: number;
  /** 载荷校验值 */
  checksum: string;
}

/** 导入结论 */
export interface SessionPackOpenResult {
  /** 载荷 */
  payload: SessionPackPayload;
  /** 载荷字节数 */
  payloadBytes: number;
  /** 载荷校验值 */
  checksum: string;
  /** 包格式版本 */
  formatVersion: number;
  /** 导入告警 */
  warnings: SessionPackWarning[];
}

/** 会话包错误码 */
export type SessionPackErrorCode =
  | 'EMPTY_PACKAGE'
  | 'MALFORMED_HEADER'
  | 'MALFORMED_PACKAGE'
  | 'MALFORMED_CHECKSUM'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_ENCODING'
  | 'PAYLOAD_TOO_LARGE'
  | 'CHECKSUM_MISMATCH'
  | 'INVALID_PAYLOAD'
  | 'ATTACHMENT_REFERENCE_MISSING'
  | 'ATTACHMENT_DATA_MISSING'
  | 'ATTACHMENT_DIGEST_MISMATCH'
  | 'UNSAFE_PATH'
  | 'INVALID_ARCHIVE'
  | 'UNSAFE_ARCHIVE_MEMBER'
  | 'ARCHIVE_MANIFEST_MISSING'
  | 'ARCHIVE_MANIFEST_INVALID'
  | 'ARCHIVE_SESSION_MISSING'
  | 'ARCHIVE_SESSION_INVALID'
  | 'ARCHIVE_ID_MISMATCH'
  | 'ARCHIVE_BLOB_CHECKSUM_MISMATCH'
  | 'ARCHIVE_TRANSCRIPT_MISSING'
  | 'ARCHIVE_TRANSCRIPT_INVALID'
  | 'ARCHIVE_TRANSCRIPT_AMBIGUOUS'
  | 'SESSION_FILE_MISSING'
  | 'SESSION_CLAIMED';

/** 会话包错误 */
export class SessionPackError extends Error {
  /** 稳定错误码 */
  readonly code: SessionPackErrorCode;

  constructor(code: SessionPackErrorCode, message: string) {
    super(message);
    this.name = 'SessionPackError';
    this.code = code;
  }
}
