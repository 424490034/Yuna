import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { sign } from 'node:crypto';
import { buildPluginSignaturePayload } from '../../../src/main/utils/downloadPlugins/external/signature';
import { computeDigest, listPackageFiles, readManifest } from './files';

/** 签名选项 */
export interface SignOptions {
  /** 插件目录 */
  directory: string;
  /** 私钥文件 */
  keyFile: string;
  /** 密钥标识 */
  keyId: string;
  /** 是否覆盖已有签名 */
  force?: boolean;
}

/**
 * 签名插件目录
 * @param options 签名选项
 * @returns 摘要
 */
export const signPlugin = (options: SignOptions): string => {
  const root = path.resolve(options.directory);
  const signaturePath = path.join(root, 'plugin.sig');
  if (!options.force && existsSync(signaturePath)) {
    throw new Error('plugin.sig 已存在，使用 --force 覆盖');
  }
  const manifest = readManifest(root) as { id?: unknown; version?: unknown };
  if (typeof manifest.id !== 'string' || typeof manifest.version !== 'string') {
    throw new Error('plugin.json 缺少 id 或 version');
  }
  const files = listPackageFiles(root);
  const digest = computeDigest(files);
  const payload = buildPluginSignaturePayload({
    keyId: options.keyId,
    id: manifest.id,
    version: manifest.version,
    digest,
  });
  const signature = sign(
    null,
    Buffer.from(payload),
    readFileSync(path.resolve(options.keyFile), 'utf8'),
  ).toString('base64');
  writeFileSync(
    signaturePath,
    `${JSON.stringify(
      {
        version: 1,
        algorithm: 'ed25519',
        keyId: options.keyId,
        signature,
      },
      null,
      2,
    )}\n`,
    { encoding: 'utf8', mode: 0o644 },
  );
  return digest;
};
