// src/main/utils/aiRuntime/ide/__tests__/chatHistoryReplayCore.test.ts
import {
  buildAssistantModelMessages,
  canonicalizeToolResultOrder,
  INTERRUPTED_TOOL_RESULT,
} from '../chat/chatHistoryReplayCore';
import { stringifyAgentAssistantPayload } from '../chat/structuredAssistantCore';
import { encodeToolRenderDetailsMarker } from '../../../../../shared/ide/toolRenderDetails';
import type { ModelMessage } from 'ai';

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

  it('历史渲染尾注在模型回放前剥离', () => {
    const marker = encodeToolRenderDetailsMarker({
      checkoutNotice: 'Edited worktree: feature (session: main)',
    });
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        {
          type: 'tool',
          toolUseId: 'c5',
          name: 'edit',
          args: {},
          result: `Updated a.ts${marker}`,
          success: true,
        },
      ],
    });
    const msgs = buildAssistantModelMessages(raw);
    const results = msgs[1].content as Array<Record<string, unknown>>;
    expect(results[0].output).toEqual({ type: 'text', value: 'Updated a.ts' });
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

  it('工具结果之后的文本拆为独立 assistant 消息（与实时响应边界一致，护前缀缓存）', () => {
    // info parts = [tool, text]：text 是工具结果回填后下一次助手响应的产出，
    // info 必须落为 [assistant(tool-call), tool(result), assistant(text)]，而非合并进同一条
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 'c9', name: 'read_file', args: {}, result: '内容', success: true },
        { type: 'text', text: '已读取，任务是……' },
      ],
    });
    const msgs = buildAssistantModelMessages(raw);
    expect(msgs).toHaveLength(3);
    expect(msgs[0].role).toBe('assistant');
    expect((msgs[0].content as Array<Record<string, unknown>>)[0]).toMatchObject({ type: 'tool-call', toolCallId: 'c9' });
    expect(msgs[1].role).toBe('tool');
    expect(msgs[2].role).toBe('assistant');
    expect(msgs[2].content).toEqual([{ type: 'text', text: '已读取，任务是……' }]);
  });

  it('按 step 还原响应边界：跨响应工具各自独立 assistant', () => {
    // info step 变化 = 新一次助手响应：连续两次单工具调用必须各自独立 assistant，与实时一致
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 'ra', name: 'read_file', args: {}, result: 'r1', success: true, step: 0 },
        { type: 'tool', toolUseId: 'rb', name: 'read_file', args: {}, result: 'r2', success: true, step: 1 },
        { type: 'text', text: '汇总完成', step: 2 },
      ],
    });
    const msgs = buildAssistantModelMessages(raw);
    expect(msgs.map((m) => m.role)).toEqual(['assistant', 'tool', 'assistant', 'tool', 'assistant']);
    expect((msgs[0].content as Array<Record<string, unknown>>)[0]).toMatchObject({ type: 'tool-call', toolCallId: 'ra' });
    expect((msgs[2].content as Array<Record<string, unknown>>)[0]).toMatchObject({ type: 'tool-call', toolCallId: 'rb' });
  });

  it('同 step 的多工具并行合并为一条 assistant + 一条 tool 结果', () => {
    // info 同 step = 同一次响应内并行工具调用：合并为一条 assistant（多 tool-call）+ 一条 tool（多 result）
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 'pa', name: 'read_file', args: {}, result: 'r1', success: true, step: 0 },
        { type: 'tool', toolUseId: 'pb', name: 'read_file', args: {}, result: 'r2', success: true, step: 0 },
      ],
    });
    const msgs = buildAssistantModelMessages(raw);
    expect(msgs.map((m) => m.role)).toEqual(['assistant', 'tool']);
    expect((msgs[0].content as Array<Record<string, unknown>>).filter((c) => c.type === 'tool-call')).toHaveLength(2);
    expect((msgs[1].content as Array<Record<string, unknown>>).filter((c) => c.type === 'tool-result')).toHaveLength(2);
  });
});

describe('canonicalizeToolResultOrder', () => {
  const assistant: ModelMessage = {
    role: 'assistant',
    content: [
      { type: 'tool-call', toolCallId: 'c1', toolName: 'a', input: {} },
      { type: 'tool-call', toolCallId: 'c2', toolName: 'b', input: {} },
    ],
  } as ModelMessage;
  const toolWith = (ids: string[]): ModelMessage =>
    ({
      role: 'tool',
      content: ids.map((id) => ({ type: 'tool-result', toolCallId: id, toolName: 'x', output: { type: 'text', value: id } })),
    }) as ModelMessage;

  it('并行工具结果乱序时归一到调用序', () => {
    const out = canonicalizeToolResultOrder([assistant, toolWith(['c2', 'c1'])]);
    expect((out[1].content as Array<{ toolCallId: string }>).map((p) => p.toolCallId)).toEqual(['c1', 'c2']);
  });

  it('已是调用序时原样返回（引用稳定，不无谓拷贝）', () => {
    const msgs = [assistant, toolWith(['c1', 'c2'])];
    expect(canonicalizeToolResultOrder(msgs)).toBe(msgs);
  });

  it('单结果 tool 消息不重排', () => {
    const msgs = [assistant, toolWith(['c2'])];
    expect(canonicalizeToolResultOrder(msgs)).toBe(msgs);
  });
});
