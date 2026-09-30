/**
 * channelOutboundModeCore.test — 渠道出站发送模式决策与能力声明一致性测试
 *
 * 背景：ChannelAdapter.update() 仅部分渠道实现。未实现消息编辑的渠道若走流式路径，
 * startStream 只会发出一条空消息、后续 update 全部被忽略，用户收不到任何回复内容。
 * 因此锁定两件事：出站按能力声明分流；「声明支持流式」与「update 真实可用」一致。
 */
import { resolveChannelOutboundMode } from '../channelOutboundModeCore';
import { QQ_CAPABILITY, WECHAT_CAPABILITY } from '../types';
import { QqAdapter } from '../qq/QqAdapter';
import { WechatBotAdapter } from '../wechat/WechatBotAdapter';

describe('渠道出站模式决策', () => {
  it('支持流式走 streaming', () => {
    expect(resolveChannelOutboundMode({ supportsStreaming: true })).toBe('streaming');
  });

  it('不支持流式走 batch（一次性发送）', () => {
    expect(resolveChannelOutboundMode({ supportsStreaming: false })).toBe('batch');
  });

  it('缺省（undefined）按非流式处理，避免误发空消息', () => {
    expect(
      resolveChannelOutboundMode({} as unknown as { supportsStreaming: boolean }),
    ).toBe('batch');
  });
});

describe('update() 为空实现的渠道必须声明为非流式', () => {
  // info 这两个适配器的 update() 只记日志不做任何事，走流式会导致用户收不到回复
  const cases = [
    { name: 'QQ', create: () => new QqAdapter(), capability: QQ_CAPABILITY },
    {
      name: '微信',
      create: () => new WechatBotAdapter(),
      capability: WECHAT_CAPABILITY,
    },
  ];

  it.each(cases)(
    '$name 能力声明为非流式，与 update 空实现一致',
    ({ capability }) => {
      expect(capability.supportsStreaming).toBe(false);
      expect(resolveChannelOutboundMode(capability)).toBe('batch');
    },
  );

  it.each(cases)('$name 的 update() 为安全空实现（不抛错）', async ({ create }) => {
    const adapter = create();
    // info 未 start 的适配器调用 update 不应抛错（出站降级路径依赖这一点）
    await expect(
      adapter.update('internal-1', { type: 'text', text: 'x' }),
    ).resolves.toBeUndefined();
  });

  it('微信不声明文件附件（侧边不提供下载地址）', () => {
    expect(WECHAT_CAPABILITY.supportsFile).toBe(false);
  });
});
