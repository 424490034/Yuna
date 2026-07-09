/**
 * 消息路由绑定渠道列表接口
 * 获取所有可用渠道信息
 */
import { listConfiguredChannels } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';
import type { ChannelInfo } from './types';
import { CHANNEL_NAMES } from './types';

/* 响应类型 */
interface ChannelsResponse {
  success: boolean;
  channels: ChannelInfo[];
  error?: string;
}

/* 获取渠道列表 */
export default async function getChannels(
  _props: LogicFuncProps<Record<string, unknown>, unknown>,
): Promise<ChannelsResponse> {
  try {
    const configuredChannels = await listConfiguredChannels();
    const channels: ChannelInfo[] = [];

    for (const channelType of configuredChannels) {
      channels.push({
        channelType,
        channelName: CHANNEL_NAMES[channelType] || channelType,
        accountId: 'default',
        accountName: '默认账户',
        status: 'connected',
      });
    }

    return { success: true, channels };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      channels: [],
    };
  }
}
