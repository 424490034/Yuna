/**
 * @jest-environment node
 */
// info Browser Relay v2 E2E：真实原生主机进程 + 动态发现端点 + 模拟 Chrome 扩展协议

import {
  detectRealChrome,
  detectRealRelayRuntime,
  startChromeProtocolFixture,
  startRealRelayFixture,
} from '../../../../../../../../scripts/e2e-browser/fixtures/browserRelayV2';

jest.setTimeout(30_000);

describe('Browser Relay v2 E2E 夹具', () => {
  it('通过发现文件连接真实原生主机并双向转发 relay 消息', async () => {
    const fixture = await startChromeProtocolFixture();
    try {
      expect(fixture.relayPort).toBeGreaterThan(0);
      fixture.sendExtensionMessage({
        t: 'relay',
        line: JSON.stringify({
          t: 'hello',
          userAgent: 'e2e',
          browserVersion: 'test',
          tabs: [],
          attachedTabIds: [],
        }),
      });
      const helloLine = await fixture.waitForRelayLine((line) => line.includes('"t":"hello"'));
      expect(JSON.parse(helloLine)).toMatchObject({ t: 'hello', userAgent: 'e2e' });

      const rpcLine = JSON.stringify({ t: 'rpc', id: 1, op: 'createTab', url: 'about:blank' });
      const relayToExtension = fixture.waitForExtensionFrame(
        (frame) => frame.t === 'relay' && frame.line === rpcLine,
      );
      fixture.sendRelayLine(rpcLine);
      expect(await relayToExtension).toMatchObject({ t: 'relay', line: rpcLine });

      const extensionToRelay = fixture.waitForRelayLine((line) => line === 'from-extension');
      fixture.sendExtensionMessage({ t: 'relay', line: 'from-extension' });
      expect(await extensionToRelay).toBe('from-extension');
    } finally {
      await fixture.close();
    }
  });

  it('真实 relay 运行时缺失时明确 skipped', async () => {
    const runtime = detectRealRelayRuntime({ modulePath: 'Z:/missing/relay/server.ts' });
    expect(runtime.available).toBe(false);
    const started = await startRealRelayFixture({ modulePath: 'Z:/missing/relay/server.ts' });
    expect(started.skipped).toBe(true);
    expect(started.reason).toMatch(/relay-module-unavailable|relay-runtime-unavailable/);
    await started.close();
  });

  it('真实 Chrome 缺失时明确 skipped，不伪造浏览器验收', () => {
    const chrome = detectRealChrome({ candidates: [] });
    expect(chrome.available).toBe(false);
    expect(chrome.reason).toContain('chrome-unavailable');
  });
});
