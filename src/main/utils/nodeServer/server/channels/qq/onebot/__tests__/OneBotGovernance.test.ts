/**
 * @jest-environment node
 */
// info OneBot 群治理适配器测试：防撤回回显 / 刷屏丢弃 / 敏感词脱敏 / 安静时段静默

// info 可变的 userData 根目录（供 electron mock 读取）
const mockUserData = { dir: '' };

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData.dir },
}));

jest.mock('../../../ChannelIngressBridge', () => ({
  ingestAdapterMessage: jest.fn().mockResolvedValue(undefined),
}));

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { OneBotAdapter } from '../../OneBotAdapter';
import { parseOneBotConfig } from '../onebotAdapterCore';
import { appendHistoryEntry } from '../onebotHistoryStore';
import type { OneBotConfig } from '../../onebot.types';
import type {
  ChannelConfig,
  ChannelSendResult,
  InboundMessage,
  OutboundMessage,
} from '../../../types';
import type { OneBotEventFrame } from '../onebotProtocol';
import { ingestAdapterMessage } from '../../../ChannelIngressBridge';

// info 适配器内部字段访问接口（测试注入）
interface AdapterInternals {
  // info 渠道配置
  config: ChannelConfig;
  // info 归一后的桥接配置
  onebotConfig: OneBotConfig;
  // info 反向 WS 服务端替身
  wsServer: { sendAction: jest.Mock };
  // info 时间源
  clock: () => number;
  // info 事件处理入口
  handleEvent(frame: OneBotEventFrame): Promise<void>;
  // info 出站入口
  send(message: OutboundMessage): Promise<ChannelSendResult>;
}

// info 每个用例独立的临时目录
let tempDir = '';

beforeEach(() => {
  jest.clearAllMocks();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onebot-governance-'));
  mockUserData.dir = tempDir;
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

// info 构造注入配置的适配器与发送替身
function makeAdapter(custom: Record<string, unknown> = {}): {
  internals: AdapterInternals;
  sendAction: jest.Mock;
} {
  const adapter = new OneBotAdapter();
  const config: ChannelConfig = {
    channelType: 'onebot',
    accountId: 'acc-1',
    enabled: true,
    custom: {
      onebot_config: JSON.stringify({
        allowUsers: ['12345'],
        allowGroups: ['67890'],
        replyOnlyWhenMentioned: false,
        ...custom,
      }),
    },
  };
  const sendAction = jest.fn().mockResolvedValue({ message_id: 1 });
  const internals = adapter as unknown as AdapterInternals;
  internals.config = config;
  internals.onebotConfig = parseOneBotConfig(config);
  internals.wsServer = { sendAction };
  internals.clock = () => Date.now();
  return { internals, sendAction };
}

// info 构造私聊入站帧
function makeFrame(text: string, messageId = 1): OneBotEventFrame {
  return {
    post_type: 'message',
    message_type: 'private',
    message_id: messageId,
    user_id: 12345,
    message: [{ type: 'text', data: { text } }],
    sender: { nickname: 'Alice' },
    time: 1,
    self_id: 10000,
  };
}

// info 构造群撤回通知帧
function makeRecallFrame(messageId = 99): OneBotEventFrame {
  return {
    post_type: 'notice',
    notice_type: 'group_recall',
    message_id: messageId,
    user_id: 12345,
    group_id: 67890,
    time: 1,
    self_id: 10000,
  };
}

// info 写入一条群归档
async function seedArchive(messageId = '99', text = '原文内容'): Promise<void> {
  await appendHistoryEntry({
    accountId: 'acc-1',
    entry: {
      ts: Date.now(),
      chatId: 'group:67890',
      userId: '12345',
      senderName: 'Alice',
      messageId,
      text,
    },
  });
}

describe('OneBotAdapter 防撤回', () => {
  it('按 messageId 查归档并向群回显发送者与原文', async () => {
    const { internals, sendAction } = makeAdapter();
    await seedArchive('99', '原文内容');
    await internals.handleEvent(makeRecallFrame(99));
    expect(sendAction).toHaveBeenCalledWith(
      'send_group_msg',
      expect.objectContaining({
        group_id: 67890,
        message: [{ type: 'text', data: { text: '[撤回] Alice: 原文内容' } }],
      }),
    );
  });

  it('开关关闭时不回显', async () => {
    const { internals, sendAction } = makeAdapter({ antiRecallEnabled: false });
    await seedArchive('99', '原文内容');
    await internals.handleEvent(makeRecallFrame(99));
    expect(sendAction).not.toHaveBeenCalled();
  });

  it('无归档命中时仅记录不回显', async () => {
    const { internals, sendAction } = makeAdapter();
    await expect(internals.handleEvent(makeRecallFrame(404))).resolves.toBeUndefined();
    expect(sendAction).not.toHaveBeenCalled();
  });
});

describe('OneBotAdapter 刷屏拦截', () => {
  it('开关开启时窗口内超限丢弃', async () => {
    let now = 1000;
    const { internals } = makeAdapter({
      spamGuardEnabled: true,
      spamGuardMaxMessages: 1,
      spamGuardWindowMs: 10_000,
    });
    internals.clock = () => now;
    await internals.handleEvent(makeFrame('第一条', 1));
    now = 2000;
    await internals.handleEvent(makeFrame('第二条', 2));
    expect(ingestAdapterMessage).toHaveBeenCalledTimes(1);
  });

  it('默认关闭时全部放行', async () => {
    const { internals } = makeAdapter();
    await internals.handleEvent(makeFrame('第一条', 1));
    await internals.handleEvent(makeFrame('第二条', 2));
    expect(ingestAdapterMessage).toHaveBeenCalledTimes(2);
  });
});

describe('OneBotAdapter 敏感词', () => {
  it('命中敏感词后替换为 *** 再进入轮次', async () => {
    const { internals } = makeAdapter({ sensitiveWords: ['bad'] });
    await internals.handleEvent(makeFrame('a BAD thing', 1));
    const inbound = (ingestAdapterMessage as jest.Mock).mock.calls[0][1] as InboundMessage;
    const text = inbound.parts
      .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
      .map((part) => part.text)
      .join('\n');
    expect(text).toBe('a *** thing');
  });
});

describe('OneBotAdapter 安静时段', () => {
  it('notice 模式下出站替换为单条提示', async () => {
    const { internals, sendAction } = makeAdapter({
      quietHoursEnabled: true,
      quietHoursRange: { start: '09:00', end: '18:00', weekdaysOnly: false },
    });
    internals.clock = () => new Date(2026, 0, 5, 10, 0).getTime();
    const result = await internals.send({
      channelType: 'onebot',
      externalChatId: 'private:12345',
      content: { type: 'text', text: '原文内容' },
      isStreaming: false,
    });
    expect(sendAction).toHaveBeenCalledTimes(1);
    expect(sendAction).toHaveBeenCalledWith(
      'send_private_msg',
      expect.objectContaining({
        message: [{ type: 'text', data: { text: '当前为安静时段，消息已静默' } }],
      }),
    );
    expect(result.externalMessageId).toBe('1');
  });

  it('silent 模式下不发送', async () => {
    const { internals, sendAction } = makeAdapter({
      quietHoursEnabled: true,
      quietHoursMode: 'silent',
      quietHoursRange: { start: '09:00', end: '18:00', weekdaysOnly: false },
    });
    internals.clock = () => new Date(2026, 0, 5, 10, 0).getTime();
    const result = await internals.send({
      channelType: 'onebot',
      externalChatId: 'private:12345',
      content: { type: 'text', text: '原文内容' },
      isStreaming: false,
    });
    expect(sendAction).not.toHaveBeenCalled();
    expect(result.externalMessageId).toBe('');
  });

  it('安静时段外正常发送原文', async () => {
    const { internals, sendAction } = makeAdapter({
      quietHoursEnabled: true,
      quietHoursRange: { start: '09:00', end: '18:00', weekdaysOnly: false },
    });
    internals.clock = () => new Date(2026, 0, 5, 20, 0).getTime();
    await internals.send({
      channelType: 'onebot',
      externalChatId: 'private:12345',
      content: { type: 'text', text: '原文内容' },
      isStreaming: false,
    });
    expect(sendAction).toHaveBeenCalledWith(
      'send_private_msg',
      expect.objectContaining({
        message: [{ type: 'text', data: { text: '原文内容' } }],
      }),
    );
  });
});
