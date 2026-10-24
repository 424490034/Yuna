/**
 * 假 SFTP 客户端夹具
 *
 * 口径：
 * - 以本地临时目录充当远端根（`/` 映射到 root），实现 ssh2-sftp-client 常用方法；
 * - 覆盖目录列举、状态、上传/下载、重命名、删除与权限修改，不依赖真实 SSH 服务；
 * - 记录连接配置与调用序列，便于断言连接复用与清理行为。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 远端目录项（字段名与远端客户端返回一致） */
export interface FakeSftpEntry {
  /** 名称 */
  name: string;
  /** 类型（d 目录 / - 文件 / l 链接） */
  type: string;
  /** 字节大小 */
  size: number;
  /** 修改时间（毫秒） */
  modifyTime: number;
  /** 权限位 */
  mode: number;
}

/** 状态结果（字段名与远端客户端 stat 一致） */
export interface FakeSftpStat {
  /** 字节大小 */
  size: number;
  /** 修改时间（毫秒） */
  modifyTime: number;
  /** 权限位 */
  mode: number;
  /** 是否目录 */
  isDirectory: boolean;
  /** 是否普通文件 */
  isFile: boolean;
  /** 是否符号链接 */
  isSymbolicLink: boolean;
}

/** 假 SFTP 客户端 */
export interface FakeSftpClient {
  /** 连接配置记录 */
  readonly connects: Array<Record<string, unknown>>;
  /** 调用序列 */
  readonly calls: string[];
  /** 建立连接 */
  connect(config: Record<string, unknown>): Promise<void>;
  /** 当前工作目录 */
  cwd(): Promise<string>;
  /** 列出目录 */
  list(remotePath: string): Promise<FakeSftpEntry[]>;
  /** 取状态 */
  stat(remotePath: string): Promise<FakeSftpStat>;
  /** 解析真实路径 */
  realPath(remotePath: string): Promise<string>;
  /** 建目录 */
  mkdir(remotePath: string, recursive?: boolean): Promise<void>;
  /** 删目录 */
  rmdir(remotePath: string, recursive?: boolean): Promise<void>;
  /** 删文件 */
  delete(remotePath: string, ignoreMissing?: boolean): Promise<void>;
  /** 重命名 */
  posixRename(from: string, to: string): Promise<void>;
  /** 改权限 */
  chmod(remotePath: string, mode: number): Promise<void>;
  /** 上传文件 */
  put(localPath: string, remotePath: string): Promise<void>;
  /** 上传目录 */
  uploadDir(localPath: string, remotePath: string): Promise<void>;
  /** 下载文件 */
  get(remotePath: string, localPath: string): Promise<void>;
  /** 下载目录 */
  downloadDir(remotePath: string, localPath: string): Promise<void>;
  /** 断开连接 */
  end(): Promise<void>;
}

/** 统计信息转远端目录项 */
function toEntry(name: string, stats: fs.Stats): FakeSftpEntry {
  const type = stats.isDirectory() ? 'd' : stats.isSymbolicLink() ? 'l' : '-';
  return { name, type, size: stats.size, modifyTime: stats.mtimeMs, mode: stats.mode };
}

/** 统计信息转远端状态 */
function toStat(stats: fs.Stats): FakeSftpStat {
  return {
    size: stats.size,
    modifyTime: stats.mtimeMs,
    mode: stats.mode,
    isDirectory: stats.isDirectory(),
    isFile: stats.isFile(),
    isSymbolicLink: stats.isSymbolicLink(),
  };
}

/**
 * 创建假 SFTP 客户端
 *
 * @param root 本地根目录（充当远端 `/`）
 * @param initialCwd 初始工作目录
 * @returns 假客户端
 */
export function createFakeSftpClient(root: string, initialCwd = '/'): FakeSftpClient {
  fs.mkdirSync(root, { recursive: true });
  const connects: Array<Record<string, unknown>> = [];
  const calls: string[] = [];
  const currentDir = initialCwd;
  const local = (remotePath: string): string =>
    path.join(root, remotePath.replace(/^\/+/, ''), remotePath.endsWith('/') ? path.sep : '');

  return {
    connects,
    calls,
    connect: async (config) => {
      calls.push('connect');
      connects.push(config);
    },
    cwd: async () => currentDir,
    list: async (remotePath) => {
      calls.push(`list:${remotePath}`);
      return fs
        .readdirSync(local(remotePath))
        .map((name) => toEntry(name, fs.statSync(path.join(local(remotePath), name))));
    },
    stat: async (remotePath) => {
      calls.push(`stat:${remotePath}`);
      return toStat(fs.statSync(local(remotePath)));
    },
    realPath: async (remotePath) => {
      calls.push(`realPath:${remotePath}`);
      return path.posix.normalize(remotePath);
    },
    mkdir: async (remotePath, recursive = false) => {
      calls.push(`mkdir:${remotePath}`);
      fs.mkdirSync(local(remotePath), { recursive });
    },
    rmdir: async (remotePath, recursive = false) => {
      calls.push(`rmdir:${remotePath}`);
      if (recursive) {
        fs.rmSync(local(remotePath), { recursive: true, force: true });
      } else {
        fs.rmdirSync(local(remotePath));
      }
    },
    delete: async (remotePath, ignoreMissing = false) => {
      calls.push(`delete:${remotePath}`);
      try {
        const target = local(remotePath);
        fs.rmSync(target, { recursive: fs.statSync(target).isDirectory(), force: true });
      } catch (error) {
        if (!ignoreMissing) {
          throw error;
        }
      }
    },
    posixRename: async (from, to) => {
      calls.push(`posixRename:${from}->${to}`);
      fs.renameSync(local(from), local(to));
    },
    chmod: async (remotePath, mode) => {
      calls.push(`chmod:${remotePath}`);
      fs.chmodSync(local(remotePath), mode);
    },
    put: async (localPath, remotePath) => {
      calls.push(`put:${remotePath}`);
      fs.mkdirSync(path.dirname(local(remotePath)), { recursive: true });
      fs.copyFileSync(localPath, local(remotePath));
    },
    uploadDir: async (localPath, remotePath) => {
      calls.push(`uploadDir:${remotePath}`);
      fs.cpSync(localPath, local(remotePath), { recursive: true });
    },
    get: async (remotePath, localPath) => {
      calls.push(`get:${remotePath}`);
      fs.mkdirSync(path.dirname(localPath), { recursive: true });
      fs.copyFileSync(local(remotePath), localPath);
    },
    downloadDir: async (remotePath, localPath) => {
      calls.push(`downloadDir:${remotePath}`);
      fs.cpSync(local(remotePath), localPath, { recursive: true });
    },
    end: async () => {
      calls.push('end');
    },
  };
}
