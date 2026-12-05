/**
 * 工作区钩子配置内核单测。
 */

import {
  HOOK_BREAKER_FAILURE_THRESHOLD,
  HOOK_BREAKER_FAILURE_THRESHOLD_MAX,
  HOOK_BREAKER_FAILURE_THRESHOLD_MIN,
  HOOK_BREAKER_RECOVERY_MS,
  HOOK_BREAKER_RECOVERY_MS_MAX,
  HOOK_TIMEOUT_DEFAULT_MS,
  HOOK_TIMEOUT_MAX_MS,
  HOOK_TIMEOUT_MIN_MS,
  hooksConfigHash,
  parseHooksConfig,
  selectHooksForTool,
} from '../hooksConfigCore';

describe('parseHooksConfig', () => {
  it('解析合法配置并补齐缺省值', () => {
    const { config, errors } = parseHooksConfig({
      version: 1,
      hooks: [{ kind: 'pre-tool', command: 'node scripts/guard.mjs' }],
    });
    expect(errors).toEqual([]);
    expect(config.hooks).toEqual([
      {
        name: 'hook-1',
        kind: 'pre-tool',
        matcher: '*',
        command: 'node scripts/guard.mjs',
        timeoutMs: HOOK_TIMEOUT_DEFAULT_MS,
        enabled: true,
      },
    ]);
  });

  it('跳过非法条目并记录原因', () => {
    const { config, errors } = parseHooksConfig({
      hooks: [
        { kind: 'unknown-kind', command: 'echo x' },
        { kind: 'post-tool' },
        { kind: 'post-tool', command: 'echo ok', name: 'lint' },
      ],
    });
    expect(config.hooks.map((hook) => hook.name)).toEqual(['lint']);
    expect(errors).toHaveLength(2);
  });

  it('超时夹取到合法区间', () => {
    const { config } = parseHooksConfig({
      hooks: [
        { kind: 'pre-tool', command: 'a', timeoutMs: 1 },
        { kind: 'pre-tool', command: 'b', timeoutMs: 999_999 },
      ],
    });
    expect(config.hooks[0].timeoutMs).toBe(HOOK_TIMEOUT_MIN_MS);
    expect(config.hooks[1].timeoutMs).toBe(HOOK_TIMEOUT_MAX_MS);
  });

  it('非对象根与缺失 hooks 数组降级为空配置', () => {
    expect(parseHooksConfig(null).config.hooks).toEqual([]);
    const missing = parseHooksConfig({});
    expect(missing.config.hooks).toEqual([]);
    expect(missing.errors).toEqual(['hooks 必须是数组']);
  });
});

describe('failurePolicy 与熔断配置', () => {
  it('缺省为 fail-open 与默认熔断参数', () => {
    const { config } = parseHooksConfig({ hooks: [] });
    expect(config.failurePolicy).toBe('fail-open');
    expect(config.circuitBreaker).toEqual({
      failureThreshold: HOOK_BREAKER_FAILURE_THRESHOLD,
      recoveryMs: HOOK_BREAKER_RECOVERY_MS,
    });
  });

  it('显式 fail-safe 并夹取熔断参数', () => {
    const { config } = parseHooksConfig({
      failurePolicy: 'fail-safe',
      circuitBreaker: { failureThreshold: 0, recoveryMs: 9_999_999 },
      hooks: [],
    });
    expect(config.failurePolicy).toBe('fail-safe');
    expect(config.circuitBreaker.failureThreshold).toBe(HOOK_BREAKER_FAILURE_THRESHOLD_MIN);
    expect(config.circuitBreaker.recoveryMs).toBe(HOOK_BREAKER_RECOVERY_MS_MAX);
  });

  it('非法失败策略回落 fail-open，阈值上限夹取', () => {
    const { config } = parseHooksConfig({
      failurePolicy: 'unknown',
      circuitBreaker: { failureThreshold: 9_999 },
      hooks: [],
    });
    expect(config.failurePolicy).toBe('fail-open');
    expect(config.circuitBreaker.failureThreshold).toBe(HOOK_BREAKER_FAILURE_THRESHOLD_MAX);
  });
});

describe('hooksConfigHash', () => {
  it('同内容同指纹，任意字段变化指纹变化', () => {
    const base = parseHooksConfig({
      hooks: [{ kind: 'pre-tool', command: 'node a.mjs', matcher: 'write_file' }],
    }).config;
    const same = parseHooksConfig({
      hooks: [{ kind: 'pre-tool', command: 'node a.mjs', matcher: 'write_file' }],
    }).config;
    const changed = parseHooksConfig({
      hooks: [{ kind: 'pre-tool', command: 'node b.mjs', matcher: 'write_file' }],
    }).config;
    expect(hooksConfigHash(base)).toBe(hooksConfigHash(same));
    expect(hooksConfigHash(base)).not.toBe(hooksConfigHash(changed));
  });

  it('失败策略变化触发指纹变化，默认策略保持既有指纹', () => {
    const base = parseHooksConfig({ hooks: [] }).config;
    const safe = parseHooksConfig({ failurePolicy: 'fail-safe', hooks: [] }).config;
    const legacy = parseHooksConfig({ hooks: [] }).config;
    expect(hooksConfigHash(safe)).not.toBe(hooksConfigHash(base));
    expect(hooksConfigHash(legacy)).toBe(hooksConfigHash(base));
  });
});

describe('selectHooksForTool', () => {
  const { config } = parseHooksConfig({
    hooks: [
      { kind: 'pre-tool', command: 'a', matcher: '*' },
      { kind: 'pre-tool', command: 'b', matcher: 'write_file' },
      { kind: 'pre-tool', command: 'c', matcher: 'read_file' },
      { kind: 'post-tool', command: 'd' },
      { kind: 'session-end', command: 'e' },
      { kind: 'pre-tool', command: 'f', enabled: false },
    ],
  });

  it('按工具名与通配匹配 pre-tool', () => {
    expect(selectHooksForTool(config, 'pre-tool', 'write_file').map((h) => h.command)).toEqual(['a', 'b']);
    expect(selectHooksForTool(config, 'pre-tool', 'glob').map((h) => h.command)).toEqual(['a']);
  });

  it('会话结束钩子忽略匹配器', () => {
    expect(selectHooksForTool(config, 'session-end', 'write_file').map((h) => h.command)).toEqual(['e']);
  });
});
