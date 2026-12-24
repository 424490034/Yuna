/** DSH action-card 会话投影回归。 */
import type { DshSessionEvent } from '../../../../../../../agent-chat/src/vendor/shared/ide/dshSessionEventTypes';
import { foldDshActionCards } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshActionCardProjection';

function event(type: string, seq: number, data: DshSessionEvent['data'], extra: Partial<DshSessionEvent> = {}): DshSessionEvent {
  return { type, seq, time: seq, data, ...extra };
}

describe('foldDshActionCards', () => {
  it('用助手消息 id 作为卡片 id，并允许下一个 turn 产生新卡片', () => {
    const fields = { action: 'enable', title: 'Enable', brief: 'Turn on', details: {} };
    const view = foldDshActionCards([
      event('assistant/message', 1, {
        turn: 1,
        message: { id: 'message-one', content: [{ type: 'text', text: '```action-card\n' + JSON.stringify(fields) + '\n```' }] },
      }),
      event('assistant/message', 2, {
        turn: 1,
        message: { id: 'message-two', content: [{ type: 'text', text: '```action-card\n' + JSON.stringify({ ...fields, title: 'Ignored' }) + '\n```' }] },
      }),
      event('assistant/message', 3, {
        turn: 2,
        message: { id: 'message-three', content: [{ type: 'text', text: '```action-card\n' + JSON.stringify({ ...fields, title: 'Next' }) + '\n```' }] },
      }),
    ]);
    expect(Object.keys(view.proposals)).toEqual(['message-one', 'message-three']);
    expect(view.proposals['message-one']?.cardId).toBe('message-one');
    expect(view.proposals['message-three']?.turn).toBe(2);
  });

  it('中断消息不产生卡片，decision 覆盖旧决策并兼容旧 plugin record', () => {
    const fields = { action: 'enable', title: 'Enable', brief: 'Turn on', details: {} };
    const text = '```action-card\n' + JSON.stringify(fields) + '\n```';
    const view = foldDshActionCards([
      event('assistant/message', 1, { turn: 1, interrupted: true, message: { id: 'bad', content: [{ type: 'text', text }] } }),
      event('assistant/message', 2, { turn: 2, message: { id: 'card', content: [{ type: 'text', text }] } }),
      event('action-cards/decision', 3, { cardId: 'card', action: 'enable', phase: 'running' }),
      event('plugin:action-cards/decision', 4, { cardId: 'card', action: 'enable', phase: 'done' }, { ignorable: true }),
      event('action-cards/decision', 5, { cardId: '', action: 'enable', phase: 'bad' }),
      event('action-cards/decision', 6, { cardId: 'card', action: 'enable', phase: 'corrupt', extra: true }),
    ]);
    expect(view.proposals.bad).toBeUndefined();
    expect(view.decisions.card).toEqual({ cardId: 'card', action: 'enable', phase: 'done' });
  });
});
