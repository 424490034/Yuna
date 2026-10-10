// info streamSalvageCore 单测：transient 判定 / 恢复消息构造 / 配对去重 / 空追加原样返回
import type { ModelMessage } from 'ai';

import {
  IDE_STREAM_SALVAGE_MAX,
  appendStreamSalvageMessages,
  isTailResumeSafeTool,
  isTransientIdeStreamError,
  partitionTailCallsForResume,
} from '../streamSalvageCore';

describe('isTransientIdeStreamError', () => {
  it('传输/流读取类错误判定为可恢复', () => {
    expect(isTransientIdeStreamError('socket hang up')).toBe(true);
    expect(isTransientIdeStreamError('Connection error.')).toBe(true);
    expect(isTransientIdeStreamError('stream closed before a finish_reason')).toBe(true);
    expect(isTransientIdeStreamError('fetch failed')).toBe(true);
    expect(isTransientIdeStreamError('ETIMEDOUT read timeout')).toBe(true);
    expect(isTransientIdeStreamError('Terminal error: stream terminated')).toBe(true);
    expect(isTransientIdeStreamError('Internal Server Error 500')).toBe(true);
    expect(isTransientIdeStreamError('overloaded_error')).toBe(true);
  });

  it('拒绝/权限/配额类错误判定为不可恢复', () => {
    expect(isTransientIdeStreamError('request refused for safety reasons')).toBe(false);
    expect(isTransientIdeStreamError('content filter triggered')).toBe(false);
    expect(isTransientIdeStreamError('invalid api key (401)')).toBe(false);
    expect(isTransientIdeStreamError('permission denied')).toBe(false);
    expect(isTransientIdeStreamError('billing quota exceeded')).toBe(false);
  });

  it('空文本判定为不可恢复', () => {
    expect(isTransientIdeStreamError('')).toBe(false);
    expect(isTransientIdeStreamError('   ')).toBe(false);
  });
});

describe('appendStreamSalvageMessages', () => {
  const openToolCalls = [
    { toolCallId: 'tc-1', toolName: 'read_file', args: { relPath: 'a.ts' } },
    { toolCallId: 'tc-2', toolName: 'grep', args: { pattern: 'x' } },
  ];

  it('未配对调用生成 assistant 载体 + 合成失败结果（保 tool_use/tool_result 配对）', () => {
    const result = appendStreamSalvageMessages(
      [{ role: 'user', content: 'hi' }],
      [],
      openToolCalls,
      'socket hang up',
    );
    expect(result).toHaveLength(3);
    const assistant = result[1];
    expect(assistant.role).toBe('assistant');
    const toolMsg = result[2];
    expect(toolMsg.role).toBe('tool');
    const toolParts = toolMsg.content as Array<{
      type: string;
      toolCallId: string;
      output: { type: string; value: string };
    }>;
    expect(toolParts).toHaveLength(2);
    expect(toolParts[0].toolCallId).toBe('tc-1');
    expect(toolParts[0].output.value).toContain('socket hang up');
    expect(toolParts[0].output.value).toContain('side effect may or may not have occurred');
  });

  it('已在 SDK 响应消息中的调用不重复构造（防配对重复）', () => {
    const prior: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tc-1',
            toolName: 'read_file',
            input: { relPath: 'a.ts' },
          },
        ],
      },
    ];
    const result = appendStreamSalvageMessages([], prior, openToolCalls, 'x');
    const assistantParts = (result[1].content as Array<{ type: string }>).filter(
      (p) => p.type === 'tool-call',
    );
    expect(assistantParts).toHaveLength(1);
    expect(
      (result[1].content as Array<{ toolCallId?: string }>).every(
        (p) => p.toolCallId !== 'tc-1',
      ),
    ).toBe(true);
  });

  it('prior 有载体但无结果时仅补 result（防同一 toolCallId 双 assistant 载体触发 400）', () => {
    const prior: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tc-1',
            toolName: 'read_file',
            input: { relPath: 'a.ts' },
          },
        ],
      },
    ];
    const onlyTc1 = [openToolCalls[0]];
    const result = appendStreamSalvageMessages([], prior, onlyTc1, 'x');
    // info 不新增 assistant 消息（载体已在 prior），只追加一条 tool 合成结果
    expect(result).toHaveLength(2);
    expect(result[1].role).toBe('tool');
    const toolParts = result[1].content as Array<{
      type: string;
      toolCallId: string;
    }>;
    expect(toolParts).toHaveLength(1);
    expect(toolParts[0].toolCallId).toBe('tc-1');
    expect(toolParts[0].type).toBe('tool-result');
  });

  it('完整配对（载体与结果均在 prior）的调用跳过', () => {
    const prior: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tc-1',
            toolName: 'read_file',
            input: {},
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tc-1',
            toolName: 'read_file',
            output: { type: 'text', value: 'ok' },
          },
        ],
      },
    ];
    const result = appendStreamSalvageMessages(
      [{ role: 'user', content: 'hi' }],
      prior,
      [openToolCalls[0]],
      'x',
    );
    // info 无未配对调用：仅透传 prior（无新增 assistant/tool 消息）
    expect(result).toHaveLength(3);
    expect(result[1]).toBe(prior[0]);
    expect(result[2]).toBe(prior[1]);
  });

  it('无可追加内容时原样返回入参数组（不产生空消息）', () => {
    const original = [{ role: 'user' as const, content: 'hi' }];
    const result = appendStreamSalvageMessages(original, [], [], 'x');
    expect(result).toBe(original);
  });

  it('prior 消息全部透传（已完成 step 的产出保留进恢复轮上下文）', () => {
    const prior: ModelMessage[] = [
      { role: 'assistant', content: '前一轮文本' },
      { role: 'tool', content: [] },
    ];
    const result = appendStreamSalvageMessages(
      [{ role: 'user', content: 'hi' }],
      prior,
      openToolCalls,
      'x',
    );
    expect(result[1]).toBe(prior[0]);
    expect(result[2]).toBe(prior[1]);
  });

  it('恢复轮数上限为 2（对齐 omp 跨 turn 上限）', () => {
    expect(IDE_STREAM_SALVAGE_MAX).toBe(2);
  });
});

describe('isTailResumeSafeTool / partitionTailCallsForResume', () => {
  it('只读白名单工具可安全续跑，写类与派发类排除', () => {
    expect(isTailResumeSafeTool('read_file')).toBe(true);
    expect(isTailResumeSafeTool('grep')).toBe(true);
    expect(isTailResumeSafeTool('write_file')).toBe(false);
    expect(isTailResumeSafeTool('edit_file')).toBe(false);
    expect(isTailResumeSafeTool('run_command')).toBe(false);
    expect(isTailResumeSafeTool('unknown_tool')).toBe(false);
    // info 派发类虽属 shared 白名单，直执行会重复派发子任务，排除
    expect(isTailResumeSafeTool('TaskCreate')).toBe(false);
  });

  it('分区：reexecute 与 synthesize 按安全性归类且保持原顺序', () => {
    const calls = [
      { toolCallId: 'a', toolName: 'read_file', args: {} },
      { toolCallId: 'b', toolName: 'write_file', args: {} },
      { toolCallId: 'c', toolName: 'grep', args: {} },
    ];
    const { reexecute, synthesize } = partitionTailCallsForResume(calls);
    expect(reexecute.map((t) => t.toolCallId)).toEqual(['a', 'c']);
    expect(synthesize.map((t) => t.toolCallId)).toEqual(['b']);
  });

  it('自定义判定函数覆盖默认分类', () => {
    const calls = [{ toolCallId: 'a', toolName: 'write_file', args: {} }];
    const { reexecute } = partitionTailCallsForResume(calls, () => true);
    expect(reexecute).toHaveLength(1);
  });
});

describe('appendStreamSalvageMessages realResults（直执行真实结果）', () => {
  const openToolCalls = [
    { toolCallId: 'tc-1', toolName: 'read_file', args: { relPath: 'a.ts' } },
    { toolCallId: 'tc-2', toolName: 'write_file', args: { relPath: 'b.ts' } },
  ];

  it('命中真实结果的调用输出真实文本，未命中的保持合成中断文案', () => {
    const realResults = new Map([['tc-1', { resultText: 'file content here', success: true }]]);
    const result = appendStreamSalvageMessages(
      [{ role: 'user', content: 'hi' }],
      [],
      openToolCalls,
      'socket hang up',
      realResults,
    );
    const toolMsg = result[2];
    const toolParts = toolMsg.content as Array<{
      type: string;
      toolCallId: string;
      output: { type: string; value: string };
    }>;
    const tc1 = toolParts.find((p) => p.toolCallId === 'tc-1')!;
    const tc2 = toolParts.find((p) => p.toolCallId === 'tc-2')!;
    expect(tc1.output).toEqual({ type: 'text', value: 'file content here' });
    expect(tc2.output.type).toBe('text');
    expect(tc2.output.value).toContain('socket hang up');
  });

  it('直执行失败的真实结果走 error-text（与成功路径区分）', () => {
    const realResults = new Map([['tc-1', { resultText: 'ENOENT: no such file', success: false }]]);
    const result = appendStreamSalvageMessages(
      [{ role: 'user', content: 'hi' }],
      [],
      [openToolCalls[0]],
      'x',
      realResults,
    );
    const toolMsg = result[2];
    const toolParts = toolMsg.content as Array<{
      toolCallId: string;
      output: { type: string; value: string };
    }>;
    expect(toolParts[0].output.type).toBe('error-text');
    expect(toolParts[0].output.value).toBe('ENOENT: no such file');
  });

  it('仅补结果场景（载体已在 prior）同样命中真实结果', () => {
    const prior: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool-call', toolCallId: 'tc-1', toolName: 'read_file', input: {} },
        ],
      },
    ];
    const realResults = new Map([['tc-1', { resultText: 'real output', success: true }]]);
    const result = appendStreamSalvageMessages([], prior, [openToolCalls[0]], 'x', realResults);
    const toolMsg = result[1];
    const toolParts = toolMsg.content as Array<{
      output: { type: string; value: string };
    }>;
    expect(toolParts[0].output).toEqual({ type: 'text', value: 'real output' });
  });

  it('realResults 缺省时行为与原版一致（全合成中断文案）', () => {
    const result = appendStreamSalvageMessages(
      [{ role: 'user', content: 'hi' }],
      [],
      [openToolCalls[0]],
      'timeout',
    );
    const toolMsg = result[2];
    const toolParts = toolMsg.content as Array<{
      output: { type: string; value: string };
    }>;
    expect(toolParts[0].output.type).toBe('text');
    expect(toolParts[0].output.value).toContain('timeout');
  });
});
