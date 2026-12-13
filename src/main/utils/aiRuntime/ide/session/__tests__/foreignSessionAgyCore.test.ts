/**
 * @jest-environment node
 */
/**
 * Antigravity 转录解析测试
 *
 * 覆盖：用户输入提取、规划响应与工具调用、工具结果配对与翻译、检查点转压缩、重复 step 去重。
 */

import { parseForeignSession } from '../foreignSessionImportCore';

/** JSONL 编码 */
function toJsonl(records: readonly unknown[]): string {
  return records.map((record) => JSON.stringify(record)).join('\n');
}

describe('Antigravity 转录解析', () => {
  it('解析用户/规划/工具/检查点并翻译为本地工具', () => {
    const text = toJsonl([
      {
        type: 'USER_INPUT',
        step_index: 0,
        created_at: 1_700_000_000_000,
        content: '<USER_REQUEST>\n你好\n</USER_REQUEST>',
      },
      {
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        created_at: 1_700_000_000_100,
        source: 'MODEL',
        model: 'gemini-x',
        thinking: '思考',
        content: '回复',
        status: 'DONE',
        tool_calls: [{ name: 'run_command', args: { CommandLine: 'ls', Cwd: '/w' } }],
      },
      {
        type: 'RUN',
        source: 'MODEL',
        step_index: 2,
        created_at: 1_700_000_000_200,
        status: 'DONE',
        content: 'Step Id: 2\nCreated At: 2024-01-01T00:00:00Z\nCompleted At: 2024-01-01T00:00:01Z\n执行结果',
      },
      {
        type: 'CHECKPOINT',
        step_index: 3,
        created_at: 1_700_000_000_300,
        content: '摘要内容',
      },
      {
        type: 'UNKNOWN_STEP',
        step_index: 4,
        created_at: 1_700_000_000_400,
      },
    ]);

    const result = parseForeignSession({ source: 'agy', text, sourceId: 'conv1' });

    expect(result.source).toBe('agy');
    expect(result.sourceId).toBe('conv1');
    expect(result.skipped.some((item) => item.reason === 'unsupported-record')).toBe(true);

    const messages = result.entries.filter((entry) => entry.kind === 'message');
    expect(messages[0]).toMatchObject({ role: 'user', content: '你好' });

    const assistant = messages.find((entry) => entry.role === 'assistant');
    expect(assistant?.blocks?.map((block) => block.type)).toEqual(['thinking', 'text', 'tool-call']);
    expect(assistant?.blocks?.[2]).toMatchObject({ toolName: 'bash', input: { command: 'ls', cwd: '/w' } });

    const tool = messages.find((entry) => entry.role === 'tool');
    expect(tool?.blocks?.[0]).toMatchObject({ type: 'tool-result', toolName: 'bash', output: '执行结果' });

    expect(result.entries.some((entry) => entry.kind === 'model_change')).toBe(true);
    const compaction = result.entries.find((entry) => entry.kind === 'compaction');
    expect(compaction).toMatchObject({ summary: '摘要内容' });
  });

  it('重复 step_index 保留最后一条', () => {
    const text = toJsonl([
      { type: 'USER_INPUT', step_index: 0, created_at: 1_700_000_000_000, content: 'A' },
      { type: 'USER_INPUT', step_index: 1, created_at: 1_700_000_000_100, content: '旧' },
      { type: 'USER_INPUT', step_index: 1, created_at: 1_700_000_000_200, content: '新' },
    ]);
    const result = parseForeignSession({ source: 'agy', text, sourceId: 'conv2' });
    const messages = result.entries.filter((entry) => entry.kind === 'message');
    expect(messages.map((entry) => entry.content)).toEqual(['A', '新']);
  });

  it('紧凑转录还原被重编码的工具参数', () => {
    const text = toJsonl([
      {
        type: 'PLANNER_RESPONSE',
        step_index: 0,
        created_at: 1_700_000_000_000,
        model: 'gemini-x',
        tool_calls: [{ name: 'read_file', args: { Path: JSON.stringify('a.ts'), StartLine: JSON.stringify(2) } }],
      },
    ]);
    const result = parseForeignSession({ source: 'agy', text, sourceId: 'conv3', compact: true });
    const assistant = result.entries.find((entry) => entry.kind === 'message');
    expect(assistant?.kind === 'message' ? assistant.blocks?.[0] : undefined).toMatchObject({
      toolName: 'read',
      input: { path: 'a.ts:2-' },
    });
  });

  it('错误步骤转为错误消息而非工具结果', () => {
    const text = toJsonl([
      {
        type: 'PLANNER_RESPONSE',
        step_index: 0,
        created_at: 1_700_000_000_000,
        source: 'MODEL',
        tool_calls: [{ name: 'run_command', args: { CommandLine: 'x' } }],
      },
      {
        type: 'ERROR_MESSAGE',
        source: 'MODEL',
        step_index: 1,
        created_at: 1_700_000_000_100,
        error: '失败原因',
      },
    ]);
    const result = parseForeignSession({ source: 'agy', text, sourceId: 'conv4' });
    const errorEntry = result.entries.find((entry) => entry.kind === 'message' && entry.status === 'error');
    expect(errorEntry).toMatchObject({ content: '失败原因' });
  });
});
