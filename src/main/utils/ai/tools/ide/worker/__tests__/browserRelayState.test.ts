// info Relay 纯状态判定测试：版本一致性、探活解析、端口冲突识别与退避上限

import {
  classifyRelayProbeResponse,
  computeRelayBackoffMs,
  deriveRelayLifecycleStatus,
  isAddressInUseError,
  isRelayExtensionProtocolCompatible,
  isRelayVersionMismatch,
  normalizeRelayVersion,
} from '../browserRelayState';

describe('browserRelayState', () => {
  it('版本归一化忽略前置 v', () => {
    expect(normalizeRelayVersion(' v18.18.9 ')).toBe('18.18.9');
    expect(normalizeRelayVersion(undefined)).toBe('');
  });

  it('版本不一致时返回明确判定，缺失任一侧视为未知', () => {
    expect(isRelayVersionMismatch('18.18.9', 'v18.18.9')).toBe(false);
    expect(isRelayVersionMismatch('18.18.9', '18.18.8')).toBe(true);
    expect(isRelayVersionMismatch(undefined, '18.18.8')).toBe(false);
    expect(isRelayVersionMismatch('18.18.9', undefined)).toBe(false);
  });

  it('解析 200/503 探活响应与版本字段', () => {
    const ready = classifyRelayProbeResponse(200, {
      ompRelayVersion: '18.18.9',
      ompExtensionVersion: '18.18.9',
      ompRelayDiscardedTabsProtocol: '1',
      ompExtensionDiscardedTabsProtocol: 1,
    });
    expect(ready).toMatchObject({
      reachable: true,
      running: true,
      connected: true,
      relayVersion: '18.18.9',
      extensionVersion: '18.18.9',
      relayProtocol: 1,
      extensionProtocol: 1,
    });
    expect(isRelayExtensionProtocolCompatible(ready)).toBe(true);

    const waiting = classifyRelayProbeResponse(503, null);
    expect(waiting).toMatchObject({ reachable: true, running: true, connected: false });
  });

  it('解析 relay 的 CDP 客户端数（重载空闲判定用）', () => {
    const idle = classifyRelayProbeResponse(200, {
      ompRelayVersion: '18.20.2',
      ompRelayCdpClients: 0,
    });
    expect(idle.cdpClients).toBe(0);
    const busy = classifyRelayProbeResponse(503, {
      ompRelayVersion: '18.20.2',
      ompRelayCdpClients: 2,
    });
    expect(busy.cdpClients).toBe(2);
    expect(
      classifyRelayProbeResponse(200, { ompRelayVersion: '18.20.2' }).cdpClients,
    ).toBeUndefined();
  });

  it('协议字段缺失视为未知兼容，显式 0 视为不兼容', () => {
    const legacy = classifyRelayProbeResponse(200, { ompRelayVersion: '18.18.9' });
    expect(legacy.relayProtocol).toBeUndefined();
    expect(legacy.extensionProtocol).toBeUndefined();
    expect(isRelayExtensionProtocolCompatible(legacy)).toBe(true);

    const incompatible = classifyRelayProbeResponse(200, {
      ompRelayVersion: '18.18.9',
      ompExtensionVersion: '18.18.9',
      ompExtensionDiscardedTabsProtocol: '0',
    });
    expect(incompatible.extensionProtocol).toBe(0);
    expect(isRelayExtensionProtocolCompatible(incompatible)).toBe(false);
  });

  it('非 relay 响应标记为不可运行但可达', () => {
    const snapshot = classifyRelayProbeResponse(404, {});
    expect(snapshot).toMatchObject({ reachable: true, running: false, connected: false });
  });

  it('识别端口占用异常', () => {
    expect(isAddressInUseError(Object.assign(new Error('listen failed'), { code: 'EADDRINUSE' }))).toBe(
      true,
    );
    expect(isAddressInUseError(new Error('Failed to start server. Is port 9224 in use?'))).toBe(true);
    expect(isAddressInUseError(new Error('permission denied'))).toBe(false);
  });

  it('退避按指数增长并受上限约束', () => {
    const noJitter = { baseMs: 100, maxMs: 250, jitterRatio: 0, random: () => 0.5 };
    expect(computeRelayBackoffMs(0, noJitter)).toBe(100);
    expect(computeRelayBackoffMs(1, noJitter)).toBe(200);
    expect(computeRelayBackoffMs(2, noJitter)).toBe(250);
    expect(computeRelayBackoffMs(10, noJitter)).toBe(250);
  });

  it('抖动值限定在正负比例内', () => {
    const low = computeRelayBackoffMs(0, {
      baseMs: 1000,
      maxMs: 1000,
      jitterRatio: 0.25,
      random: () => 0,
    });
    const high = computeRelayBackoffMs(0, {
      baseMs: 1000,
      maxMs: 1000,
      jitterRatio: 0.25,
      random: () => 1,
    });
    expect(low).toBe(750);
    expect(high).toBe(1250);
  });

  it('根据版本不一致推导版本状态', () => {
    expect(
      deriveRelayLifecycleStatus({
        reachable: true,
        running: true,
        connected: true,
        relayVersion: '18.18.9',
        extensionVersion: '18.18.8',
      }),
    ).toBe('version-mismatch');
    expect(
      deriveRelayLifecycleStatus({
        reachable: true,
        running: true,
        connected: true,
        relayVersion: '18.18.9',
        extensionVersion: '18.18.9',
      }),
    ).toBe('ready');
  });
});
