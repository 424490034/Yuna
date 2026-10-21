/**
 * credentialCore — 作用域访问凭据的生成与并发安全读取（纯逻辑，便于单测）。
 *
 * 凭据文件在作用域内唯一：首次使用者以 O_EXCL 原子创建并写入随机凭据，
 * 后续使用者复用同一份凭据，避免多个进程各自生成导致鉴权失败。
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import * as path from 'node:path';

/** 凭据十六进制长度（两个 UUID 去横线） */
const CREDENTIAL_LENGTH = 64;

/** 凭据文件读取重试次数上限 */
const MAX_READ_ATTEMPTS = 20;

/** 凭据文件读取重试间隔（毫秒） */
const READ_RETRY_DELAY_MS = 10;

/** 读取错误码（避免使用类型断言） */
function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  if (!('code' in error)) {
    return undefined;
  }
  // 错误对象上的 code 字段
  const code: unknown = error.code;
  return typeof code === 'string' ? code : undefined;
}

/** 等待指定时长 */
async function delay(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** 生成 64 位小写十六进制凭据（两次 UUID 去横线） */
export function generateCredential(): string {
  // 第一段 UUID 十六进制
  const first = randomUUID().replace(/-/g, '');
  // 第二段 UUID 十六进制
  const second = randomUUID().replace(/-/g, '');
  return `${first}${second}`.slice(0, CREDENTIAL_LENGTH);
}

/** 以 O_EXCL 原子打开凭据文件；文件已存在时返回 null */
async function openExclusive(filePath: string): Promise<FileHandle | null> {
  try {
    return await fs.open(filePath, 'wx', 0o600);
  } catch (error) {
    if (errorCodeOf(error) === 'EEXIST') {
      return null;
    }
    throw error;
  }
}

/** 原子创建凭据文件并写入新凭据；文件已存在时返回 null */
async function tryCreateCredentialFile(tokenPath: string): Promise<string | null> {
  // 新生成的凭据
  const credential = generateCredential();
  // 原子打开得到的文件句柄
  const handle = await openExclusive(tokenPath);
  if (handle === null) {
    return null;
  }
  try {
    await handle.writeFile(credential, 'utf8');
  } finally {
    await handle.close();
  }
  return credential;
}

/** 读取凭据文件内容；文件缺失或内容为空时返回 null */
async function readCredentialFile(tokenPath: string): Promise<string | null> {
  // 文件原始内容
  let raw: string;
  try {
    raw = await fs.readFile(tokenPath, 'utf8');
  } catch (error) {
    if (errorCodeOf(error) === 'ENOENT') {
      return null;
    }
    throw error;
  }
  // 去除首尾空白后的内容
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed;
}

/** 读取已存在的凭据；创建者尚未写入内容时短暂等待后重试 */
async function readExistingCredential(tokenPath: string): Promise<string> {
  for (let attempt = 0; attempt < MAX_READ_ATTEMPTS; attempt += 1) {
    // 当前读取到的凭据内容
    const content = await readCredentialFile(tokenPath);
    if (content !== null) {
      return content;
    }
    await delay(READ_RETRY_DELAY_MS);
  }
  throw new Error(`读取凭据文件超时：${tokenPath}`);
}

/** 读取凭据；不存在时以 O_EXCL 原子创建并写入；已被他人创建则重读复用 */
export async function readOrCreateCredential(tokenPath: string): Promise<string> {
  await fs.mkdir(path.dirname(tokenPath), { recursive: true });
  // 本进程创建成功时返回新凭据
  const created = await tryCreateCredentialFile(tokenPath);
  if (created !== null) {
    return created;
  }
  return await readExistingCredential(tokenPath);
}
