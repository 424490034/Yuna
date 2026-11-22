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

// 创建临时目录
function createTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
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

test('远程模式通过真实 MDXP 接口提交 .torrent 文件', async (t) => {
  const home = createTempDir(t, 'yuna-torrent-home-');
  const dataDir = createTempDir(t, 'yuna-torrent-data-');
  const torrentPath = path.join(dataDir, 'demo.torrent');
  const content = 'd4:infod4:name4:demoe';
  fs.writeFileSync(torrentPath, content);

  const calls = [];
  const port = await startServer(t, async (req, res) => {
    const body = JSON.parse(await readBody(req));
    calls.push({ url: req.url, token: req.headers.authorization, body });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        jsonrpc: '2.0',
        id: body.id,
        result: { gids: ['0123456789abcdef'] },
      }),
    );
  });

  const output = [];
  const errors = [];
  const code = await main(
    [
      'add',
      torrentPath,
      '--mdxp',
      '--dir',
      '/downloads',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--json',
    ],
    {
      env: { YUNA_DOWNLOAD_TOKEN: 'device-token' },
      endpointDeps: { home, platform: 'linux', cwd: home },
      write: (text) => output.push(text),
      writeError: (text) => errors.push(text),
    },
  );

  assert.equal(code, ExitCode.OK);
  assert.equal(errors.join(''), '');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/mdxp');
  assert.equal(calls[0].token, 'Bearer device-token');
  assert.equal(calls[0].body.method, 'download/add');
  assert.equal(calls[0].body.params.kind, 'torrent');
  assert.equal(
    calls[0].body.params.torrent,
    Buffer.from(content).toString('base64'),
  );
  assert.equal(calls[0].body.params.saveDir, '/downloads');
  const payload = JSON.parse(output.join(''));
  assert.deepEqual(payload.gids, ['0123456789abcdef']);
});
