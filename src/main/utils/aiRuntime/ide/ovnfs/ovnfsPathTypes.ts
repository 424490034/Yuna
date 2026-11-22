/**
 * OVNFS 虚拟路径类型定义
 *
 * 仅供路径映射模块共享：挂载定义、错误码与映射结果。
 */

/** 虚拟挂载定义 */
export interface OvnfsVirtualMount {
  /** 真实工作区根目录（绝对路径） */
  workspaceRoot: string;
  /** 虚拟根路径（POSIX 风格且以 / 开头） */
  virtualRoot: string;
}

/** 路径映射错误码 */
export type OvnfsPathErrorCode = 'empty' | 'not_absolute' | 'outside_root' | 'parent_escape'
  | 'invalid_relative' | 'symlink_escape' | 'workspace_missing';

/** 路径映射成功结果 */
export interface OvnfsPathOk {
  /** 成功标记 */
  ok: true;
  /** 归一后的虚拟路径 */
  virtualPath: string;
  /** 归一后的工作区相对路径（POSIX 分隔符，根目录为空串） */
  relativePath: string;
  /** 映射得到的真实绝对路径 */
  absolutePath: string;
}

/** 路径映射失败结果 */
export interface OvnfsPathFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定错误码 */
  code: OvnfsPathErrorCode;
  /** 可读失败原因 */
  reason: string;
}

/** 路径映射结果 */
export type OvnfsPathResult = OvnfsPathOk | OvnfsPathFailure;
