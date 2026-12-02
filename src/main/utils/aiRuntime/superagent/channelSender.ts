// info Outbox 真实发送端口：把会话键解析回渠道与聊天，经适配器发送
// info 会话键形如 channel:<type>:<account>:<chat>[:<topic>]（由 idsCore 派生，此处反向解析）

import type { ReplyReceipt } from './domainStore';
import { ChannelSendError, type OutboxSender } from './outboxCore';

/** 解析出的会话地址 */
export interface ChannelAddress {
  /** 渠道类型 */
  type: string;
  /** 账号 id */
  account: string;
  /** 外部 chatId */
  chat: string;
  /** 话题 id（有则带上） */
  topic?: string;
}

/**
 * 解析会话键。
 * @param conversation 会话键
 * @returns 地址；非 channel 前缀或格式不符返回 undefined
 */
export function parseChannelAddress(conversation: string): ChannelAddress | undefined {
  const parts = conversation.split(':');
  if (parts.length < 4 || parts[0] !== 'channel') {
    return undefined;
  }
  const [, type, account, chat, topic] = parts;
  if (!type || !account || !chat) {
    return undefined;
  }
  return { type, account, chat, ...(topic ? { topic } : {}) };
}

/**
 * 适配器查找端口：按渠道类型与账号取已启动的适配器。
 * @param type 渠道类型
 * @param account 账号 id
 * @returns 适配器；未启动返回 undefined
 */
export type AdapterLookup = (
  type: string,
  account: string,
) => { send(message: unknown): Promise<unknown> } | undefined;

/**
 * 创建真实发送端口。
 * @param lookup 适配器查找
 * @returns Outbox 发送端口
 */
export function createChannelSender(lookup: AdapterLookup): OutboxSender {
  return {
    async send(receipt: ReplyReceipt): Promise<void> {
      const address = parseChannelAddress(receipt.conversation);
      if (!address) {
        // info 非渠道会话（如 IDE 线程）没有可外发的通道：确定性不可达
        throw new ChannelSendError(
          'ignored',
          `The conversation ${receipt.conversation} has no Channel`,
        );
      }
      const adapter = lookup(address.type, address.account);
      if (!adapter) {
        throw new ChannelSendError(
          'ignored',
          `The ${address.type}:${address.account} Source no longer listens to this conversation`,
        );
      }
      await adapter.send({
        channelType: address.type,
        externalChatId: address.chat,
        content: { type: 'text', text: receipt.text },
        isStreaming: false,
      });
    },
  };
}
