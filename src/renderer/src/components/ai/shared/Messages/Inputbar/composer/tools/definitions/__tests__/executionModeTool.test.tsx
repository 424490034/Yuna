// info executionModeTool 测试
// info 验证执行模式工具定义元数据、5 档选项(含 auto)、launcher 注册与模式选择行为

import React from 'react';
import { render } from '@testing-library/react';
import executionModeTool, {
  EXECUTION_MODE_CARDS,
  EXECUTION_MODE_LAUNCHER_ID,
} from '../executionModeTool';
import type { ToolRenderContext } from '../../../toolRuntime/types';

// info mock useAgent
const mockUseAgent = jest.fn();
jest.mock('../../../adapter/useAgent', () => ({
  useAgent: (...args: unknown[]) => mockUseAgent(...args),
}));

// info mock useUpdateAgent
const mockUpdateAgent = jest.fn();
jest.mock('../../../adapter/useUpdateAgent', () => ({
  useUpdateAgent: () => ({
    updateAgent: mockUpdateAgent,
    isLoading: false,
  }),
}));

// info mock searchAliases
jest.mock('../../../quickPanel/searchAliases', () => ({
  getQuickPanelSearchAliases: (label: string) => [label],
}));

// info 构造 runtime 上下文
function makeContext(
  over: Partial<ToolRenderContext<readonly [], readonly []>> = {},
): ToolRenderContext<readonly [], readonly []> {
  return {
    scope: 'chat',
    model: undefined,
    session: { agentId: 'agent-1' },
    state: {},
    actions: {},
    launcher: {
      registerLaunchers: jest.fn().mockReturnValue(() => undefined),
    },
    t: (key: string) => key,
    ...over,
  } as unknown as ToolRenderContext<readonly [], readonly []>;
}

// info 渲染工具 runtime(ComponentType 需经 React.createElement 调用)
function renderToolRuntime(
  context: ToolRenderContext<readonly [], readonly []>,
): void {
  const Runtime = executionModeTool.composer!.runtime!;
  render(
    React.createElement(
      Runtime as unknown as React.ComponentType<{
        context: ToolRenderContext<readonly [], readonly []>;
      }>,
      { context },
    ),
  );
}

describe('executionModeTool 元数据', () => {
  it('key 为 execution_mode', () => {
    expect(executionModeTool.key).toBe('execution_mode');
  });

  it('label 为 执行模式', () => {
    expect(executionModeTool.label).toBe('执行模式');
  });

  it('chat 作用域可见(agent 已有 permissionModeTool)', () => {
    expect(executionModeTool.visibleInScopes).toEqual(['chat']);
  });

  it('composer runtime 已定义', () => {
    expect(executionModeTool.composer?.runtime).toBeDefined();
  });
});

describe('EXECUTION_MODE_CARDS 执行模式选项', () => {
  it('包含 5 档(与主进程 normalizeClaudePermissionMode 白名单对齐)', () => {
    const modes = EXECUTION_MODE_CARDS.map((c) => c.mode);
    expect(modes).toEqual([
      'default',
      'acceptEdits',
      'plan',
      'bypassPermissions',
      'auto',
    ]);
  });

  it('包含 auto 档(方案 3 补齐)', () => {
    const autoCard = EXECUTION_MODE_CARDS.find((c) => c.mode === 'auto');
    expect(autoCard).toBeDefined();
    expect(autoCard?.label).toBe('自动');
  });

  it('每档都有中文标签与描述', () => {
    for (const card of EXECUTION_MODE_CARDS) {
      expect(card.label).toBeTruthy();
      expect(card.description).toBeTruthy();
    }
  });
});

describe('ExecutionModeToolRuntime launcher 注册', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseAgent.mockReturnValue({
      agent: { id: 'agent-1', configuration: { permission_mode: 'plan' } },
      isLoading: false,
    });
    mockUpdateAgent.mockResolvedValue(true);
  });

  it('注册 launcher id=execution-mode 且 sources 仅 root-panel', () => {
    const context = makeContext();
    renderToolRuntime(context);

    const registerLaunchers = context.launcher.registerLaunchers as jest.Mock;
    expect(registerLaunchers).toHaveBeenCalledTimes(1);
    const launchers = registerLaunchers.mock.calls[0][0] as Array<{
      id: string;
      kind: string;
      sources: readonly string[];
    }>;
    expect(launchers[0].id).toBe(EXECUTION_MODE_LAUNCHER_ID);
    expect(launchers[0].kind).toBe('panel');
    // info sources 仅 root-panel:避免 launcher 覆盖自定义工具栏 custom tool 的 disabled 门控
    expect(launchers[0].sources).toEqual(['root-panel']);
    expect(launchers[0].sources).not.toContain('popover');
  });

  it('featureType 会话优先使用 featureType 作为 agentId 读取', () => {
    const context = makeContext({ session: { featureType: 'edge' } });
    renderToolRuntime(context);

    // info 应读取 featureType 对应 agent 配置
    expect(mockUseAgent).toHaveBeenCalledWith('edge');
  });

  it('无 agent 且无 featureType 时不渲染 launcher(不注册)', () => {
    const context = makeContext({ session: { agentId: undefined, featureType: undefined } });
    mockUseAgent.mockReturnValue({ agent: null, isLoading: false });
    renderToolRuntime(context);

    const registerLaunchers = context.launcher.registerLaunchers as jest.Mock;
    expect(registerLaunchers).not.toHaveBeenCalled();
  });
});
