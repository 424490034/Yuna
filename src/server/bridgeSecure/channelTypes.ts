// 已激活信封通道的类型定义

import type { EnvelopeOpener, EnvelopeSealer } from '../../shared/secureBridge';

/** 已激活的信封通道 */
export interface BridgeChannel {
  /** 服务端到客户端封包器 */
  sealer: EnvelopeSealer;
  /** 客户端到服务端解包器 */
  opener: EnvelopeOpener;
}
