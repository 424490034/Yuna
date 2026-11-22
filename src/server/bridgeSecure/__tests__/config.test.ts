/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import { loadServerConfig } from '../../config';

/** 测试工作目录 */
const cwd = path.join(os.tmpdir(), 'yuna-bridge-config');

describe('远程扩展配置', () => {
  it('默认关闭且桥接目录位于数据目录下', () => {
    const config = loadServerConfig({ env: {}, cwd });
    expect(config.remoteExtensionEnabled).toBe(false);
    expect(config.remoteExtensionPublicUrl).toBe('');
    expect(config.remoteExtensionAllowedOrigins).toEqual([]);
    expect(config.bridgeDataDir).toBe(path.resolve(cwd, 'data', 'bridge'));
  });

  it('启用时加载远程扩展来源白名单', () => {
    const config = loadServerConfig({
      env: {
        YUNA_REMOTE_EXTENSION_ENABLED: 'true',
        YUNA_REMOTE_EXTENSION_PUBLIC_URL: 'wss://bridge.example',
        YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS:
          'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
      cwd,
    });
    expect(config.remoteExtensionAllowedOrigins).toEqual([
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ]);
  });

  it('启用时接受 wss 公开地址', () => {
    const config = loadServerConfig({
      env: {
        YUNA_REMOTE_EXTENSION_ENABLED: 'true',
        YUNA_REMOTE_EXTENSION_PUBLIC_URL: 'wss://bridge.example/base/',
        YUNA_BRIDGE_DATA_DIR: 'var/bridge',
      },
      cwd,
    });
    expect(config.remoteExtensionEnabled).toBe(true);
    expect(config.remoteExtensionPublicUrl).toBe(
      'wss://bridge.example/base',
    );
    expect(config.bridgeDataDir).toBe(path.resolve(cwd, 'var/bridge'));
  });

  it('默认不启用 attestation', () => {
    const config = loadServerConfig({ env: {}, cwd });
    expect(config.remoteExtensionAttestation).toBeUndefined();
  });

  it('解析受信公钥与共享密钥', () => {
    const encoded = 'A'.repeat(43);
    const config = loadServerConfig({
      env: {
        YUNA_REMOTE_EXTENSION_ATTESTATION_PUBLIC_KEYS: `primary=${encoded}`,
        YUNA_REMOTE_EXTENSION_ATTESTATION_SHARED_SECRET: `shared=${encoded}`,
      },
      cwd,
    });
    expect(config.remoteExtensionAttestation).toEqual({
      publicKeys: [{ keyId: 'primary', publicKey: encoded }],
      sharedSecrets: [{ keyId: 'shared', secret: encoded }],
    });
  });

  it('拒绝非法 attestation 公钥与过短共享密钥', () => {
    expect(() =>
      loadServerConfig({
        env: {
          YUNA_REMOTE_EXTENSION_ATTESTATION_PUBLIC_KEYS: 'primary=not-base64!',
        },
        cwd,
      }),
    ).toThrow('attestation 公钥不合法');
    expect(() =>
      loadServerConfig({
        env: {
          YUNA_REMOTE_EXTENSION_ATTESTATION_SHARED_SECRET: `shared=${'A'.repeat(22)}`,
        },
        cwd,
      }),
    ).toThrow('attestation 共享密钥至少 32 字节');
  });

  it('启用但缺少公开地址时拒绝启动', () => {
    expect(() =>
      loadServerConfig({
        env: { YUNA_REMOTE_EXTENSION_ENABLED: '1' },
        cwd,
      }),
    ).toThrow('YUNA_REMOTE_EXTENSION_PUBLIC_URL');
  });

  it('拒绝非 ws/wss 公开地址', () => {
    expect(() =>
      loadServerConfig({
        env: {
          YUNA_REMOTE_EXTENSION_ENABLED: 'true',
          YUNA_REMOTE_EXTENSION_PUBLIC_URL: 'https://bridge.example',
        },
        cwd,
      }),
    ).toThrow('仅支持 ws/wss');
  });

  it('拒绝非法启用标志', () => {
    expect(() =>
      loadServerConfig({
        env: { YUNA_REMOTE_EXTENSION_ENABLED: 'maybe' },
        cwd,
      }),
    ).toThrow('YUNA_REMOTE_EXTENSION_ENABLED');
  });
});
