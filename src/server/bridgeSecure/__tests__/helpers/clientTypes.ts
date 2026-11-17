// 测试客户端的公共类型

import type { WebSocket } from 'ws';
import type {
  EnvelopeOpener,
  EnvelopeSealer,
} from '../../../../shared/secureBridge';
import type { BridgeBrowser } from '../../frames';
import type { MessageQueue } from './bridgeMessageQueue';

/** 已建立的信封客户端 */
export interface SecureClient {
  /** WebSocket 连接 */
  ws: WebSocket;
  /** 消息队列 */
  queue: MessageQueue;
  /** 客户端到服务端封包器 */
  sealer: EnvelopeSealer;
  /** 服务端到客户端解包器 */
  opener: EnvelopeOpener;
  /** 服务实例标识 */
  instanceId: string;
  /** 凭证主体 */
  credential: { credentialId: string; mutualKey: string };
}

/** 配对客户端选项 */
export interface PairClientOptions {
  /** 监听端口 */
  port: number;
  /** 一次性 nonce */
  nonce: string;
  /** 配对码 */
  code: string;
  /** 扩展来源 */
  origin: string;
  /** 浏览器类型 */
  browser: BridgeBrowser;
  /** 扩展标识 */
  extensionId: string;
  /** 安装标识 */
  installationId: string;
}

/** 重连客户端选项 */
export interface ReconnectClientOptions {
  /** 监听端口 */
  port: number;
  /** 扩展来源 */
  origin: string;
  /** 浏览器类型 */
  browser: BridgeBrowser;
  /** 服务实例标识 */
  instanceId: string;
  /** 凭证标识 */
  credentialId: string;
  /** 交互密钥 */
  mutualKey: string;
}
