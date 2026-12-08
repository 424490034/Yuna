/**
 * @jest-environment node
 */
// info Browser Relay v2 通道决策测试：原生优先、缺失回退旧通道与无扩展状态

import { decideRelayTransport } from '../fallback';

describe('Browser Relay v2 通道决策', () => {
  const base = {
    sidePanelInstalled: true,
    nativeHostInstalled: true,
    legacyPopupInstalled: false,
    discoveryAvailable: true,
    nativeHostSupported: true,
  };

  it('原生主机与发现端点在位时使用原生通道', () => {
    expect(decideRelayTransport(base)).toMatchObject({
      transport: 'native',
      legacyFallback: false,
      reason: 'native-ready',
    });
  });

  it('发现端点缺失但旧扩展存在时回退旧通道', () => {
    expect(
      decideRelayTransport({
        ...base,
        discoveryAvailable: false,
        legacyPopupInstalled: true,
      }),
    ).toMatchObject({
      transport: 'none',
      legacyFallback: true,
      reason: 'native-discovery-missing',
    });
  });

  it('原生主机缺失时回退旧 WebSocket', () => {
    expect(
      decideRelayTransport({ ...base, nativeHostInstalled: false, legacyPopupInstalled: true }),
    ).toMatchObject({
      transport: 'legacy-websocket',
      legacyFallback: true,
      reason: 'native-host-missing',
    });
  });

  it('仅安装 side panel 但未注册主机时回退 WebSocket', () => {
    expect(
      decideRelayTransport({ ...base, nativeHostInstalled: false, discoveryAvailable: false }),
    ).toMatchObject({
      transport: 'legacy-websocket',
      legacyFallback: true,
      reason: 'native-host-missing',
    });
  });

  it('强制旧通道只在旧扩展存在时生效', () => {
    expect(
      decideRelayTransport({ ...base, forceLegacy: true, legacyPopupInstalled: true }),
    ).toMatchObject({ transport: 'legacy-websocket', reason: 'legacy-forced' });
    expect(
      decideRelayTransport({ ...base, forceLegacy: true, legacyPopupInstalled: false }).transport,
    ).toBe('native');
  });

  it('没有任何扩展时返回 none', () => {
    expect(
      decideRelayTransport({
        sidePanelInstalled: false,
        nativeHostInstalled: false,
        legacyPopupInstalled: false,
        discoveryAvailable: false,
        nativeHostSupported: true,
      }),
    ).toMatchObject({ transport: 'none', reason: 'no-extension' });
  });
});
