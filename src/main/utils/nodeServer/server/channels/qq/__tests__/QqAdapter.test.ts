/**
 * @jest-environment node
 */
// info QqAdapter 首段被动回复字段测试：msgs 窗口内的首段必须携带 msg_id/msg_seq
// info 通过 mock electron net.fetch 拦截 token 与消息发送请求

jest.mock('electron', () => ({
  net: { fetch: jest.fn() },
  app: {
    getPath: () => '/tmp',
    getName: () => 'yuan-platform-test',
    getVersion: () => '0.0.0-test',
    isReady: () => true,
    on: () => {},
  },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { net } from 'electron';
import { QqAdapter } from '../QqAdapter';
import { QQ_SPLIT_LIMIT } from '../qqMessageSplit';

// info 出站请求体结构（仅声明测试关注字段）
interface SentBody {
  // info 被动回复目标消息 ID
  msg_id?: string;
  // info 被动回复序号
  msg_seq?: number;
  // info markdown 内容
  markdown?: { content: string };
}

// info 被 mock 的 net.fetch
const fetchMock = net.fetch as unknown as jest.Mock;

// info 默认 fetch 响应：token 接口返回凭据，消息接口返回回执 ID
function installFetchMock(): void {
  fetchMock.mockImplementation(async (url: string) => {
    if (String(url).includes('getAppAccessToken')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'test-token', expires_in: 7200 }),
        text: async () => '',
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: 'qq-out-1' }),
      text: async () => '',
    };
  });
}

// info 从 fetch 调用中提取已发送的消息体
function readSentBodies(): SentBody[] {
  return (fetchMock.mock.calls as [string, { body?: string }][])
    .filter(([url]) => String(url).includes('/messages'))
    .map(([, options]) => JSON.parse(String(options?.body ?? '{}')) as SentBody);
}

// info 构造入站 QQ 消息原始帧
function makeInbound(messageId: string): Record<string, unknown> {
  return {
    id: messageId,
    author: { id: 'u1', user_openid: 'openid-1' },
    content: '你好',
    timestamp: '2026-11-03T00:00:00Z',
  };
}

describe('QqAdapter 首段被动回复字段', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    installFetchMock();
  });

  it('首段携带 msg_id 与 msg_seq（从 1 开始）', async () => {
    const adapter = new QqAdapter();
    await adapter.parseInbound(makeInbound('msg-1'));

    const result = await adapter.send({
      channelType: 'qq',
      externalChatId: 'c2c:openid-1',
      replyToMessageId: 'msg-1',
      content: { type: 'text', text: '收到' },
      isStreaming: false,
    });

    expect(result.externalMessageId).toBe('qq-out-1');
    const bodies = readSentBodies();
    expect(bodies).toHaveLength(1);
    expect(bodies[0].msg_id).toBe('msg-1');
    expect(bodies[0].msg_seq).toBe(1);
  });

  it('多段发送仅首段携带被动回复字段，且切分不丢字', async () => {
    const adapter = new QqAdapter();
    await adapter.parseInbound(makeInbound('msg-2'));

    const text = 'x'.repeat(QQ_SPLIT_LIMIT + 200);
    const result = await adapter.send({
      channelType: 'qq',
      externalChatId: 'c2c:openid-1',
      replyToMessageId: 'msg-2',
      content: { type: 'text', text },
      isStreaming: false,
    });

    expect(result.externalMessageId).toBe('qq-out-1');
    const bodies = readSentBodies();
    expect(bodies.length).toBeGreaterThan(1);
    expect(bodies[0].msg_id).toBe('msg-2');
    expect(bodies[0].msg_seq).toBe(1);
    for (const body of bodies.slice(1)) {
      expect(body.msg_id).toBeUndefined();
      expect(body.msg_seq).toBeUndefined();
    }
    const merged = bodies.map((body) => body.markdown?.content ?? '').join('');
    expect(merged).toBe(text);
  });
});
