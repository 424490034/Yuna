/**
 * @jest-environment node
 */
// info contextCompressor 裁剪边界与超窗兜底：保留区首条恒 user、单条硬顶、合法压缩切点

import type { ModelMessage } from 'ai';
import {
  alignTrimStartToUserBoundary,
  decideCompression,
  trimMessagesByTokens,
} from '../contextCompressor';

/** 构造文本消息 */
function msg(role: 'system' | 'user' | 'assistant' | 'tool', content: string): ModelMessage {
  return { role, content } as ModelMessage;
}

describe('alignTrimStartToUserBoundary', () => {
  it('跳过保留区最前的 assistant/tool，保留 system 前缀', () => {
    const messages: ModelMessage[] = [
      msg('system', 'summary'),
      msg('assistant', 'a1'),
      msg('tool', 't1'),
      msg('user', 'u1'),
      msg('assistant', 'a2'),
    ];
    const aligned = alignTrimStartToUserBoundary(messages);
    expect(aligned.map((m) => m.role)).toEqual(['system', 'user', 'assistant']);
    expect(aligned[1].content).toBe('u1');
  });

  it('已是 user 边界时原样返回', () => {
    const messages: ModelMessage[] = [msg('user', 'u1'), msg('assistant', 'a1')];
    expect(alignTrimStartToUserBoundary(messages)).toBe(messages);
  });
});

describe('trimMessagesByTokens 超窗兜底', () => {
  it('超窗时允许低于期望保留轮次，且保留区首条恒为 user', () => {
    const messages: ModelMessage[] = [];
    for (let i = 0; i < 12; i += 1) {
      messages.push(msg(i % 2 === 0 ? 'user' : 'assistant', `m${i}-${'x'.repeat(200)}`));
    }
    // info 以最后一条 assistant 结尾：裁剪后必须回退到最近的 user 边界
    const result = trimMessagesByTokens(messages, 120, 3);
    const firstNonSystem = result.messages.find((m) => m.role !== 'system');
    expect(firstNonSystem?.role).toBe('user');
    expect(result.messages.length).toBeLessThan(messages.length);
  });

  it('单条超大消息按硬顶截断，不再强制保留 6 条导致超窗', () => {
    const huge = 'H'.repeat(50_000);
    const messages: ModelMessage[] = [
      msg('user', huge),
      msg('assistant', huge),
      msg('user', huge),
      msg('assistant', huge),
    ];
    const result = trimMessagesByTokens(messages, 100, 3);
    expect(result.estimatedTokens).toBeLessThanOrEqual(100);
    const first = result.messages[0];
    expect(typeof first.content === 'string' ? first.content.length : 0).toBeLessThan(huge.length);
  });

  it('未超窗时不做消息裁剪', () => {
    const messages: ModelMessage[] = [msg('user', 'u1'), msg('assistant', 'a1')];
    const result = trimMessagesByTokens(messages, 10_000, 3);
    expect(result.trimmedCount).toBe(0);
    expect(result.messages).toHaveLength(2);
  });
});

describe('decideCompression 合法切点', () => {
  it('摘要保留区起点落在 user 边界', () => {
    const messages: ModelMessage[] = [
      msg('user', 'u1'),
      msg('assistant', 'a1'),
      msg('tool', 't1'),
      msg('assistant', 'a2'),
      msg('user', 'u2'),
      msg('assistant', 'a3'),
      msg('user', 'u3'),
      msg('assistant', 'a4'),
      msg('user', 'u4'),
      msg('assistant', 'a5'),
    ];
    const decision = decideCompression(messages, '', '', {
      contextWindow: 10,
    });
    expect(decision.shouldCompact).toBe(true);
    const endIndex = decision.compactRange?.endIndex ?? -1;
    expect(messages[endIndex + 1]?.role).toBe('user');
  });
});
