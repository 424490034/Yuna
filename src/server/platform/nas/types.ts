import type { IncomingHttpHeaders } from 'node:http';
import type { Role } from '../../auth/roles';

/** NAS 平台类型 */
export type NasPlatform = 'synology' | 'fnos';

/** 认证模式，operator 为默认的令牌/回环模式 */
export type NasAuthMode = 'operator' | 'synology' | 'fnos';

/** NAS 文件权限 */
export type NasFilePermission = 'readable' | 'writable' | 'deletable';

/** NAS 身份，来自受信网关的账号声明 */
export interface NasIdentity {
  /** 平台 */
  platform: NasPlatform;
  /** 平台账号标识 */
  userId: string;
  /** 登录名 */
  username: string;
  /** 是否为平台管理员 */
  administrator: boolean;
  /** 账号代次，用于检测账号重建或改密 */
  accountRevision?: string;
}

/** 网关请求上下文，供身份适配器做受信监听与头部校验 */
export interface NasRequestContext {
  /** 请求方法 */
  method: string;
  /** 请求头 */
  headers: IncomingHttpHeaders;
  /** 对端地址，Unix 套接字下为空 */
  remoteAddress?: string;
  /** 服务端监听地址，Unix 套接字下为套接字路径 */
  serverAddress?: string;
}

/** NAS 身份网关，负责把平台会话转换为受信身份 */
export interface NasGateway {
  /** 平台 */
  readonly platform: NasPlatform;
  /** 校验请求身份，失败返回 null */
  authenticate(context: NasRequestContext): Promise<NasIdentity | null>;
}

/** NAS 文件访问适配器，平台适配层负责账号与 ACL 查询 */
export interface NasFileAccess {
  /** 平台 */
  readonly platform: NasPlatform;
  /** 读取当前授权的下载根目录 */
  authorizedRoots(): Promise<string[]>;
  /** 校验用户对目标路径的权限 */
  checkAccess(
    user: NasIdentity,
    candidate: string,
    permission: NasFilePermission,
  ): Promise<boolean>;
}

/** NAS 运行配置 */
export interface NasServerConfig {
  /** 认证模式 */
  mode: NasAuthMode;
  /** 平台，operator 模式下为 null */
  platform: NasPlatform | null;
  /** 网关监听的 Unix 套接字路径 */
  socketPath: string;
  /** 初始下载根目录 */
  roots: string[];
  /** 目录授权文件 */
  configFile: string;
  /** 平台管理员映射到的角色 */
  adminRole: Role;
  /** 非管理员映射到的角色 */
  userRole: Role;
  /** 允许的浏览器来源 */
  trustedOrigins: string[];
  /** 平台查询超时（毫秒） */
  timeoutMs: number;
  /** 平台网关套接字 */
  gatewaySocket: string;
  /** 套接字所属附加组，空表示仅当前账号可访问 */
  socketGroup: string;
}

/** NAS 平台运行时，由启动装配注入 */
export interface NasPlatformRuntime {
  /** 平台 */
  readonly platform: NasPlatform;
  /** 身份网关 */
  readonly gateway: NasGateway;
  /** 文件访问 */
  readonly files: NasFilesLike;
  /** 受信监听判定，用于测试或平台注入 */
  readonly isTrustedListener?: (context: NasRequestContext) => boolean;
}

/** 文件访问最小契约，避免运行时与具体实现耦合 */
export interface NasFilesLike {
  /** 读取配置的授权根目录 */
  roots(): Promise<string[]>;
  /** 浏览目录 */
  browse(
    user: NasIdentity,
    candidate?: string,
  ): Promise<NasDirectoryEntry[]>;
  /** 授权已存在路径 */
  authorizeExisting(
    user: NasIdentity,
    candidate: string,
    permission: NasFilePermission,
  ): Promise<string>;
  /** 准备可写目录 */
  prepareDirectory(user: NasIdentity, candidate: string): Promise<string>;
  /** 删除文件或空目录 */
  remove(user: NasIdentity, candidate: string): Promise<void>;
  /** 校验任务输出文件 */
  authorizeTaskOutputs(
    user: NasIdentity,
    task: NasTaskPaths,
    permission: NasFilePermission,
  ): Promise<NasTaskOutputReport>;
}

/** 目录浏览条目 */
export interface NasDirectoryEntry {
  /** 展示名 */
  name: string;
  /** 绝对路径 */
  path: string;
  /** 是否为目录 */
  directory: boolean;
}

/** 任务路径信息 */
export interface NasTaskPaths {
  /** 任务 GID */
  gid: string;
  /** 下载目录 */
  dir: string;
  /** 文件路径列表 */
  files: string[];
}

/** 任务输出校验结果 */
export interface NasTaskOutputReport {
  /** 已通过校验的路径 */
  authorized: string[];
  /** 不存在的路径 */
  missing: string[];
}
