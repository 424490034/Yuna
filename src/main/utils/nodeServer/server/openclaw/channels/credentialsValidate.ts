import { validateChannelCredentials } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';

/** 验证渠道凭据（本地校验 Token/API Key 等凭据有效性） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { channelType, config } = (requestBody.body || {}) as Record<string, unknown>;
  if (typeof channelType !== 'string' || !channelType.trim()) {
    return { success: false, error: '缺少 channelType 参数' };
  }
  try {
    const result = await validateChannelCredentials(
      channelType,
      (config as Record<string, string>) || {},
    );
    return { success: true, ...result };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
