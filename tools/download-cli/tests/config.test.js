import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  checkConfigPermissions,
  extractStoreEntry,
  readConfigFile,
  readEndpointFile,
} from '../src/config.js';
import { CliError, ExitCode } from '../src/errors.js';

// 创建临时目录并在测试结束后清理
function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dl-config-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('读取合法配置文件', (t) => {
  const dir = createTempDir(t);
  const file = path.join(dir, '.yuna-download-cli.json');
  fs.writeFileSync(
    file,
    JSON.stringify({ host: '127.0.0.1', port: 14520, token: 'secret' }),
  );

  const { exists, config } = readConfigFile(file, { required: true });
  assert.equal(exists, true);
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 14520);
  assert.equal(config.token, 'secret');
});

test('非法 JSON 抛出配置错误', (t) => {
  const dir = createTempDir(t);
  const file = path.join(dir, 'broken.json');
  fs.writeFileSync(file, '{ not json');

  assert.throws(
    () => readConfigFile(file, { required: true }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.CONFIG);
      return true;
    },
  );
});

test('endpoint 文件必须包含合法端口', (t) => {
  const dir = createTempDir(t);
  const file = path.join(dir, 'cli-endpoint.json');
  fs.writeFileSync(file, JSON.stringify({ host: '127.0.0.1' }));

  assert.throws(
    () => readEndpointFile(file, { required: true }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.CONFIG);
      assert.match(error.message, /port/);
      return true;
    },
  );
});

test('从应用 store 配置提取端口与 token', () => {
  assert.deepEqual(extractStoreEntry({ LOCAL_SERVE_PORT: 14520, TOKEN: 'abc' }), {
    port: 14520,
    token: 'abc',
  });
  assert.deepEqual(extractStoreEntry({ LOCAL_SERVE_PORT: '14521' }), {
    port: 14521,
    token: undefined,
  });
  assert.equal(extractStoreEntry({}), undefined);
});

test('POSIX 下权限过宽时给出提示', () => {
  const warning = checkConfigPermissions('/tmp/config.json', {
    platform: 'linux',
    hasToken: true,
    fsImpl: {
      statSync: () => ({ mode: 0o100644 }),
    },
  });
  assert.match(warning, /chmod 600/);

  const safe = checkConfigPermissions('/tmp/config.json', {
    platform: 'linux',
    hasToken: true,
    fsImpl: {
      statSync: () => ({ mode: 0o100600 }),
    },
  });
  assert.equal(safe, undefined);
});

test('Windows 下提示 ACL 无法校验', () => {
  const warning = checkConfigPermissions('C:/config.json', {
    platform: 'win32',
    hasToken: true,
    fsImpl: {
      statSync: () => ({ mode: 0o100600 }),
    },
  });
  assert.match(warning, /ACL/);
});
