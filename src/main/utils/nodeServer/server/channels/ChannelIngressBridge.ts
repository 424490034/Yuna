/**
 * ChannelIngressBridge — 轮询 / 长连接适配器入站桥
 *
 * 让适配器复用 webhook 的去重、批处理、命令与安全包装，
 * 不改变 ChannelAdapter 协议本身。
 */

import type { ChannelAdapter, InboundMessage } from './types';
import { channelMessageHandler } from './ChannelMessageHandler';

// info 统一投递入站消息
export async function ingestAdapterMessage(
  adapter: ChannelAdapter,
  message: InboundMessage,
  accountId: string,
): Promise<void> {
  await channelMessageHandler.handleIncoming(adapter, message, accountId);
}
