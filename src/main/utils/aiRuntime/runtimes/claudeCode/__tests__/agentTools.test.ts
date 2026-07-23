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
    expect(result.PreToolUse.length).toBe(3); // disabled + workspace + dependency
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
