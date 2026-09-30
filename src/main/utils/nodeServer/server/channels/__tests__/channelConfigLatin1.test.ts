/**
 * 渠道配置 schema 的 Latin-1 校验测试
 *
 * 凭据字段最终作为 HTTP 请求头发送，含非 Latin-1 字符会在底层 `Headers.set`
 * 抛 ByteString TypeError 并掀翻主进程，因此必须在写库前就拒绝。
 */
import { ChannelConfigSchema } from '../types';

/** 断言校验结果，true 表示通过 */
function accepts(input: Record<string, unknown>): boolean {
  return ChannelConfigSchema.safeParse(input).success;
}

/** 合法 QQ 配置基线 */
const validQq = {
  channelType: 'qq',
  accountId: 'acc-1',
  app_id: '102089000',
  client_secret: 'secret-abc',
};

/** 合法 Telegram 配置基线 */
const validTelegram = {
  channelType: 'telegram',
  accountId: 'acc-2',
  bot_token: '123456:token',
};

describe('ChannelConfigSchema Latin-1 credential guard', () => {
  it('接受合法 ASCII 凭据', () => {
    expect(accepts(validQq)).toBe(true);
    expect(accepts(validTelegram)).toBe(true);
  });

  it('拒绝 QQ app_id 含中文', () => {
    expect(accepts({ ...validQq, app_id: '未设置' })).toBe(false);
  });

  it('拒绝 QQ client_secret 含中文', () => {
    expect(accepts({ ...validQq, client_secret: '未配置' })).toBe(false);
  });

  it('拒绝 Telegram bot_token 含中文', () => {
    expect(accepts({ ...validTelegram, bot_token: '未填写' })).toBe(false);
  });

  it('拒绝飞书 app_id / app_secret 含中文', () => {
    const feishu = { channelType: 'feishu', accountId: 'acc-3', app_id: 'cli_x', app_secret: 's' };
    expect(accepts({ ...feishu, app_id: '未设置' })).toBe(false);
    expect(accepts({ ...feishu, app_secret: '未配置' })).toBe(false);
    expect(accepts(feishu)).toBe(true);
  });

  it('拒绝微信 base_url 含中文', () => {
    const wechat = {
      channelType: 'wechat',
      accountId: 'acc-4',
      bot_token: 'tok',
      base_url: 'https://example.test',
    };
    expect(accepts({ ...wechat, base_url: '未配置服务地址' })).toBe(false);
    expect(accepts(wechat)).toBe(true);
  });

  it('拒绝 Slack app_token 含中文', () => {
    const slack = { channelType: 'slack', accountId: 'acc-5', bot_token: 'b', app_token: 'a' };
    expect(accepts({ ...slack, app_token: '未设置' })).toBe(false);
    expect(accepts(slack)).toBe(true);
  });

  it('拒绝 Discord bot_token 含中文', () => {
    const discord = { channelType: 'discord', accountId: 'acc-6', bot_token: 'tok' };
    expect(accepts({ ...discord, bot_token: '未填写' })).toBe(false);
    expect(accepts(discord)).toBe(true);
  });

  it('仍然允许 name 等展示字段含中文（名称不进请求头）', () => {
    expect(accepts({ ...validQq, name: 'QQ 机器人' })).toBe(true);
  });

  it('仍然要求凭据非空', () => {
    expect(accepts({ ...validQq, app_id: '' })).toBe(false);
  });
});
