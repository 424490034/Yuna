import { isBridgeError } from './errors';
import type { DownloadSubmitResult, StoredTrustedClient } from './types';
import type { ServerSecureHandshake } from './wsSecureHandshake';

/** 安全提交消息 */
interface SubmitMessage {
  /** 消息类型 */
  type: 'submit';
  /** 请求标识 */
  requestId: string;
  /** 下载内容 */
  payload: Record<string, unknown>;
}

/** 安全消息处理配置 */
export interface SecureSubmitOptions {
  /** 握手机器 */
  handshake: ServerSecureHandshake;
  /** 已认证客户端 */
  client: StoredTrustedClient;
  /** 提交器 */
  submit?: (
    client: StoredTrustedClient,
    payload: Record<string, unknown>,
  ) => Promise<DownloadSubmitResult>;
  /** 明文帧 */
  plaintext: Buffer;
}

/**
 * 判断提交消息是否合法
 * @param value 解析后的值
 * @returns 是否合法
 */
const isSubmitMessage = (value: unknown): value is SubmitMessage => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.type === 'submit' &&
    typeof record.requestId === 'string' &&
    record.requestId.length > 0 &&
    record.requestId.length <= 128 &&
    Boolean(record.payload) &&
    typeof record.payload === 'object' &&
    !Array.isArray(record.payload)
  );
};

/**
 * 处理认证后的明文帧并返回待发送的密文帧
 * @param options 配置
 * @returns 密文帧列表
 */
export const processSecureMessage = async (
  options: SecureSubmitOptions,
): Promise<Buffer[]> => {
  let message: unknown;
  try {
    message = JSON.parse(options.plaintext.toString('utf8'));
  } catch {
    return [options.handshake.sealJson({ type: 'error', code: 'invalid-message' })];
  }
  if (!isSubmitMessage(message)) {
    return [options.handshake.sealJson({ type: 'error', code: 'invalid-message' })];
  }
  if (!options.submit) {
    return [
      options.handshake.sealJson({
        type: 'submitResult',
        requestId: message.requestId,
        ok: false,
        reason: 'bridge-unavailable',
      }),
    ];
  }
  try {
    const result = await options.submit(options.client, message.payload);
    return [
      options.handshake.sealJson({
        type: 'submitResult',
        requestId: message.requestId,
        ok: true,
        result,
      }),
    ];
  } catch (error) {
    const bridgeError = isBridgeError(error) ? error : null;
    return [
      options.handshake.sealJson({
        type: 'submitResult',
        requestId: message.requestId,
        ok: false,
        reason: bridgeError?.reason ?? 'protocol',
        status: bridgeError?.statusCode ?? 400,
        message: bridgeError?.message ?? '提交失败',
      }),
    ];
  }
};
