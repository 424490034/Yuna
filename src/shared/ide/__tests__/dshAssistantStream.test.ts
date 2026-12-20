/** DSH 助手流无损压缩与持久边界校验测试。 */
import {
  DshAssistantStreamAccumulator,
  parseDshAssistantStream,
  parseDshAssistantStreamRecord,
} from '../dshAssistantStream';
import type { DshStreamChunk } from '../dshAssistantStreamTypes';

/** 推入一组文本增量并返回快照。 */
function textSnapshot(): ReturnType<DshAssistantStreamAccumulator['snapshot']> {
  const accumulator = new DshAssistantStreamAccumulator();
  accumulator.push({ time: 100, chunk: { type: 'text-delta', index: 0, text: 'a' } });
  accumulator.push({ time: 103, chunk: { type: 'text-delta', index: 0, text: 'b' } });
  accumulator.push({ time: 108, chunk: { type: 'text-delta', index: 1, text: 'c' } });
  return accumulator.snapshot();
}

describe('DSH assistant stream accumulator', () => {
  it('只合并相邻、同索引且时间差安全的文本增量', () => {
    const snapshot = textSnapshot();
    expect(snapshot).toEqual([
      { type: 'text-chunks', time0: 100, index: 0, dt: [3], texts: ['a', 'b'] },
      { type: 'text-chunks', time0: 108, index: 1, dt: [], texts: ['c'] },
    ]);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot[0])).toBe(true);
  });

  it('时间差不可安全表示时新开记录', () => {
    const accumulator = new DshAssistantStreamAccumulator();
    accumulator.push({ time: -Number.MAX_SAFE_INTEGER, chunk: { type: 'reasoning-delta', index: 0, text: 'a' } });
    accumulator.push({ time: Number.MAX_SAFE_INTEGER, chunk: { type: 'reasoning-delta', index: 0, text: 'b' } });
    expect(accumulator.snapshot()).toHaveLength(2);
  });

  it('工具增量严格区分 name 缺省、出现和值变化', () => {
    const accumulator = new DshAssistantStreamAccumulator();
    accumulator.push({ time: 10, chunk: { type: 'tool-call-delta', index: 2, id: 'c1', argumentsDelta: '{' } });
    accumulator.push({ time: 11, chunk: { type: 'tool-call-delta', index: 2, id: 'c1', name: 'read', argumentsDelta: '"x"' } });
    accumulator.push({ time: 12, chunk: { type: 'tool-call-delta', index: 2, id: 'c1', name: 'write', argumentsDelta: ':' } });
    expect(accumulator.snapshot()).toMatchObject([
      { type: 'tool-call-chunks', args: ['{'] },
      { type: 'tool-call-chunks', name: 'read', args: ['"x"'] },
      { type: 'tool-call-chunks', name: 'write', args: [':'] },
    ]);
    expect(Object.hasOwn(accumulator.snapshot()[0] as object, 'name')).toBe(false);
  });

  it('空工具标识或空名称保留为原始块', () => {
    const accumulator = new DshAssistantStreamAccumulator();
    const chunks: DshStreamChunk[] = [
      { type: 'tool-call-delta', index: 0, id: '', name: 'read', argumentsDelta: '{}' },
      { type: 'tool-call-delta', index: 1, id: 'c1', name: '', argumentsDelta: '{}' },
      { type: 'block-start', index: 2, blockType: 'text' },
    ];
    chunks.forEach((chunk, index) => accumulator.push({ time: 20 + index, chunk }));
    expect(accumulator.snapshot().map(record => record.type)).toEqual(['chunk', 'chunk', 'chunk']);
  });

  it('拒绝不可无损序列化的块和非安全时间', () => {
    const accumulator = new DshAssistantStreamAccumulator();
    const invalid = {
      type: 'usage', usage: { inputTokens: 1, outputTokens: 1, hidden: undefined },
    } as unknown as DshStreamChunk;
    expect(() => accumulator.push({ time: 1, chunk: invalid })).toThrow(TypeError);
    expect(() => accumulator.push({ time: 1.5, chunk: { type: 'finish', reason: { kind: 'stop' } } }))
      .toThrow('safe integer');
  });

  it('持久边界严格校验字段、差分长度和原始块对象形态', () => {
    expect(parseDshAssistantStream(textSnapshot())).toEqual(textSnapshot());
    expect(() => parseDshAssistantStreamRecord({
      type: 'text-chunks', time0: 1, index: 0, dt: [], texts: ['a', 'b'],
    })).toThrow('dt length');
    expect(() => parseDshAssistantStreamRecord({
      type: 'text-chunks', time0: 1, index: 0, dt: [], texts: ['a'], extra: true,
    })).toThrow('exactly');
    expect(() => parseDshAssistantStreamRecord({ type: 'chunk', time: 1, chunk: 'text' }))
      .toThrow('must be an object');
  });
});
