// info 渠道 webhook 公开路由映射
import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';
import { channelWebhookHandler } from '../../server/channels';

// info Discord webhook 处理
const discordWebhook = async (params: {
  requestBody: { body: unknown };
}): Promise<{ success: boolean; error?: string }> => {
  return channelWebhookHandler({
    channelType: 'discord',
    rawBody: params.requestBody.body,
  });
};

// info Telegram webhook 处理
const telegramWebhook = async (params: {
  requestBody: { body: unknown };
}): Promise<{ success: boolean; error?: string }> => {
  return channelWebhookHandler({
    channelType: 'telegram',
    rawBody: params.requestBody.body,
  });
};

// info 飞书 webhook 处理
const feishuWebhook = async (params: {
  requestBody: { body: unknown };
}): Promise<{ success: boolean; error?: string }> => {
  return channelWebhookHandler({
    channelType: 'feishu',
    rawBody: params.requestBody.body,
  });
};

// info 微信 webhook 处理
const wechatWebhook = async (params: {
  requestBody: { body: unknown };
}): Promise<{ success: boolean; error?: string }> => {
  return channelWebhookHandler({
    channelType: 'wechat',
    rawBody: params.requestBody.body,
  });
};

export default {
  [PublicNodeIPCServerUrl.ChannelDiscordWebhook]: discordWebhook,
  [PublicNodeIPCServerUrl.ChannelTelegramWebhook]: telegramWebhook,
  [PublicNodeIPCServerUrl.ChannelFeishuWebhook]: feishuWebhook,
  [PublicNodeIPCServerUrl.ChannelWechatWebhook]: wechatWebhook,
};