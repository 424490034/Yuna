import { startWeChatLoginSession } from '../../../../openclaw/utils/wechat-login';
import { whatsAppLoginManager } from '../../../../openclaw/utils/whatsapp-login';
import type { LogicFuncProps } from '../../../router';

/** 二维码登录结果 */
interface QrCodeResult {
  success: boolean;
  qrCodeUrl?: string;
  sessionKey?: string;
  error?: string;
}

/** 获取渠道二维码（支持微信/WhatsApp 二维码登录流程） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, QrCodeResult>) {
  const body = requestBody.body as Record<string, unknown>;
  const channelType = body.channelType as string;
  const accountId = (body.accountId as string) || 'default';
  const force = body.force === true;

  if (!channelType) {
    return { success: false, error: '缺少 channelType 参数' };
  }

  if (channelType === 'wechat') {
    try {
      const result = await startWeChatLoginSession({
        accountId,
        force,
      });
      if (!result.qrcodeUrl) {
        return { success: false, error: result.message || '未获取到二维码' };
      }
      return { success: true, qrCodeUrl: result.qrcodeUrl, sessionKey: result.sessionKey };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  }

  if (channelType === 'whatsapp') {
    try {
      await whatsAppLoginManager.start(accountId);
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  }

  return { success: false, error: `不支持的渠道类型: ${channelType}` };
}
