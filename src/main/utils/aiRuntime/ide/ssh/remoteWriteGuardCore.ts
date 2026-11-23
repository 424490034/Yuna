/**
 * 远端写入预检与冲突信号核心。
 *
 * 口径：
 * - 写前按「读时版本」比对远端 mtime/size，不一致即拒绝覆盖并给出可读冲突信号；
 * - 目录、符号链接与特殊文件一律拒绝直写（防写穿链接/误覆盖目录）；
 * - 临时文件与目标同目录，保证 rename 原子性且不跨文件系统。
 */
import { joinSshRemotePath, normalizeSshRemotePath } from './sshRemotePathCore';

/** 远端文件版本（mtime 毫秒 + 字节数） */
export interface RemoteFileVersion {
  /** 修改时间（毫秒） */
  mtimeMs: number;
  /** 字节数 */
  size: number;
}

/** 写入预检入参 */
export interface RemoteWritePrecheckParams {
  /** 目标远端绝对路径（报错文案用） */
  targetPath: string;
  /** 读时记录的版本（无读取记录时缺省） */
  baseline?: RemoteFileVersion;
  /** 当前远端是否已存在 */
  exists: boolean;
  /** 当前远端版本（exists 为 true 时提供） */
  current?: RemoteFileVersion;
  /** 当前远端 SFTP 类型字符（d/l/-/p/s/c/b） */
  currentType?: string;
}

/** 写入预检结果 */
export type RemoteWritePrecheckResult =
  | { ok: true }
  | {
      ok: false;
      /** 冲突类别 */
      reason: 'modified' | 'replaced' | 'unsupported-type';
      /** 模型可读冲突信号 */
      message: string;
    };

/** 支持直接覆盖的 SFTP 类型 */
const WRITABLE_TYPES = new Set(['-', '']);

/** 类型字符的中文描述 */
const TYPE_LABEL: Readonly<Record<string, string>> = {
  d: '目录',
  l: '符号链接',
  p: 'FIFO',
  s: '套接字',
  c: '字符设备',
  b: '块设备',
};

/**
 * 远端写入预检：类型、存在性与读时版本一致性。
 * @param params 预检入参
 * @returns 预检结果
 */
export function evaluateRemoteWritePrecheck(params: RemoteWritePrecheckParams): RemoteWritePrecheckResult {
  const { targetPath, baseline, exists, current, currentType } = params;
  if (exists) {
    const type = currentType ?? '-';
    if (!WRITABLE_TYPES.has(type)) {
      const label = TYPE_LABEL[type] ?? `非普通文件(${type})`;
      return {
        ok: false,
        reason: 'unsupported-type',
        message: `远端写入已拒绝：${targetPath} 是${label}，仅允许覆盖普通文件；请改用其他路径。`,
      };
    }
  }
  if (!baseline) {
    return { ok: true };
  }
  if (!exists || !current) {
    return {
      ok: false,
      reason: 'replaced',
      message:
        `CONFLICT: 远端文件 ${targetPath} 在读取后已被删除或替换。` +
        '请先重新读取该路径确认现状，再发起写入。',
    };
  }
  if (current.size !== baseline.size || current.mtimeMs !== baseline.mtimeMs) {
    return {
      ok: false,
      reason: 'modified',
      message:
        `CONFLICT: 远端文件 ${targetPath} 在读取后已被外部修改` +
        `（大小 ${baseline.size}→${current.size}，mtime ${baseline.mtimeMs}→${current.mtimeMs}）。` +
        '请先重新读取该路径，再基于最新内容写入。',
    };
  }
  return { ok: true };
}

/**
 * 构建同目录远端临时文件路径（rename 不跨文件系统）。
 * @param remotePath 目标远端绝对路径
 * @param nonce 随机串（调用方生成，保证并发临时名不冲突）
 * @returns 临时文件绝对路径
 */
export function buildRemoteWriteTempPath(remotePath: string, nonce: string): string {
  const normalized = normalizeSshRemotePath(remotePath);
  const segments = normalized.split('/').filter(Boolean);
  const name = segments.pop() ?? 'file';
  const parent = segments.length > 0 ? `/${segments.join('/')}` : '/';
  return joinSshRemotePath(parent, `.${name}.yuna-${nonce}.tmp`);
}

/**
 * 读时版本缓存键（Profile 与远端路径共同定位）。
 * @param profileKey Profile 标识（id 或目标三元组）
 * @param remotePath 远端绝对路径
 * @returns 缓存键
 */
export function remoteWriteVersionKey(profileKey: string, remotePath: string): string {
  return `${profileKey}\u0000${normalizeSshRemotePath(remotePath)}`;
}
