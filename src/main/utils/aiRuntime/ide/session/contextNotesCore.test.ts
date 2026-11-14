import {
  MAX_CONTEXT_NOTES_BYTES,
  readContextNotes,
  resolveCurrentSegmentId,
} from './contextNotesCore';
import type { SessionEntry } from './sessionEntriesCore';

/** 构造用户消息条目 */
function message(id: string, parentId: string | null, content: string): SessionEntry {
  return { id, parentId, timestamp: 1, kind: 'message', role: 'user', content };
}

/** 构造笔记载荷条目 */
function note(id: string, parentId: string, text: string): SessionEntry {
  return {
    id,
    parentId,
    timestamp: 2,
    kind: 'custom',
    data: { type: 'context_notes', version: 1, text, segmentId: 'root' },
  };
}

/** 构造重置边界条目 */
function boundary(id: string, parentId: string): SessionEntry {
  return { id, parentId, timestamp: 3, kind: 'reset_boundary' };
}

describe('contextNotesCore 分段读取', () => {
  it('当前段取最新笔记，切段后旧段笔记进入归档仍可读取', () => {
    const entries: SessionEntry[] = [
      message('m1', null, '开始'),
      note('n1', 'm1', '旧段笔记'),
      boundary('rb1', 'n1'),
      message('m2', 'rb1', '新段开始'),
      note('n2', 'm2', '新段笔记'),
    ];

    expect(resolveCurrentSegmentId(entries)).toBe('rb1');
    const view = readContextNotes(entries);
    expect(view.currentSegmentId).toBe('rb1');
    expect(view.current?.text).toBe('新段笔记');
    expect(view.archived.map((revision) => revision.text)).toEqual(['旧段笔记']);
    expect(view.archived[0]?.segmentId).toBe('root');
  });

  it('无笔记时当前段为空且归档为空', () => {
    const entries: SessionEntry[] = [message('m1', null, '开始')];
    const view = readContextNotes(entries);
    expect(view.current).toBeNull();
    expect(view.archived).toEqual([]);
  });

  it('非法载荷与超限笔记被忽略', () => {
    const tooLarge = 'x'.repeat(MAX_CONTEXT_NOTES_BYTES + 1);
    const entries: SessionEntry[] = [
      message('m1', null, '开始'),
      { id: 'bad1', parentId: 'm1', timestamp: 2, kind: 'custom', data: { text: '缺字段' } },
      { id: 'bad2', parentId: 'bad1', timestamp: 3, kind: 'custom', data: { type: 'context_notes', version: 1, text: tooLarge, segmentId: 'root' } },
    ];
    const view = readContextNotes(entries);
    expect(view.current).toBeNull();
  });
});
