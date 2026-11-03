/**
 * @jest-environment node
 */
// info OneBot 群聊审批回复豁免 @ 门禁测试：存在待处理交互时未 @ 的指令放行

jest.mock('electron', () => ({
  app: { getPath: () => '' },
}));

jest.mock('../../../ChannelIngressBridge', () => ({
  ingestAdapterMessage: jest.fn().mockResolvedValue(undefined),
}));

import { OneBotAdapter } from '../../OneBotAdapter';
import { parseOneBotConfig } from '../onebotAdapterCore';
import type { ChannelConfig } from '../../../types';
import type { OneBotEventFrame } from '../onebotProtocol';
import { ingestAdapterMessage } from '../../../ChannelIngressBridge';

// info 审批桥替身（仅测试用到的四个方法）
interface ApprovalBridgeStub {
  // info 登记交互
  register: jest.Mock;
  // info 解析回复
  resolveReply: jest.Mock;
  // info 是否存在待处理交互
  hasPending: jest.Mock;
  // info 清理计时器
  dispose: jest.Mock;
}

// info 适配器内部字段访问接口（测试注入）
interface AdapterInternals {
  // info 渠道配置
  config: ChannelConfig;
  // info 归一后的桥接配置
  onebotConfig: ReturnType<typeof parseOneBotConfig>;
  // info 反向 WS 服务端替身
  wsServer: { sendAction: jest.Mock };
  // info 审批桥替身
  approvalBridge: ApprovalBridgeStub | null;
  // info 事件处理入口
  handleEvent(frame: OneBotEventFrame): Promise<void>;
}

// info 构造注入配置的适配器与发送替身
function makeAdapter(): {
  internals: AdapterInternals;
  sendAction: jest.Mock;
  bridge: ApprovalBridgeStub;
} {
  const adapter = new OneBotAdapter();
  const config: ChannelConfig = {
    channelType: 'onebot',
    accountId: 'acc-1',
    enabled: true,
    custom: {
      onebot_config: JSON.stringify({
        allowGroups: ['67890'],
        replyOnlyWhenMentioned: true,
        approvalRelayEnabled: true,
      }),
    },
  };
  const sendAction = jest.fn().mockResolvedValue({ message_id: 1 });
  const bridge: ApprovalBridgeStub = {
    register: jest.fn(),
    resolveReply: jest.fn(async () => ({ handled: true, reply: '已批准，本轮将继续执行。' })),
    hasPending: jest.fn(() => true),
    dispose: jest.fn(),
  };
  const internals = adapter as unknown as AdapterInternals;
  internals.config = config;
  internals.onebotConfig = parseOneBotConfig(config);
  internals.wsServer = { sendAction };
  internals.approvalBridge = bridge;
  return { internals, sendAction, bridge };
}

// info 构造群聊入站帧（未 @ 机器人）
function groupFrame(text: string, messageId = 1): OneBotEventFrame {
  return {
    post_type: 'message',
    message_type: 'group',
    message_id: messageId,
    group_id: 67890,
    user_id: 12345,
    message: [{ type: 'text', data: { text } }],
    sender: { nickname: 'Alice' },
    time: 1,
    self_id: 10000,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('OneBotAdapter 群聊审批回复豁免 @ 门禁', () => {
  it('存在待处理审批时未 @ 的 /approve 通过并回执', async () => {
    const { internals, sendAction, bridge } = makeAdapter();

    await internals.handleEvent(groupFrame('/approve'));

    expect(bridge.hasPending).toHaveBeenCalledWith('group:67890');
    expect(bridge.resolveReply).toHaveBeenCalledWith(
      'group:67890',
      '12345',
      '/approve',
      'guest',
    );
    expect(ingestAdapterMessage).not.toHaveBeenCalled();
    expect(sendAction).toHaveBeenCalledWith(
      'send_group_msg',
      expect.objectContaining({
        group_id: 67890,
        message: [{ type: 'text', data: { text: '已批准，本轮将继续执行。' } }],
      }),
    );
  });

  it('存在待处理交互但非审批指令时仍被 @ 门禁拦截', async () => {
    const { internals, bridge } = makeAdapter();

    await internals.handleEvent(groupFrame('普通聊天'));

    expect(ingestAdapterMessage).not.toHaveBeenCalled();
    expect(bridge.resolveReply).not.toHaveBeenCalled();
  });

  it('不存在待处理交互时未 @ 的 /approve 被 @ 门禁拦截', async () => {
    const { internals, bridge } = makeAdapter();
    bridge.hasPending.mockReturnValue(false);

    await internals.handleEvent(groupFrame('/approve'));

    expect(ingestAdapterMessage).not.toHaveBeenCalled();
    expect(bridge.resolveReply).not.toHaveBeenCalled();
  });
});
