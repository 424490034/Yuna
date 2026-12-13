/**
 * @jest-environment node
 */
// info 侧栏纯模块单测：日程计算、时间解析、步骤意图描述、时间线折叠与存储规范化

import { describeStep } from '../../../../../../../resources/browser-relay/panel-src/describe';
import {
  buildTimeline,
  transcriptMarkdown,
  type TimelineEvent,
} from '../../../../../../../resources/browser-relay/panel-src/timeline';
import { buildChatMessages, messageText } from '../../../../../../../resources/browser-relay/panel-src/chatMessages';
import {
  nextRunAt,
  parseTime,
  scheduleCaption,
} from '../../../../../../../resources/browser-relay/panel-src/schedule';
import {
  normalizeSettings,
  normalizeShortcuts,
  normalizeSuggestions,
  sanitizeShortcutName,
  sortShortcuts,
} from '../../../../../../../resources/browser-relay/panel-src/storage';
import type { Shortcut } from '../../../../../../../resources/browser-relay/panel-src/types';

describe('日程计算与文案', () => {
  const base = new Date(2026, 0, 1, 8, 0).getTime();

  it('解析多种时间写法', () => {
    expect(parseTime('9')).toBe('09:00');
    expect(parseTime('9am')).toBe('09:00');
    expect(parseTime('9:30 pm')).toBe('21:30');
    expect(parseTime('0930')).toBe('09:30');
    expect(parseTime('21:15')).toBe('21:15');
    expect(parseTime('25:00')).toBeNull();
    expect(parseTime('abc')).toBeNull();
  });

  it('按日历计算下一次运行', () => {
    const daily = nextRunAt({ kind: 'daily', time: '09:00' }, base);
    expect(daily).toBe(new Date(2026, 0, 1, 9, 0).getTime());
    const weekly = nextRunAt({ kind: 'weekly', weekday: 4, time: '09:00' }, base);
    expect(new Date(weekly ?? 0).getDay()).toBe(4);
    const monthly = nextRunAt({ kind: 'monthly', day: 15, time: '09:00' }, base);
    expect(new Date(monthly ?? 0).getDate()).toBe(15);
    const once = nextRunAt({ kind: 'once', date: '2026-01-02', time: '09:00' }, base);
    expect(once).toBe(new Date(2026, 0, 2, 9, 0).getTime());
    expect(nextRunAt({ kind: 'once', date: '2025-12-01', time: '09:00' }, base)).toBeUndefined();
  });

  it('生成一句话文案', () => {
    expect(scheduleCaption({ kind: 'weekly', weekday: 1, time: '09:00' })).toContain('09:00');
    expect(scheduleCaption({ kind: 'monthly', day: 3, time: '08:30' })).toContain('3');
  });
});

describe('工具步骤意图描述', () => {
  it('把工具名与参数转成简短文案', () => {
    const bash = describeStep('bash', { command: 'pnpm test\necho done' }, undefined);
    expect(bash.icon).toBe('terminal');
    expect(bash.done).toContain('pnpm test');
    const read = describeStep('read', { path: '/a/b/c.ts' }, undefined);
    expect(read.done).toContain('c.ts');
    const browser = describeStep('browser', { url: 'https://example.com/x' }, undefined);
    expect(browser.icon).toBe('navigate');
    const generic = describeStep(undefined, undefined, undefined);
    expect(generic.live).toBe('工具调用中…');
  });
});

describe('时间线折叠', () => {
  it('把两次正文之间的连续步骤折叠为一步数卡片并保留思考行', () => {
    const events: TimelineEvent[] = [
      { id: 'u', kind: 'user', text: '打开页面' },
      { id: 'r1', kind: 'reply', text: '先看看', streaming: false },
      { id: 's1', kind: 'step', name: 'bash', args: { command: 'ls' }, status: 'running' },
      { id: 'th', kind: 'thinking', text: '想一想' },
      { id: 's2', kind: 'step', name: 'read', args: { path: 'a.ts' }, status: 'done' },
      { id: 'r2', kind: 'reply', text: '完成', streaming: false },
    ];
    const items = buildTimeline(events);
    expect(items.map((item) => item.kind)).toEqual(['user', 'reply', 'steps', 'reply']);
    const group = items[2];
    if (group.kind !== 'steps') {
      throw new Error('应为步骤组');
    }
    expect(group.stepCount).toBe(2);
    expect(group.running).toBe(true);
    expect(group.rows).toHaveLength(3);
    expect(group.rows[1].kind).toBe('thought');
    expect(transcriptMarkdown(items)).toContain('完成');
  });

  it('中止事件单独成项', () => {
    const items = buildTimeline([{ id: 'stop', kind: 'stopped', reason: 'aborted' }]);
    expect(items[0].kind).toBe('stopped');
  });
});

describe('事件流到共享消息模型', () => {
  it('把用户、思考、步骤与正文折叠为助手消息', () => {
    const events: TimelineEvent[] = [
      { id: 'u', kind: 'user', text: '打开页面' },
      { id: 'th', kind: 'thinking', text: '想一想' },
      { id: 's1', kind: 'step', name: 'bash', args: { command: 'ls' }, status: 'running' },
      { id: 's2', kind: 'step', name: 'read', args: { path: 'a.ts' }, status: 'done' },
      { id: 'r', kind: 'reply', text: '完成', streaming: false },
      { id: 'd', kind: 'divider', label: '已恢复历史会话' },
    ];
    const messages = buildChatMessages(events);
    expect(messages.map((message) => message.kind)).toEqual(['user', 'assistant', 'divider']);
    const assistant = messages[1];
    if (assistant.kind !== 'assistant') {
      throw new Error('应为助手消息');
    }
    expect(assistant.parts.map((part) => part.kind)).toEqual(['thinking', 'tool-group', 'text']);
    const group = assistant.parts[1];
    if (group.kind !== 'tool-group') {
      throw new Error('应为工具分组');
    }
    expect(group.steps).toHaveLength(2);
    expect(group.steps[0].status).toBe('running');
    expect(messageText(assistant)).toContain('完成');
  });

  it('中止事件写入助手消息的停止原因', () => {
    const messages = buildChatMessages([
      { id: 'u', kind: 'user', text: 'hi' },
      { id: 'r', kind: 'reply', text: '部分', streaming: false },
      { id: 'stop', kind: 'stopped', reason: 'aborted' },
    ]);
    const assistant = messages[1];
    if (assistant.kind !== 'assistant') {
      throw new Error('应为助手消息');
    }
    expect(assistant.stopped).toBe('aborted');
  });
});

describe('存储规范化', () => {
  it('设置缺省与合并', () => {
    expect(normalizeSettings(undefined).newChat).toBe('panel');
    const merged = normalizeSettings({ theme: 'dark', defaultCwd: '/w', newChat: 'attach', overlay: { enabled: false } });
    expect(merged).toEqual({ theme: 'dark', defaultCwd: '/w', newChat: 'attach', overlay: { enabled: false } });
  });

  it('快捷指令名称规范化与排序', () => {
    expect(sanitizeShortcutName('/Morning Triage!')).toBe('morning-triage');
    const list: Shortcut[] = [
      { id: 'a', name: 'a', prompt: 'a', uses: 1, createdAt: 1 },
      { id: 'b', name: 'b', prompt: 'b', uses: 5, createdAt: 2 },
    ];
    expect(sortShortcuts(list)[0].id).toBe('b');
    expect(normalizeShortcuts([{ id: 'x' }, list[0]])).toHaveLength(1);
  });

  it('站点建议词过滤空项', () => {
    expect(normalizeSuggestions({ 'a.com': ['x', ' ', ''], 'b.com': 'bad' })).toEqual({ 'a.com': ['x'] });
  });
});
