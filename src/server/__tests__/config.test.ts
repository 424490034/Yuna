/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_MAX_TORRENT_UPLOAD_BYTES,
  MAX_TORRENT_UPLOAD_BYTES,
  MIN_TORRENT_UPLOAD_BYTES,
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

  it('解析原始种子上传上限并收敛区间', () => {
    const fallback = loadServerConfig({ env: {}, cwd });
    expect(fallback.maxTorrentUploadBytes).toBe(
      DEFAULT_MAX_TORRENT_UPLOAD_BYTES,
    );
    const custom = loadServerConfig({
      env: { YUNA_MAX_TORRENT_UPLOAD_BYTES: '4194304' },
      cwd,
    });
    expect(custom.maxTorrentUploadBytes).toBe(4 * 1024 * 1024);
    const tooSmall = loadServerConfig({
      env: { YUNA_MAX_TORRENT_UPLOAD_BYTES: '1' },
      cwd,
    });
    expect(tooSmall.maxTorrentUploadBytes).toBe(MIN_TORRENT_UPLOAD_BYTES);
    const tooLarge = loadServerConfig({
      env: { YUNA_MAX_TORRENT_UPLOAD_BYTES: '999999999' },
      cwd,
    });
    expect(tooLarge.maxTorrentUploadBytes).toBe(MAX_TORRENT_UPLOAD_BYTES);
    const invalid = loadServerConfig({
      env: { YUNA_MAX_TORRENT_UPLOAD_BYTES: 'not-a-number' },
      cwd,
    });
    expect(invalid.maxTorrentUploadBytes).toBe(
      DEFAULT_MAX_TORRENT_UPLOAD_BYTES,
    );
    const publicConfig = toPublicConfig(custom) as {
      limits: { maxTorrentUploadBytes: number };
    };
    expect(publicConfig.limits.maxTorrentUploadBytes).toBe(4 * 1024 * 1024);
  });

  it('默认不启用远程扩展来源白名单', () => {
    const config = loadServerConfig({ env: {}, cwd });
    expect(config.remoteExtensionAllowedOrigins).toEqual([]);
  });

  it('解析远程扩展来源白名单并去重归一化', () => {
    const config = loadServerConfig({
      env: {
        YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS:
          ' chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa , moz-extension://123E4567-E89B-42D3-A456-426614174000 ,chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa ',
      },
      cwd,
    });
    expect(config.remoteExtensionAllowedOrigins).toEqual([
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'moz-extension://123e4567-e89b-42d3-a456-426614174000',
    ]);
  });

  it('远程扩展来源白名单空值返回空数组', () => {
    const empty = loadServerConfig({
      env: { YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS: '' },
      cwd,
    });
    expect(empty.remoteExtensionAllowedOrigins).toEqual([]);
    const blank = loadServerConfig({
      env: { YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS: ' , ' },
      cwd,
    });
    expect(blank.remoteExtensionAllowedOrigins).toEqual([]);
  });

  it('拒绝非法远程扩展来源', () => {
    const invalidOrigins = [
      'https://example.com',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaz',
      'chrome-extension://AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'moz-extension://not-a-uuid',
      'moz-extension://123e4567-e89b-42d3-a456-42661417400',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/path',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?x=1',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa#frag',
      'chrome-extension://user:pass@aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:8080',
    ];
    for (const origin of invalidOrigins) {
      expect(() =>
        loadServerConfig({
          env: { YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS: origin },
          cwd,
        }),
      ).toThrow('YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS');
    }
  });

  it('公开配置包含远程扩展来源白名单', () => {
    const config = loadServerConfig({
      env: {
        YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS:
          'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      },
      cwd,
    });
    const publicConfig = toPublicConfig(config) as {
      remoteExtension: { allowedOrigins: string[] };
    };
    expect(publicConfig.remoteExtension.allowedOrigins).toEqual([
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ]);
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

  it('默认永久删除且未配置回收站目录', () => {
    const config = loadServerConfig({ env: {}, cwd });
    expect(config.deleteMode).toBe('permanent');
    expect(config.trashDir).toBe('');
    const publicConfig = toPublicConfig(config) as {
      download: { deleteMode: string; trashDir: string | null };
    };
    expect(publicConfig.download.deleteMode).toBe('permanent');
    expect(publicConfig.download.trashDir).toBeNull();
  });

  it('配置回收站目录时默认使用回收站模式并暴露公共配置', () => {
    const config = loadServerConfig({
      env: { YUNA_TRASH_DIR: 'var/trash' },
      cwd,
    });
    expect(config.deleteMode).toBe('trash');
    expect(config.trashDir).toBe(path.resolve(cwd, 'var/trash'));
    const publicConfig = toPublicConfig(config) as {
      download: { deleteMode: string; trashDir: string | null };
    };
    expect(publicConfig.download.deleteMode).toBe('trash');
    expect(publicConfig.download.trashDir).toBe(
      path.resolve(cwd, 'var/trash'),
    );
  });

  it('显式删除模式优先于回收站目录默认值', () => {
    const config = loadServerConfig({
      env: {
        YUNA_TRASH_DIR: 'var/trash',
        YUNA_DELETE_MODE: 'permanent',
      },
      cwd,
    });
    expect(config.deleteMode).toBe('permanent');
    expect(config.trashDir).toBe(path.resolve(cwd, 'var/trash'));
  });

  it('拒绝非法删除模式与缺少回收站目录的回收站模式', () => {
    expect(() =>
      loadServerConfig({ env: { YUNA_DELETE_MODE: 'delete' }, cwd }),
    ).toThrow('YUNA_DELETE_MODE');
    expect(() =>
      loadServerConfig({ env: { YUNA_DELETE_MODE: 'trash' }, cwd }),
    ).toThrow('YUNA_TRASH_DIR');
  });

  it('默认关闭文件日志并解析轮转配置', () => {
    const fallback = loadServerConfig({ env: {}, cwd });
    expect(fallback.logFile).toBe('');
    expect(fallback.logMaxBytes).toBe(10 * 1024 * 1024);
    expect(fallback.logMaxFiles).toBe(5);
    expect(
      (toPublicConfig(fallback) as { logging: { fileEnabled: boolean } })
        .logging.fileEnabled,
    ).toBe(false);

    const custom = loadServerConfig({
      env: {
        YUNA_LOG_FILE: 'logs/server.log',
        YUNA_LOG_MAX_BYTES: '2048',
        YUNA_LOG_MAX_FILES: '2',
      },
      cwd,
    });
    expect(custom.logFile).toBe(path.resolve(cwd, 'logs/server.log'));
    expect(custom.logMaxBytes).toBe(2048);
    expect(custom.logMaxFiles).toBe(2);
    const publicLogging = (
      toPublicConfig(custom) as {
        logging: { fileEnabled: boolean; file: string | null };
      }
    ).logging;
    expect(publicLogging.fileEnabled).toBe(true);
    expect(publicLogging.file).toBe(path.resolve(cwd, 'logs/server.log'));
  });
});
