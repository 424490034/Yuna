import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';
import { ExitCode } from '../src/errors.js';

// 启动本地 HTTP 服务并注册清理
async function startServer(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });
  return server.address().port;
}

// 创建隔离的 endpoint 目录
function createHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-pair-admin-'));
  t.after(() => {
    fs.rmSync(home, { recursive: true, force: true });
  });
  return home;
}

// 读取请求体
function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => resolve(body));
  });
}

// 执行 CLI 并收集输出
async function runCli(argv, home) {
  const output = [];
  const errors = [];
  const code = await main(argv, {
    env: { YUNA_DOWNLOAD_TOKEN: 'secret-token' },
    endpointDeps: { home, platform: 'linux', cwd: home },
    write: (text) => output.push(text),
    writeError: (text) => errors.push(text),
  });
  return { code, output, errors };
}

test('pair pending 使用真实管理员接口并输出请求', async (t) => {
  const home = createHome(t);
  const calls = [];
  const port = await startServer(t, async (req, res) => {
    calls.push({
      method: req.method,
      url: req.url,
      token: req.headers['x-yuna-token'],
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        requests: [
          {
            requestId: 'req-1',
            userCode: 'ABCD-2345',
            clientName: 'nas-cli',
            createdAt: 1000,
            expiresAt: 2000,
          },
        ],
      }),
    );
  });

  const result = await runCli(
    ['pair', 'pending', '--host', '127.0.0.1', '--port', String(port), '--json'],
    home,
  );

  assert.equal(result.code, ExitCode.OK);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].url, '/api/auth/pair/pending');
  assert.equal(calls[0].token, 'secret-token');
  const payload = JSON.parse(result.output.join(''));
  assert.equal(payload.requests[0].requestId, 'req-1');
  assert.equal(payload.requests[0].userCode, 'ABCD-2345');
});

test('pair approve 与 pair deny 提交明确决策', async (t) => {
  const home = createHome(t);
  const bodies = [];
  const port = await startServer(t, async (req, res) => {
    const body = await readBody(req);
    bodies.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        requestId: JSON.parse(body).requestId,
        status: JSON.parse(body).approve ? 'approved' : 'denied',
        expiresAt: 3000,
      }),
    );
  });

  const approve = await runCli(
    [
      'pair',
      'approve',
      'req-1',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    home,
  );
  const deny = await runCli(
    ['pair', 'deny', 'req-2', '--host', '127.0.0.1', '--port', String(port)],
    home,
  );

  assert.equal(approve.code, ExitCode.OK);
  assert.equal(deny.code, ExitCode.OK);
  assert.deepEqual(bodies[0], { requestId: 'req-1', approve: true });
  assert.deepEqual(bodies[1], { requestId: 'req-2', approve: false });
  assert.match(approve.output.join(''), /已批准配对请求 req-1/);
  assert.match(deny.output.join(''), /已拒绝配对请求 req-2/);
});

test('配对管理认证失败返回服务端错误码', async (t) => {
  const home = createHome(t);
  const port = await startServer(t, (_req, res) => {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        error: { code: 'UNAUTHORIZED', message: '需要管理员令牌' },
      }),
    );
  });

  const errors = [];
  const result = await main(
    ['pair', 'pending', '--host', '127.0.0.1', '--port', String(port)],
    {
      env: {},
      endpointDeps: { home, platform: 'linux', cwd: home },
      write: () => {},
      writeError: (text) => errors.push(text),
    },
  );

  assert.equal(result, ExitCode.SERVER);
  assert.match(errors.join(''), /UNAUTHORIZED/);
  assert.match(errors.join(''), /需要管理员令牌/);
});
