/**
 * subagentWorkerSettingsCore 单测：默认关闭、保守上限、空闲回收钳制。
 */

import {
  parseSubagentWorkerSettings,
  resolveConservativeWorkerLimit,
  shouldUseSubagentWorkerExecution,
  SUBAGENT_WORKER_CONSERVATIVE_CAP,
  SUBAGENT_WORKER_DEFAULT_IDLE_TIMEOUT_MS,
  SUBAGENT_WORKER_MAX_IDLE_TIMEOUT_MS,
  SUBAGENT_WORKER_MIN_IDLE_TIMEOUT_MS,
} from './subagentWorkerSettingsCore';

const GIB = 1024 * 1024 * 1024;

describe('resolveConservativeWorkerLimit', () => {
  it('CPU 一半与内存每 1.5GiB 取较小值', () => {
    expect(resolveConservativeWorkerLimit({ cpuCount: 8, totalMemoryBytes: 8 * GIB })).toBe(4);
    expect(resolveConservativeWorkerLimit({ cpuCount: 2, totalMemoryBytes: 8 * GIB })).toBe(1);
    expect(resolveConservativeWorkerLimit({ cpuCount: 8, totalMemoryBytes: 2 * GIB })).toBe(1);
  });

  it('上限不超过保守上限，且至少 1', () => {
    expect(resolveConservativeWorkerLimit({ cpuCount: 64, totalMemoryBytes: 128 * GIB })).toBe(
      SUBAGENT_WORKER_CONSERVATIVE_CAP,
    );
    expect(resolveConservativeWorkerLimit({ cpuCount: 0, totalMemoryBytes: 0 })).toBe(1);
  });
});

describe('parseSubagentWorkerSettings', () => {
  const resources = { cpuCount: 8, totalMemoryBytes: 8 * GIB };

  it('默认关闭，maxWorkers 取保守值，空闲回收 60 秒', () => {
    expect(parseSubagentWorkerSettings(undefined, resources)).toEqual({
      enabled: false,
      maxWorkers: 4,
      idleTimeoutMs: SUBAGENT_WORKER_DEFAULT_IDLE_TIMEOUT_MS,
    });
  });

  it('显式开启与配置生效', () => {
    expect(
      parseSubagentWorkerSettings({ enabled: true, maxWorkers: 2, idleTimeoutMs: 30_000 }, resources),
    ).toEqual({ enabled: true, maxWorkers: 2, idleTimeoutMs: 30_000 });
  });

  it('maxWorkers 超过保守上限被钳制', () => {
    expect(parseSubagentWorkerSettings({ maxWorkers: 16 }, resources).maxWorkers).toBe(4);
  });

  it('空闲回收时间低于下限/高于上限被钳制，非法值回退默认', () => {
    expect(parseSubagentWorkerSettings({ idleTimeoutMs: 1 }, resources).idleTimeoutMs).toBe(
      SUBAGENT_WORKER_MIN_IDLE_TIMEOUT_MS,
    );
    expect(parseSubagentWorkerSettings({ idleTimeoutMs: 10 * 60_000 }, resources).idleTimeoutMs).toBe(
      SUBAGENT_WORKER_MAX_IDLE_TIMEOUT_MS,
    );
    expect(parseSubagentWorkerSettings({ idleTimeoutMs: 'soon' }, resources).idleTimeoutMs).toBe(
      SUBAGENT_WORKER_DEFAULT_IDLE_TIMEOUT_MS,
    );
  });

  it('非布尔 enabled 视为关闭（默认关闭语义）', () => {
    expect(parseSubagentWorkerSettings({ enabled: 'yes' }, resources).enabled).toBe(false);
  });
});

describe('shouldUseSubagentWorkerExecution', () => {
  const enabledSettings = { enabled: true, maxWorkers: 2, idleTimeoutMs: 30_000 };

  it('开关关闭时零行为变化（不走 worker）', () => {
    expect(
      shouldUseSubagentWorkerExecution({
        settings: { ...enabledSettings, enabled: false },
        supportsNativeTools: true,
      }),
    ).toBe(false);
  });

  it('模型不支持原生工具调用时不走 worker', () => {
    expect(
      shouldUseSubagentWorkerExecution({
        settings: enabledSettings,
        supportsNativeTools: false,
      }),
    ).toBe(false);
  });

  it('开关开启且模型支持原生工具调用时走 worker', () => {
    expect(
      shouldUseSubagentWorkerExecution({
        settings: enabledSettings,
        supportsNativeTools: true,
      }),
    ).toBe(true);
  });
});
