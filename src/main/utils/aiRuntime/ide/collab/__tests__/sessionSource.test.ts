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

  it('投影 reasoning 与结构化工具结果，且不泄露 provider 原始字段', () => {
    const entry = projectSessionEntry({
      id: 'e4',
      role: 'assistant',
      content: JSON.stringify({
        _asyncAssistant: 1,
        v: 1,
        reasoning: [
          { text: '先检查文件', signature: 'secret-signature', model: 'm1' },
          { text: '', redactedData: 'secret-redacted' },
        ],
        parts: [
          {
            type: 'tool',
            toolUseId: 'tu-2',
            name: 'view_image',
            args: { path: 'a.png' },
            result: 'raw-result',
            success: true,
            resultStructured: [
              { type: 'text', text: '图片已读取' },
              { type: 'image', source: { media_type: 'image/png', data: 'BASE64SECRET' } },
            ],
          },
        ],
      }),
    });
    expect(entry.content).toBe('');
    expect(entry.blocks).toEqual([
      { type: 'thinking', text: '先检查文件' },
      { type: 'tool-call', toolCallId: 'tu-2', toolName: 'view_image', input: { path: 'a.png' } },
      {
        type: 'tool-result',
        toolCallId: 'tu-2',
        toolName: 'view_image',
        output: [
          { type: 'text', text: '图片已读取' },
          { type: 'image', mediaType: 'image/png', bytes: 9 },
        ],
      },
    ]);
    expect(JSON.stringify(entry)).not.toContain('secret-signature');
    expect(JSON.stringify(entry)).not.toContain('BASE64SECRET');
  });

  it('投影上下文压缩记录，仅保留摘要与压缩前 token 数', () => {
    const entry = projectSessionEntry({
      id: 'c1',
      parentId: 'e2',
      kind: 'compaction',
      summary: '历史已压缩',
      tokensBefore: 1200,
      firstKeptEntryId: 'e2',
      rawPayload: 'secret',
    });
    expect(entry).toEqual({
      id: 'c1',
      parentId: 'e2',
      timestamp: undefined,
      kind: 'compaction',
      blocks: [{ type: 'compaction', summary: '历史已压缩', tokensBefore: 1200 }],
      content: '',
    });
  });
});
