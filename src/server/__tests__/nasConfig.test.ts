/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import { loadServerConfig } from '../config';

/** 测试工作目录 */
const cwd = path.join(os.tmpdir(), 'yuna-nas-config');

describe('NAS 认证模式配置', () => {
  it('默认保持 operator 模式', () => {
    const config = loadServerConfig({ env: {}, cwd });
    expect(config.nas.mode).toBe('operator');
    expect(config.nas.platform).toBeNull();
    expect(config.bindLoopback).toBe(true);
  });

  it('operator 模式忽略 NAS 环境变量', () => {
    const config = loadServerConfig({
      env: { YUNA_NAS_ROOTS: 'relative-dir' },
      cwd,
    });
    expect(config.nas.mode).toBe('operator');
    expect(config.allowedDirs).toEqual([config.downloadDir]);
  });

  it('fnOS 模式要求 TRIM_APPDEST 与包内套接字', () => {
    const packageDir = path.join(cwd, 'fnos-package');
    const config = loadServerConfig({
      env: {
        YUNA_AUTH_MODE: 'fnos',
        YUNA_NAS_SOCKET: path.join(packageDir, 'app.sock'),
        TRIM_APPDEST: packageDir,
        YUNA_NAS_ROOTS: path.join(cwd, 'downloads'),
        YUNA_DATA_DIR: path.join(cwd, 'data'),
      },
      cwd,
    });
    expect(config.nas.mode).toBe('fnos');
    expect(config.nas.platform).toBe('fnos');
    expect(config.nas.socketPath).toBe(path.join(packageDir, 'app.sock'));
    expect(config.allowedDirs).toEqual([path.join(cwd, 'downloads')]);
    expect(config.downloadDir).toBe(path.join(cwd, 'downloads'));
    expect(config.bindLoopback).toBe(false);
    expect(() =>
      loadServerConfig({
        env: {
          YUNA_AUTH_MODE: 'fnos',
          YUNA_NAS_SOCKET: path.join(packageDir, 'app.sock'),
          YUNA_DATA_DIR: path.join(cwd, 'data'),
        },
        cwd,
      }),
    ).toThrow('TRIM_APPDEST');
  });

  it('Synology 模式校验套接字位于包目录内', () => {
    const packageDir = path.join(cwd, 'synology-package');
    expect(() =>
      loadServerConfig({
        env: {
          YUNA_AUTH_MODE: 'synology',
          YUNA_NAS_SOCKET: path.join(cwd, 'outside.sock'),
          SYNOPKG_PKGVAR: packageDir,
          YUNA_DATA_DIR: path.join(cwd, 'data'),
        },
        cwd,
      }),
    ).toThrow('必须位于平台包目录内');
  });

  it('NAS 模式拒绝内置 TLS', () => {
    const packageDir = path.join(cwd, 'fnos-package');
    expect(() =>
      loadServerConfig({
        env: {
          YUNA_AUTH_MODE: 'fnos',
          YUNA_NAS_SOCKET: path.join(packageDir, 'app.sock'),
          TRIM_APPDEST: packageDir,
          YUNA_TLS_CERT_FILE: 'server.crt',
          YUNA_TLS_KEY_FILE: 'server.key',
          YUNA_DATA_DIR: path.join(cwd, 'data'),
        },
        cwd,
      }),
    ).toThrow('不支持内置 TLS');
  });

  it('拒绝非法认证模式', () => {
    expect(() =>
      loadServerConfig({ env: { YUNA_AUTH_MODE: 'nas' }, cwd }),
    ).toThrow('YUNA_AUTH_MODE');
  });
});
