/**
 * OVNFS 工作区遍历类型定义
 *
 * 仅供遍历模块共享：选项、条目、跳过统计与结果结构。
 */

/** 遍历条目类型 */
export type OvnfsWalkEntryKind = 'file' | 'directory' | 'symlink';

/** 遍历截断原因 */
export type OvnfsWalkTruncation = 'entries' | 'bytes' | 'depth';

/** 遍历选项 */
export interface OvnfsWalkOptions {
  /** 工作区根目录 */
  root: string;
  /** 忽略名称或相对路径列表 */
  ignore?: readonly string[];
  /** 最大条目深度，根为 0 */
  maxDepth?: number;
  /** 最大条目数 */
  maxEntries?: number;
  /** 最大文件字节数 */
  maxBytes?: number;
  /** 是否包含隐藏条目 */
  includeHidden?: boolean;
  /** 是否跟随符号链接 */
  followSymlinks?: boolean;
}

/** 遍历条目 */
export interface OvnfsWalkEntry {
  /** 相对根目录的 POSIX 路径 */
  relativePath: string;
  /** 条目类型 */
  kind: OvnfsWalkEntryKind;
  /** 文件字节数，目录为 0 */
  size: number;
  /** 距根目录的深度 */
  depth: number;
}

/** 跳过统计 */
export interface OvnfsWalkSkipped {
  /** 跳过的隐藏条目数 */
  hidden: number;
  /** 命中的忽略条目数 */
  ignored: number;
  /** 未跟随的符号链接数 */
  symlinks: number;
  /** 因指向根目录外而拒绝跟随的链接数 */
  escapes: number;
}

/** 遍历结果 */
export interface OvnfsWalkResult {
  /** 归一化根目录 */
  root: string;
  /** 有界遍历条目 */
  entries: OvnfsWalkEntry[];
  /** 是否发生截断 */
  truncated: boolean;
  /** 截断原因 */
  truncatedBy?: OvnfsWalkTruncation;
  /** 已统计文件总字节数 */
  totalBytes: number;
  /** 跳过统计 */
  skipped: OvnfsWalkSkipped;
}
