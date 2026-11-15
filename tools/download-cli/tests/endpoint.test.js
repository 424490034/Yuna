import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveEndpoint } from '../src/endpoint.js';
import { CliError, ExitCode } from '../src/errors.js';

// 创建临时目录并在测试结束后清理
function createTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

// 写入 JSON 文件并确保父目录存在
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

test('CLI 参数优先级最高', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');
  writeJson(path.join(home, '.yuna-download-cli.json'), {
    host: '127.0.0.1',
    port: 1111,
    token: 'config-token',
  });

  const endpoint = resolveEndpoint({
    cli: { host: '127.0.0.1', port: 2222, token: 'cli-token' },
    env: {},
    deps: { home, platform: 'linux', cwd: home },
  });

  assert.deepEqual(endpoint.ports, [2222]);
  assert.equal(endpoint.token, 'cli-token');
  assert.equal(endpoint.tokenSource, 'cli');
  assert.match(endpoint.warnings.join('\n'), /shell 历史/);
});

test('环境变量覆盖配置文件', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');
  writeJson(path.join(home, '.yuna-download-cli.json'), {
    port: 1111,
    token: 'config-token',
  });

  const endpoint = resolveEndpoint({
    cli: {},
    env: {
      YUNA_DOWNLOAD_PORT: '3333',
      YUNA_DOWNLOAD_TOKEN: 'env-token',
    },
    deps: { home, platform: 'linux', cwd: home },
  });

  assert.deepEqual(endpoint.ports, [3333]);
  assert.equal(endpoint.token, 'env-token');
  assert.equal(endpoint.tokenSource, 'env');
});

test('读取用户配置文件中的端口与 token', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');
  writeJson(path.join(home, '.yuna-download-cli.json'), {
    port: 4444,
    token: 'config-token',
  });

  const endpoint = resolveEndpoint({
    cli: {},
    env: {},
    deps: { home, platform: 'linux', cwd: home },
  });

  assert.deepEqual(endpoint.ports, [4444]);
  assert.equal(endpoint.token, 'config-token');
  assert.equal(endpoint.tokenSource, 'config');
});

test('自动发现应用约定 endpoint 文件', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');
  const endpointFile = path.join(
    home,
    '.config',
    'Yuna',
    'aria2',
    'cli-endpoint.json',
  );
  writeJson(endpointFile, { host: '127.0.0.1', port: 5555, token: 'app-token' });

  const endpoint = resolveEndpoint({
    cli: {},
    env: {},
    deps: { home, platform: 'linux', cwd: home },
  });

  assert.equal(endpoint.ports[0], 5555);
  assert.ok(endpoint.ports.includes(14520));
  assert.equal(endpoint.token, 'app-token');
  assert.equal(endpoint.tokenSource, 'app-endpoint');
});

test('应用 endpoint 文件优先于 electron-store 配置', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');
  const userData = path.join(home, '.config', 'Yuna');
  writeJson(path.join(userData, 'aria2', 'cli-endpoint.json'), {
    port: 5123,
    token: 'endpoint-token',
    pid: 1,
    updatedAt: '2026-11-13T10:00:00.000Z',
  });
  writeJson(path.join(userData, 'config.json'), {
    LOCAL_SERVE_PORT: 6666,
    TOKEN: 'store-token',
  });

  const endpoint = resolveEndpoint({
    cli: {},
    env: {},
    deps: { home, platform: 'linux', cwd: home },
  });

  assert.equal(endpoint.ports[0], 5123);
  assert.equal(endpoint.token, 'endpoint-token');
  assert.equal(endpoint.tokenSource, 'app-endpoint');
  assert.ok(endpoint.ports.includes(6666));
});

test('自动发现应用 store 配置与调试就绪文件', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');
  const cwd = createTempDir(t, 'yuna-dl-cwd-');
  writeJson(path.join(home, '.config', 'Yuna', 'config.json'), {
    LOCAL_SERVE_PORT: 6666,
    TOKEN: 'store-token',
  });
  writeJson(path.join(cwd, 'node_modules', '.cache', 'yuna-debug', 'ready.json'), {
    servePort: 7777,
  });

  const endpoint = resolveEndpoint({
    cli: {},
    env: {},
    deps: { home, platform: 'linux', cwd },
  });

  assert.equal(endpoint.ports[0], 6666);
  assert.ok(endpoint.ports.includes(7777));
  assert.ok(endpoint.ports.includes(14520));
  assert.ok(endpoint.ports.includes(13114));
  assert.equal(endpoint.token, 'store-token');
  assert.equal(endpoint.tokenSource, 'app-store');
});

test('没有发现结果时回退默认端口', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');
  const cwd = createTempDir(t, 'yuna-dl-cwd-');

  const endpoint = resolveEndpoint({
    cli: {},
    env: {},
    deps: { home, platform: 'linux', cwd },
  });

  assert.equal(endpoint.host, '127.0.0.1');
  assert.deepEqual(endpoint.ports, [14520, 13114]);
});

test('拒绝非本机 endpoint', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');

  assert.throws(
    () =>
      resolveEndpoint({
        cli: { host: '192.168.1.10' },
        env: {},
        deps: { home, platform: 'linux', cwd: home },
      }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.ENDPOINT);
      assert.match(error.message, /仅允许/);
      return true;
    },
  );
});

test('远程模式允许非本机地址并默认 HTTPS', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');

  const endpoint = resolveEndpoint({
    cli: { remote: true, host: 'nas.local' },
    env: {},
    deps: { home, platform: 'linux', cwd: home },
  });

  assert.equal(endpoint.host, 'nas.local');
  assert.equal(endpoint.protocol, 'https');
  assert.deepEqual(endpoint.ports, [17800]);
});

test('远程模式拒绝未显式允许的明文 HTTP', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');

  assert.throws(
    () =>
      resolveEndpoint({
        cli: { remote: true, host: 'nas.local', protocol: 'http' },
        env: {},
        deps: { home, platform: 'linux', cwd: home },
      }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.ENDPOINT);
      assert.match(error.message, /allow-insecure/);
      return true;
    },
  );
});

test('显式 endpoint 文件缺失时报配置错误', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');

  assert.throws(
    () =>
      resolveEndpoint({
        cli: { 'endpoint-file': path.join(home, 'missing.json') },
        env: {},
        deps: { home, platform: 'linux', cwd: home },
      }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.CONFIG);
      return true;
    },
  );
});

test('Windows 下使用 token 的应用配置给出 ACL 提示', (t) => {
  const home = createTempDir(t, 'yuna-dl-home-');
  const appData = createTempDir(t, 'yuna-dl-appdata-');
  writeJson(path.join(appData, 'Yuna', 'config.json'), {
    LOCAL_SERVE_PORT: 8888,
    TOKEN: 'store-token',
  });

  const endpoint = resolveEndpoint({
    cli: {},
    env: { APPDATA: appData },
    deps: { home, platform: 'win32', cwd: home },
  });

  assert.equal(endpoint.token, 'store-token');
  assert.match(endpoint.warnings.join('\n'), /ACL/);
});
