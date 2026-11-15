// 凭证文档的磁盘读写
// 通过临时文件、同步、重命名保证单次写入的原子性

import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import nodeProcess from 'node:process';
import {
  type CredentialDocument,
  parseCredentialDocument,
} from './credentialSchema';

/** 存储读写失败时抛出 */
export class CredentialStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CredentialStoreError';
  }
}

/** 读取磁盘文档，缺失为初始空库，其余异常整体拒绝 */
export async function readDocument(
  filePath: string,
): Promise<CredentialDocument> {
  const empty: CredentialDocument = { version: 1, credentials: [] };
  let raw: string;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') {
      return empty;
    }
    throw new CredentialStoreError('credential storage is unreadable');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CredentialStoreError('credential storage is corrupt');
  }
  try {
    return parseCredentialDocument(parsed);
  } catch {
    throw new CredentialStoreError('credential storage is corrupt');
  }
}

/** 以临时文件、同步、重命名的方式原子写入 */
export async function writeDocumentAtomic(
  filePath: string,
  document: CredentialDocument,
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${randomUUID()}.tmp`;
  const handle = await open(tempPath, 'w', 0o600);
  try {
    await handle.writeFile(JSON.stringify(document, null, 2), 'utf8');
    await handle.sync();
    await handle.close();
    await rename(tempPath, filePath);
  } catch {
    await handle.close().catch(() => undefined);
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw new CredentialStoreError('credential storage write failed');
  }
}

/** 同步父目录，Windows 不支持目录句柄时跳过 */
export async function syncParentDirectory(filePath: string): Promise<void> {
  if (nodeProcess.platform === 'win32') {
    return;
  }
  const handle = await open(dirname(filePath), 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
