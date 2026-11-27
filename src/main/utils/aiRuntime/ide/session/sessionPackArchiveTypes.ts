/**
 * 会话包 tar 归档类型
 *
 * 口径：
 * - 归档成员固定为 manifest.json、session.jsonl、artifacts/**、blobs/**；
 * - blob 以 sha256 内容寻址命名，同一内容只归档一份；
 * - 读取先完整校验再落盘，损坏归档给出行级说明。
 */

/** 归档格式版本 */
export const SESSION_ARCHIVE_VERSION = 1;

/** 清单成员名 */
export const SESSION_ARCHIVE_MANIFEST_MEMBER = 'manifest.json';

/** 会话成员名 */
export const SESSION_ARCHIVE_SESSION_MEMBER = 'session.jsonl';

/** 附件成员目录前缀 */
export const SESSION_ARCHIVE_ARTIFACTS_PREFIX = 'artifacts/';

/** blob 成员目录前缀 */
export const SESSION_ARCHIVE_BLOBS_PREFIX = 'blobs/';

/** 归档文件名扩展名 */
export const SESSION_ARCHIVE_EXTENSION = '.tar';

/** 归档清单 */
export interface SessionArchiveManifest {
  /** 归档格式版本 */
  version: number;
  /** 会话线程 id */
  id: string;
  /** 打包时记录的工作目录 */
  cwd: string;
  /** 会话标题 */
  title: string;
  /** 工作区键 */
  workspaceKey: string;
  /** 会话创建时间（毫秒） */
  createdAt: number;
  /** 写入归档的运行时版本标识 */
  runtime: string;
}

/** 打包入参 */
export interface PackSessionArchiveInput {
  /** 会话 JSONL 绝对路径 */
  sessionFile: string;
  /** 归档输出绝对路径 */
  archiveFile: string;
  /** 子会话/顾问转录目录（缺省取会话文件同目目录） */
  artifactsDir?: string;
  /** blob 存储目录（缺省由会话根派生） */
  blobStoreDir?: string;
  /** 清单工作目录覆盖 */
  cwd?: string;
  /** 运行时版本标识 */
  runtime?: string;
  /** 是否 gzip 压缩归档（缺省不压缩，读取端自动识别） */
  compress?: boolean;
  /** 压缩是否启用 worker 线程（缺省启用，失败回退流式） */
  useWorkerCompression?: boolean;
  /** 归档租约目录覆盖（缺省落在会话存储根 .session-claims） */
  leaseDir?: string;
}

/** 打包结论 */
export interface PackSessionArchiveResult {
  /** 归档绝对路径 */
  archivePath: string;
  /** 会话线程 id */
  id: string;
  /** 归档附件数 */
  artifactCount: number;
  /** 归档 blob 数（按 sha256 去重） */
  blobCount: number;
  /** 本地缺失、未归档的 blob 摘要 */
  missingBlobs: string[];
  /** 是否执行了 gzip 压缩 */
  compressed?: boolean;
  /** 归档文件 sha256 摘要（压缩时返回） */
  archiveSha256?: string;
  /** 归档文件字节数（压缩时返回） */
  archiveBytes?: number;
}

/** 归档校验结论 */
export interface SessionArchiveContents {
  /** 清单 */
  manifest: SessionArchiveManifest;
  /** 解包暂存目录（调用方负责清理） */
  stagingDir: string;
  /** 附件数 */
  artifactCount: number;
  /** blob 数 */
  blobCount: number;
}

/** 解包入参 */
export interface UnpackSessionArchiveInput {
  /** 归档绝对路径 */
  archiveFile: string;
  /** 本地会话根 */
  sessionRoot: string;
  /** 本地工作区键 */
  workspaceKey: string;
  /** 目标线程 id（缺省沿用清单 id） */
  threadId?: string;
  /** 子会话/顾问转录根目录 */
  artifactsRoot?: string;
  /** blob 存储目录（缺省由会话根派生） */
  blobStoreDir?: string;
}

/** 解包落位方式 */
export type SessionArchiveUnpackMode = 'created' | 'forked';

/** 解包结论 */
export interface UnpackSessionArchiveResult {
  /** 本地会话线程 id */
  threadId: string;
  /** 本地会话文件绝对路径 */
  sessionFile: string;
  /** 本地附件目录 */
  artifactsDir: string;
  /** 附件数 */
  artifactCount: number;
  /** 写入或命中的 blob 数 */
  blobCount: number;
  /** 命中去重的 blob 数 */
  dedupedBlobs: number;
  /** 落位方式 */
  mode: SessionArchiveUnpackMode;
}
