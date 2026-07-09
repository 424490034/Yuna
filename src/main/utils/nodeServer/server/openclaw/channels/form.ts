import { getChannelFormValues } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';

/** 获取渠道配置表单值（从本地配置文件读取已保存的表单数据） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { channelType, accountId } = (requestBody.body || requestBody.query || {}) as Record<string, unknown>;
  if (typeof channelType !== 'string' || !channelType.trim()) {
    return { success: false, error: '缺少 channelType 参数' };
  }
  try {
    const values = await getChannelFormValues(
      channelType,
      typeof accountId === 'string' ? accountId : undefined,
    );
    return { success: true, values: values || {} };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
