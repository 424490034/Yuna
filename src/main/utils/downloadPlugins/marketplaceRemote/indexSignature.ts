import { createPublicKey, verify } from 'node:crypto';
import {
  evaluateTrustedKey,
  parsePluginSignature,
  type PackageSignatureStatus,
  type PluginSignatureFile,
  type TrustedPluginKey,
} from '../external/signature';

/** 市场索引签名文件后缀 */
export const MARKETPLACE_INDEX_SIGNATURE_SUFFIX = '.sig';

/** 市场索引签名校验结果 */
export interface MarketplaceIndexSignatureResult {
  /** 校验状态 */
  status: PackageSignatureStatus;
  /** 签名密钥标识 */
  keyId?: string;
  /** 异常信息 */
  error?: string;
}

/** 生成签名文件地址 */
export const buildMarketplaceIndexSignatureUrl = (url: string): string =>
  `${url}${MARKETPLACE_INDEX_SIGNATURE_SUFFIX}`;

/** 解析索引签名文件 */
export const parseMarketplaceIndexSignature = (
  value: unknown,
): PluginSignatureFile => parsePluginSignature(value);

/**
 * 校验市场索引签名
 * 签名直接覆盖索引原始字节，避免重新序列化造成歧义
 * @param options 校验参数
 * @returns 校验结果
 */
export const verifyMarketplaceIndexSignature = ({
  raw,
  signature,
  trustedKeys,
  now = Date.now(),
}: {
  /** 索引原始字节 */
  raw: Buffer;
  /** 签名文件，缺失时为 null */
  signature: PluginSignatureFile | null;
  /** 可信公钥 */
  trustedKeys: TrustedPluginKey[];
  /** 当前时间 */
  now?: number;
}): MarketplaceIndexSignatureResult => {
  if (!signature) {
    return { status: 'missing' };
  }
  const trusted = trustedKeys.find(
    (key) => key.keyId === signature.keyId,
  );
  if (!trusted) {
    return { status: 'untrusted', keyId: signature.keyId };
  }
  const keyState = evaluateTrustedKey(trusted, now);
  if (keyState === 'revoked') {
    return {
      status: 'revoked',
      keyId: signature.keyId,
      error: '签名密钥已撤销',
    };
  }
  if (keyState !== 'active') {
    return {
      status: 'expired',
      keyId: signature.keyId,
      error:
        keyState === 'not-yet-valid' ? '签名密钥尚未生效' : '签名密钥已过期',
    };
  }
  try {
    const valid = verify(
      null,
      raw,
      createPublicKey(trusted.publicKey),
      Buffer.from(signature.signature, 'base64'),
    );
    return valid
      ? { status: 'verified', keyId: signature.keyId }
      : { status: 'invalid', keyId: signature.keyId };
  } catch (error) {
    return {
      status: 'error',
      keyId: signature.keyId,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};
