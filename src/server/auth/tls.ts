import { readFileSync } from 'node:fs';
import { createSecureContext } from 'node:tls';

/** TLS 文件配置 */
export interface TlsFileConfig {
  /** 证书文件 */
  certFile: string;
  /** 私钥文件 */
  keyFile: string;
}

/** TLS 运行配置 */
export interface TlsRuntimeConfig {
  /** 证书内容 */
  cert: Buffer;
  /** 私钥内容 */
  key: Buffer;
}

/**
 * 加载 TLS 证书与私钥
 * 未配置返回 null；只配置一项或内容非法时拒绝启动
 * @param config 文件配置
 * @returns TLS 配置
 */
export const loadTlsConfig = (config: TlsFileConfig): TlsRuntimeConfig | null => {
  const hasCert = Boolean(config.certFile.trim());
  const hasKey = Boolean(config.keyFile.trim());
  if (!hasCert && !hasKey) {
    return null;
  }
  if (!hasCert || !hasKey) {
    throw new Error('YUNA_TLS_CERT_FILE 与 YUNA_TLS_KEY_FILE 必须同时配置');
  }
  const cert = readFileSync(config.certFile);
  const key = readFileSync(config.keyFile);
  if (cert.length === 0 || key.length === 0) {
    throw new Error('TLS 证书或私钥为空');
  }
  createSecureContext({ cert, key });
  return { cert, key };
};
