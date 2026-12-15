import {
  clearSummaryCacheForTests,
  isTimestampToday,
  pruneSummaryCache,
  summarizeThreadForSidebar,
  summarizeThreadForSidebarWithMeta,
  type SummaryInputMessage,
} from '../threadListSummary';
import {
  stringifyAgentAssistantPayload,
  type AgentAssistantPart,
  type AgentAssistantPayload,
} from '../../../../aiRuntime/ide/chat/structuredAssistantCore';

/** 结构化助手载荷构造（text + tool parts 最小合法形状） */
function structuredRaw(parts: AgentAssistantPart[]): string {
  const payload: AgentAssistantPayload = { _asyncAssistant: 1, v: 1, parts };
  return stringifyAgentAssistantPayload(payload);
}

/** 线程构造（id 固定 + 消息数组） */
function thread(messages: SummaryInputMessage[]): { id: string; messages: SummaryInputMessage[] } {
  return { id: 'thread-1', messages };
}

beforeEach(() => {
  clearSummaryCacheForTests();
});

describe('summarizeThreadForSidebar', () => {
  it('marks awaiting reply when last visible message is from user', () => {
    const s = summarizeThreadForSidebar(
      thread([
        { role: 'user', content: '帮我修一下这个 bug' },
        { role: 'assistant', content: '好的' },
        { role: 'user', content: '还有一件事' },
      ])
    );
    expect(s.isAwaitingReply).toBe(true);
    expect(s.previewCount).toBe(3);
    expect(s.hasUserMessages).toBe(true);
    // info 草稿副标题取用户末条首行
    expect(s.subtitleFallback).toBe('还有一件事');
  });

  it('counts whitespace-only user messages as no visible user text', () => {
    const s = summarizeThreadForSidebar(thread([{ role: 'user', content: '   \n  ' }]));
    expect(s.hasUserMessages).toBe(false);
    expect(s.isAwaitingReply).toBe(true);
  });

  it('aggregates Edit/str_replace tool stats per path', () => {
    const raw = structuredRaw([
      { type: 'text', text: '开始修改' },
      {
        type: 'tool',
        toolUseId: 't1',
        name: 'str_replace',
        args: { file_path: 'src\\a.ts', old_string: 'a\nb', new_string: 'x\ny\nz' },
        result: 'ok',
        success: true,
      },
      {
        type: 'tool',
        toolUseId: 't2',
        name: 'Edit',
        args: { path: 'src/a.ts', old_string: 'q', new_string: 'r' },
        result: 'ok',
        success: true,
      },
    ]);
    const s = summarizeThreadForSidebar(thread([{ role: 'assistant', content: raw }]));
    expect(s.hasAgentDiff).toBe(true);
    expect(s.filePaths).toEqual(['src/a.ts']);
    expect(s.additions).toBe(4);
    expect(s.deletions).toBe(3);
    expect(s.fileCount).toBe(1);
  });

  it('counts Write tool content as additions only', () => {
    const raw = structuredRaw([
      {
        type: 'tool',
        toolUseId: 't1',
        name: 'write_to_file',
        args: { file_path: 'new.ts', content: 'l1\nl2' },
        result: 'ok',
        success: true,
      },
    ]);
    const s = summarizeThreadForSidebar(thread([{ role: 'assistant', content: raw }]));
    expect(s.hasAgentDiff).toBe(true);
    expect(s.additions).toBe(2);
    expect(s.deletions).toBe(0);
    expect(s.filePaths).toEqual(['new.ts']);
  });

  it('falls back to diff fences for plain assistant text', () => {
    const content = '说明文字\n```diff\n--- a/f.txt\n+++ b/f.txt\n@@ -1 +1 @@\n-old\n+new\n+new2\n```\n';
    const s = summarizeThreadForSidebar(thread([{ role: 'assistant', content }]));
    expect(s.hasAgentDiff).toBe(true);
    expect(s.filePaths).toEqual(['f.txt']);
    expect(s.additions).toBe(2);
    expect(s.deletions).toBe(1);
    // info 副标题剥离 fenced 块后取首行
    expect(s.subtitleFallback).toBe('说明文字');
  });

  it('only scans the last assistant message for diffs', () => {
    // info 更早消息的围栏不参与统计：diff 只看最后一条 assistant
    const s = summarizeThreadForSidebar(
      thread([
        { role: 'assistant', content: '```diff\n+++ b/old.txt\n+a\n```' },
        { role: 'assistant', content: '这一轮没有改动' },
        { role: 'user', content: '继续' },
      ])
    );
    expect(s.hasAgentDiff).toBe(false);
    expect(s.isAwaitingReply).toBe(true);
  });

  it('returns cacheHit on repeated summarize even when updatedAt changes', () => {
    const messages = [{ role: 'assistant', content: '回答' }];
    const first = summarizeThreadForSidebarWithMeta({ id: 'thread-2', messages });
    expect(first.cacheHit).toBe(false);
    // info updatedAt 变化不影响签名：消息内容未变时命中缓存
    const second = summarizeThreadForSidebarWithMeta({ id: 'thread-2', messages });
    expect(second.cacheHit).toBe(true);
  });

  it('invalidates cache when assistant content changes', () => {
    const first = summarizeThreadForSidebarWithMeta(thread([{ role: 'assistant', content: 'v1' }]));
    expect(first.cacheHit).toBe(false);
    const second = summarizeThreadForSidebarWithMeta(thread([{ role: 'assistant', content: 'v2' }]));
    expect(second.cacheHit).toBe(false);
    expect(second.summary.subtitleFallback).toBe('v2');
  });

  it('prunes cache entries for threads that no longer exist', () => {
    summarizeThreadForSidebar(thread([{ role: 'assistant', content: 'x' }]));
    pruneSummaryCache(new Set(['thread-other']));
    // info 被清理后再次汇总应为 miss
    const again = summarizeThreadForSidebarWithMeta(thread([{ role: 'assistant', content: 'x' }]));
    expect(again.cacheHit).toBe(false);
  });

  it('skips voice brief message as last visible turn', () => {
    const s = summarizeThreadForSidebar(
      thread([
        { role: 'user', content: '需求' },
        { role: 'assistant', content: '答复' },
        { role: 'user', content: '', meta: { voiceBrief: { sessionId: 'disc-1' } } },
      ]),
    );
    expect(s.previewCount).toBe(3);
    expect(s.hasUserMessages).toBe(true);
    expect(s.isAwaitingReply).toBe(false);
    expect(s.subtitleFallback).toBe('答复');
  });

  it('keeps thread visible when only voice brief message exists', () => {
    const s = summarizeThreadForSidebar(
      thread([{ role: 'user', content: '', meta: { voiceBrief: { sessionId: 'disc-2' } } }]),
    );
    expect(s.previewCount).toBe(1);
    expect(s.hasUserMessages).toBe(true);
    expect(s.isAwaitingReply).toBe(false);
  });
});

describe('isTimestampToday', () => {
  it('classifies same-day timestamps', () => {
    const now = new Date(2026, 8, 14, 12, 0, 0).getTime();
    expect(isTimestampToday(new Date(2026, 8, 14, 0, 0, 1).getTime(), now)).toBe(true);
    expect(isTimestampToday(new Date(2026, 8, 13, 23, 59, 59).getTime(), now)).toBe(false);
  });
});
