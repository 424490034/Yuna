/** DSH 队列动作的原子校验与元数据保真回归。 */
import type { IdeChatQueueItem } from '../ideChatQueue';
import { applyIdeChatQueueAction } from '../ideChatQueueActions';

function entry(overrides: Partial<IdeChatQueueItem> = {}): IdeChatQueueItem {
  return {
    id: 'queued-1', createdAt: 42, status: 'queued', text: '原内容',
    parts: [{ kind: 'text', text: '原内容' }], dshRequestId: 'request-1', ...overrides,
  };
}

describe('applyIdeChatQueueAction', () => {
  it('edit 原位替换文本并保留身份、时间、来源关联', () => {
    const input = [entry()];
    const result = applyIdeChatQueueAction(input, 'queued-1', {
      kind: 'edit', content: [{ type: 'text', text: '新内容' }],
    }, false);
    expect(result).toMatchObject({ ok: true, item: {
      id: 'queued-1', createdAt: 42, dshRequestId: 'request-1', text: '新内容',
      parts: [{ kind: 'text', text: '新内容' }],
    } });
    expect(input[0]?.text).toBe('原内容');
  });

  it.each([
    [[], false, 'gateway/bad-request'],
    [[{ type: 'text', text: ' \n\t' }], false, 'gateway/bad-request'],
    [[{ type: 'image' }], false, 'session/attachment-invalid'],
  ] as const)('非法 edit 内容不修改队列', (content, running, code) => {
    const input = [entry()];
    const result = applyIdeChatQueueAction(input, 'queued-1', { kind: 'edit', content } as never, running);
    expect(result).toEqual({ ok: false, code });
    expect(input[0]?.text).toBe('原内容');
  });

  it('remove 仅删除仍为 queued 的项', () => {
    expect(applyIdeChatQueueAction([entry()], 'queued-1', { kind: 'remove' }, false))
      .toMatchObject({ ok: true, list: [], item: { id: 'queued-1' } });
    expect(applyIdeChatQueueAction([entry({ status: 'dispatching' })], 'queued-1', { kind: 'remove' }, false))
      .toEqual({ ok: false, code: 'session/queue-item-not-found' });
  });

  it('steer 仅在运行中时移出并保留完整载荷', () => {
    const input = [entry({ parts: [{ kind: 'image_ref', relPath: 'a.png' }] })];
    expect(applyIdeChatQueueAction(input, 'queued-1', { kind: 'steer' }, false))
      .toEqual({ ok: false, code: 'session/steer-unavailable' });
    const result = applyIdeChatQueueAction(input, 'queued-1', { kind: 'steer' }, true);
    expect(result).toMatchObject({ ok: true, list: [], item: { parts: [{ kind: 'image_ref', relPath: 'a.png' }] } });
    expect(input).toHaveLength(1);
  });
});
