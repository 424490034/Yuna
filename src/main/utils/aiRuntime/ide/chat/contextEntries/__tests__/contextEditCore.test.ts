/**
 * 上下文手动编辑单测
 *
 * 覆盖：删除 / 替换语义、工具配对校验与连带删除、拒绝原因码、编辑条目回溯。
 */
import {
  CONTEXT_ENTRY_VERSION,
  type ContextEntry,
  type LabelContextEntry,
  type MessageContextEntry,
} from '../types';
import { applyContextEdit } from '../contextEditCore';

/** 构造消息条目 */
function makeMessage(id: string, role: MessageContextEntry['role'], content: string): MessageContextEntry {
  return { id, parentId: null, timestamp: 1, version: CONTEXT_ENTRY_VERSION, kind: 'message', role, content };
}

/** 构造工具调用声明正文 */
function toolCallContent(toolCallId: string): string {
  return JSON.stringify({ type: 'tool-call', toolCallId, toolName: 'read_file' });
}

/** 构造工具结果声明正文 */
function toolResultContent(toolCallId: string): string {
  return JSON.stringify({ type: 'tool-result', toolCallId, toolName: 'read_file', output: { type: 'text', value: 'ok' } });
}

/** 构造结构化助手载荷（内含多个工具调用块） */
function assistantPayloadContent(toolUseIds: string[]): string {
  const parts = toolUseIds.map((toolUseId) => ({
    type: 'tool',
    toolUseId,
    name: 'read_file',
    args: {},
    result: '',
    success: false,
  }));
  return JSON.stringify({ _asyncAssistant: 1, v: 1, parts });
}

/** 构造标签条目（非消息型） */
function makeLabel(id: string): LabelContextEntry {
  return { id, parentId: null, timestamp: 1, version: CONTEXT_ENTRY_VERSION, kind: 'label', label: 'important' };
}

/** 取条目 id 序列 */
function idsOf(entries: readonly ContextEntry[]): string[] {
  return entries.map((entry) => entry.id);
}

describe('applyContextEdit · 删除', () => {
  it('删除普通消息并追加编辑条目', () => {
    const entries = [makeMessage('u1', 'user', '你好'), makeMessage('a1', 'assistant', '在的')];
    const outcome = applyContextEdit(entries, { kind: 'delete', targetEntryId: 'u1' });
    expect(outcome.ok).toBe(true);
    expect(outcome.cascadedEntryIds).toEqual([]);
    expect(outcome.editEntry?.kind).toBe('context_edit');
    expect(outcome.editEntry?.action).toBe('delete');
    expect(outcome.editEntry?.targetEntryId).toBe('u1');
    expect(idsOf(outcome.entries)).toEqual(['a1', outcome.editEntry?.id]);
  });

  it('目标不存在时拒绝且原样返回', () => {
    const entries = [makeMessage('u1', 'user', '你好')];
    const outcome = applyContextEdit(entries, { kind: 'delete', targetEntryId: 'nope' });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('not-found');
    expect(outcome.entries).toEqual(entries);
    expect(outcome.cascadedEntryIds).toEqual([]);
    expect(outcome.editEntry).toBeNull();
  });

  it('目标非消息型条目时拒绝', () => {
    const entries = [makeMessage('u1', 'user', '你好'), makeLabel('l1')];
    const outcome = applyContextEdit(entries, { kind: 'delete', targetEntryId: 'l1' });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('invalid-target');
    expect(outcome.entries).toEqual(entries);
  });

  it('删除工具调用时连带删除配对结果', () => {
    const entries = [
      makeMessage('u1', 'user', '读文件'),
      makeMessage('a1', 'assistant', toolCallContent('c1')),
      makeMessage('t1', 'tool', toolResultContent('c1')),
    ];
    const outcome = applyContextEdit(entries, { kind: 'delete', targetEntryId: 'a1' });
    expect(outcome.ok).toBe(true);
    expect(outcome.cascadedEntryIds).toEqual(['t1']);
    expect(idsOf(outcome.entries)).toEqual(['u1', outcome.editEntry?.id]);
  });

  it('删除工具结果时连带删除配对调用', () => {
    const entries = [
      makeMessage('u1', 'user', '读文件'),
      makeMessage('a1', 'assistant', toolCallContent('c1')),
      makeMessage('t1', 'tool', toolResultContent('c1')),
    ];
    const outcome = applyContextEdit(entries, { kind: 'delete', targetEntryId: 't1' });
    expect(outcome.ok).toBe(true);
    expect(outcome.cascadedEntryIds).toEqual(['a1']);
    expect(idsOf(outcome.entries)).toEqual(['u1', outcome.editEntry?.id]);
  });

  it('连带删除引发新的悬空配对时整体拒绝', () => {
    const entries = [
      makeMessage('a1', 'assistant', assistantPayloadContent(['c1', 'c2'])),
      makeMessage('t1', 'tool', toolResultContent('c1')),
      makeMessage('t2', 'tool', toolResultContent('c2')),
    ];
    const outcome = applyContextEdit(entries, { kind: 'delete', targetEntryId: 't1' });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('broken-tool-pair');
    expect(outcome.entries).toEqual(entries);
    expect(outcome.cascadedEntryIds).toEqual([]);
    expect(outcome.editEntry).toBeNull();
  });
});

describe('applyContextEdit · 替换', () => {
  it('替换正文生效且角色不变', () => {
    const entries = [makeMessage('u1', 'user', '旧正文')];
    const outcome = applyContextEdit(entries, {
      kind: 'replace',
      targetEntryId: 'u1',
      replacement: '新正文',
    });
    expect(outcome.ok).toBe(true);
    const replaced = outcome.entries[0];
    expect(replaced.kind === 'message' ? replaced.content : '').toBe('新正文');
    expect(replaced.kind === 'message' ? replaced.role : '').toBe('user');
    expect(outcome.editEntry?.action).toBe('replace');
    expect(outcome.editEntry?.replacement).toBe('新正文');
    expect(idsOf(outcome.entries)).toEqual(['u1', outcome.editEntry?.id]);
  });

  it('缺少替换正文时拒绝', () => {
    const entries = [makeMessage('u1', 'user', '旧正文')];
    const outcome = applyContextEdit(entries, { kind: 'replace', targetEntryId: 'u1' });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('missing-replacement');
    expect(outcome.entries).toEqual(entries);
  });

  it('替换破坏工具配对时整体拒绝', () => {
    const entries = [
      makeMessage('a1', 'assistant', toolCallContent('c1')),
      makeMessage('t1', 'tool', toolResultContent('c1')),
    ];
    const outcome = applyContextEdit(entries, {
      kind: 'replace',
      targetEntryId: 't1',
      replacement: '纯文本',
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('broken-tool-pair');
    expect(outcome.entries).toEqual(entries);
    expect(outcome.editEntry).toBeNull();
  });

  it('替换后仍保留配对声明时放行', () => {
    const entries = [
      makeMessage('a1', 'assistant', toolCallContent('c1')),
      makeMessage('t1', 'tool', toolResultContent('c1')),
    ];
    const outcome = applyContextEdit(entries, {
      kind: 'replace',
      targetEntryId: 't1',
      replacement: toolResultContent('c1'),
    });
    expect(outcome.ok).toBe(true);
    expect(outcome.cascadedEntryIds).toEqual([]);
    expect(idsOf(outcome.entries)).toEqual(['a1', 't1', outcome.editEntry?.id]);
  });
});

describe('applyContextEdit · 通用约束', () => {
  it('自定义消息条目同样可编辑', () => {
    const custom: ContextEntry = {
      id: 'c1',
      parentId: null,
      timestamp: 1,
      version: CONTEXT_ENTRY_VERSION,
      kind: 'custom_message',
      role: 'user',
      content: '自定义正文',
    };
    const outcome = applyContextEdit([custom], { kind: 'delete', targetEntryId: 'c1' });
    expect(outcome.ok).toBe(true);
    expect(idsOf(outcome.entries)).toEqual([outcome.editEntry?.id]);
  });

  it('编辑条目 id 与时间戳可注入', () => {
    const entries = [makeMessage('u1', 'user', '你好')];
    const outcome = applyContextEdit(entries, { kind: 'delete', targetEntryId: 'u1' }, {
      createId: () => 'edit-1',
      now: 1234,
    });
    expect(outcome.editEntry?.id).toBe('edit-1');
    expect(outcome.editEntry?.timestamp).toBe(1234);
    expect(outcome.editEntry?.version).toBe(CONTEXT_ENTRY_VERSION);
  });

  it('空序列与异常入参不抛异常', () => {
    expect(() => applyContextEdit([], { kind: 'delete', targetEntryId: 'x' })).not.toThrow();
    const outcome = applyContextEdit([], { kind: 'delete', targetEntryId: 'x' });
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('not-found');
    expect(outcome.entries).toEqual([]);
  });
});
