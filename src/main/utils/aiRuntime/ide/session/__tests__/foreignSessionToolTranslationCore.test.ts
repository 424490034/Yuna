/**
 * @jest-environment node
 */
/**
 * 外部工具翻译测试
 *
 * 覆盖：Claude/Codex/Antigravity 工具名与参数翻译、shell 结果包络剥离、无对应工具保留原样。
 */

import type { MessageContentBlock } from '../sessionMessageBlocksCore';
import type { SessionEntry } from '../sessionEntriesCore';
import { translateForeignSessionTools } from '../foreignSessionToolTranslationCore';

/** 构造一条消息条目 */
function messageEntry(id: string, parentId: string | null, role: 'assistant' | 'tool', blocks: MessageContentBlock[]): SessionEntry {
  return { id, parentId, timestamp: 1, kind: 'message', role, content: '', blocks };
}

/** 读取单条翻译后条目的首个块 */
function firstBlock(entries: SessionEntry[]): MessageContentBlock | undefined {
  const entry = entries[0];
  return entry.kind === 'message' ? entry.blocks?.[0] : undefined;
}

describe('外部工具翻译', () => {
  it('翻译 Claude Bash 与退出码结果包络', () => {
    const entries: SessionEntry[] = [
      messageEntry('a', null, 'assistant', [{ type: 'tool-call', toolCallId: 't1', toolName: 'Bash', input: { command: 'ls' } }]),
      messageEntry('b', 'a', 'tool', [
        { type: 'tool-result', toolCallId: 't1', toolName: 'Bash', output: 'Exit code 0\n内容' },
      ]),
    ];
    const out = translateForeignSessionTools('claude', entries);
    expect(firstBlock([out[0]])).toMatchObject({ type: 'tool-call', toolName: 'bash', input: { command: 'ls' } });
    expect(firstBlock([out[1]])).toMatchObject({ type: 'tool-result', toolName: 'bash', output: '内容' });
  });

  it('翻译 Claude Read/Edit 与计划为本地 todo', () => {
    const entries: SessionEntry[] = [
      messageEntry('a', null, 'assistant', [
        { type: 'tool-call', toolCallId: 'r', toolName: 'Read', input: { file_path: 'a.ts', offset: 3, limit: 2 } },
        { type: 'tool-call', toolCallId: 'e', toolName: 'Edit', input: { file_path: 'a.ts', old_string: 'x', new_string: 'y' } },
        {
          type: 'tool-call',
          toolCallId: 't',
          toolName: 'TodoWrite',
          input: { todos: [{ content: '第一步', status: 'completed' }, { content: '第二步', status: 'in_progress' }] },
        },
      ]),
    ];
    const blocks = (translateForeignSessionTools('claude', entries)[0] as Extract<SessionEntry, { kind: 'message' }>).blocks ?? [];
    expect(blocks[0]).toMatchObject({ type: 'tool-call', toolName: 'read', input: { path: 'a.ts:3-4' } });
    expect(blocks[1]).toMatchObject({ type: 'tool-call', toolName: 'edit', input: { path: 'a.ts', old_string: 'x', new_string: 'y' } });
    expect(blocks[2]).toMatchObject({
      type: 'tool-call',
      toolName: 'todo',
      input: { op: 'replace', todos: [{ content: '第一步', status: 'completed' }, { content: '第二步', status: 'in_progress' }] },
    });
  });

  it('翻译 Codex shell、apply_patch 与 MCP 工具名', () => {
    const entries: SessionEntry[] = [
      messageEntry('a', null, 'assistant', [
        { type: 'tool-call', toolCallId: 'c1', toolName: 'shell', input: JSON.stringify({ command: 'ls', workdir: '/w' }) },
        { type: 'tool-call', toolCallId: 'c2', toolName: 'apply_patch', input: { input: '***' } },
        { type: 'tool-call', toolCallId: 'c3', toolName: 'github/search', input: { q: 'x' } },
      ]),
      messageEntry('b', 'a', 'tool', [
        {
          type: 'tool-result',
          toolCallId: 'c1',
          toolName: 'shell',
          output: 'Exit code: 0\nWall time: 0.1 seconds\nOutput:\n结果',
        },
      ]),
    ];
    const out = translateForeignSessionTools('codex', entries);
    const blocks = (out[0] as Extract<SessionEntry, { kind: 'message' }>).blocks ?? [];
    expect(blocks[0]).toMatchObject({ toolName: 'bash', input: { command: 'ls', cwd: '/w' } });
    expect(blocks[1]).toMatchObject({ toolName: 'edit', input: { input: '***' } });
    expect(blocks[2]).toMatchObject({ toolName: 'mcp__github__search' });
    expect(firstBlock([out[1]])).toMatchObject({ toolName: 'bash', output: '结果' });
  });

  it('翻译 Antigravity run_command/read_file/update_steps 并剥离退出码头', () => {
    const entries: SessionEntry[] = [
      messageEntry('a', null, 'assistant', [
        { type: 'tool-call', toolCallId: 'x1', toolName: 'run_command', input: { CommandLine: 'pwd', Cwd: '/w' } },
        { type: 'tool-call', toolCallId: 'x2', toolName: 'read_file', input: { Path: 'a.ts', StartLine: 2, EndLine: 5 } },
        { type: 'tool-call', toolCallId: 'x3', toolName: 'update_steps', input: { steps: [{ title: '步骤', status: 'pending' }] } },
      ]),
      messageEntry('b', 'a', 'tool', [
        {
          type: 'tool-result',
          toolCallId: 'x1',
          toolName: 'run_command',
          output: 'Command exited with code 0.\n\nCommand output:\n输出',
        },
      ]),
    ];
    const out = translateForeignSessionTools('agy', entries);
    const blocks = (out[0] as Extract<SessionEntry, { kind: 'message' }>).blocks ?? [];
    expect(blocks[0]).toMatchObject({ toolName: 'bash', input: { command: 'pwd', cwd: '/w' } });
    expect(blocks[1]).toMatchObject({ toolName: 'read', input: { path: 'a.ts:2-5' } });
    expect(blocks[2]).toMatchObject({ toolName: 'todo', input: { op: 'replace', todos: [{ content: '步骤', status: 'pending' }] } });
    expect(firstBlock([out[1]])).toMatchObject({ toolName: 'bash', output: '输出' });
  });

  it('无对应本地工具时保留外来名与原始入参', () => {
    const entries: SessionEntry[] = [
      messageEntry('a', null, 'assistant', [{ type: 'tool-call', toolCallId: 'z', toolName: 'ExternalThing', input: { q: 1 } }]),
      messageEntry('b', 'a', 'tool', [
        { type: 'tool-result', toolCallId: 'z', toolName: 'ExternalThing', output: 'raw' },
      ]),
    ];
    const out = translateForeignSessionTools('claude', entries);
    expect(firstBlock([out[0]])).toMatchObject({ toolName: 'ExternalThing', input: { q: 1 } });
    expect(firstBlock([out[1]])).toMatchObject({ toolName: 'ExternalThing', output: 'raw' });
  });
});
