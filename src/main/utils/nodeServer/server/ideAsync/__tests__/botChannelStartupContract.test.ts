/**
 * botChannelStartupContract.test — 面板绑定到适配器启动的字段契约测试
 *
 * 背景：面板保存 → syncBotChannels → botToChannelConfig → channels.channelConfig（写 SQLite）
 *      → channels.channelConnect → startChannel(config) → adapter.start(config)
 * 若转换结果缺少适配器 start() 实际读取的字段，渠道会「保存成功但启动失败」，
 * 表现为机器人离线且无明确错误。此套件锁定 QQ / 微信两条链路的字段齐备性与能力声明一致性。
 */
import { botToChannelConfig } from '../botChannelBridgeCore';
import { QqAdapter } from '../../channels/qq/QqAdapter';
import { WechatBotAdapter } from '../../channels/wechat/WechatBotAdapter';
import type { ChannelConfig } from '../../channels/types';

describe('QQ 绑定链路字段契约', () => {
  /** 面板保存一个已配置凭据的 QQ bot 后转换出的渠道配置 */
  const config = botToChannelConfig({
    id: 'bot-qq',
    name: 'QQ 助手',
    platform: 'qq',
    enabled: true,
    qq: { appId: '102089000', clientSecret: 'sec-1' },
  }) as unknown as ChannelConfig;

  it('转换成功且通道类型与账号标识正确', () => {
    expect(config).not.toBeNull();
    expect(config.channelType).toBe('qq');
    expect(config.accountId).toBe('bot-qq');
  });

  it('提供 QqAdapter.start 读取的全部凭据字段', () => {
    // info QqAdapter.start 读取 app_id / client_secret，缺任一即拒绝启动
    expect(config.app_id).toBe('102089000');
    expect(config.client_secret).toBe('sec-1');
  });

  it('白名单字段名与 QqAdapter 读取一致', () => {
    const withList = botToChannelConfig({
      id: 'bot-qq',
      platform: 'qq',
      enabled: true,
      allowedReplyChatIds: ['c2c:u1'],
      qq: { appId: 'a', clientSecret: 's' },
    }) as unknown as ChannelConfig;
    // info QqAdapter 用 allowed_chat_ids 做会话白名单
    expect(withList.allowed_chat_ids).toEqual(['c2c:u1']);
  });

  it('QqAdapter 能力声明与 update 空实现一致（非流式）', () => {
    const adapter = new QqAdapter();
    expect(adapter.channelType).toBe('qq');
    // info update() 只记日志，走流式会导致用户收不到回复内容
    expect(adapter.capabilities.supportsStreaming).toBe(false);
  });
});

describe('微信绑定链路字段契约', () => {
  /** 面板扫码成功后保存的微信 bot 转换出的渠道配置 */
  const config = botToChannelConfig({
    id: 'bot-wx',
    name: '微信助手',
    platform: 'wechat',
    enabled: true,
    wechat: {
      botToken: 'tok-1',
      baseUrl: 'https://ilinkai.weixin.qq.com',
      userId: 'wxid_u1',
    },
  }) as unknown as ChannelConfig;

  it('转换成功且通道类型与账号标识正确', () => {
    expect(config).not.toBeNull();
    expect(config.channelType).toBe('wechat');
    expect(config.accountId).toBe('bot-wx');
  });

  it('提供 WechatBotAdapter.start 读取的全部凭据字段', () => {
    // info WechatBotAdapter.start 读取 bot_token / base_url，缺任一即拒绝启动
    expect(config.bot_token).toBe('tok-1');
    expect(config.base_url).toBe('https://ilinkai.weixin.qq.com');
  });

  it('白名单字段名与 WechatBotAdapter 读取一致', () => {
    const withList = botToChannelConfig({
      id: 'bot-wx',
      platform: 'wechat',
      enabled: true,
      wechat: { botToken: 't', baseUrl: 'https://x' },
      allowedReplyChatIds: ['u-1'],
    }) as unknown as ChannelConfig;
    expect(withList.allowed_chat_ids).toEqual(['u-1']);
  });

  it('WechatBotAdapter 能力声明与实现一致（非流式、无附件）', () => {
    const adapter = new WechatBotAdapter();
    expect(adapter.channelType).toBe('wechat');
    // info update() 未实现消息编辑；微信侧不提供文件下载地址
    expect(adapter.capabilities.supportsStreaming).toBe(false);
    expect(adapter.capabilities.supportsFile).toBe(false);
  });

  it('未扫码的微信配置不会被转换（不写入半可用配置）', () => {
    expect(
      botToChannelConfig({
        id: 'bot-wx',
        platform: 'wechat',
        enabled: true,
        wechat: { baseUrl: 'https://ilinkai.weixin.qq.com' },
      }),
    ).toBeNull();
  });

  it('缺少 bot_token 时不转换（避免启动即抛错的脏配置）', () => {
    expect(
      botToChannelConfig({
        id: 'bot-wx',
        platform: 'wechat',
        enabled: true,
        wechat: { botToken: 'tok' },
      }),
    ).toBeNull();
  });
});
