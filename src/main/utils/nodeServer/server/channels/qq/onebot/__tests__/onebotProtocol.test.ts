// src/main/utils/nodeServer/server/channels/qq/onebot/__tests__/onebotProtocol.test.ts
// info OneBot v11 协议编解码纯核心测试：帧判别、文本提取、@ 占位、动作序列化

import {
  buildActionPayload,
  buildMentionUserIdSegment,
  extractImageSegments,
  extractPlainText,
  isActionResponse,
  isEventFrame,
  parseWsFrame,
  type OneBotEventFrame,
  type OneBotMessageSegment,
} from '../onebotProtocol';

// info 构造群文本消息事件帧
function makeGroupTextFrame(text: string, extra: Partial<OneBotEventFrame> = {}): OneBotEventFrame {
  return {
    post_type: 'message',
    message_type: 'group',
    message_id: 1001,
    user_id: 12345,
    group_id: 67890,
    message: [{ type: 'text', data: { text } }],
    raw_message: text,
    sender: { nickname: '小明', card: '群名片', user_id: 12345 },
    time: 1700000000,
    ...extra,
  };
}

describe('parseWsFrame 帧判别', () => {
  it('无效 JSON 返回 null', () => {
    expect(parseWsFrame('not-json')).toBeNull();
  });

  it('事件帧按 post_type 识别', () => {
    const frame = parseWsFrame(JSON.stringify(makeGroupTextFrame('你好')));
    expect(frame).not.toBeNull();
    expect(isEventFrame(frame)).toBe(true);
  });

  it('动作回包按 retcode 识别且非事件', () => {
    const frame = parseWsFrame(JSON.stringify({ status: 'ok', retcode: 0, data: { message_id: 9 }, echo: 'e1' }));
    expect(frame).not.toBeNull();
    expect(isEventFrame(frame)).toBe(false);
    expect(isActionResponse(frame)).toBe(true);
  });

  it('心跳元事件识别为事件帧', () => {
    const frame = parseWsFrame(JSON.stringify({ post_type: 'meta_event', meta_event_type: 'heartbeat', time: 1, self_id: 1 }));
    expect(frame).not.toBeNull();
    expect(isEventFrame(frame)).toBe(true);
  });
});

describe('extractPlainText', () => {
  it('纯文本段直接提取', () => {
    expect(extractPlainText(makeGroupTextFrame('早上好'))).toBe('早上好');
  });

  it('字符串 message 按原文提取', () => {
    expect(extractPlainText(makeGroupTextFrame('hi', { message: 'raw string msg' }))).toBe('raw string msg');
  });

  it('at 段转为 @QQ号 占位且剔除纯 @ 空文本', () => {
    const frame = makeGroupTextFrame('', {
      message: [
        { type: 'at', data: { qq: 12345 } },
        { type: 'text', data: { text: ' 今天天气如何' } },
      ],
    });
    expect(extractPlainText(frame)).toContain('@12345');
    expect(extractPlainText(frame)).toContain('今天天气如何');
  });

  it('image/face 段被忽略不产生噪声', () => {
    const frame = makeGroupTextFrame('', {
      message: [
        { type: 'image', data: { url: 'http://x/p.png' } },
        { type: 'face', data: { id: 1 } },
        { type: 'text', data: { text: '看这张图' } },
      ],
    });
    expect(extractPlainText(frame)).toBe('看这张图');
  });

  it('空消息返回空串', () => {
    expect(extractPlainText(makeGroupTextFrame('', { message: [] }))).toBe('');
  });

  it('畸形 at 段（缺 data 或 data 为 null）不抛异常', () => {
    // info 模拟协议端返回的畸形帧：at 段缺失 data 字段或 data 为 null（双段断言绕过非空类型声明）
    const malformedSegments: OneBotMessageSegment[] = [
      { type: 'at' } as unknown as OneBotMessageSegment,
      { type: 'at', data: null } as unknown as OneBotMessageSegment,
    ];
    const frame = makeGroupTextFrame('', { message: malformedSegments });
    expect(() => extractPlainText(frame)).not.toThrow();
  });
});

describe('extractImageSegments', () => {
  it('提取 image 段 url 与 file', () => {
    const frame = makeGroupTextFrame('', {
      message: [
        { type: 'image', data: { url: 'http://x/a.png', file: 'a.png' } },
        { type: 'text', data: { text: '图' } },
      ],
    });
    expect(extractImageSegments(frame)).toEqual([{ url: 'http://x/a.png', file: 'a.png' }]);
  });

  it('无 image 段返回空数组', () => {
    expect(extractImageSegments(makeGroupTextFrame('纯文本'))).toEqual([]);
  });
});

describe('buildActionPayload / buildMentionUserIdSegment', () => {
  it('动作帧含 action/params/echo 三字段', () => {
    const payload = JSON.parse(buildActionPayload('send_group_msg', { group_id: 1, message: [] }, 'echo-1'));
    expect(payload.action).toBe('send_group_msg');
    expect(payload.params).toEqual({ group_id: 1, message: [] });
    expect(payload.echo).toBe('echo-1');
  });

  it('@ 段类型为 at 且携带 qq 参数', () => {
    expect(buildMentionUserIdSegment('12345')).toEqual({ type: 'at', data: { qq: '12345' } });
  });
});
