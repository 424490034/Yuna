/**
 * @jest-environment node
 */
// info 扩展协议一致性测试：扩展脚本与主进程协议版本、面板存储键和消息工具保持同步

import {
  OVERLAY_PROTOCOL_VERSION,
  PANEL_PROTOCOL_VERSION,
  TEACH_PROTOCOL_VERSION,
} from '../v2/protocol';
import { createExtensionSandbox } from './helpers/extensionSandbox';

interface ProtocolModule {
  NATIVE_HOST: string;
  LEGACY_RELAY_PORT: number;
  PANEL_PORT: string;
  PROTOCOL: {
    panel: number;
    overlay: number;
    downloads: number;
    reload: number;
    discardedTabs: number;
    teach: number;
  };
  PANEL_STORAGE: { state: string; models: string; teachSteps: string };
  parseLine(line: string): Record<string, unknown> | null;
  sendLine(send: (line: string) => boolean, message: Record<string, unknown>): boolean;
}

function loadProtocol(): ProtocolModule {
  const sandbox = createExtensionSandbox();
  sandbox.run('worker/protocol.js');
  const relay = sandbox.relay();
  return relay.protocol as ProtocolModule;
}

describe('扩展与主进程协议', () => {
  const protocol = loadProtocol();

  it('面板与浮层协议版本和主进程一致', () => {
    expect(protocol.PROTOCOL.panel).toBe(PANEL_PROTOCOL_VERSION);
    expect(protocol.PROTOCOL.overlay).toBe(OVERLAY_PROTOCOL_VERSION);
    expect(protocol.PROTOCOL.teach).toBe(TEACH_PROTOCOL_VERSION);
  });

  it('保留原生消息主机名、旧版端口与侧边栏端口', () => {
    expect(protocol.NATIVE_HOST).toBe('com.yuna.browser_relay');
    expect(protocol.LEGACY_RELAY_PORT).toBe(9224);
    expect(protocol.PANEL_PORT).toBe('yuna-panel');
  });

  it('面板持久化键稳定且互不重复', () => {
    const values = Object.values(protocol.PANEL_STORAGE);
    expect(new Set(values).size).toBe(values.length);
    expect(protocol.PANEL_STORAGE.state).toBe('yuna.panel.state');
  });

  it('JSON 行解析拒绝非法输入并保留对象', () => {
    expect(protocol.parseLine('{"t":"hello"}')).toEqual({ t: 'hello' });
    expect(protocol.parseLine('not-json')).toBeNull();
    expect(protocol.parseLine('[1,2]')).toBeNull();
    const lines: string[] = [];
    expect(protocol.sendLine((line) => lines.push(line) > 0, { t: 'linked' })).toBe(true);
    expect(lines).toEqual(['{"t":"linked"}']);
  });
});
