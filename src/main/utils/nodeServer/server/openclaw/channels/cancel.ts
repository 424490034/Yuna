import { cancelWeChatLoginSession } from '../../../../openclaw/utils/wechat-login';
import { whatsAppLoginManager } from '../../../../openclaw/utils/whatsapp-login';
import {
  toUiChannelType,
  UI_WECHAT_CHANNEL_TYPE,
} from '../../../../openclaw/utils/channel-alias';
import { clearActiveQrLogin, activeQrLogins } from './start';
import type { LogicFuncProps } from '../../../router';

/** 取消渠道登录会话（微信取消扫码 / WhatsApp 停止连接，与 YuanX 一致） */
export default async function ({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = (requestBody.body || {}) as Record<string, unknown>;
  const channelType = String(body.channelType || '').trim();
  const accountId =
    typeof body.accountId === 'string' ? body.accountId.trim() : undefined;

  if (!channelType) {
    return { success: true };
  }

  const uiType = toUiChannelType(channelType);

  try {
    /* 微信：清除活跃登录会话 + 取消登录 */
    if (uiType === UI_WECHAT_CHANNEL_TYPE) {
      const loginKey = `${uiType}:${accountId?.trim() || '__new__'}`;
      const sessionKey = activeQrLogins.get(loginKey);
      clearActiveQrLogin(UI_WECHAT_CHANNEL_TYPE, accountId);
      if (sessionKey) {
        await cancelWeChatLoginSession(sessionKey);
      }
    }

    /* WhatsApp：停止登录管理器 */
    if (uiType === 'whatsapp') {
      await whatsAppLoginManager.stop();
    }
  } catch {
    // 取消失败不影响返回
  }

  return { success: true };
}
