/**
 * OVNFS 工作区服务类型定义
 *
 * 仅供工作区服务共享：失败码、解析/列表/读写结果与服务接口。
 */
import type { OvnfsMountRegistry, OvnfsMountRequest, OvnfsMountStatus } from './ovnfsMountCore';
import type { OvnfsPathErrorCode } from './ovnfsPathTypes';
import type { OvnfsPolicyDenyCode } from './ovnfsPolicyCore';
import type {
  OvnfsWalkEntry,
  OvnfsWalkSkipped,
  OvnfsWalkTruncation,
} from './ovnfsWorkspaceWalkTypes';

/** 服务失败错误码：策略码、路径码与服务自有码的统一集合 */
export type OvnfsWorkspaceErrorCode =
  | OvnfsPolicyDenyCode
  | OvnfsPathErrorCode
  | 'not_mounted'
  | 'not_found'
  | 'not_a_file'
  | 'not_a_directory'
  | 'io_error';

/** 服务失败结果 */
export interface OvnfsWorkspaceFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定错误码 */
  code: OvnfsWorkspaceErrorCode;
  /** 可读失败原因 */
  reason: string;
  /** 路径层拒绝时同时保留底层路径码 */
  pathCode?: OvnfsPathErrorCode;
}

/** 解析成功结果 */
export interface OvnfsWorkspaceResolved {
  /** 成功标记 */
  ok: true;
  /** 归一后的虚拟路径 */
  virtualPath: string;
  /** 归一后的工作区相对路径 */
  relativePath: string;
  /** 映射得到的真实绝对路径 */
  absolutePath: string;
}

/** 解析结果 */
export type OvnfsWorkspaceResolveResult = OvnfsWorkspaceResolved | OvnfsWorkspaceFailure;

/** 列表入参 */
export interface OvnfsWorkspaceListInput {
  /** 目标虚拟路径，缺省为虚拟根 */
  virtualPath?: string;
  /** 忽略名称或相对路径列表 */
  ignore?: readonly string[];
  /** 最大目录深度 */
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

/** 列表成功结果 */
export interface OvnfsWorkspaceListResult {
  /** 成功标记 */
  ok: true;
  /** 列表根虚拟路径 */
  virtualPath: string;
  /** 列表根工作区相对路径 */
  relativePath: string;
  /** 列表根真实绝对路径 */
  absolutePath: string;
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

/** 列表结果 */
export type OvnfsWorkspaceListOutcome = OvnfsWorkspaceListResult | OvnfsWorkspaceFailure;

/** 读取入参 */
export interface OvnfsWorkspaceReadInput {
  /** 目标虚拟路径 */
  virtualPath: string;
}

/** 读取成功结果 */
export interface OvnfsWorkspaceReadResult {
  /** 成功标记 */
  ok: true;
  /** 归一后的虚拟路径 */
  virtualPath: string;
  /** 工作区相对路径 */
  relativePath: string;
  /** 真实绝对路径 */
  absolutePath: string;
  /** 文本内容 */
  text: string;
  /** 内容字节数 */
  sizeBytes: number;
}

/** 读取结果 */
export type OvnfsWorkspaceReadOutcome = OvnfsWorkspaceReadResult | OvnfsWorkspaceFailure;

/** 写入入参 */
export interface OvnfsWorkspaceWriteInput {
  /** 目标虚拟路径 */
  virtualPath: string;
  /** 待写入文本 */
  content: string;
}

/** 写入成功结果 */
export interface OvnfsWorkspaceWriteResult {
  /** 成功标记 */
  ok: true;
  /** 归一后的虚拟路径 */
  virtualPath: string;
  /** 工作区相对路径 */
  relativePath: string;
  /** 真实绝对路径 */
  absolutePath: string;
  /** 实际写入字节数 */
  sizeBytes: number;
}

/** 写入结果 */
export type OvnfsWorkspaceWriteOutcome = OvnfsWorkspaceWriteResult | OvnfsWorkspaceFailure;

/** 工作区服务接口 */
export interface OvnfsWorkspaceService {
  /** 记录虚拟挂载 */
  mount(request: OvnfsMountRequest): OvnfsMountStatus;
  /** 解除虚拟挂载 */
  unmount(mountId: string): OvnfsMountStatus;
  /** 查询挂载状态 */
  status(): OvnfsMountStatus;
  /** 解析并校验虚拟路径 */
  resolve(virtualPath: string): Promise<OvnfsWorkspaceResolveResult>;
  /** 有界列出目录 */
  list(input?: OvnfsWorkspaceListInput): Promise<OvnfsWorkspaceListOutcome>;
  /** 读取文本文件 */
  readText(input: OvnfsWorkspaceReadInput): Promise<OvnfsWorkspaceReadOutcome>;
  /** 写入文本文件 */
  writeText(input: OvnfsWorkspaceWriteInput): Promise<OvnfsWorkspaceWriteOutcome>;
}

/** 工作区服务选项 */
export interface OvnfsWorkspaceServiceOptions {
  /** 可注入的挂载注册表 */
  registry?: OvnfsMountRegistry;
}
