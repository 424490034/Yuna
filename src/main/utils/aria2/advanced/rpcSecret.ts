import { randomBytes } from 'node:crypto';

/** RPC 密钥长度（字节） */
const RPC_SECRET_BYTES = 16;

/** 密钥掩码固定文本 */
const RPC_SECRET_MASK = '••••••••••••';

/**
 * 生成 RPC 访问密钥
 * 使用随机字节生成 32 位十六进制字符串，避免引擎无鉴权暴露
 * @returns RPC 访问密钥
 */
export const createRpcSecret = (): string =>
  randomBytes(RPC_SECRET_BYTES).toString('hex');

/**
 * 判断密钥是否已配置
 * @param secret 原始密钥
 * @returns 是否已配置
 */
export const hasRpcSecret = (secret: unknown): boolean =>
  typeof secret === 'string' && secret.trim().length > 0;

/**
 * 生成密钥掩码
 * 不返回任何密钥片段，避免界面或响应泄露
 * @param secret 原始密钥
 * @returns 掩码文本
 */
export const maskRpcSecret = (secret: unknown): string =>
  hasRpcSecret(secret) ? RPC_SECRET_MASK : '';
