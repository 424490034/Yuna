import fs from 'node:fs/promises';
import path from 'node:path';
import { BridgeError } from './errors';
import type { StoredTrustedClient } from './types';

/** 存储文件结构 */
export interface ClientsFileShape {
  /** 文件版本 */
  version: 1;
  /** 客户端列表 */
  clients: StoredTrustedClient[];
}

/**
 * 修正文件权限
 * @param filePath 文件路径
 */
const chmodPrivate = async (filePath: string): Promise<void> => {
  if (process.platform === 'win32') {
    return;
  }
  await fs.chmod(filePath, 0o600);
};

/**
 * 读取可信客户端文件
 * @param filePath 文件路径
 * @returns 客户端列表
 */
export const readClientsFile = async (
  filePath: string,
): Promise<StoredTrustedClient[]> => {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ClientsFileShape>;
    if (parsed.version !== 1 || !Array.isArray(parsed.clients)) {
      throw new Error('unexpected clients file shape');
    }
    await chmodPrivate(filePath);
    return parsed.clients.filter(
      (client): client is StoredTrustedClient =>
        typeof client?.id === 'string' &&
        typeof client.tokenHash === 'string' &&
        typeof client.extensionId === 'string' &&
        typeof client.origin === 'string',
    );
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return [];
    }
    throw new BridgeError('store-error', '可信扩展存储读取失败', 500);
  }
};

/**
 * 写入可信客户端文件
 * @param filePath 文件路径
 * @param clients 客户端列表
 */
export const writeClientsFile = async (
  filePath: string,
  clients: StoredTrustedClient[],
): Promise<void> => {
  const directory = path.dirname(filePath);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  const payload: ClientsFileShape = { version: 1, clients };
  await fs.writeFile(tempPath, JSON.stringify(payload, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  await fs.rename(tempPath, filePath);
  await chmodPrivate(filePath);
};
