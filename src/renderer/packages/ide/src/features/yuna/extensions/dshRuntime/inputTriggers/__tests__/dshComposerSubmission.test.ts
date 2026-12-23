/** DSH 命令提交后草稿后缀的纯逻辑回归。 */
import {
  retainDshCommandSuffix,
  serializeDshComposerSegments,
} from '../../../../../../../../agent-chat/src/extensions/dshRuntime/inputTriggers/dshComposerSubmission';
import type { ComposerSegment } from '../../../../../../../../agent-chat/src/utils/composerSegments';

/** 构造文本片段，测试只关心内容和类型。 */
function text(id: string, value: string): ComposerSegment {
  return { id, kind: 'text', text: value };
}

/** 构造命令片段，片段身份用于验证原对象是否被保留。 */
function command(): ComposerSegment {
  return { id: 'cmd', kind: 'dsh_command', name: 'review', token: '/review' };
}

/** 构造可序列化的引用片段。 */
function reference(id = 'ref'): ComposerSegment {
  return {
    id,
    kind: 'dsh_reference',
    source: 'files',
    ref: 'src/app.ts',
    label: 'app.ts',
    clipboardText: '@src/app.ts',
  };
}

describe('retainDshCommandSuffix', () => {
  it('命令后没有追加内容时清空草稿', () => {
    const snapshot = [command(), text('body', ' target')];

    expect(retainDshCommandSuffix(snapshot, snapshot)).toEqual([]);
  });

  it('命令提交在途继续输入普通文本时只保留追加后缀', () => {
    const snapshot = [command(), text('body', ' target')];
    const current = [command(), text('body', ' target after')];

    expect(retainDshCommandSuffix(current, snapshot)).toEqual([
      expect.objectContaining({ kind: 'text', text: ' after' }),
    ]);
  });

  it('命令提交在途插入引用时保留空白和完整引用片段', () => {
    const snapshot = [command()];
    const current = [command(), text('space', ' '), reference()];
    const retained = retainDshCommandSuffix(current, snapshot);

    expect(retained).toEqual([
      expect.objectContaining({ kind: 'text', text: ' ' }),
      expect.objectContaining({ id: 'ref', kind: 'dsh_reference' }),
    ]);
  });

  it('多段文本和引用混合时从快照尾部的普通文本内部切开', () => {
    const snapshot = [text('lead', 'check '), reference(), text('tail', ' now')];
    const current = [text('lead', 'check '), reference(), text('tail', ' now later')];

    expect(retainDshCommandSuffix(current, snapshot)).toEqual([
      expect.objectContaining({ kind: 'text', text: ' later' }),
    ]);
  });

  it('当前草稿不再以冻结快照开头时清空草稿', () => {
    const snapshot = [command(), text('body', ' target')];
    const current = [text('rewritten', 'replacement')];

    expect(retainDshCommandSuffix(current, snapshot)).toEqual([]);
  });

  it('快照游标异常落入引用 chip 内部时保留完整当前草稿', () => {
    const snapshot = [text('partial', '@src')];
    const current = [reference()];

    expect(retainDshCommandSuffix(current, snapshot)).toBe(current);
  });

  it('快照恰好在自动 glue 空格前结束时把插入的空格并入后缀', () => {
    const snapshot = [command()];
    const current = [command(), text('body', 'target')];
    const retained = retainDshCommandSuffix(current, snapshot);

    expect(retained).toEqual([
      expect.objectContaining({ kind: 'text', text: ' target' }),
    ]);
  });
});

describe('serializeDshComposerSegments', () => {
  it('结构化引用序列化失败时向上拒绝而不降级为展示文本', async () => {
    const signal = new AbortController().signal;
    const serializer = {
      serializeReference: jest.fn().mockRejectedValue(new Error('codec failed')),
    };

    await expect(serializeDshComposerSegments([reference()], serializer, signal))
      .rejects.toThrow('codec failed');
  });

  it('成功时把引用 codec 结果和周围文本合成为单个文本片段', async () => {
    const signal = new AbortController().signal;
    const serializer = { serializeReference: jest.fn().mockResolvedValue('<resolved>') };

    await expect(serializeDshComposerSegments(
      [text('before', 'open '), reference(), text('after', ' end')],
      serializer,
      signal,
    )).resolves.toEqual([
      expect.objectContaining({ kind: 'text', text: 'open <resolved> end' }),
    ]);
  });
});
