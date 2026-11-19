// 单条 WebSocket 连接的生命周期与帧路由

import type { RawData, WebSocket } from 'ws';
import { randomBytes } from '../../shared/secureBridge';
import type { CredentialStore } from '../../shared/secureBridge';
import type { MdxpHandlers } from '../mdxp/handlers';
import type { BridgeAdmissionResult } from './admission';
import type { ExtensionAttestationVerifier } from './attestation';
import type { BridgeBrowser } from './frames';
import type { BridgeChannel } from './channelTypes';
import { JsonRpcChannel } from './jsonRpcChannel';
import { PairSession } from './pairSession';
import type { PairingCodeService } from './pairingCodeService';
import {
  PAIR_PREAUTH_TIMEOUT_MS,
  RECONNECT_PREAUTH_TIMEOUT_MS,
} from './protocol';
import { ReconnectSession } from './reconnectSession';

/** 认证后的活动连接信息 */
export interface LiveConnectionInfo {
  /** 认证凭证标识 */
  credentialId: string;
  /** 浏览器类型 */
  browser: BridgeBrowser;
  /** 已验证来源 */
  origin: string;
  /** 已验证扩展 ID */
  extensionId: string;
}

/** 连接处理上下文 */
export interface BridgeConnectionContext {
  /** WebSocket 连接 */
  ws: WebSocket;
  /** 升级准入结果 */
  admission: Extract<BridgeAdmissionResult, { ok: true }>;
  /** 服务实例标识 */
  instanceId: string;
  /** 凭证存储 */
  credentials: CredentialStore;
  /** 配对码服务 */
  pairingCodes: PairingCodeService;
  /** attestation 校验器 */
  attestation: ExtensionAttestationVerifier;
  /** MDXP 处理器 */
  handlers: MdxpHandlers;
  /** 活动连接表 */
  live: Map<WebSocket, LiveConnectionInfo>;
  /** 注入时钟 */
  now?: () => number;
  /** 注入随机源 */
  random?: (length: number) => Uint8Array;
}

/** 将 ws 原始数据转为字节数组 */
const toBytes = (data: RawData): Buffer => {
  if (Buffer.isBuffer(data)) {
    return data;
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }
  return Buffer.from(data);
};

/**
 * 处理已升级的桥连接
 * @param context 连接上下文
 */
export const handleBridgeConnection = (
  context: BridgeConnectionContext,
): void => {
  const { ws, admission, live } = context;
  const now = context.now ?? Date.now;
  const random = context.random ?? randomBytes;
  let pairSession: PairSession | null = null;
  let reconnectSession: ReconnectSession | null = null;
  let channel: JsonRpcChannel | null = null;
  let queue: Promise<void> = Promise.resolve();
  let timer: NodeJS.Timeout | null = null;

  /** 发送文本帧 */
  const sendText = (frame: object): void => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(frame));
    }
  };

  /** 发送二进制帧 */
  const sendBinary = (frame: Uint8Array): void => {
    if (ws.readyState === ws.OPEN) {
      ws.send(Buffer.from(frame));
    }
  };

  /** 清理认证计时器 */
  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  /** 关闭连接并释放会话状态 */
  const closeSocket = (reason: string): void => {
    clearTimer();
    pairSession?.dispose();
    reconnectSession?.dispose();
    live.delete(ws);
    if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) {
      ws.close(1008, reason.slice(0, 120));
    }
  };

  /** 认证成功后进入信封 JSON-RPC */
  const onAuthenticated = (
    bridgeChannel: BridgeChannel,
    credentialId: string,
  ): void => {
    clearTimer();
    live.set(ws, {
      credentialId,
      browser: admission.browser,
      origin: admission.origin,
      extensionId: admission.extensionId,
    });
    channel = new JsonRpcChannel({
      channel: bridgeChannel,
      handlers: context.handlers,
      sendBinary,
      close: closeSocket,
    });
  };

  if (admission.route === 'pair') {
    pairSession = new PairSession({
      pairNonce: admission.pairNonce ?? '',
      verifiedOrigin: admission.origin,
      expectedExtensionId: admission.extensionId,
      browser: admission.browser,
      instanceId: context.instanceId,
      credentials: context.credentials,
      pairingCodes: context.pairingCodes,
      attestation: context.attestation,
      sendText,
      sendBinary,
      close: closeSocket,
      onAuthenticated,
      random,
    });
    timer = setTimeout(() => closeSocket('pair-timeout'), PAIR_PREAUTH_TIMEOUT_MS);
  } else {
    reconnectSession = new ReconnectSession({
      verifiedOrigin: admission.origin,
      browser: admission.browser,
      instanceId: context.instanceId,
      credentials: context.credentials,
      sendText,
      close: closeSocket,
      onAuthenticated: (bridgeChannel, credential) => {
        onAuthenticated(bridgeChannel, credential.credentialId);
      },
      now,
      random,
    });
    timer = setTimeout(
      () => closeSocket('reconnect-timeout'),
      RECONNECT_PREAUTH_TIMEOUT_MS,
    );
    reconnectSession.start();
  }
  timer.unref();

  /** 按连接阶段分发一帧 */
  const dispatch = async (data: RawData, isBinary: boolean): Promise<void> => {
    const bytes = toBytes(data);
    if (channel !== null) {
      if (!isBinary) {
        closeSocket('text-after-auth');
        return;
      }
      await channel.handleBinary(bytes);
      return;
    }
    if (isBinary) {
      if (pairSession !== null) {
        await pairSession.handleBinary(bytes);
      } else {
        closeSocket('unexpected-binary');
      }
      return;
    }
    if (pairSession !== null) {
      await pairSession.handleText(bytes.toString('utf8'), bytes.length);
    } else if (reconnectSession !== null) {
      await reconnectSession.handleText(bytes.toString('utf8'), bytes.length);
    }
  };

  ws.on('message', (data, isBinary) => {
    queue = queue
      .then(() => dispatch(data, isBinary))
      .catch(() => closeSocket('internal-error'));
  });
  ws.on('close', () => {
    clearTimer();
    pairSession?.dispose();
    reconnectSession?.dispose();
    live.delete(ws);
  });
  ws.on('error', () => {
    clearTimer();
    pairSession?.dispose();
    reconnectSession?.dispose();
    live.delete(ws);
  });
};
