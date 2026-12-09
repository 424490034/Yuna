/**
 * @jest-environment node
 */
// info Browser Relay v2 协议测试：原生帧编解码、分片重组、消息校验与版本戳

import {
  NativeMessageDecoder,
  RelayChunkAssembler,
  encodeNativeMessageFrame,
  isExtensionHello,
  isRelayRpcRequest,
  isToNativeHostMessage,
  readRelayExtensionStamp,
  splitRelayLine,
  stampRelayExtensionScript,
} from '../protocol';

describe('Browser Relay v2 协议', () => {
  it('原生消息帧可往返解码多个连续消息', () => {
    const first = encodeNativeMessageFrame({ t: 'linked' });
    const second = encodeNativeMessageFrame({ t: 'relay', line: '{"t":"hello"}' });
    const joined = new Uint8Array(first.byteLength + second.byteLength);
    joined.set(first, 0);
    joined.set(second, first.byteLength);
    const decoder = new NativeMessageDecoder();
    const messages = decoder.push(joined);
    expect(messages).toEqual([{ t: 'linked' }, { t: 'relay', line: '{"t":"hello"}' }]);
    expect(decoder.pendingBytes()).toBe(0);
  });

  it('未收完的帧保留到下一次解析', () => {
    const frame = encodeNativeMessageFrame({ t: 'linked' });
    const decoder = new NativeMessageDecoder();
    expect(decoder.push(frame.subarray(0, 2))).toEqual([]);
    expect(decoder.push(frame.subarray(2))).toEqual([{ t: 'linked' }]);
  });

  it('超长 relay 行拆成可重组的分片', () => {
    const line = 'x'.repeat(1_200_000);
    const frames = splitRelayLine('relay', line, 7);
    expect(frames.length).toBeGreaterThan(1);
    const assembler = new RelayChunkAssembler();
    let restored = '';
    for (const frame of frames) {
      if (frame.t !== 'chunk') {
        throw new Error('分片结果出现非分片帧');
      }
      const value = assembler.push(frame);
      if (typeof value === 'string') {
        restored = value;
      }
    }
    expect(restored).toBe(line);
  });

  it('校验原生主机与 relay 消息形状', () => {
    expect(isToNativeHostMessage({ t: 'link', extensionId: 'abc' })).toBe(true);
    expect(isToNativeHostMessage({ t: 'relay', line: '{}' })).toBe(true);
    expect(isToNativeHostMessage({ t: 'link', extensionId: '' })).toBe(false);
    expect(isRelayRpcRequest({ op: 'attach', tabId: 1 })).toBe(true);
    expect(isRelayRpcRequest({ op: 'send', tabId: 1, method: 'Runtime.enable' })).toBe(true);
    expect(isRelayRpcRequest({ op: 'send', tabId: 1 })).toBe(false);
    expect(isRelayRpcRequest({ op: 'overlay', tabId: 1, action: 'mount' })).toBe(true);
    expect(
      isRelayRpcRequest({
        op: 'selectOptions',
        tabId: 1,
        selector: '#city',
        choices: ['北京', { label: '上海' }, { index: 0 }],
      }),
    ).toBe(true);
    expect(isRelayRpcRequest({ op: 'selectOptions', tabId: 1, selector: '', choices: ['a'] })).toBe(
      false,
    );
    expect(
      isRelayRpcRequest({
        op: 'selectOptions',
        tabId: 1,
        selector: '#city',
        choices: [{ label: 'a', value: 'b' }],
      }),
    ).toBe(false);
    expect(isRelayRpcRequest({ op: 'pageShot', url: 'https://example.com' })).toBe(true);
    expect(isRelayRpcRequest({ op: 'pageShot', url: '' })).toBe(false);
    expect(
      isRelayRpcRequest({ op: 'pageShot', url: 'https://x', viewport: { width: 0, height: 10 } }),
    ).toBe(false);
    expect(
      isExtensionHello({
        t: 'hello',
        userAgent: 'chrome',
        browserVersion: '120',
        tabs: [],
        attachedTabIds: [],
      }),
    ).toBe(true);
  });

  it('版本戳可写入与读取', () => {
    const stamped = stampRelayExtensionScript('console.log(1);', '19.1.0', 'build-1');
    expect(readRelayExtensionStamp(stamped)).toEqual({ ompVersion: '19.1.0', ompBuild: 'build-1' });
    const replaced = stampRelayExtensionScript(stamped, '19.2.0', 'build-2');
    expect(readRelayExtensionStamp(replaced)).toEqual({ ompVersion: '19.2.0', ompBuild: 'build-2' });
    expect(readRelayExtensionStamp('console.log(1);')).toBeNull();
  });

  it('单引号且版本与构建行被注释分隔的脚本盖章不产生重复声明', () => {
    // info 真实合并后台的形状：单引号常量、版本与构建行之间有注释与空行
    const script =
      "importScripts('worker/a.js');\n" +
      "const OMP_INSTALL_VERSION = '0.0.0';\n\n" +
      '/** 安装构建标识 */\n' +
      "const OMP_INSTALL_BUILD = 'dev';\n" +
      'run();\n';
    const stamped = stampRelayExtensionScript(script, '19.4.0', '0.0.5');
    expect((stamped.match(/const OMP_INSTALL_VERSION/g) ?? []).length).toBe(1);
    expect((stamped.match(/const OMP_INSTALL_BUILD/g) ?? []).length).toBe(1);
    expect(readRelayExtensionStamp(stamped)).toEqual({ ompVersion: '19.4.0', ompBuild: '0.0.5' });
    // info 重复 const 会在编译期抛 SyntaxError，这里确保盖章结果语法合法
    expect(() => new Function(stamped)).not.toThrow();
  });

  it('仅单引号版本行、缺构建行时补入构建声明且各仅一条', () => {
    const stamped = stampRelayExtensionScript(
      "const OMP_INSTALL_VERSION = '0.0.0';\nbody();\n",
      '19.4.0',
      '0.0.5',
    );
    expect((stamped.match(/const OMP_INSTALL_VERSION/g) ?? []).length).toBe(1);
    expect((stamped.match(/const OMP_INSTALL_BUILD/g) ?? []).length).toBe(1);
    expect(readRelayExtensionStamp(stamped)).toEqual({ ompVersion: '19.4.0', ompBuild: '0.0.5' });
    expect(() => new Function(stamped)).not.toThrow();
  });
});
