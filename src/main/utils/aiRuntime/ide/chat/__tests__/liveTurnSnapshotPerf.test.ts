/**
 * 实时轮次快照性能与边界回归：片段快照物化隔离、工具大载荷截断。
 */
import {
  appendLiveTurnFragment,
  createLiveTurnAccumulator,
  snapshotLiveTurn,
  toLiveTurnFragment,
  LIVE_TURN_TOOL_TEXT_CAP,
} from '../liveTurnSnapshotCore';

describe('liveTurnSnapshotCore 快照物化与截断', () => {
  it('快照片段为物化副本，后续追加不篡改已读取快照', () => {
    const state = createLiveTurnAccumulator('t1', 100, 100);
    appendLiveTurnFragment(state, { type: 'delta', text: 'a' }, 110);
    const first = snapshotLiveTurn(state);
    appendLiveTurnFragment(state, { type: 'delta', text: 'b' }, 120);

    expect(first.text).toBe('a');
    expect(first.fragments).toEqual([{ type: 'delta', text: 'a' }]);
    expect(Object.keys(first.fragments[0] ?? {}).sort()).toEqual(['text', 'type']);
    expect(snapshotLiveTurn(state).fragments).toEqual([{ type: 'delta', text: 'ab' }]);
  });

  it('工具结果与参数超长时截断并保留头部', () => {
    const big = `${'HEAD'}${'x'.repeat(LIVE_TURN_TOOL_TEXT_CAP + 500)}`;
    const result = toLiveTurnFragment({
      threadId: 't1',
      type: 'tool_result',
      name: 'read_file',
      result: big,
      success: true,
      toolCallId: 'c1',
    });
    expect(result?.type).toBe('tool_result');
    if (result?.type === 'tool_result') {
      expect(result.result.startsWith('HEAD')).toBe(true);
      expect(result.result.length).toBeLessThanOrEqual(LIVE_TURN_TOOL_TEXT_CAP + 32);
    }

    const call = toLiveTurnFragment({
      threadId: 't1',
      type: 'tool_call',
      name: 'write_file',
      args: big,
      toolCallId: 'c2',
    });
    expect(call?.type).toBe('tool_call');
    if (call?.type === 'tool_call') {
      expect(call.args.startsWith('HEAD')).toBe(true);
      expect(call.args.length).toBeLessThanOrEqual(LIVE_TURN_TOOL_TEXT_CAP + 32);
    }

    const delta = toLiveTurnFragment({
      threadId: 't1',
      type: 'tool_input_delta',
      name: 'write_file',
      partialJson: big,
      index: 0,
    });
    if (delta?.type === 'tool_input_delta') {
      expect(delta.partialJson.length).toBeLessThanOrEqual(LIVE_TURN_TOOL_TEXT_CAP + 32);
    } else {
      throw new Error('expected tool_input_delta');
    }
  });

  it('超长工具渲染细节事件被丢弃，不进入快照', () => {
    const huge = {
      read: {
        path: 'a.ts',
        content: 'y'.repeat(LIVE_TURN_TOOL_TEXT_CAP * 2),
      },
    };
    expect(
      toLiveTurnFragment({
        threadId: 't1',
        type: 'tool_render_details',
        toolCallId: 'c1',
        details: huge,
      }),
    ).toBeNull();
  });
});
