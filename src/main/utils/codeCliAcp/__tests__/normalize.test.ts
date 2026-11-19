// info normalize 测试：ACP sessionUpdate 各变体 → NormalizedAcpUpdate（表驱动 + 未知透传 + usage 双形状）

import { normalizeSessionUpdate } from '../normalize';

// info 表驱动夹具：params → 期望事件
const CASES: { name: string; params: unknown; expected: unknown }[] = [
  {
    name: 'agent_message_chunk → message_delta',
    params: {
      sessionId: 's',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello' } },
    },
    expected: { kind: 'message_delta', text: 'hello' },
  },
  {
    name: 'agent_thought_chunk → thinking_delta',
    params: {
      sessionId: 's',
      update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'think' } },
    },
    expected: { kind: 'thinking_delta', text: 'think' },
  },
  {
    name: 'tool_call → tool_call（含 rawInput）',
    params: {
      sessionId: 's',
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'tc1',
        title: 'Read file',
        kind: 'read',
        status: 'pending',
        content: [{ type: 'content', content: 'text body' }],
        rawInput: { path: 'a.ts' },
      },
    },
    expected: {
      kind: 'tool_call',
      toolCallId: 'tc1',
      title: 'Read file',
      kindName: 'read',
      status: 'pending',
    },
  },
  {
    name: 'tool_call_update → tool_call_update',
    params: {
      sessionId: 's',
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tc1',
        status: 'completed',
      },
    },
    expected: { kind: 'tool_call_update', toolCallId: 'tc1', status: 'completed' },
  },
  {
    name: 'plan → plan_update',
    params: {
      sessionId: 's',
      update: {
        sessionUpdate: 'plan',
        entries: [{ content: 'step', priority: 'medium', status: 'pending' }],
      },
    },
    expected: {
      kind: 'plan_update',
      entries: [{ content: 'step', priority: 'medium', status: 'pending' }],
    },
  },
  {
    name: 'available_commands_update → available_commands_update',
    params: {
      sessionId: 's',
      update: {
        sessionUpdate: 'available_commands_update',
        commands: [{ name: 'review', description: 'Review code' }],
      },
    },
    expected: { kind: 'available_commands_update', commands: [{ name: 'review', description: 'Review code' }] },
  },
  {
    name: 'current_mode_update → config_sync(mode)',
    params: { sessionId: 's', update: { sessionUpdate: 'current_mode_update', currentModeId: 'code' } },
    expected: { kind: 'config_sync', mode: 'code' },
  },
  {
    name: 'model_update → config_sync(model)',
    params: { sessionId: 's', update: { sessionUpdate: 'model_update', currentModelId: 'm2' } },
    expected: { kind: 'config_sync', model: 'm2' },
  },
  {
    name: 'usage_update（used/total 形状）→ config_sync(usage)',
    params: {
      sessionId: 's',
      update: { sessionUpdate: 'usage_update', used: 100, size: 200_000 },
    },
    expected: { kind: 'config_sync', usage: { used: 100, total: 200_000 } },
  },
  {
    name: 'usage_update（inputTokens/outputTokens/totalTokens 富形状）→ config_sync(usage)',
    params: {
      sessionId: 's',
      update: { sessionUpdate: 'usage_update', totalTokens: 300, size: 400_000 },
    },
    expected: { kind: 'config_sync', usage: { used: 300, total: 400_000, totalTokens: 300 } },
  },
  {
    name: 'usage_update（含 token 分腿与累计成本）→ config_sync(usage)',
    params: {
      sessionId: 's',
      update: {
        sessionUpdate: 'usage_update',
        used: 50,
        size: 100_000,
        inputTokens: 1_200,
        outputTokens: 500,
        cachedReadTokens: 700,
        cachedWriteTokens: 100,
        cost: { amount: 0.25, currency: 'usd' },
      },
    },
    expected: {
      kind: 'config_sync',
      usage: {
        used: 50,
        total: 100_000,
        inputTokens: 1_200,
        outputTokens: 500,
        cacheReadTokens: 700,
        cacheWriteTokens: 100,
        cost: { amount: 0.25, currency: 'USD' },
      },
    },
  },
  {
    name: 'config_option_update → config_options_sync（T29 实测回填）',
    params: {
      sessionId: 's',
      update: {
        sessionUpdate: 'config_option_update',
        configOptions: [
          {
            id: 'model',
            name: 'Model',
            category: 'model',
            type: 'select',
            currentValue: 'haiku',
            options: [{ value: 'haiku', name: 'Haiku' }],
          },
        ],
      },
    },
    expected: {
      kind: 'config_options_sync',
      options: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          type: 'select',
          currentValue: 'haiku',
          options: [{ value: 'haiku', name: 'Haiku' }],
        },
      ],
    },
  },
  {
    name: '未知变体 → agent_specific 透传',
    params: { sessionId: 's', update: { sessionUpdate: 'brand_new_variant', x: 1 } },
    expected: { kind: 'agent_specific', raw: { sessionUpdate: 'brand_new_variant', x: 1 } },
  },
];

describe('normalizeSessionUpdate', () => {
  for (const c of CASES) {
    // info 表驱动逐例断言
    it(c.name, () => {
      const result = normalizeSessionUpdate(c.params);
      if (c.expected && typeof c.expected === 'object' && 'kindName' in (c.expected as Record<string, unknown>)) {
        // info tool_call 的 kind 与保留字冲突，单独断言映射字段
        const e = c.expected as Record<string, unknown>;
        expect(result).toMatchObject({
          kind: e.kind,
          toolCallId: (e as { toolCallId?: string }).toolCallId,
          status: e.status,
        });
        expect((result as { title?: string }).title).toBe('Read file');
        expect((result as { toolKind?: string }).toolKind).toBe(e.kindName);
      } else {
        expect(result).toEqual(c.expected);
      }
    });
  }

  // info params 缺 update 字段时安全返回 agent_specific
  it('params 无 update 字段 → agent_specific', () => {
    expect(normalizeSessionUpdate({ sessionId: 's' })).toMatchObject({ kind: 'agent_specific' });
  });

  // info params 非对象 → agent_specific 不抛错
  it('params 非对象 → agent_specific 不抛错', () => {
    expect(normalizeSessionUpdate('garbage')).toMatchObject({ kind: 'agent_specific' });
  });

  // info terminal 输出：tool_call_update 的 content 里 terminal 形态 → terminal_output
  it('tool_call_update content terminal → terminal_output', () => {
    const result = normalizeSessionUpdate({
      sessionId: 's',
      update: {
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tc9',
        status: 'in_progress',
        content: [{ type: 'terminal', terminal: 'ls -la output' }],
      },
    });
    expect(result).toEqual({ kind: 'terminal_output', toolCallId: 'tc9', chunk: 'ls -la output' });
  });
});
