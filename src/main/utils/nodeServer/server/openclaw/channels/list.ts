import { listConfiguredChannels } from '../../../../openclaw/utils/channel-config';

/** 获取已配置渠道列表（本地配置读取，与 YuanX 一致） */
export default async function () {
  try {
    const channels = await listConfiguredChannels();
    return { success: true, channels: Array.from(new Set(channels)) };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
