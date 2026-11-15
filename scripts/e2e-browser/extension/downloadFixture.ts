// info 下载 fixture：本地回环 HTTP 服务，返回固定 1024 字节 0x42 并记录请求头
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

// info 固定返回内容（1024 个 0x42）
const PAYLOAD = Buffer.alloc(1024, 0x42);

// info 请求记录
export interface FixtureRequestRecord {
  // info HTTP 方法
  method: string;
  // info 请求路径
  path: string;
  // info 请求头（键为小写）
  headers: Record<string, string>;
}

// info fixture 能力
export interface DownloadFixture {
  // info 基础地址
  baseUrl: string;
  // info 全部请求记录
  requests: FixtureRequestRecord[];
  // info 下载请求记录
  downloadRequests(): FixtureRequestRecord[];
  // info 关闭服务
  close(): Promise<void>;
}

// info HTML 头部转义（仅用于文件名展示）
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// info 规范化文件名，避免路径穿越
function sanitizeName(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
  return cleaned && cleaned !== '.' ? cleaned : 'yuna-e2e-fixture.bin';
}

// info 将原始请求头转为小写字符串映射
function normalizeHeaders(raw: http.IncomingHttpHeaders): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      result[key.toLowerCase()] = value;
    } else if (Array.isArray(value)) {
      result[key.toLowerCase()] = value.join(', ');
    }
  }
  return result;
}

/**
 * 启动下载 fixture
 * @returns fixture 能力
 */
export async function startDownloadFixture(): Promise<DownloadFixture> {
  const requests: FixtureRequestRecord[] = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    requests.push({
      method: req.method ?? 'GET',
      path: url.pathname,
      headers: normalizeHeaders(req.headers),
    });
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (url.pathname.startsWith('/download/')) {
      const name = sanitizeName(
        decodeURIComponent(url.pathname.slice('/download/'.length)),
      );
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(PAYLOAD.length),
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
        'Set-Cookie': 'yuna_e2e=1; Path=/; SameSite=Lax',
      });
      res.end(PAYLOAD);
      return;
    }
    const link = '/download/yuna-e2e-fixture.bin';
    const html = [
      '<!doctype html>',
      '<html><head><meta charset="utf-8"><title>fixture</title></head>',
      '<body>',
      `<a id="download-link" href="${link}">download ${escapeHtml(link)}</a>`,
      '</body></html>',
    ].join('');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': 'yuna_e2e=1; Path=/; SameSite=Lax',
    });
    res.end(html);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    baseUrl,
    requests,
    downloadRequests: () =>
      requests.filter((item) => item.path.startsWith('/download/')),
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
