import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';
import { ExitCode } from '../src/errors.js';

// 创建临时目录并在测试结束后清理
function createTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dl-cli-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('--help 输出用法并返回 0', async () => {
  const output = [];
  const code = await main(['--help'], {
    write: (text) => output.push(text),
    writeError: () => {},
  });

  assert.equal(code, ExitCode.OK);
  assert.match(output.join(''), /用法/);
});

test('--version 输出版本并返回 0', async () => {
  const output = [];
  const code = await main(['--version'], {
    write: (text) => output.push(text),
    writeError: () => {},
  });

  assert.equal(code, ExitCode.OK);
  assert.match(output.join(''), /1\.0\.0/);
});

test('未知命令返回用法错误退出码', async () => {
  const errors = [];
  const code = await main(['unknown'], {
    write: () => {},
    writeError: (text) => errors.push(text),
  });

  assert.equal(code, ExitCode.USAGE);
  assert.match(errors.join(''), /未知命令/);
});

test('--token-stdin 从 stdin 读取 token 且不进入 URL', async (t) => {
  const home = createTempDir(t);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response('[]', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const output = [];
  const errors = [];
  const code = await main(['list', '--token-stdin', '--json'], {
    env: {},
    endpointDeps: { home, platform: 'linux', cwd: home },
    readTokenFromStdin: async () => 'stdin-token\n',
    fetchImpl,
    write: (text) => output.push(text),
    writeError: (text) => errors.push(text),
  });

  assert.equal(code, ExitCode.OK);
  assert.equal(output.join(''), '[]\n');
  assert.ok(!errors.join('').includes('shell 历史'));
  assert.ok(calls.length > 0);
  assert.equal(calls[0].init.headers.token, 'stdin-token');
  assert.ok(!calls[0].url.includes('stdin-token'));
});

test('非本机 endpoint 在发起请求前被拒绝', async (t) => {
  const home = createTempDir(t);
  const errors = [];
  const code = await main(['list', '--host', '10.0.0.2'], {
    env: {},
    endpointDeps: { home, platform: 'linux', cwd: home },
    write: () => {},
    writeError: (text) => errors.push(text),
  });

  assert.equal(code, ExitCode.ENDPOINT);
  assert.match(errors.join(''), /非本机地址/);
});
