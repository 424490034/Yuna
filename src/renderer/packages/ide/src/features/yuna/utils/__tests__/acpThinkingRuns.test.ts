// 思考 run 合并测试：相邻思考块合并为单一展示 run、计时按分片求和不拆卡

import type { AcpLiveBlock } from '../../../../../../agent-chat/src/utils/acpStreamAdapter';
import { groupAcpThinkingRuns } from '../../../../../../agent-chat/src/utils/acpThinkingRuns';

/** 构造思考块 */
function think(id: string, text: string, startedAt: number, endedAt?: number): AcpLiveBlock {
  return { id, type: 'thinking', text, startedAt, ...(endedAt !== undefined ? { endedAt } : {}) };
}

/** 构造正文块 */
function text(id: string, value: string): AcpLiveBlock {
  return { id, type: 'text', text: value };
}

describe('groupAcpThinkingRuns', () => {
  it('相邻思考块合并为同一 run，计时求和、取首块 id 作稳定键', () => {
    const blocks: AcpLiveBlock[] = [
      think('t1', '第一段', 1000, 3000),
      think('t2', '第二段', 3000, 7000),
    ];
    const items = groupAcpThinkingRuns(blocks, 10_000);
    expect(items).toHaveLength(1);
    const item = items[0]!;
    expect(item.type).toBe('thinking');
    if (item.type !== 'thinking') {
      return;
    }
    expect(item.run.key).toBe('t1');
    expect(item.run.phase).toBe('done');
    // info 计时取各分片时长之和（2s + 4s），非首末跨度
    expect(item.run.elapsedSeconds).toBe(6);
    expect(item.run.chunks.map((chunk) => chunk.text)).toEqual(['第一段', '第二段']);
  });

  it('末块未闭合时 phase=thinking，计时把进行中分片按 now 计入', () => {
    const blocks: AcpLiveBlock[] = [
      think('t1', '已完成', 1000, 3000),
      think('t2', '进行中', 3000),
    ];
    const items = groupAcpThinkingRuns(blocks, 8000);
    const item = items[0]!;
    expect(item.type).toBe('thinking');
    if (item.type !== 'thinking') {
      return;
    }
    expect(item.run.phase).toBe('thinking');
    // info 2s（闭合）+ 5s（进行中 3000→8000）
    expect(item.run.elapsedSeconds).toBe(7);
  });

  it('被正文块打断时切分为两个 run', () => {
    const blocks: AcpLiveBlock[] = [
      think('t1', '思考一', 1000, 2000),
      text('x1', '答案'),
      think('t2', '思考二', 3000, 4000),
    ];
    const items = groupAcpThinkingRuns(blocks, 5000);
    expect(items.map((item) => item.type)).toEqual(['thinking', 'block', 'thinking']);
    expect(items[1]).toMatchObject({ type: 'block', block: { type: 'text', text: '答案' } });
  });

  it('被工具块打断时切分，非思考块原样保留', () => {
    const tool: AcpLiveBlock = {
      id: 'tool1',
      type: 'tool',
      toolCallId: 'c1',
      title: 'read',
      toolKind: 'read',
      status: 'completed',
    };
    const blocks: AcpLiveBlock[] = [think('t1', '思考', 1000, 2000), tool];
    const items = groupAcpThinkingRuns(blocks, 3000);
    expect(items).toHaveLength(2);
    expect(items[0]!.type).toBe('thinking');
    expect(items[1]).toMatchObject({ type: 'block' });
  });

  it('无思考块时仅输出原样块', () => {
    const blocks: AcpLiveBlock[] = [text('x1', 'a'), text('x2', 'b')];
    const items = groupAcpThinkingRuns(blocks, 0);
    expect(items.every((item) => item.type === 'block')).toBe(true);
    expect(items).toHaveLength(2);
  });
});
