/**
 * 会话分支图子项投影测试：思考/正文/工具调用提取、敏感字段过滤与正文回退。
 */
import {
  buildSessionGraph,
  SESSION_GRAPH_BLOCK_PREVIEW_CHARS,
} from '../sessionGraphCore';
import type { SessionEntry } from '../sessionEntriesCore';
import type { MessageContentBlock } from '../sessionMessageBlocksCore';

/** 构造带内容块的 assistant 消息条目 */
function assistant(id: string, parentId: string | null, blocks: MessageContentBlock[], content = ''): SessionEntry {
  return { id, parentId, timestamp: 1, kind: 'message', role: 'assistant', content, blocks };
}

describe('buildSessionGraph 子项投影', () => {
  it('按顺序提取思考、正文与工具调用，工具只保留名称', () => {
    const graph = buildSessionGraph([
      assistant('a1', null, [
        { type: 'thinking', text: '先想一下', signature: 'secret-signature' },
        { type: 'text', text: '回答正文' },
        { type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: { path: '/secret/path' } },
      ]),
    ]);
    expect(graph.nodes[0]?.blocks).toEqual([
      { kind: 'thinking', text: '先想一下' },
      { kind: 'text', text: '回答正文' },
      { kind: 'tool', text: 'read_file' },
    ]);
  });

  it('无内容块时回退到正文单块', () => {
    const graph = buildSessionGraph([
      { id: 'a1', parentId: null, timestamp: 1, kind: 'message', role: 'assistant', content: '仅有正文' },
    ]);
    expect(graph.nodes[0]?.blocks).toEqual([{ kind: 'text', text: '仅有正文' }]);
  });

  it('思考与正文折叠空白并按子项上限截断', () => {
    const long = `  ${'x'.repeat(SESSION_GRAPH_BLOCK_PREVIEW_CHARS + 12)}\n\n尾部  `;
    const graph = buildSessionGraph([
      assistant('a1', null, [{ type: 'text', text: long }]),
    ]);
    const text = graph.nodes[0]?.blocks?.[0]?.text ?? '';
    expect(text.endsWith('…')).toBe(true);
    expect(text.length).toBe(SESSION_GRAPH_BLOCK_PREVIEW_CHARS + 1);
    expect(text.includes('\n')).toBe(false);
  });

  it('非 assistant 消息不携带子项', () => {
    const graph = buildSessionGraph([
      { id: 'u1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '你好' },
      assistant('a1', 'u1', []),
    ]);
    expect(graph.nodes.find((node) => node.id === 'u1')?.blocks).toBeUndefined();
    // info 空内容块的 assistant 若无正文则不带子项
    expect(graph.nodes.find((node) => node.id === 'a1')?.blocks).toBeUndefined();
  });

  it('无内容块时解析结构化助手载荷的思考、正文与工具', () => {
    const content = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      reasoning: [{ text: '结构化思考' }],
      parts: [
        { type: 'text', text: '结构化正文' },
        { type: 'tool', toolUseId: 'c1', name: 'bash', args: {}, result: '', success: true },
      ],
    });
    const graph = buildSessionGraph([
      { id: 'a1', parentId: null, timestamp: 1, kind: 'message', role: 'assistant', content },
    ]);
    expect(graph.nodes[0]?.blocks).toEqual([
      { kind: 'thinking', text: '结构化思考' },
      { kind: 'text', text: '结构化正文' },
      { kind: 'tool', text: 'bash' },
    ]);
  });
});
