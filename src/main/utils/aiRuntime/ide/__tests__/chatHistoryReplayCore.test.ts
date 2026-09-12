// src/main/utils/aiRuntime/ide/__tests__/chatHistoryReplayCore.test.ts
import { buildAssistantModelMessages, INTERRUPTED_TOOL_RESULT } from '../chat/chatHistoryReplayCore';
import { stringifyAgentAssistantPayload } from '../chat/structuredAssistantCore';

describe('chatHistoryReplayCore', () => {
  it('结构化消息展开为 assistant(tool-call) + tool(tool-result) 原生序列', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '读取文件' },
        { type: 'tool', toolUseId: 'c1', name: 'read_file', args: { relPath: 'a.ts' }, result: '内容', success: true },
      ],
    });
    const msgs = buildAssistantModelMessages(raw);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('assistant');
    const content = msgs[0].content as Array<Record<string, unknown>>;
    expect(content[0]).toMatchObject({ type: 'text', text: '读取文件' });
    expect(content[1]).toMatchObject({ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: { relPath: 'a.ts' } });
    expect(msgs[1].role).toBe('tool');
    const results = msgs[1].content as Array<Record<string, unknown>>;
    expect(results[0]).toMatchObject({ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: { type: 'text', value: '内容' } });
  });

  it('中断轮（result 空串）合成 error 结果，不产生孤儿 tool-call', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'tool', toolUseId: 'c2', name: 'run_command', args: {}, result: '', success: false }],
    });
    const msgs = buildAssistantModelMessages(raw);
    const results = msgs[1].content as Array<Record<string, unknown>>;
    expect(results[0].output).toMatchObject({ type: 'error-text', value: INTERRUPTED_TOOL_RESULT });
  });

  it('失败工具（success false 但有 result）回放为 error-text 错误语义', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'tool', toolUseId: 'c3', name: 'edit_file', args: {}, result: 'permission denied', success: false }],
    });
    const msgs = buildAssistantModelMessages(raw);
    const results = msgs[1].content as Array<Record<string, unknown>>;
    expect(results[0].output).toEqual({ type: 'error-text', value: 'permission denied' });
  });

  it('成功工具（success true）回放为 text 输出', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'tool', toolUseId: 'c4', name: 'grep', args: {}, result: '命中 3 处', success: true }],
    });
    const msgs = buildAssistantModelMessages(raw);
    const results = msgs[1].content as Array<Record<string, unknown>>;
    expect(results[0].output).toEqual({ type: 'text', value: '命中 3 处' });
  });

  it('纯文本/畸形 JSON 回退为单条纯文本 assistant 消息', () => {
    expect(buildAssistantModelMessages('普通回复')).toEqual([{ role: 'assistant', content: '普通回复' }]);
    expect(buildAssistantModelMessages('{"_asyncAssistant":1,')).toEqual([{ role: 'assistant', content: '{"_asyncAssistant":1,' }]);
  });

  it('重复 toolUseId 去重后回放', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 'd', name: 'a', args: {}, result: '1', success: true },
        { type: 'tool', toolUseId: 'd', name: 'a', args: {}, result: '2', success: true },
      ],
    });
    const msgs = buildAssistantModelMessages(raw);
    const calls = msgs[0].content as Array<Record<string, unknown>>;
    expect(calls.filter((c) => c.type === 'tool-call')).toHaveLength(1);
  });
});
