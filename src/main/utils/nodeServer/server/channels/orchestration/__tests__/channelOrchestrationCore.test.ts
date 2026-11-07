/**
 * channelOrchestrationCore 测试 — 覆盖状态机、等待策略、候选选择与结果提取。
 */

import {
  buildChannelTaskPrompt,
  buildMessagePreview,
  canTransitionTaskStatus,
  isOrchestrationChatKind,
  isTerminalTaskStatus,
  matchThreadCandidates,
  normalizeWaitSeconds,
  pickNewAssistantReply,
  sanitizeRecentMessages,
  type OrchestrationThreadSummary,
  type ChannelOrchestrationTaskStatus,
} from '../channelOrchestrationCore';

/** 构造线程摘要 */
function thread(
  threadId: string,
  title: string,
  updatedAt = 1,
): OrchestrationThreadSummary {
  return { threadId, title, updatedAt, running: false };
}

describe('任务状态机', () => {
  it('允许 queued/running 进入终态', () => {
    expect(canTransitionTaskStatus('queued', 'running')).toBe(true);
    expect(canTransitionTaskStatus('running', 'completed')).toBe(true);
    expect(canTransitionTaskStatus('running', 'failed')).toBe(true);
    expect(canTransitionTaskStatus('running', 'canceled')).toBe(true);
    expect(canTransitionTaskStatus('running', 'interrupted')).toBe(true);
  });

  it('终态不可回退', () => {
    const terminals: ChannelOrchestrationTaskStatus[] = [
      'completed',
      'failed',
      'timed_out',
      'canceled',
      'interrupted',
    ];
    for (const status of terminals) {
      expect(isTerminalTaskStatus(status)).toBe(true);
      expect(canTransitionTaskStatus(status, 'running')).toBe(false);
    }
  });

  it('同态幂等', () => {
    expect(canTransitionTaskStatus('running', 'running')).toBe(true);
  });
});

describe('normalizeWaitSeconds', () => {
  it('默认 30，裁剪 0~300', () => {
    expect(normalizeWaitSeconds(undefined)).toBe(30);
    expect(normalizeWaitSeconds(-1)).toBe(0);
    expect(normalizeWaitSeconds(0)).toBe(0);
    expect(normalizeWaitSeconds(31)).toBe(31);
    expect(normalizeWaitSeconds(9999)).toBe(300);
  });

  it('非法值回退默认', () => {
    expect(normalizeWaitSeconds('abc')).toBe(30);
    expect(normalizeWaitSeconds(Number.NaN)).toBe(30);
  });
});

describe('matchThreadCandidates', () => {
  const threads = [
    thread('t1', '登录页修复'),
    thread('t2', '登录页联调'),
    thread('t3', '支付改造'),
  ];

  it('精确标题唯一命中', () => {
    expect(matchThreadCandidates(threads, '登录页修复')).toEqual({
      kind: 'exact',
      matches: [threads[0]],
    });
  });

  it('唯一模糊命中', () => {
    expect(matchThreadCandidates(threads, '支付')).toEqual({
      kind: 'unique',
      matches: [threads[2]],
    });
  });

  it('多候选返回 multiple', () => {
    const result = matchThreadCandidates(threads, '登录页');
    expect(result.kind).toBe('multiple');
    expect(result.matches).toHaveLength(2);
  });

  it('无候选返回 none', () => {
    expect(matchThreadCandidates(threads, '不存在')).toEqual({
      kind: 'none',
      matches: [],
    });
  });
});

describe('buildChannelTaskPrompt', () => {
  it('包含渠道来源与正文', () => {
    const text = buildChannelTaskPrompt({
      channelType: 'qq',
      senderName: 'Sir',
      senderId: 'u-1',
      text: '继续推进登录页',
    });
    expect(text).toContain('[渠道任务: qq / 私聊 / Sir]');
    expect(text).toContain('继续推进登录页');
    expect(text).toContain('不是用户本人直接输入');
  });

  it('截断超长正文', () => {
    const text = buildChannelTaskPrompt({
      channelType: 'qq',
      senderId: 'u-1',
      text: 'x'.repeat(1000),
      maxChars: 200,
    });
    expect(text.endsWith('x'.repeat(200))).toBe(true);
  });
});

describe('结果与消息裁剪', () => {
  it('只取基线之后的新 assistant 正文', () => {
    const messages = [
      { id: 'm1', role: 'assistant', content: '旧回复' },
      { id: 'm2', role: 'user', content: '任务' },
      { id: 'm3', role: 'assistant', content: '新回复' },
    ];
    expect(pickNewAssistantReply(messages, 2)).toBe('新回复');
  });

  it('无新增 assistant 返回空串', () => {
    const messages = [
      { id: 'm1', role: 'assistant', content: '旧回复' },
      { id: 'm2', role: 'user', content: '任务' },
    ];
    expect(pickNewAssistantReply(messages, 2)).toBe('');
  });

  it('忽略空正文', () => {
    const messages = [
      { id: 'm1', role: 'assistant', content: '旧回复' },
      { id: 'm2', role: 'assistant', content: '   ' },
    ];
    expect(pickNewAssistantReply(messages, 1)).toBe('');
  });

  it('最近消息裁剪为 user/assistant 并限制长度', () => {
    const messages = [
      { id: 'm1', role: 'user', content: '第一句' },
      { id: 'm2', role: 'tool', content: '工具结果' },
      { id: 'm3', role: 'assistant', content: 'x'.repeat(10) },
    ];
    expect(sanitizeRecentMessages(messages, 10, 5)).toEqual([
      { id: 'm1', role: 'user', content: '第一句' },
      { id: 'm3', role: 'assistant', content: 'xxxxx' },
    ]);
  });

  it('预览压缩空白并截断', () => {
    expect(buildMessagePreview('a   b\n c', 8)).toBe('a b c');
    expect(buildMessagePreview('abcdefghij', 5)).toBe('abcd…');
  });
});

describe('isOrchestrationChatKind', () => {
  it('仅 direct 允许', () => {
    expect(isOrchestrationChatKind('direct')).toBe(true);
    expect(isOrchestrationChatKind('group')).toBe(false);
    expect(isOrchestrationChatKind('channel')).toBe(false);
    expect(isOrchestrationChatKind('unknown')).toBe(false);
  });
});
