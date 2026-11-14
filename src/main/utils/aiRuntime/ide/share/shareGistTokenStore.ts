/**
 * gist 令牌安全存储
 *
 * 口径：
 * - 只接受加密回调产出的密文，安全存储不可用时拒绝写入；
 * - 文件权限尽力收敛到仅当前用户可读写；
 * - 读取失败一律视为未配置，不向调用方泄露底层细节。
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import type { ShareGistTokenStore } from './shareUploadTypes';

/** 令牌加解密回调 */
export interface ShareGistTokenCrypto {
  /** 安全存储是否可用 */
  isAvailable(): boolean;
  /** 加密为密文文本 */
  encrypt(plain: string): string;
  /** 从密文文本解密 */
  decrypt(cipher: string): string;
}

/** 令牌存储依赖 */
export interface ShareGistTokenStoreOptions {
  /** 密文文件路径 */
  filePath: string;
  /** 加解密回调 */
  crypto: ShareGistTokenCrypto;
}

/**
 * 创建令牌安全存储
 *
 * @param options 存储依赖
 * @returns 令牌存储
 */
export function createShareGistTokenStore(options: ShareGistTokenStoreOptions): ShareGistTokenStore {
  return {
    async read(): Promise<string | undefined> {
      if (!options.crypto.isAvailable()) {
        return undefined;
      }
      let cipher: string;
      try {
        cipher = (await fs.readFile(options.filePath, 'utf8')).trim();
      } catch {
        return undefined;
      }
      if (!cipher) {
        return undefined;
      }
      try {
        const plain = options.crypto.decrypt(cipher);
        return plain.length > 0 ? plain : undefined;
      } catch {
        return undefined;
      }
    },

    async write(token: string): Promise<void> {
      if (!options.crypto.isAvailable()) {
        throw new Error('系统安全存储不可用，拒绝明文保存 gist 令牌');
      }
      const plain = token.trim();
      if (!plain) {
        throw new Error('gist 令牌不能为空');
      }
      await fs.mkdir(path.dirname(options.filePath), { recursive: true });
      await fs.writeFile(options.filePath, options.crypto.encrypt(plain), { encoding: 'utf8', mode: 0o600 });
      await fs.chmod(options.filePath, 0o600).catch(() => undefined);
    },

    async clear(): Promise<void> {
      await fs.rm(options.filePath, { force: true }).catch(() => undefined);
    },
  };
}
