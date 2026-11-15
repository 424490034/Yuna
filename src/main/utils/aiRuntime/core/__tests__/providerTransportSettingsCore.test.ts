/**
 * @jest-environment node
 */
// info 新传输设置解析测试 — 缺省保守、非法值宽容、开关生效

import {
  buildResponsesWebSocketPoolOptions,
  resolveResponsesWebSocketConfig,
} from '../responsesWebSocketSettingsCore';
import { resolveAnthropicMessageThreadsConfig } from '../../ide/chat/anthropicThreads/anthropicThreadSettingsCore';

describe('resolveResponsesWebSocketConfig', () => {
  it('缺省关闭且保守', () => {
    expect(resolveResponsesWebSocketConfig({ settingsRoot: {} })).toEqual({
      enabled: false,
      idleTimeoutMs: 30000,
      fallbackEnabled: true,
      maxReconnect: 2,
    });
  });

  it('读取开关并钳制超时/重连次数', () => {
    const config = resolveResponsesWebSocketConfig({
      settingsRoot: {
        agent: {
          responsesWebSocket: { enabled: true, idleTimeoutMs: 1, fallbackEnabled: false, maxReconnect: 99 },
        },
      },
    });
    expect(config).toEqual({ enabled: true, idleTimeoutMs: 5000, fallbackEnabled: false, maxReconnect: 5 });
  });

  it('非法域回退缺省', () => {
    expect(
      resolveResponsesWebSocketConfig({ settingsRoot: { agent: { responsesWebSocket: 'bad' } } }),
    ).toEqual({ enabled: false, idleTimeoutMs: 30000, fallbackEnabled: true, maxReconnect: 2 });
  });

  it('运行时覆盖优先于设置快照', () => {
    const config = resolveResponsesWebSocketConfig({
      settingsRoot: {
        agent: { responsesWebSocket: { enabled: false, idleTimeoutMs: 30_000 } },
      },
      overrides: {
        enabled: true,
        idleTimeoutMs: 12_000,
        fallbackEnabled: false,
        maxReconnect: 3,
      },
    });
    expect(config).toEqual({
      enabled: true,
      idleTimeoutMs: 12_000,
      fallbackEnabled: false,
      maxReconnect: 3,
    });
  });

  it('无运行时覆盖时沿用设置快照', () => {
    const config = resolveResponsesWebSocketConfig({
      settingsRoot: {
        agent: { responsesWebSocket: { enabled: true, idleTimeoutMs: 8_000 } },
      },
    });
    expect(config.enabled).toBe(true);
    expect(config.idleTimeoutMs).toBe(8_000);
  });

  it('连接池参数与配置一致', () => {
    const options = buildResponsesWebSocketPoolOptions(
      { enabled: true, idleTimeoutMs: 5000, fallbackEnabled: true, maxReconnect: 1 },
      { cooldownMs: 123 },
    );
    expect(options.firstEventTimeoutMs).toBe(5000);
    expect(options.idleTimeoutMs).toBe(5000);
    expect(options.idleReuseMs).toBe(5000);
    expect(options.maxReconnect).toBe(1);
    expect(options.cooldownMs).toBe(123);
    expect(typeof options.createSocket).toBe('function');
  });
});

describe('resolveAnthropicMessageThreadsConfig', () => {
  it('缺省关闭、允许重建', () => {
    expect(resolveAnthropicMessageThreadsConfig({ settingsRoot: {} })).toEqual({
      enabled: false,
      rebuildOnInvalid: true,
    });
  });

  it('读取开关与失效重建', () => {
    expect(
      resolveAnthropicMessageThreadsConfig({
        settingsRoot: { agent: { anthropicMessageThreads: { enabled: true, rebuildOnInvalid: false } } },
      }),
    ).toEqual({ enabled: true, rebuildOnInvalid: false });
  });

  it('非法域回退缺省', () => {
    expect(
      resolveAnthropicMessageThreadsConfig({
        settingsRoot: { agent: { anthropicMessageThreads: [] } },
      }),
    ).toEqual({ enabled: false, rebuildOnInvalid: true });
  });

  it('运行时覆盖优先于设置快照', () => {
    expect(
      resolveAnthropicMessageThreadsConfig({
        settingsRoot: { agent: { anthropicMessageThreads: { enabled: false } } },
        overrides: { enabled: true, rebuildOnInvalid: false },
      }),
    ).toEqual({ enabled: true, rebuildOnInvalid: false });
  });

  it('无运行时覆盖时沿用设置快照', () => {
    expect(
      resolveAnthropicMessageThreadsConfig({
        settingsRoot: { agent: { anthropicMessageThreads: { enabled: true } } },
      }),
    ).toEqual({ enabled: true, rebuildOnInvalid: true });
  });
});
