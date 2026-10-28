// info yuna 子智能体数据源 Hook 测试：列表/新增/编辑/删除/内置启停全部走 settings:get/set
import { act, renderHook, waitFor } from '@testing-library/react';

// info 避免加载完整 yuna 面板入口
jest.mock(
  '../../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => ({
    installPlatformYunaShell: jest.fn(),
  }),
);

import { useYunaAgentConfigSource } from '../useYunaAgentConfigSource';
import type { RuntimeSubagentDefinition } from '../../../../../../../../main/utils/aiRuntime/ide/subagents/subagentProfileCore';

// info 初始 yuna 子智能体定义
const baseDefinition: RuntimeSubagentDefinition = {
  id: 'custom:reviewer',
  name: '审查员',
  description: '代码审查',
  instructions: '严格审查',
  memoryScope: 'project',
  enabled: true,
  origin: 'user',
  model: 'model-a',
  tools: ['read_file'],
  thinkingLevel: '',
  runtime: {
    slug: 'reviewer',
    whenToCall: '需要审查时',
    callableAsSubagent: true,
    apiCallable: false,
    permissionMode: 'plan',
    envVars: {},
    maxTurns: null,
    planModelRef: null,
    smallModelRef: null,
    mcps: [],
    disabledTools: ['write'],
    avatar: '🔍',
    heartbeatEnabled: false,
    heartbeatInterval: null,
    memory: null,
  },
};

// info 安装带真实读写语义的测试壳
function installShell(
  initial: RuntimeSubagentDefinition[],
): { invoke: jest.Mock; read: () => RuntimeSubagentDefinition[] } {
  let subagents = initial;
  const invoke = jest.fn(async (channel: string, payload?: unknown) => {
    if (channel === 'settings:get') {
      return { agent: { subagents } };
    }
    if (channel === 'settings:set') {
      const patch = payload as { agent?: { subagents?: RuntimeSubagentDefinition[] } };
      subagents = patch.agent?.subagents ?? subagents;
      return { ok: true };
    }
    return { ok: true };
  });
  (window as unknown as { yunaShell?: { invoke: jest.Mock } }).yunaShell = { invoke };
  return { invoke, read: () => subagents };
}

// info 清理测试壳
function clearShell(): void {
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
}

describe('useYunaAgentConfigSource', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    clearShell();
  });

  it('列表读取 settings:get 并映射 runtime 字段', async () => {
    installShell([baseDefinition]);
    const { result } = renderHook(() => useYunaAgentConfigSource());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.agents).toHaveLength(1);
    expect(result.current.agents[0]).toMatchObject({
      id: 'custom:reviewer',
      name: '审查员',
      permissionMode: 'plan',
      disabledTools: ['write'],
      slug: 'reviewer',
      enabled: true,
    });
  });

  it('yuna 为空时给出遗留数据未迁移提示', async () => {
    installShell([]);
    const { result } = renderHook(() => useYunaAgentConfigSource());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.agents).toEqual([]);
    expect(result.current.legacyEmpty).toBe(true);
  });

  it('新增写入 settings:set 并生成 custom:slug 标识', async () => {
    const shell = installShell([]);
    const { result } = renderHook(() => useYunaAgentConfigSource());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.createAgent({
        name: '新智能体',
        slug: 'new-agent',
        systemPrompt: '做事',
        whenToCall: '需要时',
        disabledTools: ['bash'],
      });
    });

    const written = shell.read();
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      id: 'custom:new-agent',
      name: '新智能体',
      instructions: '做事',
      runtime: { slug: 'new-agent', whenToCall: '需要时', disabledTools: ['bash'] },
    });
    expect(result.current.agents[0]?.id).toBe('custom:new-agent');
  });

  it('编辑保留 id/enabled/tools 白名单与 runtime 黑名单', async () => {
    const shell = installShell([baseDefinition]);
    const { result } = renderHook(() => useYunaAgentConfigSource());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.updateAgent('custom:reviewer', {
        name: '审查员改名',
        slug: 'reviewer',
        systemPrompt: '新指令',
        whenToCall: '新时机',
        disabledTools: ['write'],
        permissionMode: 'plan',
      });
    });

    const written = shell.read();
    expect(written[0]).toMatchObject({
      id: 'custom:reviewer',
      name: '审查员改名',
      instructions: '新指令',
      enabled: true,
      tools: ['read_file'],
      runtime: { disabledTools: ['write'], slug: 'reviewer' },
    });
  });

  it('删除仅移除目标自定义定义', async () => {
    const shell = installShell([baseDefinition]);
    const { result } = renderHook(() => useYunaAgentConfigSource());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.removeAgent('custom:reviewer');
    });

    expect(shell.read()).toEqual([]);
    expect(result.current.agents).toEqual([]);
  });

  it('内置启停仅改写 enabled 并落盘', async () => {
    const builtin: RuntimeSubagentDefinition = {
      ...baseDefinition,
      id: 'builtin:search',
      name: '搜索代理',
    };
    const shell = installShell([builtin]);
    const { result } = renderHook(() => useYunaAgentConfigSource());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.setEnabled('builtin:search', false);
    });

    expect(shell.read()[0]).toMatchObject({ id: 'builtin:search', enabled: false });
    expect(result.current.agents[0]?.enabled).toBe(false);
  });

  it('settings:get 服务失败时进入错误态而不是空配置', async () => {
    (window as unknown as { yunaShell?: { invoke: jest.Mock } }).yunaShell = {
      invoke: jest.fn(async () => ({ ok: false, error: 'unreachable' })),
    };

    const { result } = renderHook(() => useYunaAgentConfigSource());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.legacyEmpty).toBe(false);
  });

  it('settings:set 失败时抛出可见错误且不更新列表', async () => {
    installShell([baseDefinition]);
    const invoke = (window as unknown as { yunaShell: { invoke: jest.Mock } }).yunaShell.invoke;
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'settings:get') {
        return { agent: { subagents: [baseDefinition] } };
      }
      return { ok: false, error: 'disk-full' };
    });

    const { result } = renderHook(() => useYunaAgentConfigSource());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await expect(
        result.current.setEnabled('custom:reviewer', false),
      ).rejects.toThrow('disk-full');
    });
    expect(result.current.agents[0]?.enabled).toBe(true);
  });
});
