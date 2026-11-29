/**
 * 共享契约扩展单测：speaker 字段 / moderator-fallback 事件 / isDiscussionEvent 守卫
 *
 * @jest-environment node
 */
import { isDiscussionEvent } from '../../../../../../../shared/ide/discussionSettings';

/** 新事件可被守卫放行 */
test('isDiscussionEvent 放行 moderator-fallback', () => {
  expect(isDiscussionEvent({ type: 'moderator-fallback', message: '分析失败，回退直答' })).toBe(true);
});

/** agent-working 事件携带可选 speaker（TS 类型层校验，运行时确认字段透传） */
test('agent-working 事件 speaker 载荷', () => {
  const evt = {
    type: 'agent-working',
    toolName: 'webSearch',
    speaker: { id: 'e1', name: '前端专家', roleType: 'frontend' },
  };
  expect(isDiscussionEvent(evt)).toBe(true);
});

/** 既有事件类型不受扩展影响（回归守卫） */
test('既有事件类型仍被放行', () => {
  expect(isDiscussionEvent({ type: 'error', code: 'x', message: 'y' })).toBe(true);
  expect(isDiscussionEvent({ type: 'message', message: { id: 'a', role: 'assistant', kind: 'text', text: 't' } })).toBe(true);
});

/** moderator-roster 状态事件被放行 */
test('isDiscussionEvent 放行 moderator-roster', () => {
  expect(
    isDiscussionEvent({
      type: 'moderator-roster',
      participants: [
        { speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'analyzing' },
        { speaker: { id: 'e1', name: '前端专家', roleType: 'frontend' }, status: 'thinking' },
      ],
    }),
  ).toBe(true);
});

/** 非法 type 仍被拒绝 */
test('非法 type 仍被拒绝', () => {
  expect(isDiscussionEvent({ type: 'unknown-type' })).toBe(false);
});
