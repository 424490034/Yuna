import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createClient, mapNetworkError } from '../src/http.js';
import { CliError, ExitCode } from '../src/errors.js';

// 启动测试 HTTP 服务
async function startServer(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });
  return server.address().port;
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

test('POST 成功返回 JSON，并把 token 放在请求头', async (t) => {
  const requests = [];
  const port = await startServer(t, async (req, res) => {
    requests.push({
      url: req.url,
      token: req.headers.token,
      body: await readBody(req),
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  const client = createClient({
    host: '127.0.0.1',
    port,
    token: 'secret-token',
    timeout: 2000,
  });

  const result = await client.post('/aria2/test', { hello: 'world' });
  assert.deepEqual(result, { ok: true });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/aria2/test');
  assert.equal(requests[0].token, 'secret-token');
  assert.deepEqual(JSON.parse(requests[0].body), { hello: 'world' });
});

test('HTTP 500 映射服务端错误并保留 error code', async (t) => {
  const port = await startServer(t, (_req, res) => {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ code: 'SERVER_ERROR', message: 'boom' }));
  });

  const client = createClient({ host: '127.0.0.1', port, timeout: 2000 });

  await assert.rejects(
    () => client.post('/fail', {}),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.SERVER);
      assert.equal(error.code, 'SERVER_ERROR');
      assert.equal(error.status, 500);
      assert.match(error.message, /boom/);
      return true;
    },
  );
});

test('HTTP 403 纯文本映射为 HTTP_403', async (t) => {
  const port = await startServer(t, (_req, res) => {
    res.writeHead(403, { 'content-type': 'text/plain' });
    res.end('forbidden');
  });

  const client = createClient({ host: '127.0.0.1', port, timeout: 2000 });

  await assert.rejects(
    () => client.post('/forbidden', {}),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.SERVER);
      assert.equal(error.code, 'HTTP_403');
      assert.match(error.message, /forbidden/);
      return true;
    },
  );
});

test('请求超时映射为 TIMEOUT 连接错误', async (t) => {
  const port = await startServer(t, (_req, _res) => {
    // 故意不响应
  });

  const client = createClient({ host: '127.0.0.1', port, timeout: 2000 });

  await assert.rejects(
    () => client.post('/slow', {}, { timeoutMs: 50 }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.CONNECTION);
      assert.equal(error.code, 'TIMEOUT');
      return true;
    },
  );
});

test('连接拒绝映射为连接错误', async () => {
  const server = http.createServer(() => {});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));

  const client = createClient({ host: '127.0.0.1', port, timeout: 1000 });

  await assert.rejects(
    () => client.post('/any', {}),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.exitCode, ExitCode.CONNECTION);
      assert.ok(['CONNECTION_FAILED', 'TIMEOUT'].includes(error.code));
      return true;
    },
  );
});

test('未知网络异常默认归类为 NETWORK_ERROR', () => {
  const error = mapNetworkError(new Error('something odd'), 1000);
  assert.equal(error.exitCode, ExitCode.CONNECTION);
  assert.equal(error.code, 'NETWORK_ERROR');
});
