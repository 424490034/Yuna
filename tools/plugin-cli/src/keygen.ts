import { generateKeyPairSync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 密钥生成选项 */
export interface KeygenOptions {
  /** 输出目录 */
  directory: string;
  /** 密钥标识 */
  keyId: string;
}

/**
 * 生成 Ed25519 开发密钥
 * @param options 选项
 */
export const generateKeyPair = (options: KeygenOptions): void => {
  const directory = path.resolve(options.directory);
  mkdirSync(directory, { recursive: true });
  const pair = generateKeyPairSync('ed25519');
  const privateKey = pair.privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString();
  const publicKey = pair.publicKey
    .export({ type: 'spki', format: 'pem' })
    .toString();
  writeFileSync(path.join(directory, 'private-key.pem'), privateKey, {
    encoding: 'utf8',
    mode: 0o600,
  });
  writeFileSync(
    path.join(directory, 'trusted-keys.json'),
    `${JSON.stringify(
      {
        version: 1,
        keys: [{ keyId: options.keyId, algorithm: 'ed25519', publicKey }],
      },
      null,
      2,
    )}\n`,
    { encoding: 'utf8', mode: 0o644 },
  );
};
