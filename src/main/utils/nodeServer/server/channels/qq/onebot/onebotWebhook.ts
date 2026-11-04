/**
 * onebotWebhook：外部 webhook 推送的鉴权与消息构造。
 *
 * 令牌必须与 OneBot 配置一致，目标会话限定 group:/private: 前缀。
 */

import type { OutboundMessage } from '../../types';
import type { OneBotConfig } from '../onebot.types';

/** webhook 推送载荷 */
export interface OneBotWebhookPayload {
  /** 账号 ID */
  accountId?: string;
  /** 目标会话 */
  chatId?: string;
  /** 文本内容 */
  text?: string;
  /** 推送令牌 */
  token?: string;
}

/** 鉴权结果 */
export type OneBotWebhookDecision =
  | { ok: true; chatId: string; text: string }
  | { ok: false; reason: string };

/** 校验令牌与载荷 */
export function verifyOneBotWebhook(
  payload: OneBotWebhookPayload,
  config: OneBotConfig,
): OneBotWebhookDecision {
  const expected = config.webhookToken?.trim() ?? '';
  if (!expected) {
    return { ok: false, reason: '未配置 webhook 令牌' };
  }
  if (payload.token?.trim() !== expected) {
    return { ok: false, reason: 'webhook 令牌无效' };
  }
  const chatId = payload.chatId?.trim() ?? '';
  if (!chatId.startsWith('group:') && !chatId.startsWith('private:')) {
    return { ok: false, reason: '目标会话格式无效' };
  }
  const text = payload.text?.trim() ?? '';
  if (!text) {
    return { ok: false, reason: '推送内容为空' };
  }
  return { ok: true, chatId, text };
}

/** 构造出站消息 */
export function buildOneBotWebhookMessage(
  decision: Extract<OneBotWebhookDecision, { ok: true }>,
): OutboundMessage {
  return {
    channelType: 'onebot',
    externalChatId: decision.chatId,
    content: { type: 'text', text: decision.text },
    isStreaming: false,
    bypassQuietHours: true,
    suppressVoice: true,
  };
}
