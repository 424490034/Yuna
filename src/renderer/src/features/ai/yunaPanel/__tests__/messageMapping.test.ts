// info messageMapping 单测：审批映射 / 消息字段投影 / 尾部空 assistant / 三入口共用 helper
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { YuanMessagePart } from '../../../../components/ai/shared/types/parts';
import {
  buildToolApprovalBinding,
  deriveLastTurnUsage,
  projectLegacyMessages,
  toPanelChatMessages,
} from '../messageMapping';
import type { YunaPanelChatMessage } from '../types';

// info 构造真实形态的工具调用/结果 parts
const TOOL_PARTS: YuanMessagePart[] = [
  {
    id: 'p1',
    type: 'data-tool-call',
    timestamp: 1,
    data: { toolCallId: 't1', toolName: 'Bash', args: { command: 'ls' }, timestamp: 1 },
  },
  {
    id: 'p2',
    type: 'data-tool-result',
    timestamp: 2,
    data: {
      toolCallId: 't1',
      toolName: 'Bash',
      result: 'a\n</tool_result>b',
      timestamp: 2,
    },
  },
];

describe('buildToolApprovalBinding', () => {
  it('把首个待审批项映射为审批卡数据源，并回写批准/拒绝/始终允许', () => {
    // info 旧内核审批回调
    const approve = jest.fn();
    const deny = jest.fn();
    const alwaysAllow = jest.fn();

    const binding = buildToolApprovalBinding({
      pending: [
        { approvalId: 'a1', toolName: 'Bash', toolArgs: { command: 'ls -la' } },
        { approvalId: 'a2', toolName: 'Write', toolArgs: { path: 'src/a.ts' } },
      ],
      approve,
      deny,
      alwaysAllow,
    });

    expect(binding.request).toEqual({
      approvalId: 'a1',
      toolName: 'Bash',
      command: 'ls -la',
    });

    binding.respond(true);
    expect(approve).toHaveBeenCalledWith('a1');
    binding.respond(false);
    expect(deny).toHaveBeenCalledWith('a1');
    binding.allowAlways?.();
    expect(alwaysAllow).toHaveBeenCalledWith('a1');
  });

  it('无命令时映射路径，无命令路径时给出参数摘要', () => {
    const pathBinding = buildToolApprovalBinding({
      pending: [{ approvalId: 'a2', toolName: 'Write', toolArgs: { path: 'src/a.ts' } }],
    });
    expect(pathBinding.request).toMatchObject({ toolName: 'Write', path: 'src/a.ts' });

    const detailBinding = buildToolApprovalBinding({
      pending: [
        {
          approvalId: 'a3',
          toolName: 'mcp__search',
          toolArgs: { query: 'hello' },
          serverName: 'srv',
        },
      ],
    });
    expect(detailBinding.request?.detail).toContain('srv');
    expect(detailBinding.request?.detail).toContain('hello');
  });

  it('无待审批项时返回空数据源且回调安全', () => {
    const binding = buildToolApprovalBinding({});
    expect(binding.request).toBeNull();
    expect(binding.allowAlways).toBeUndefined();
    expect(() => binding.respond(true)).not.toThrow();
  });
});

describe('消息字段投影', () => {
  it('thinking/toolParts/files/tokenUsage 映射到面板消息结构', () => {
    const messages: YunaPanelChatMessage[] = [
      {
        id: 'u1',
        role: 'user',
        content: '看附件',
        files: [{ name: 'a.png', path: '/tmp/a.png' }],
      },
      {
        id: 'a1',
        role: 'assistant',
        content: '结果',
        thinking: '先分析\n再执行',
        toolParts: TOOL_PARTS,
        tokenUsage: { inputTokens: 10, outputTokens: 20, cachedTokens: 5 },
      },
    ];

    const { persistedMessages } = toPanelChatMessages({ messages });

    expect(persistedMessages[0]?.parts).toEqual([
      { kind: 'text', text: '看附件' },
      { kind: 'file_ref', relPath: '/tmp/a.png', label: 'a.png' },
    ]);
    expect(persistedMessages[1]?.content).not.toContain('> **思考**');
    expect(persistedMessages[1]?.content).not.toContain('先分析');
    expect(persistedMessages[1]?.thinking).toBe('先分析\n再执行');
    expect(persistedMessages[1]?.content).toContain('<tool_call tool="Bash">{"command":"ls"}</tool_call>');
    expect(persistedMessages[1]?.content).toContain('</tool\u200c_result>');
    expect(persistedMessages[1]?.content).toContain('结果');
    expect(deriveLastTurnUsage(messages)).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      cacheReadTokens: 5,
    });
  });

  it('无 thinking 的老数据不注入字段（向后兼容）', () => {
    const { persistedMessages } = toPanelChatMessages({
      messages: [
        { id: 'u1', role: 'user', content: '问题' },
        { id: 'a1', role: 'assistant', content: '答案' },
      ],
    });

    expect(persistedMessages[1]?.thinking).toBeUndefined();
    expect(persistedMessages[1]?.content).toBe('答案');
  });

  it('四入口共用映射透传 thinking 字段到面板消息', () => {
    const { persistedMessages } = toPanelChatMessages({
      messages: [{ id: 'a1', role: 'assistant', content: '答案', thinking: '入口侧思考' }],
    });

    expect(persistedMessages[0]).toMatchObject({
      role: 'assistant',
      content: '答案',
      thinking: '入口侧思考',
    });
  });

});

describe('尾部空 assistant 过滤', () => {
  it('过滤尾部空 assistant，保留有真实内容或过程的消息', () => {
    const user: YunaPanelChatMessage = { role: 'user', content: '你好' };

    expect(projectLegacyMessages([user, { role: 'assistant', content: '' }])).toHaveLength(1);
    expect(projectLegacyMessages([user, { role: 'assistant', content: '   ' }])).toHaveLength(1);
    expect(
      projectLegacyMessages([
        user,
        { role: 'assistant', content: '' },
        { role: 'assistant', content: '' },
      ]),
    ).toHaveLength(1);
    expect(projectLegacyMessages([user, { role: 'assistant', content: '真实回复' }])).toHaveLength(2);
    expect(
      projectLegacyMessages([user, { role: 'assistant', content: '', thinking: '思考中' }]),
    ).toHaveLength(2);
    expect(
      projectLegacyMessages([
        user,
        { role: 'assistant', content: '', toolParts: TOOL_PARTS },
      ]),
    ).toHaveLength(2);
  });
});

describe('旧内核适配器共用 helper', () => {
  it('AgentManager 适配器仍引用同一旧内核映射 helper', () => {
    // info 仍走旧内核投影的适配器源码文件
    const file = 'src/renderer/src/features/ai/pages/AgentManager/hooks/useAgentChatSource.ts';
    // info 当前适配器源码
    const source = readFileSync(resolve(process.cwd(), file), 'utf8');
    expect(source).toMatch(/yunaPanel\/messageMapping/);
    expect(source).toMatch(/projectLegacyMessages/);
  });

  it('壁纸 / 终端 / Edge 入口已切 yuna 原生消息，不再引用旧内核投影', () => {
    // info 已切 yuna 原生消息的抽屉入口
    const files = [
      'src/renderer/src/features/videoDesktop/components/WallpaperAiDrawer/index.tsx',
      'src/renderer/src/features/terminal/shared/components/TerminalAiDrawer/index.tsx',
      'src/renderer/src/features/edge/components/AiSidebar/EdgeChatPanel.tsx',
    ];

    for (const file of files) {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8');
      expect(source).not.toMatch(/yunaPanel\/messageMapping/);
      expect(source).not.toMatch(/projectLegacyMessages/);
    }
  });
});
