/**
 * 上下文编辑的工具配对审计单测
 *
 * 覆盖：调用侧 / 结果侧声明识别、结构化助手载荷自配对、索引与配平判定。
 */
import { CONTEXT_ENTRY_VERSION, type ContextEntry, type MessageContextEntry } from '../types';
import {
  buildToolPairIndex,
  countToolPairSides,
  isToolPairBalanced,
  parseToolDeclarations,
  readDeclaredToolIds,
} from '../toolPairCore';
import { applyContextEdit } from '../contextEditCore';

/** 构造消息条目 */
function makeMessage(id: string, role: MessageContextEntry['role'], content: string): MessageContextEntry {
  return { id, parentId: null, timestamp: 1, version: CONTEXT_ENTRY_VERSION, kind: 'message', role, content };
}

/** 构造结构化助手载荷（结果内联时构成自配对） */
function assistantPayload(toolUseId: string, result: string): string {
  return JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts: [{ type: 'tool', toolUseId, name: 'read_file', args: {}, result, success: true }],
  });
}

/** 取条目 id 序列 */
function idsOf(entries: readonly ContextEntry[]): string[] {
  return entries.map((entry) => entry.id);
}

describe('parseToolDeclarations · 声明识别', () => {
  it('调用侧声明取 toolUseId', () => {
    const declarations = parseToolDeclarations(JSON.stringify({ toolUseId: 'c1' }), 'assistant');
    expect(declarations).toEqual([{ id: 'c1', side: 'call' }]);
  });

  it('结果侧声明取 toolCallId', () => {
    const declarations = parseToolDeclarations(
      JSON.stringify({ type: 'tool-result', toolCallId: 'c1' }),
      'tool',
    );
    expect(declarations).toEqual([{ id: 'c1', side: 'result' }]);
  });

  it('tool-call 块归调用侧', () => {
    const declarations = parseToolDeclarations(
      JSON.stringify({ type: 'tool-call', toolCallId: 'c1' }),
      'assistant',
    );
    expect(declarations).toEqual([{ id: 'c1', side: 'call' }]);
  });

  it('结构化助手载荷的结果为空时只声明调用侧', () => {
    expect(parseToolDeclarations(assistantPayload('c1', ''), 'assistant')).toEqual([
      { id: 'c1', side: 'call' },
    ]);
  });

  it('结构化助手载荷的结果内联时自配对', () => {
    expect(parseToolDeclarations(assistantPayload('c1', 'ok'), 'assistant')).toEqual([
      { id: 'c1', side: 'call' },
      { id: 'c1', side: 'result' },
    ]);
  });

  it('非 JSON 正文与非法 JSON 一律视为无声明', () => {
    expect(parseToolDeclarations('纯文本', 'assistant')).toEqual([]);
    expect(parseToolDeclarations('{ 非法 JSON', 'assistant')).toEqual([]);
    expect(parseToolDeclarations('[1, 2, 3]', 'assistant')).toEqual([]);
  });
});

describe('工具配对索引与配平判定', () => {
  it('非消息型条目无声明', () => {
    const label: ContextEntry = {
      id: 'l1',
      parentId: null,
      timestamp: 1,
      version: CONTEXT_ENTRY_VERSION,
      kind: 'label',
      label: 'x',
    };
    expect(readDeclaredToolIds(label)).toEqual([]);
  });

  it('索引按 id 归集两侧条目下标', () => {
    const entries = [
      makeMessage('a1', 'assistant', assistantPayload('c1', '')),
      makeMessage('t1', 'tool', JSON.stringify({ type: 'tool-result', toolCallId: 'c1' })),
    ];
    const index = buildToolPairIndex(entries);
    expect(index.get('c1')?.calls).toEqual([0]);
    expect(index.get('c1')?.results).toEqual([1]);
  });

  it('移除条目后两侧存活数量随之变化', () => {
    const entries = [
      makeMessage('a1', 'assistant', assistantPayload('c1', '')),
      makeMessage('t1', 'tool', JSON.stringify({ type: 'tool-result', toolCallId: 'c1' })),
    ];
    const index = buildToolPairIndex(entries);
    const removed = new Set<number>([0]);
    expect(countToolPairSides(index, 'c1', removed)).toEqual({ calls: 0, results: 1 });
    expect(countToolPairSides(index, 'c1', new Set<number>())).toEqual({ calls: 1, results: 1 });
  });

  it('两侧同时存在或同时消失才算配平', () => {
    expect(isToolPairBalanced({ calls: 1, results: 1 })).toBe(true);
    expect(isToolPairBalanced({ calls: 0, results: 0 })).toBe(true);
    expect(isToolPairBalanced({ calls: 1, results: 0 })).toBe(false);
    expect(isToolPairBalanced({ calls: 0, results: 1 })).toBe(false);
  });
});

describe('内联结果与编辑的配平交互', () => {
  it('删除内联结果的助手条目时连带删除同 id 的结果条目', () => {
    const entries = [
      makeMessage('a1', 'assistant', assistantPayload('c1', 'ok')),
      makeMessage('t1', 'tool', JSON.stringify({ type: 'tool-result', toolCallId: 'c1' })),
    ];
    const outcome = applyContextEdit(entries, { kind: 'delete', targetEntryId: 'a1' });
    expect(outcome.ok).toBe(true);
    expect(outcome.cascadedEntryIds).toEqual(['t1']);
    expect(idsOf(outcome.entries)).toEqual([outcome.editEntry?.id]);
  });

  it('删除同 id 的结果条目时内联结果已配平故不连带删除', () => {
    const entries = [
      makeMessage('a1', 'assistant', assistantPayload('c1', 'ok')),
      makeMessage('t1', 'tool', JSON.stringify({ type: 'tool-result', toolCallId: 'c1' })),
    ];
    const outcome = applyContextEdit(entries, { kind: 'delete', targetEntryId: 't1' });
    expect(outcome.ok).toBe(true);
    expect(outcome.cascadedEntryIds).toEqual([]);
    expect(idsOf(outcome.entries)).toEqual(['a1', outcome.editEntry?.id]);
  });

  it('替换掉助手条目内的工具声明且同 id 结果仍在时拒绝', () => {
    const entries = [
      makeMessage('a1', 'assistant', assistantPayload('c1', '')),
      makeMessage('t1', 'tool', JSON.stringify({ type: 'tool-result', toolCallId: 'c1' })),
    ];
    const outcome = applyContextEdit(entries, {
      kind: 'replace',
      targetEntryId: 'a1',
      replacement: '纯文本',
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('broken-tool-pair');
    expect(outcome.entries).toEqual(entries);
  });
});
