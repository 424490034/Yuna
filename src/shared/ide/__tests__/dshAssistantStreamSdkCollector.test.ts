/** AI SDK 原始事件到 DSH 助手流的严格收集测试。 */
import { DshAssistantStreamSdkCollector } from '../dshAssistantStreamSdkCollector';
import type { DshAssistantStreamRecord } from '../dshAssistantStreamTypes';

/** 收集一组真实 AI SDK 事件并返回快照与诊断。 */
function collect(parts: readonly Record<string, unknown>[]): {
  collector: DshAssistantStreamSdkCollector;
  stream: readonly DshAssistantStreamRecord[];
} {
  const collector = new DshAssistantStreamSdkCollector();
  parts.forEach((part, index) => collector.observe(part, 100 + index));
  return { collector, stream: collector.snapshotStream() };
}

/** 构造包含可证明无缓存输入用量的 finish-step。 */
function finishStep(
  inputTokenDetails?: Record<string, unknown>,
  finishReason = 'stop',
): Record<string, unknown> {
  return {
    type: 'finish-step',
    finishReason,
    usage: {
      inputTokens: 100,
      outputTokens: 20,
      totalTokens: 120,
      ...inputTokenDetails === undefined ? {} : { inputTokenDetails },
    },
  };
}

describe('DshAssistantStreamSdkCollector', () => {
  it('按真实 start 和 end 事件建立正文块并压缩相邻增量', () => {
    const { collector, stream } = collect([
      { type: 'text-start', id: 'text-1' },
      { type: 'text-delta', id: 'text-1', text: '你' },
      { type: 'text-delta', id: 'text-1', text: '好' },
      { type: 'text-end', id: 'text-1' },
    ]);
    expect(stream).toEqual([
      { type: 'chunk', time: 100, chunk: { type: 'block-start', index: 0, blockType: 'text' } },
      { type: 'text-chunks', time0: 101, index: 0, dt: [1], texts: ['你', '好'] },
      { type: 'chunk', time: 103, chunk: { type: 'block-end', index: 0, block: { type: 'text', text: '你好' } } },
    ]);
    expect(collector.snapshotDiagnostics()).toEqual([]);
  });

  it('交错正文和推理时保持稳定的独立块索引', () => {
    const { stream } = collect([
      { type: 'text-start', id: 'shared-id' },
      { type: 'reasoning-start', id: 'shared-id' },
      { type: 'text-delta', id: 'shared-id', text: '正文' },
      { type: 'reasoning-delta', id: 'shared-id', text: '推理' },
      { type: 'reasoning-end', id: 'shared-id' },
      { type: 'text-end', id: 'shared-id' },
    ]);
    expect(stream[0]).toMatchObject({ type: 'chunk', chunk: { type: 'block-start', index: 0, blockType: 'text' } });
    expect(stream[1]).toMatchObject({ type: 'chunk', chunk: { type: 'block-start', index: 1, blockType: 'reasoning' } });
    expect(stream.find(record => record.type === 'text-chunks')).toMatchObject({ index: 0, texts: ['正文'] });
    expect(stream.find(record => record.type === 'reasoning-chunks')).toMatchObject({ index: 1, texts: ['推理'] });
  });

  it('使用真实工具增量链生成参数和对应终态', () => {
    const { collector, stream } = collect([
      { type: 'tool-input-start', id: 'call-1', toolName: 'read' },
      { type: 'tool-input-delta', id: 'call-1', delta: '{"path":' },
      { type: 'tool-input-delta', id: 'call-1', delta: '"a.ts"}' },
      { type: 'tool-input-end', id: 'call-1' },
    ]);
    expect(stream).toContainEqual({
      type: 'tool-call-chunks', time0: 101, index: 0, id: 'call-1', name: 'read', dt: [1], args: ['{"path":', '"a.ts"}'],
    });
    expect(stream.at(-1)).toEqual({
      type: 'chunk', time: 103,
      chunk: { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'call-1', name: 'read', arguments: '{"path":"a.ts"}' } },
    });
    expect(collector.snapshotDiagnostics()).toEqual([]);
  });

  it('拒绝把仅有解析对象的工具输入重序列化为模型原文', () => {
    const { collector, stream } = collect([
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: { path: 'a.ts' } },
    ]);
    expect(stream).toEqual([]);
    expect(collector.snapshotDiagnostics()).toContainEqual(expect.objectContaining({ code: 'UNPROVABLE_TOOL_ARGUMENTS' }));
  });

  it('已有工具块没有增量时可用随后到达的原始字符串补全', () => {
    const { collector, stream } = collect([
      { type: 'tool-input-start', id: 'call-1', toolName: 'read' },
      { type: 'tool-input-end', id: 'call-1' },
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: '{"path":"a.ts"}' },
    ]);
    expect(stream.filter(record => record.type === 'tool-call-chunks')).toHaveLength(1);
    expect(stream.at(-1)).toMatchObject({
      type: 'chunk', chunk: { type: 'block-end', block: { arguments: '{"path":"a.ts"}' } },
    });
    expect(collector.snapshotDiagnostics().map(item => item.code)).toContain('MISSING_TOOL_ARGUMENTS');
  });

  it('流式工具参数与最终原始输入不一致时记录诊断', () => {
    const { collector } = collect([
      { type: 'tool-input-start', id: 'call-1', toolName: 'read' },
      { type: 'tool-input-delta', id: 'call-1', delta: '{"path":"a.ts"}' },
      { type: 'tool-call', toolCallId: 'call-1', toolName: 'read', input: '{"path":"b.ts"}' },
    ]);
    expect(collector.snapshotDiagnostics().map(item => item.code)).toContain('TOOL_INPUT_MISMATCH');
  });

  it('仅在缓存明细可证明时拆分 AI SDK 总输入', () => {
    const { stream } = collect([
      finishStep({ noCacheTokens: 70, cacheReadTokens: 20, cacheWriteTokens: 10 }),
    ]);
    const usage = stream.find(record => record.type === 'chunk' && record.chunk.type === 'usage');
    expect(usage).toMatchObject({ chunk: { usage: {
      inputTokens: 70, outputTokens: 20, totalTokens: 120, cacheReadTokens: 20, cacheWriteTokens: 10,
    } } });
  });

  it('缺少可证明的缓存明细时不编造无缓存输入', () => {
    const { collector, stream } = collect([finishStep()]);
    expect(stream.some(record => record.type === 'chunk' && record.chunk.type === 'usage')).toBe(false);
    expect(collector.snapshotDiagnostics().map(item => item.code)).toContain('UNPROVABLE_USAGE');
  });

  it.each([
    ['stop', { kind: 'stop' }],
    ['length', { kind: 'max-tokens' }],
    ['tool-calls', { kind: 'tool-calls' }],
  ] as const)('把 AI SDK 终止原因 %s 映射为 DSH 终止块', (finishReason, expected) => {
    const { collector, stream } = collect([
      finishStep({ noCacheTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 }, finishReason),
      { type: 'finish', finishReason, totalUsage: { inputTokens: 100, outputTokens: 20, inputTokenDetails: { noCacheTokens: 100 } } },
    ]);
    expect(stream.at(-1)).toMatchObject({ type: 'chunk', chunk: { type: 'finish', reason: expected } });
    expect(stream.filter(record => record.type === 'chunk' && record.chunk.type === 'finish')).toHaveLength(1);
    expect(collector.snapshotDiagnostics()).toEqual([]);
  });

  it.each(['content-filter', 'other'] as const)('不把无法无损映射的 %s 当作正常结束', (finishReason) => {
    const { collector, stream } = collect([{
      type: 'finish-step',
      finishReason,
      usage: { inputTokens: 100, outputTokens: 20, inputTokenDetails: { noCacheTokens: 100 } },
    }]);
    expect(collector.snapshotDiagnostics().map(item => item.code)).toContain('UNMAPPED_FINISH_REASON');
    expect(stream.some(record => record.type === 'chunk' && record.chunk.type === 'finish')).toBe(false);
  });

  it('错误和取消只有在观察到真实失败事实后才生成终止块', () => {
    const missing = collect([{ type: 'finish', finishReason: 'error' }]);
    expect(missing.stream).toEqual([]);
    expect(missing.collector.snapshotDiagnostics().map(item => item.code)).toContain('MISSING_TERMINAL_FAILURE');

    const aborted = new DshAssistantStreamSdkCollector();
    aborted.observe({ type: 'abort', reason: '用户取消' }, 10);
    aborted.finalize(20);
    expect(aborted.snapshotStream()).toContainEqual({
      type: 'chunk', time: 20, chunk: { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message: '用户取消' } } },
    });

    const failed = new DshAssistantStreamSdkCollector();
    failed.observe({ type: 'error', error: { message: '供应方失败', code: 'E_PROVIDER' } }, 10);
    failed.finalize(30);
    expect(failed.snapshotStream()).toContainEqual({
      type: 'chunk', time: 30,
      chunk: { type: 'finish', reason: { kind: 'error', failure: { code: 'E_PROVIDER', message: '供应方失败' } } },
    });
  });

  it('保留 provider raw 事件而不推测其语义', () => {
    const { collector, stream } = collect([{ type: 'raw', rawValue: { choices: [{ text: 'ignored' }] } }]);
    expect(stream).toEqual([]);
    expect(collector.snapshotDiagnostics()).toEqual([]);
  });
});
