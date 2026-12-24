/**
 * 本地视觉理解 MCP stdio 桥（纯 Node 内置模块，供 Claude Desktop / Cursor 等外部客户端以 stdio 拉起后桥接本地 HTTP MCP）。
 * 环境变量 VISION_MCP_URL 指定已启动的本地 HTTP MCP 地址（如 http://127.0.0.1:19321/mcp）。
 */
'use strict';

const http = require('node:http');
const https = require('node:https');

const targetUrl = process.env.VISION_MCP_URL || '';

// 将一条 JSON-RPC 消息 POST 到本地 HTTP MCP 并输出响应
function forward(msg) {
  const isNotification = !msg || msg.id === undefined || msg.id === null;
  if (!targetUrl) {
    if (!isNotification) writeError(msg && msg.id !== undefined ? msg.id : null, '未配置 VISION_MCP_URL 环境变量');
    return;
  }
  let u;
  try {
    u = new URL(targetUrl);
  } catch {
    if (!isNotification) writeError(msg.id, 'VISION_MCP_URL 不是合法 URL');
    return;
  }
  const payload = Buffer.from(JSON.stringify(msg), 'utf8');
  const mod = u.protocol === 'https:' ? https : http;
  const req = mod.request(
    {
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Content-Length': payload.length,
      },
      timeout: 180000,
    },
    (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        if (isNotification) return;
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw || res.statusCode === 202) return;
        if ((res.headers['content-type'] || '').includes('text/event-stream') || raw.startsWith('event:') || raw.startsWith('data:')) {
          const lines = raw.split(/\r?\n/);
          for (const line of lines) {
            if (line.startsWith('data:')) {
              const data = line.slice(5).trim();
              if (data && data !== '[DONE]') {
                try { writeObj(JSON.parse(data)); } catch {}
              }
            }
          }
          return;
        }
        try { writeObj(JSON.parse(raw)); } catch {
          writeError(msg.id, 'HTTP MCP 返回了无法解析的响应');
        }
      });
    },
  );
  req.on('timeout', () => req.destroy(new Error('HTTP MCP 请求超时')));
  req.on('error', (e) => {
    if (!isNotification) writeError(msg.id, '连接本地视觉 MCP 服务失败：' + e.message + '（请确认已在应用视觉理解页开启 MCP 服务）');
  });
  req.write(payload);
  req.end();
}

process.stdin.on('end', () => process.exit(0));

function writeObj(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function writeError(id, message) {
  writeObj({ jsonrpc: '2.0', id, error: { code: -32000, message } });
}

let buf = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (buf.length > 0) {
    const headText = buf.toString('utf8', 0, Math.min(buf.length, 4096));
    if (headText.startsWith('Content-Length:')) {
      const sep = headText.indexOf('\r\n\r\n');
      if (sep < 0) return;
      const match = /Content-Length:\s*(\d+)/i.exec(headText);
      const len = match ? Number(match[1]) : 0;
      const total = Buffer.byteLength(headText.slice(0, sep + 4), 'utf8') + len;
      if (buf.length < total) return;
      const body = buf.subarray(sep + 4, total).toString('utf8');
      buf = buf.subarray(total);
      try { forward(JSON.parse(body)); } catch {}
      continue;
    }
    const nl = buf.indexOf(10);
    if (nl < 0) return;
    const line = buf.subarray(0, nl).toString('utf8').trim();
    buf = buf.subarray(nl + 1);
    if (line) {
      try { forward(JSON.parse(line)); } catch {}
    }
  }
});
