import { chmod, chown, lstat, readFile, unlink } from 'node:fs/promises';
import { connect } from 'node:net';
import path from 'node:path';
import type { NasRequestContext } from './types';

/**
 * 判断是否为受信 NAS 监听
 * 只有服务端监听在约定 Unix 套接字且连接非 TCP 时成立
 * @param context 请求上下文
 * @param socketPath 约定的套接字路径
 * @returns 是否受信
 */
export const isTrustedNasListener = (
  context: NasRequestContext,
  socketPath: string,
): boolean => {
  if (!socketPath || !path.isAbsolute(socketPath)) {
    return false;
  }
  if (context.remoteAddress !== undefined && context.remoteAddress !== '') {
    return false;
  }
  return context.serverAddress === socketPath;
};

/**
 * 判断套接字是否被占用
 * @param socketPath 套接字路径
 * @returns 是否正在监听
 */
const isSocketBusy = (socketPath: string): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = connect(socketPath);
    let settled = false;
    /** 结束探测 */
    const finish = (busy: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      probe.destroy();
      resolve(busy);
    };
    probe.setTimeout(1000, () => finish(false));
    probe.once('connect', () => finish(true));
    probe.once('error', (error: NodeJS.ErrnoException) => {
      finish(error.code !== 'ECONNREFUSED' && error.code !== 'ENOENT');
    });
  });

/**
 * 准备 Unix 套接字路径，清理遗留的自身套接字
 * @param socketPath 套接字路径
 */
export const prepareNasSocket = async (socketPath: string): Promise<void> => {
  if (!path.isAbsolute(socketPath)) {
    throw new Error(`NAS 套接字必须为绝对路径：${socketPath}`);
  }
  const info = await lstat(socketPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  });
  if (!info) {
    return;
  }
  if (!info.isSocket() || info.isSymbolicLink()) {
    throw new Error(`拒绝替换非套接字路径：${socketPath}`);
  }
  const uid = process.getuid?.();
  if (uid !== undefined && info.uid !== uid) {
    throw new Error(`拒绝替换非当前账号创建的套接字：${socketPath}`);
  }
  if (await isSocketBusy(socketPath)) {
    throw new Error(`NAS 套接字已被占用：${socketPath}`);
  }
  await unlink(socketPath);
};

/**
 * 解析附加组 ID
 * @param group 组名或数字 GID
 * @returns GID
 */
const resolveGroupId = async (group: string): Promise<number> => {
  if (/^[1-9]\d*$/.test(group)) {
    return Number(group);
  }
  if (process.platform !== 'linux') {
    throw new Error('当前平台不支持按组名解析 NAS 套接字权限');
  }
  const text = await readFile('/etc/group', 'utf8');
  const entry = text
    .split('\n')
    .map((line) => line.split(':'))
    .find((fields) => fields[0] === group);
  const gid = entry ? Number(entry[2]) : NaN;
  if (!Number.isSafeInteger(gid) || gid <= 0) {
    throw new Error(`NAS 套接字组不存在：${group}`);
  }
  return gid;
};

/**
 * 限制套接字权限
 * 无附加组时仅当前账号可访问；声明附加组时组内可读写
 * @param socketPath 套接字路径
 * @param group 附加组，空表示私有
 */
export const secureNasSocket = async (
  socketPath: string,
  group = '',
): Promise<void> => {
  if (!group) {
    await chmod(socketPath, 0o600);
    return;
  }
  const gid = await resolveGroupId(group);
  const groups = process.getgroups?.() ?? [];
  if (!groups.includes(gid)) {
    throw new Error(`NAS 套接字组未授予当前账号：${group}`);
  }
  await chown(socketPath, -1, gid);
  await chmod(socketPath, 0o660);
};
