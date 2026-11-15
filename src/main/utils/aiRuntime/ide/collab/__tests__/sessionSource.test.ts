/**
 * 共享会话条目投影：结构化助手消息应转换为可展示块，而不是把 JSON 原文推给 guest。
 */

import { projectSessionEntry } from '../sessionSource';

/** 构造结构化助手消息原文 */
function structuredContent(): string {
  return JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts: [
      { type: 'text', text: '已完成检查' },
      { type: 'tool', toolUseId: 'tu-1', name: 'read', args: { path: 'a.ts' }, result: 'ok', success: true },
    ],
  });
}

describe('projectSessionEntry', () => {
  it('结构化助手消息投影为文本与工具块', () => {
    const entry = projectSessionEntry({
      id: 'e1',
      role: 'assistant',
      content: structuredContent(),
    });
    expect(entry.content).toBe('');
    expect(entry.blocks).toEqual([
      { type: 'text', text: '已完成检查' },
      { type: 'tool-call', toolCallId: 'tu-1', toolName: 'read', input: { path: 'a.ts' } },
      { type: 'tool-result', toolCallId: 'tu-1', toolName: 'read', output: 'ok' },
    ]);
  });

  it('普通用户消息原样返回', () => {
    const entry = { id: 'e2', role: 'user', content: 'hello' };
    expect(projectSessionEntry(entry)).toBe(entry);
  });

  it('无法解析的结构化文本原样返回', () => {
    const entry = { id: 'e3', role: 'assistant', content: '{"_asyncAssistant":1' };
    expect(projectSessionEntry(entry)).toBe(entry);
  });
});
