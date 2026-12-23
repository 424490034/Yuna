/**
 * agentRuntimeSettings 测试 — 运行时设置域归一化默认值与边界。
 */
import {
  normalizeAccountPoolsSettings,
  normalizePrewalkImplementationSettings,
  normalizeSubagentWorkerSettings,
} from '../../../../../../agent-chat/src/utils/agentRuntimeSettings';
import { defaultAgentCustomization } from '../../../../../../agent-chat/src/types/agentSettingsTypes';

describe('defaultAgentCustomization 运行时设置默认值', () => {
  it('图像外链托管默认关闭且匿名图床不进入缺省优先级', () => {
    const defaults = defaultAgentCustomization();
    expect(defaults.blobBroker).toMatchObject({
      enabled: false,
      priority: ['provider-files', 'self-hosted'],
    });
  });

  it('worker 线程子代理默认 maxWorkers=0（自动）', () => {
    expect(defaultAgentCustomization().subagentWorker).toMatchObject({
      enabled: false,
      maxWorkers: 0,
    });
  });
});

describe('normalizeSubagentWorkerSettings', () => {
  it('缺省关闭且 maxWorkers=0（自动），不强制改成 1 或 4', () => {
    expect(normalizeSubagentWorkerSettings(undefined)).toEqual({
      enabled: false,
      maxWorkers: 0,
      idleTimeoutMs: 60000,
    });
  });

  it('显式 0 保留为自动语义', () => {
    expect(normalizeSubagentWorkerSettings({ maxWorkers: 0 }).maxWorkers).toBe(0);
  });

  it('maxWorkers 越界钳制到 0-4', () => {
    expect(normalizeSubagentWorkerSettings({ maxWorkers: -1 }).maxWorkers).toBe(0);
    expect(normalizeSubagentWorkerSettings({ maxWorkers: 99 }).maxWorkers).toBe(4);
  });

  it('非法值回退缺省', () => {
    expect(normalizeSubagentWorkerSettings({ maxWorkers: 'many' }).maxWorkers).toBe(0);
    expect(normalizeSubagentWorkerSettings({ idleTimeoutMs: 1 }).idleTimeoutMs).toBe(5000);
    expect(normalizeSubagentWorkerSettings({ idleTimeoutMs: 99999999 }).idleTimeoutMs).toBe(600000);
  });
});

describe('normalizePrewalkImplementationSettings', () => {
  it('缺省关闭且非布尔视为关闭', () => {
    expect(normalizePrewalkImplementationSettings(undefined)).toEqual({ enabled: false });
    expect(normalizePrewalkImplementationSettings({ enabled: 'yes' })).toEqual({ enabled: false });
  });
});

describe('normalizeAccountPoolsSettings', () => {
  it('缺省返回空池', () => {
    expect(normalizeAccountPoolsSettings(undefined)).toEqual({ pools: {}, subagentPools: {} });
  });

  it('剔除空账户池并去重账户', () => {
    const normalized = normalizeAccountPoolsSettings({
      pools: {
        main: { accounts: [' a ', 'a', 'b'], limits: { maxConcurrent: 2 } },
        empty: { accounts: ['  '] },
      },
      subagentPools: { writer: 'main', invalid: '  ' },
      defaultPoolId: 'main',
    });
    expect(normalized).toEqual({
      pools: {
        main: {
          id: 'main',
          label: 'main',
          accounts: ['a', 'b'],
          limits: { maxConcurrent: 2, maxPerMinute: 0, maxPerSession: 0 },
        },
      },
      defaultPoolId: 'main',
      subagentPools: { writer: 'main' },
    });
  });

  it('默认池引用不存在时删除该字段', () => {
    expect(
      normalizeAccountPoolsSettings({ pools: {}, defaultPoolId: 'missing' }).defaultPoolId,
    ).toBeUndefined();
  });
});
