/**
 * @jest-environment node
 */
// info mcpReconnectLadderCore 单测：梯子退避 + 远程 server 无限自愈退避

import {
  REMOTE_SELF_HEAL_BASE_MS,
  REMOTE_SELF_HEAL_MAX_MS,
  isRemoteTransport,
  computeReconnectDelayMs,
  RECONNECT_LADDER_SECONDS,
} from '../mcpReconnectLadderCore';

describe('isRemoteTransport', () => {
  it('sse 与 streamableHttp 为远程；stdio/inMemory/其他非远程', () => {
    expect(isRemoteTransport('sse')).toBe(true);
    expect(isRemoteTransport('streamableHttp')).toBe(true);
    expect(isRemoteTransport('stdio')).toBe(false);
    expect(isRemoteTransport('inMemory')).toBe(false);
    expect(isRemoteTransport('')).toBe(false);
  });
});

describe('computeReconnectDelayMs', () => {
  it('梯子内按秒表退避（1/2/4/8/16）', () => {
    expect(computeReconnectDelayMs('stdio', 0)).toBe(1000);
    expect(computeReconnectDelayMs('stdio', 2)).toBe(4000);
    expect(computeReconnectDelayMs('sse', 0)).toBe(1000);
  });

  it('非远程梯子耗尽返回 null（crashed 终态，等人工重连）', () => {
    expect(computeReconnectDelayMs('stdio', RECONNECT_LADDER_SECONDS.length)).toBeNull();
    expect(computeReconnectDelayMs('inMemory', RECONNECT_LADDER_SECONDS.length + 3)).toBeNull();
  });

  it('远程梯子耗尽转 15s 指数自愈（15s→30s→60s…），封顶 5min', () => {
    const n = RECONNECT_LADDER_SECONDS.length;
    expect(computeReconnectDelayMs('sse', n)).toBe(REMOTE_SELF_HEAL_BASE_MS);
    expect(computeReconnectDelayMs('sse', n + 1)).toBe(REMOTE_SELF_HEAL_BASE_MS * 2);
    expect(computeReconnectDelayMs('streamableHttp', n + 2)).toBe(REMOTE_SELF_HEAL_BASE_MS * 4);
    // info 远程永不到 crashed：任意大 attempts 仍有正延迟
    expect(computeReconnectDelayMs('sse', n + 50)).toBe(REMOTE_SELF_HEAL_MAX_MS);
  });

  it('远程自愈延迟封顶不超过 5min', () => {
    const n = RECONNECT_LADDER_SECONDS.length;
    for (let i = 0; i < 30; i++) {
      const delay = computeReconnectDelayMs('sse', n + i);
      expect(delay).toBeLessThanOrEqual(REMOTE_SELF_HEAL_MAX_MS);
    }
  });
});
