/**
 * @jest-environment node
 */
// info OneBot 适配器历史归档与 /找 命令测试：开关、回复、入站归档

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
import { appendHistoryEntry, formatHistoryDay } from '../onebotHistoryStore';
import type { OneBotConfig } from '../../onebot.types';
import type { ChannelConfig } from '../../../types';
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
  // info 事件处理入口
  handleEvent(frame: OneBotEventFrame): Promise<void>;
}

// info 每个用例独立的临时目录
let tempDir = '';

beforeEach(() => {
  jest.clearAllMocks();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onebot-history-cmd-'));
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

// info 读取今日归档文件
function readTodayArchive(): string[] {
  const file = path.join(
    tempDir,
    'channels',
    'onebot-history',
    'acc-1',
    `${formatHistoryDay(Date.now())}.jsonl`,
  );
  return fs
    .readFileSync(file, 'utf-8')
    .split('\n')
    .filter((line) => line.trim() !== '');
}

describe('OneBotAdapter 历史归档', () => {
  it('入站成功投递后写入归档且文本脱敏', async () => {
    const { internals } = makeAdapter();
    await internals.handleEvent(makeFrame('普通消息 123456789'));
    expect(ingestAdapterMessage).toHaveBeenCalledTimes(1);
    const lines = readTodayArchive();
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(entry.chatId).toBe('private:12345');
    expect(entry.senderName).toBe('Alice');
    expect(entry.text).toBe('普通消息 123***89');
  });

  it('归档开关关闭时不写文件', async () => {
    const { internals } = makeAdapter({ historyArchiveEnabled: false });
    await internals.handleEvent(makeFrame('普通消息'));
    const dir = path.join(tempDir, 'channels', 'onebot-history', 'acc-1');
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe('OneBotAdapter /找 命令', () => {
  it('检索开关默认关闭时回复未开启且不投递', async () => {
    const { internals, sendAction } = makeAdapter();
    await internals.handleEvent(makeFrame('/找 你好'));
    expect(ingestAdapterMessage).not.toHaveBeenCalled();
    expect(sendAction).toHaveBeenCalledWith(
      'send_private_msg',
      expect.objectContaining({
        user_id: 12345,
        message: [{ type: 'text', data: { text: '历史检索未开启' } }],
      }),
    );
  });

  it('检索开启时返回当前会话命中摘要（最多 5 条）', async () => {
    const { internals, sendAction } = makeAdapter({ historySearchEnabled: true });
    await appendHistoryEntry({
      accountId: 'acc-1',
      entry: {
        ts: Date.now() - 1000,
        chatId: 'private:12345',
        userId: '12345',
        senderName: 'Alice',
        messageId: 'm-1',
        text: '昨天聊到了关键词 你好',
      },
    });
    await internals.handleEvent(makeFrame('/找 你好'));
    const payload = sendAction.mock.calls[0][1] as {
      message: Array<{ data: { text: string } }>;
    };
    const reply = payload.message[0].data.text;
    expect(reply).toContain('找到 1 条相关记录');
    expect(reply).toContain('Alice');
    expect(reply).toContain('你好');
  });

  it('检索开启但无命中时提示为空', async () => {
    const { internals, sendAction } = makeAdapter({ historySearchEnabled: true });
    await internals.handleEvent(makeFrame('/找 不存在'));
    const payload = sendAction.mock.calls[0][1] as {
      message: Array<{ data: { text: string } }>;
    };
    expect(payload.message[0].data.text).toBe('没有找到相关记录。');
  });
});
