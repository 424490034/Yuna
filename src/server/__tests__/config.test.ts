/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import {
  isLoopbackHost,
  loadServerConfig,
  toPublicConfig,
} from '../config';

/** 测试用工作目录 */
const cwd = path.join(os.tmpdir(), 'yuna-headless-config');

describe('server config', () => {
  it('默认为本机回环绑定且允许免密', () => {
    const config = loadServerConfig({ env: {}, cwd });
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(17800);
    expect(config.bindLoopback).toBe(true);
    expect(config.authToken).toBe('');
    expect(config.downloadDir).toBe(path.resolve(cwd, 'downloads'));
    expect(config.allowedDirs).toEqual([config.downloadDir]);
    expect(config.aria2RpcUrl).toBe('http://127.0.0.1:6800/jsonrpc');
    expect(config.dataDir).toBe(path.resolve(cwd, 'data'));
    expect(config.settingsFile).toBe(
      path.resolve(cwd, 'data', 'server-settings.json'),
    );
    expect(config.historyFile).toBe(
      path.resolve(cwd, 'data', 'server-history.json'),
    );
    expect(config.maxHistory).toBe(1000);
    expect(config.historyPollMs).toBe(10000);
  });

  it('支持数据目录与设置文件环境变量', () => {
    const config = loadServerConfig({
      env: {
        YUNA_DATA_DIR: 'var/data',
        YUNA_SETTINGS_FILE: 'config/custom-settings.json',
      },
      cwd,
    });
    expect(config.dataDir).toBe(path.resolve(cwd, 'var/data'));
    expect(config.settingsFile).toBe(
      path.resolve(cwd, 'config/custom-settings.json'),
    );

    const derived = loadServerConfig({
      env: { YUNA_DATA_DIR: 'var/data' },
      cwd,
    });
    expect(derived.settingsFile).toBe(
      path.resolve(cwd, 'var/data', 'server-settings.json'),
    );
    expect(derived.historyFile).toBe(
      path.resolve(cwd, 'var/data', 'server-history.json'),
    );

    const custom = loadServerConfig({
      env: {
        YUNA_DATA_DIR: 'var/data',
        YUNA_HISTORY_FILE: 'config/custom-history.json',
        YUNA_MAX_HISTORY: '200',
        YUNA_HISTORY_POLL_MS: '3000',
      },
      cwd,
    });
    expect(custom.historyFile).toBe(
      path.resolve(cwd, 'config/custom-history.json'),
    );
    expect(custom.maxHistory).toBe(200);
    expect(custom.historyPollMs).toBe(3000);
  });

  it('非本机绑定缺少环境令牌时仍可启动并交由文件令牌兜底', () => {
    const config = loadServerConfig({
      env: { YUNA_SERVER_HOST: '0.0.0.0' },
      cwd,
    });
    expect(config.bindLoopback).toBe(false);
    expect(config.authToken).toBe('');
    expect(config.operatorTokenFile).toBe(
      path.resolve(cwd, 'data', 'operator-token'),
    );
    expect(config.deviceTokensFile).toBe(
      path.resolve(cwd, 'data', 'device-tokens.json'),
    );
  });

  it('非本机绑定提供令牌后可用', () => {
    const config = loadServerConfig({
      env: {
        YUNA_SERVER_HOST: '0.0.0.0',
        YUNA_AUTH_TOKEN: 'a-very-strong-token',
        YUNA_ALLOWED_DIRS: 'downloads, media ',
        YUNA_ALLOW_URL_SCHEMES: 'HTTP, magnet',
      },
      cwd,
    });
    expect(config.bindLoopback).toBe(false);
    expect(config.allowedDirs).toEqual([
      path.resolve(cwd, 'downloads'),
      path.resolve(cwd, 'media'),
    ]);
    expect(config.allowedSchemes).toEqual(['http', 'magnet']);
  });

  it('拒绝非法端口与 RPC 协议', () => {
    expect(() =>
      loadServerConfig({ env: { YUNA_SERVER_PORT: '0' }, cwd }),
    ).toThrow('YUNA_SERVER_PORT');
    expect(() =>
      loadServerConfig({
        env: { YUNA_ARIA2_RPC_URL: 'file:///tmp/aria2' },
        cwd,
      }),
    ).toThrow('YUNA_ARIA2_RPC_URL');
  });

  it('公开配置不包含令牌与 RPC 密钥', () => {
    const config = loadServerConfig({
      env: {
        YUNA_AUTH_TOKEN: 'secret-token',
        YUNA_ARIA2_SECRET: 'rpc-secret',
      },
      cwd,
    });
    const publicConfig = toPublicConfig(config);
    const serialized = JSON.stringify(publicConfig);
    expect(serialized).not.toContain('secret-token');
    expect(serialized).not.toContain('rpc-secret');
    expect(
      (publicConfig as { aria2: { secretConfigured: boolean } }).aria2
        .secretConfigured,
    ).toBe(true);
  });

  it('公开配置脱敏 RPC 地址中的用户信息', () => {
    const config = loadServerConfig({
      env: {
        YUNA_ARIA2_RPC_URL: 'http://user:pass@127.0.0.1:6800/jsonrpc',
      },
      cwd,
    });
    const serialized = JSON.stringify(toPublicConfig(config));
    expect(serialized).not.toContain('user:pass');
  });

  it('支持 TLS 文件与可信代理配置', () => {
    const config = loadServerConfig({
      env: {
        YUNA_TLS_CERT_FILE: 'certs/server.crt',
        YUNA_TLS_KEY_FILE: 'certs/server.key',
        YUNA_TRUST_PROXY: 'loopback,10.0.0.1',
      },
      cwd,
    });
    expect(config.tlsCertFile).toBe(path.resolve(cwd, 'certs/server.crt'));
    expect(config.tlsKeyFile).toBe(path.resolve(cwd, 'certs/server.key'));
    expect(config.trustProxy).toEqual(['loopback', '10.0.0.1']);
  });

  it('正确识别回环地址', () => {
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('127.8.8.8')).toBe(true);
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('::1')).toBe(true);
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
    expect(isLoopbackHost('192.168.1.10')).toBe(false);
  });
});
