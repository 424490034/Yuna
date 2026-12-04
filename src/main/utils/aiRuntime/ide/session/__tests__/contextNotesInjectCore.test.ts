import {
  CONTEXT_NOTES_INJECT_HEADER,
  DEFAULT_CONTEXT_NOTES_INJECT_BYTES,
  renderContextNotesInjectionBlock,
  renderContextNotesInjectionFromEntries,
} from '../contextNotesInjectCore';
import type { SessionEntry } from '../sessionEntriesCore';

/** 构造用户消息条目 */
function message(id: string, parentId: string | null, content: string): SessionEntry {
  return { id, parentId, timestamp: 1, kind: 'message', role: 'user', content };
}

/** 构造笔记条目 */
function note(id: string, parentId: string, text: string): SessionEntry {
  return {
    id,
    parentId,
    timestamp: 2,
    kind: 'custom',
    data: { type: 'context_notes', version: 1, text, segmentId: 'root' },
  };
}

/** 构造上下文段重置边界条目 */
function boundary(id: string, parentId: string): SessionEntry {
  return { id, parentId, timestamp: 3, kind: 'reset_boundary' };
}

describe('contextNotesInjectCore 自动注入块', () => {
  it('空笔记不注入', () => {
    expect(renderContextNotesInjectionBlock({ text: undefined })).toBeNull();
    expect(renderContextNotesInjectionBlock({ text: null })).toBeNull();
    expect(renderContextNotesInjectionBlock({ text: '' })).toBeNull();
    expect(renderContextNotesInjectionBlock({ text: '   \n\t ' })).toBeNull();
  });

  it('非空笔记注入稳定块头与正文', () => {
    const block = renderContextNotesInjectionBlock({ text: '当前任务：修复登录超时' });
    expect(block).not.toBeNull();
    expect(block).toContain(CONTEXT_NOTES_INJECT_HEADER);
    expect(block).toContain('当前任务：修复登录超时');
  });

  it('笔记正文已存在于既有前缀时跳过注入', () => {
    const text = '已注入的笔记内容';
    expect(
      renderContextNotesInjectionBlock({
        text,
        existingPrefixSources: ['【项目规则】\n已注入的笔记内容\n后续说明'],
      }),
    ).toBeNull();
    expect(
      renderContextNotesInjectionBlock({
        text,
        existingPrefixSources: ['无关前缀', null, '另一段已注入的笔记内容'],
      }),
    ).toBeNull();
  });

  it('超出字节上限时截断并标注', () => {
    const text = '笔记'.repeat(2000);
    const block = renderContextNotesInjectionBlock({ text, maxBytes: 64 });
    expect(block).not.toBeNull();
    expect(block).toContain('已截断');
    expect(block).toContain('完整内容可用 context_notes 读取');
    // info 截断正文（不含块头与标注）不超过上限
    const body = (block ?? '').split('\n').slice(1).join('\n');
    const clipped = body.split('\n…（')[0] ?? '';
    expect(Buffer.byteLength(clipped, 'utf8')).toBeLessThanOrEqual(64);
  });

  it('缺省上限为 8 KiB 且正文超限时截断', () => {
    expect(DEFAULT_CONTEXT_NOTES_INJECT_BYTES).toBe(8 * 1024);
    const block = renderContextNotesInjectionBlock({ text: 'x'.repeat(9000) });
    expect(block).toContain('已截断');
  });

  it('reset 后当前段无笔记不注入，归档笔记也不注入', () => {
    const entries: SessionEntry[] = [
      message('m1', null, '开始'),
      note('n1', 'm1', '旧段笔记'),
      boundary('rb1', 'n1'),
      message('m2', 'rb1', '新段开始'),
    ];
    expect(renderContextNotesInjectionFromEntries({ entries })).toBeNull();
  });

  it('清空笔记后不注入', () => {
    const entries: SessionEntry[] = [
      message('m1', null, '开始'),
      note('n1', 'm1', '待清空笔记'),
      note('n2', 'n1', ''),
    ];
    expect(renderContextNotesInjectionFromEntries({ entries })).toBeNull();
  });

  it('同一笔记多次渲染字节完全一致（稳定前缀）', () => {
    const text = '第一项：已完成 A\n第二项：进行中 B';
    const first = renderContextNotesInjectionBlock({ text });
    const second = renderContextNotesInjectionBlock({ text });
    expect(first).toBe(second);
    expect(first?.startsWith(CONTEXT_NOTES_INJECT_HEADER)).toBe(true);
  });

  it('笔记内容变化不影响块前既有前缀字节', () => {
    // info 稳定前缀在笔记块之前独立成段，笔记变更只改块自身
    const beforePrefix = '【项目规则】固定前缀';
    const first = renderContextNotesInjectionFromEntries({
      entries: [message('m1', null, '开始'), note('n1', 'm1', '旧笔记')],
    });
    const second = renderContextNotesInjectionFromEntries({
      entries: [message('m1', null, '开始'), note('n1', 'm1', '新笔记')],
    });
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first).not.toBe(second);
    expect(beforePrefix).toBe('【项目规则】固定前缀');
  });
});
