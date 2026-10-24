/**
 * 脱敏占位密钥持久化
 *
 * 口径：
 * - 密钥保存在状态目录下的 `secret-placeholder.key`，0600 权限、`wx` 独占创建；
 * - 并发创建时输家回读赢家文件，保证同一安装内占位跨会话稳定；
 * - 内容为 32 字节随机数的十六进制文本，长度非法视为损坏并重新生成。
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/** 密钥文件名 */
export const PLACEHOLDER_KEY_FILE = 'secret-placeholder.key';

/** 合法密钥长度（32 字节十六进制） */
const KEY_HEX_LENGTH = 64;

/** 密钥读取结果 */
export interface PlaceholderKeyResult {
  /** 十六进制密钥 */
  key: string;
  /** 是否本次新建 */
  created: boolean;
}

/** 判定是否为合法密钥文本 */
function isValidKey(value: string): boolean {
  return value.length === KEY_HEX_LENGTH && /^[0-9a-f]+$/i.test(value);
}

/**
 * 读取或创建占位密钥
 *
 * @param dir 状态目录
 * @returns 密钥与是否新建
 */
export async function loadOrCreatePlaceholderKey(dir: string): Promise<PlaceholderKeyResult> {
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, PLACEHOLDER_KEY_FILE);
  const existing = await fs
    .readFile(file, 'utf8')
    .then((value) => value.trim())
    .catch(() => '');
  if (isValidKey(existing)) {
    return { key: existing.toLowerCase(), created: false };
  }
  // info 内容损坏视为缺失：先清理再按独占创建，避免 wx 撞上陈旧文件
  if (existing) {
    await fs.rm(file, { force: true }).catch(() => undefined);
  }
  const key = randomBytes(32).toString('hex');
  try {
    // info wx 独占创建：并发写只有一个成功，其余回读既有密钥
    await fs.writeFile(file, key, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    return { key, created: true };
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== 'EEXIST') {
      throw error;
    }
    const winner = await fs.readFile(file, 'utf8').catch(() => '');
    const trimmed = winner.trim();
    if (!isValidKey(trimmed)) {
      throw new Error('占位密钥文件存在但内容非法');
    }
    return { key: trimmed.toLowerCase(), created: false };
  }
}
