/**
 * @jest-environment node
 */
// info Agent 配置变更接入测试（断裂点 7.NEW / 7.NEW.2 / 7.NEW.3）
// info 验证 subagent update/updateBuiltin/toggleBuiltin 三个 handler
// info 在配置变更成功后调用 AgentSessionRuntimeService.notifyAgentUpdatedByAgentId

// info Mock AgentSessionRuntimeService 单例（验证通知调用）
const notifyAgentUpdatedByAgentIdMock = jest.fn().mockResolvedValue(undefined);
jest.mock('../../../../../aiRuntime/agentSession/AgentSessionRuntimeService', () => ({
  getAgentSessionRuntimeService: () => ({
    notifyAgentUpdatedByAgentId: notifyAgentUpdatedByAgentIdMock,
  }),
}));

// info Mock SubagentRegistry（避免依赖磁盘持久化）
const registryUpdateMock = jest.fn();
const registryToggleBuiltinMock = jest.fn();
jest.mock('../../../../../aiRuntime/agents/subagents/SubagentRegistry', () => ({
  getSubagentRegistry: () => ({
    update: registryUpdateMock,
    toggleBuiltin: registryToggleBuiltinMock,
  }),
}));

// info Mock rebuildMastra（避免重建整个 Mastra 实例）
jest.mock('../../../../../aiRuntime/mastra/mastraInstance', () => ({
  rebuildMastra: jest.fn().mockResolvedValue(undefined),
}));

// info Mock builtinOverride（避免依赖磁盘覆盖层）
const loadOverridesMock = jest.fn().mockResolvedValue(undefined);
const setOverrideMock = jest.fn().mockResolvedValue(undefined);
const getMergedConfigMock = jest.fn();
jest.mock('../../../../../aiRuntime/agents/subagents/builtinOverride', () => ({
  loadOverrides: loadOverridesMock,
  setOverride: setOverrideMock,
  getMergedConfig: getMergedConfigMock,
}));

import type { AgentConfig } from '../../../../../aiRuntime/agents/subagents/types';
// info 在 jest.mock hoist 之后导入 handler，确保 mock 生效
import updateHandler from '../update';
import updateBuiltinHandler from '../updateBuiltin';
import toggleBuiltinHandler from '../toggleBuiltin';

// info 构造最小可用的 AgentConfig（用于 mock 返回值）
function buildAgentConfig(overrides: Partial<AgentConfig> = {}): AgentConfig {
  return {
    id: 'custom:test',
    name: '测试 Agent',
    source: 'custom',
    avatar: '🤖',
    systemPrompt: 'test',
    modelRef: null,
    permissionMode: 'default',
    callableAsSubagent: true,
    apiCallable: false,
    heartbeatEnabled: false,
    ...overrides,
  } as AgentConfig;
}

// info 构造 handler 需要的 requestBody 结构
// info 返回 never 类型（可赋值给任意 RequestType），handler 仅读取 requestBody.body
function buildRequest<T>(body: T): never {
  return { requestBody: { body } } as unknown as never;
}

// info 等待 microtask 队列清空（handler 中的 void Promise 需要 tick 才能完成）
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('Agent 配置变更接入（断裂点 7.NEW / 7.NEW.2 / 7.NEW.3）', () => {
  beforeEach(() => {
    notifyAgentUpdatedByAgentIdMock.mockClear();
    registryUpdateMock.mockClear();
    registryToggleBuiltinMock.mockClear();
    loadOverridesMock.mockClear();
    setOverrideMock.mockClear();
    getMergedConfigMock.mockClear();
  });

  // info ============ 断裂点 7.NEW: update handler ============

  describe('subagent/update.ts', () => {
    it('7.NEW: 更新成功后调用 notifyAgentUpdatedByAgentId', async () => {
      const updatedAgent = buildAgentConfig({
        id: 'custom:test',
        permissionMode: 'acceptEdits',
      });
      registryUpdateMock.mockResolvedValue(updatedAgent);

      await updateHandler(
        buildRequest({ agentId: 'custom:test', patch: { permissionMode: 'acceptEdits' } }),
      );

      // info 核心断言：通知被调用，且 agentId 匹配
      await flushMicrotasks();
      expect(notifyAgentUpdatedByAgentIdMock).toHaveBeenCalledTimes(1);
      expect(notifyAgentUpdatedByAgentIdMock).toHaveBeenCalledWith(
        'custom:test',
        expect.objectContaining({ permissionMode: 'acceptEdits' }),
      );
    });

    it('7.NEW: registry.update 失败时不调用通知', async () => {
      registryUpdateMock.mockRejectedValue(new Error('更新失败'));

      await expect(
        updateHandler(
          buildRequest({ agentId: 'custom:test', patch: {} }),
        ),
      ).rejects.toThrow('更新失败');

      await flushMicrotasks();
      // info 核心断言：handler 抛错时不应该触发通知
      expect(notifyAgentUpdatedByAgentIdMock).not.toHaveBeenCalled();
    });

    it('7.NEW: 通知失败不影响 handler 返回值', async () => {
      const updatedAgent = buildAgentConfig({ id: 'custom:test' });
      registryUpdateMock.mockResolvedValue(updatedAgent);
      // info 通知抛错
      notifyAgentUpdatedByAgentIdMock.mockRejectedValueOnce(new Error('通知通道断开'));

      const result = await updateHandler(
        buildRequest({ agentId: 'custom:test', patch: {} }),
      );

      // info 核心断言：通知失败不影响 handler 正常返回 agent
      expect(result).toBe(updatedAgent);
      // info 等待 catch 链完成（避免未处理的 Promise 拒绝）
      await flushMicrotasks();
    });
  });

  // info ============ 断裂点 7.NEW.2: updateBuiltin handler ============

  describe('subagent/updateBuiltin.ts', () => {
    it('7.NEW.2: 更新预置成功后调用 notifyAgentUpdatedByAgentId', async () => {
      const mergedConfig = buildAgentConfig({
        id: 'builtin:test',
        source: 'builtin',
        permissionMode: 'plan',
      });
      getMergedConfigMock.mockReturnValue(mergedConfig);

      await updateBuiltinHandler(
        buildRequest({
          agentId: 'builtin:test',
          patch: { permissionMode: 'acceptEdits' },
        }),
      );

      await flushMicrotasks();
      // info 核心断言：通知被调用，优先使用 patch 中的 permissionMode
      expect(notifyAgentUpdatedByAgentIdMock).toHaveBeenCalledTimes(1);
      expect(notifyAgentUpdatedByAgentIdMock).toHaveBeenCalledWith(
        'builtin:test',
        expect.objectContaining({ permissionMode: 'acceptEdits' }),
      );
    });

    it('7.NEW.2: patch 无 permissionMode 时使用 merged 值', async () => {
      const mergedConfig = buildAgentConfig({
        id: 'builtin:test',
        source: 'builtin',
        permissionMode: 'bypassPermissions',
      });
      getMergedConfigMock.mockReturnValue(mergedConfig);

      await updateBuiltinHandler(
        buildRequest({ agentId: 'builtin:test', patch: { avatar: '🎯' } }),
      );

      await flushMicrotasks();
      // info 核心断言：使用 merged.permissionMode 作为回退
      expect(notifyAgentUpdatedByAgentIdMock).toHaveBeenCalledWith(
        'builtin:test',
        expect.objectContaining({ permissionMode: 'bypassPermissions' }),
      );
    });

    it('7.NEW.2: 预置不存在时抛错且不通知', async () => {
      getMergedConfigMock.mockReturnValue(null);

      await expect(
        updateBuiltinHandler(
          buildRequest({ agentId: 'builtin:nope', patch: {} }),
        ),
      ).rejects.toThrow('预置子智能体不存在');

      await flushMicrotasks();
      expect(notifyAgentUpdatedByAgentIdMock).not.toHaveBeenCalled();
    });
  });

  // info ============ 断裂点 7.NEW.3: toggleBuiltin handler ============

  describe('subagent/toggleBuiltin.ts', () => {
    it('7.NEW.3: toggle 成功后调用 notifyAgentUpdatedByAgentId（不传 permissionMode）', async () => {
      registryToggleBuiltinMock.mockResolvedValue(undefined);

      await toggleBuiltinHandler(
        buildRequest({ agentId: 'builtin:test', enabled: false }),
      );

      await flushMicrotasks();
      // info 核心断言：通知被调用，仅传 agentId（无 permissionMode）
      expect(notifyAgentUpdatedByAgentIdMock).toHaveBeenCalledTimes(1);
      expect(notifyAgentUpdatedByAgentIdMock).toHaveBeenCalledWith('builtin:test');
    });

    it('7.NEW.3: toggle 失败时不调用通知', async () => {
      registryToggleBuiltinMock.mockRejectedValue(new Error('toggle 失败'));

      await expect(
        toggleBuiltinHandler(
          buildRequest({ agentId: 'builtin:test', enabled: true }),
        ),
      ).rejects.toThrow('toggle 失败');

      await flushMicrotasks();
      expect(notifyAgentUpdatedByAgentIdMock).not.toHaveBeenCalled();
    });
  });
});
