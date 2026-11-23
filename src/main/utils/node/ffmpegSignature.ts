// info FFmpeg 摘要与签名计算

import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { FfmpegBinaryName } from './ffmpegVerificationConfig';

/** 构造签名载荷 */
export const buildFfmpegSignaturePayload = (params: {
  /** 逻辑名 */
  name: FfmpegBinaryName;
  /** SHA-256 */
  sha256: string;
  /** 文件大小 */
  sizeBytes: number;
}): Buffer =>
  Buffer.from(
    `${params.name}\n${params.sha256}\n${params.sizeBytes}\n`,
    'utf8',
  );

/**
 * 计算文件 SHA-256
 * @param binaryPath 文件路径
 * @returns 十六进制摘要
 */
export const hashFfmpegFile = (binaryPath: string): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(binaryPath);
    stream.on('error', reject);
    stream.on('data', (chunk: string | Buffer) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });

/**
 * 验证二进制签名
 * @param params 签名参数
 * @returns 是否通过
 */
export const verifyFfmpegFileSignature = (params: {
  /** 逻辑名 */
  name: FfmpegBinaryName;
  /** SHA-256 */
  sha256: string;
  /** 文件大小 */
  sizeBytes: number;
  /** Base64 签名 */
  signature: string;
  /** PEM 公钥 */
  publicKeyPem: string;
}): boolean => {
  const key = createPublicKey(params.publicKeyPem);
  const payload = buildFfmpegSignaturePayload(params);
  const algorithm = key.asymmetricKeyType === 'ed25519' ? null : 'sha256';
  return verifySignature(
    algorithm,
    payload,
    key,
    Buffer.from(params.signature, 'base64'),
  );
};
