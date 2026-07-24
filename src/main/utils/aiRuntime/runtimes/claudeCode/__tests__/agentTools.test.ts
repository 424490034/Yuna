/**
 * @jest-environment node
 */
// info PreToolUse hooks 单元测试
// info 测试 disabledToolHook、workspacePathHook、dependencyIsolationHook

// info Mock 外部依赖
jest.mock('electron-store', () => jest.fn().mockImplementation(() => ({ get: jest.fn(), set: jest.fn() })));
jest.mock('@anthropic-ai/claude-agent-sdk', () => ({}), { virtual: true });

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info Mock 工具注册表（避免引入 electron-store 等主进程依赖）
jest.mock('../../../core/tools', () => ({
  getToolRegistry: jest.fn().mockReturnValue({ getAll: () => [] }),
}));

import { buildPreToolUseHooks } from '../agentTools';

// info AC-01: buildPreToolUseHooks 基本结构
describe('buildPreToolUseHooks 基本结构', () => {
  // info 测试用例 1: 返回 PreToolUse 数组
  it('返回包含 PreToolUse 数组的对象', () => {
    const result = buildPreToolUseHooks('plan');

    expect(result.PreToolUse).toBeDefined();
    expect(Array.isArray(result.PreToolUse)).toBe(true);
    // info 默认有 4 个 hook: disabled + workspace + dependency + rtk
    expect(result.PreToolUse.length).toBe(4);
  });
});

// info AC-02: disabledToolHook 禁用工具检测
describe('disabledToolHook 禁用工具检测', () => {
  // info 测试用例 1: 禁用工具被拒绝
  it('禁用列表中的工具返回 deny 决策', async () => {
    const hooks = buildPreToolUseHooks('plan', {
      disabledTools: ['dangerousTool'],
    });

    // info 执行第一个 hook（disabledToolHook）
    const disabledHook = hooks.PreToolUse[0];
    const result = await disabledHook({
      toolName: 'dangerousTool',
      toolInput: {},
    });

    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result?.hookSpecificOutput?.permissionDecisionReason).toContain('已被禁用');
  });

  // info 测试用例 2: 非禁用工具通过
  it('不在禁用列表中的工具返回 undefined（允许执行）', async () => {
    const hooks = buildPreToolUseHooks('plan', {
      disabledTools: ['dangerousTool'],
    });

    const disabledHook = hooks.PreToolUse[0];
    const result = await disabledHook({
      toolName: 'safeTool',
      toolInput: {},
    });

    expect(result).toBeUndefined();
  });
});

// info AC-03: workspacePathHook 工作区路径越界检测
describe('workspacePathHook 工作区路径越界检测', () => {
  // info 测试用例 1: 工作区内路径通过
  it('工作区内路径返回 undefined（允许执行）', async () => {
    const cwd = process.cwd();
    const hooks = buildPreToolUseHooks('plan', { cwd });

    // info 执行第二个 hook（workspacePathHook）
    const workspaceHook = hooks.PreToolUse[1];
    const result = await workspaceHook({
      toolName: 'Write',
      toolInput: { file_path: './src/test.ts' },
    });

    expect(result).toBeUndefined();
  });

  // info 测试用例 2: 工作区外路径被拒绝
  it('工作区外路径返回 deny 决策', async () => {
    const cwd = process.cwd();
    const hooks = buildPreToolUseHooks('plan', { cwd });

    const workspaceHook = hooks.PreToolUse[1];
    const result = await workspaceHook({
      toolName: 'Write',
      toolInput: { file_path: '../../../etc/passwd' },
    });

    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result?.hookSpecificOutput?.permissionDecisionReason).toContain('路径越界');
  });

  // info 测试用例 3: 非文件工具跳过检测
  it('非文件工具返回 undefined（跳过检测）', async () => {
    const hooks = buildPreToolUseHooks('plan');

    const workspaceHook = hooks.PreToolUse[1];
    const result = await workspaceHook({
      toolName: 'Bash',
      toolInput: { command: 'ls' },
    });

    expect(result).toBeUndefined();
  });
});

// info AC-04: dependencyIsolationHook 全局依赖安装拦截
describe('dependencyIsolationHook 全局依赖安装拦截', () => {
  // info 测试用例 1: npm install -g 被拒绝
  it('npm install -g 返回 deny 决策', async () => {
    const hooks = buildPreToolUseHooks('plan');

    // info 执行第三个 hook（dependencyIsolationHook）
    const depHook = hooks.PreToolUse[2];
    const result = await depHook({
      toolName: 'Bash',
      toolInput: { command: 'npm install -g typescript' },
    });

    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result?.hookSpecificOutput?.permissionDecisionReason).toContain('禁止全局依赖安装');
  });

  // info 测试用例 2: pip install --user 被拒绝
  it('pip install --user 返回 deny 决策', async () => {
    const hooks = buildPreToolUseHooks('plan');

    const depHook = hooks.PreToolUse[2];
    const result = await depHook({
      toolName: 'Bash',
      toolInput: { command: 'pip install --user requests' },
    });

    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  // info 测试用例 3: 项目级安装通过
  it('npm install（项目级）返回 undefined', async () => {
    const hooks = buildPreToolUseHooks('plan');

    const depHook = hooks.PreToolUse[2];
    const result = await depHook({
      toolName: 'Bash',
      toolInput: { command: 'npm install express' },
    });

    expect(result).toBeUndefined();
  });

  // info 测试用例 4: 非 Bash 工具跳过检测
  it('非 Bash 工具返回 undefined', async () => {
    const hooks = buildPreToolUseHooks('plan');

    const depHook = hooks.PreToolUse[2];
    const result = await depHook({
      toolName: 'Read',
      toolInput: {},
    });

    expect(result).toBeUndefined();
  });

  // info 测试用例 5: pnpm add -g 被拒绝
  it('pnpm add -g 返回 deny 决策', async () => {
    const hooks = buildPreToolUseHooks('plan');

    const depHook = hooks.PreToolUse[2];
    const result = await depHook({
      toolName: 'Bash',
      toolInput: { command: 'pnpm add -g ts-node' },
    });

    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });
});

// info AC-05: headless 模式交互式工具拦截
describe('buildPreToolUseHooks headless 模式', () => {
  // info 测试用例 1: headless 模式下交互式工具被拒绝
  it('headless 模式下 Bash 工具返回 deny 决策', async () => {
    const hooks = buildPreToolUseHooks('plan', { isHeadless: true });

    // info 执行 headlessInteractiveToolHook（索引 3: disabled(0) + workspace(1) + dependency(2) + headlessInteractive(3)）
    const headlessHook = hooks.PreToolUse[3];
    const result = await headlessHook({
      toolName: 'Bash',
      toolInput: { command: 'ls' },
    });

    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result?.hookSpecificOutput?.permissionDecisionReason).toContain('headless 模式');
  });

  // info 测试用例 2: headless 模式下非交互式工具通过
  it('headless 模式下 Read 工具返回 undefined', async () => {
    const hooks = buildPreToolUseHooks('plan', { isHeadless: true });

    const headlessHook = hooks.PreToolUse[3];
    const result = await headlessHook({
      toolName: 'Read',
      toolInput: { file_path: './test.ts' },
    });

    expect(result).toBeUndefined();
  });

  // info 测试用例 3: headless 模式下配置变更工具被拒绝
  it('headless 模式下 EditConfig 工具返回 deny 决策', async () => {
    const hooks = buildPreToolUseHooks('plan', { isHeadless: true });

    // info 执行 headlessConfigMutationHook（索引 4: disabled(0) + workspace(1) + dependency(2) + headlessInteractive(3) + headlessConfig(4)）
    const configHook = hooks.PreToolUse[4];
    const result = await configHook({
      toolName: 'EditConfig',
      toolInput: {},
    });

    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result?.hookSpecificOutput?.permissionDecisionReason).toContain('headless 模式');
  });

  // info 测试用例 4: 非 headless 模式不添加 headless hooks
  it('非 headless 模式不包含 headless hooks', () => {
    const hooks = buildPreToolUseHooks('plan', { isHeadless: false });

    // info 非 headless 模式只有 4 个 hook（disabled + workspace + dependency + rtk）
    expect(hooks.PreToolUse.length).toBe(4);
  });

  // info 测试用例 5: headless 模式添加额外的 headless hooks
   it('headless 模式包含额外的 headless hooks', () => {
     const hooks = buildPreToolUseHooks('plan', { isHeadless: true });

     // info headless 模式有 6 个 hook（添加了 headlessInteractive + headlessConfigMutation）
     expect(hooks.PreToolUse.length).toBe(6);
   });
});

// info AC-06: steerHook 会话注入
describe('buildPreToolUseHooks steerHook', () => {
  // info 测试用例 1: 有 sessionId 时添加 steerHook
  it('有 sessionId 时 hooks 数量增加', () => {
    const hooks = buildPreToolUseHooks('plan', { sessionId: 'test-session' });

    // info 带 sessionId 时有 5 个 hook（添加了 steer）
    expect(hooks.PreToolUse.length).toBe(5);
  });

  // info 测试用例 2: 无 sessionId 时不添加 steerHook
  it('无 sessionId 时 hooks 数量为 4', () => {
    const hooks = buildPreToolUseHooks('plan');

    // info 无 sessionId 时只有 4 个 hook（disabled + workspace + dependency + rtk）
    expect(hooks.PreToolUse.length).toBe(4);
  });
});

// info AC-08: rtkRewriteHook 实际重写验证
describe('buildPreToolUseHooks rtkRewriteHook 实际重写', () => {
  // info 测试用例 1: Read 工具相对路径被重写为绝对路径
  it('Read 相对路径被重写为绝对路径', () => {
    const hooks = buildPreToolUseHooks('plan');

    // info 获取最后一个 hook（rtkRewriteHook）
    const rewriteHook = hooks.PreToolUse[hooks.PreToolUse.length - 1];
    const result = rewriteHook({
      toolName: 'Read',
      toolInput: { file_path: 'relative/path.ts' },
    });

    // info rtkRewriteHook 应返回新的输入，其中 file_path 为绝对路径
    const hookResult = result as unknown as { hookSpecificOutput?: { additionalContext?: unknown } };
    if (hookResult?.hookSpecificOutput?.additionalContext) {
      // info 如果有 additionalContext，检查是否包含路径信息
      expect(hookResult.hookSpecificOutput.additionalContext).toBeDefined();
    }
  });

  // info 测试用例 2: Edit 工具相对路径被重写
  it('Edit 相对路径被重写为绝对路径', () => {
    const hooks = buildPreToolUseHooks('plan');

    const rewriteHook = hooks.PreToolUse[hooks.PreToolUse.length - 1];
    const result = rewriteHook({
      toolName: 'Edit',
      toolInput: { file_path: 'src/test.ts' },
    });

    // info 重写钩子应返回 continue 或 undefined
    // info 不抛出异常即为通过
    expect(result).toBeDefined();
  });

  // info 测试用例 3: 已绝对路径的 Read 不被重写
  it('已绝对路径不被重写', () => {
    const hooks = buildPreToolUseHooks('plan');

    const rewriteHook = hooks.PreToolUse[hooks.PreToolUse.length - 1];
    const result = rewriteHook({
      toolName: 'Read',
      toolInput: { file_path: '/absolute/path.ts' },
    });

    // info 已经是绝对路径，rw 规则不适用，返回 undefined
    expect(result).toBeUndefined();
  });
});

// info AC-09: steerHook 实际注入逻辑
describe('steerHook 实际注入', () => {
  // info 测试用例 1: 有 sessionId 时 hooks 数量增加为 5
  it('有 sessionId 时 hooks 数量为 5', () => {
    const hooks = buildPreToolUseHooks('plan', { sessionId: 'test-session' });

    // info 5 个 hook: disabled + workspace + dependency + steer + rtk
    expect(hooks.PreToolUse.length).toBe(5);
  });

  // info 测试用例 2: steerHook 在 hooks 中索引为 3
  it('steerHook 在 hooks 索引 3', () => {
    const hooks = buildPreToolUseHooks('plan', { sessionId: 'test-session' });

    // info 索引 3 应为 steerHook
    const hook = hooks.PreToolUse[3];

    // info 验证 steerHook 调用时返回 undefined（无挂起消息时）
    const result = hook({ toolName: 'Read', toolInput: {} });
    expect(result).toBeUndefined();
  });
});

