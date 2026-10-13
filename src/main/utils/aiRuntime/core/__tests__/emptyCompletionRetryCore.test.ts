/**
 * @jest-environment node
 */
// info emptyCompletionRetryCore 单元测试：可见内容判据、意义事件、空完成重试判据
import {
  MAX_EMPTY_COMPLETION_RETRIES,
  PreOutputEventBuffer,
  emptyCompletionBackoffMs,
  hasVisibleAssistantContent,
  isMeaningfulCompletionEvent,
  shouldRetryEmptyCompletion,
  type AssistantMessageLike,
} from '../emptyCompletionRetryCore';

describe('hasVisibleAssistantContent', () => {
  it('图片 / 工具调用 / 非空白文本视为有内容', () => {
    expect(hasVisibleAssistantContent({ content: [{ type: 'image' }] })).toBe(true);
    expect(hasVisibleAssistantContent({ content: [{ type: 'toolCall' }] })).toBe(true);
    expect(hasVisibleAssistantContent({ content: [{ type: 'text', text: 'hi' }] })).toBe(true);
  });

  it('空 / 纯空白 / 仅思考视为无内容', () => {
    expect(hasVisibleAssistantContent({ content: [] })).toBe(false);
    expect(hasVisibleAssistantContent({ content: [{ type: 'text', text: '   ' }] })).toBe(false);
    expect(hasVisibleAssistantContent({ content: [{ type: 'thinking' }] })).toBe(false);
  });
});

describe('isMeaningfulCompletionEvent', () => {
  it('非空增量提交；空增量不提交', () => {
    expect(isMeaningfulCompletionEvent({ type: 'text_delta', delta: 'a' })).toBe(true);
    expect(isMeaningfulCompletionEvent({ type: 'thinking_delta', delta: '' })).toBe(false);
    expect(isMeaningfulCompletionEvent({ type: 'toolcall_delta', delta: '{}' })).toBe(true);
  });

  it('toolcall_start / toolcall_end 不提交（无参数数据）', () => {
    expect(isMeaningfulCompletionEvent({ type: 'toolcall_start' })).toBe(false);
    expect(isMeaningfulCompletionEvent({ type: 'toolcall_end' })).toBe(false);
  });

  it('image_end 提交；空 text_end 不提交', () => {
    expect(isMeaningfulCompletionEvent({ type: 'image_end' })).toBe(true);
    expect(isMeaningfulCompletionEvent({ type: 'text_end', content: '' })).toBe(false);
    expect(isMeaningfulCompletionEvent({ type: 'text_end', content: 'x' })).toBe(true);
  });
});

describe('shouldRetryEmptyCompletion', () => {
  const emptyStop: AssistantMessageLike = { content: [], stopReason: 'stop', usage: { output: 0 } };

  it('未提交 + 空 stop + output<=1 触发重试', () => {
    expect(shouldRetryEmptyCompletion({ committed: false, completedMessage: emptyStop, attempts: 0 })).toBe(true);
  });

  it('上限 2 次后不再重试', () => {
    expect(shouldRetryEmptyCompletion({ committed: false, completedMessage: emptyStop, attempts: MAX_EMPTY_COMPLETION_RETRIES })).toBe(false);
  });

  it('已提交 / 显式接受空响应 / pause_turn / compaction 不重试', () => {
    expect(shouldRetryEmptyCompletion({ committed: true, completedMessage: emptyStop, attempts: 0 })).toBe(false);
    expect(shouldRetryEmptyCompletion({ committed: false, completedMessage: emptyStop, attempts: 0, acceptEmptyResponse: true })).toBe(false);
    expect(shouldRetryEmptyCompletion({ committed: false, completedMessage: { ...emptyStop, stopDetails: { type: 'pause_turn' } }, attempts: 0 })).toBe(false);
    expect(shouldRetryEmptyCompletion({ committed: false, completedMessage: { ...emptyStop, stopDetails: { type: 'compaction' } }, attempts: 0 })).toBe(false);
  });

  it('有可见内容 / 高 output / 非 stop 不重试', () => {
    expect(shouldRetryEmptyCompletion({ committed: false, completedMessage: { content: [{ type: 'text', text: 'hi' }], stopReason: 'stop', usage: { output: 1 } }, attempts: 0 })).toBe(false);
    expect(shouldRetryEmptyCompletion({ committed: false, completedMessage: { content: [], stopReason: 'stop', usage: { output: 5 } }, attempts: 0 })).toBe(false);
    expect(shouldRetryEmptyCompletion({ committed: false, completedMessage: { content: [], stopReason: 'length', usage: { output: 0 } }, attempts: 0 })).toBe(false);
  });
});

describe('emptyCompletionBackoffMs / PreOutputEventBuffer', () => {
  it('退避按 2^n 递增', () => {
    expect(emptyCompletionBackoffMs(0)).toBe(500);
    expect(emptyCompletionBackoffMs(1)).toBe(1000);
  });

  it('缓冲器 drain 取出并清空、discard 丢弃', () => {
    const buffer = new PreOutputEventBuffer<string>();
    buffer.pushIfUncommitted('a');
    buffer.pushIfUncommitted('b');
    expect(buffer.size).toBe(2);
    expect(buffer.drain()).toEqual(['a', 'b']);
    expect(buffer.size).toBe(0);
    buffer.pushIfUncommitted('c');
    buffer.discard();
    expect(buffer.drain()).toEqual([]);
  });
});
