#!/usr/bin/env node
/**
 * AJ3 场景 1/3 本地 mock 中转（anthropic-messages 协议）：
 * - POST /v1/messages：校验 thinking 占位（对无 thinking 的 assistant 轮打印 PAD 证据）、
 *   记录完整请求体到 wire-dump 目录（wire 证据）、返回 SSE（含 thinking + text + usage 缓存字段）。
 * - 缓存语义：同一会话第 2 轮起 usage.report cache_read_input_tokens>0（模拟前缀命中）。
 * 用法：node scripts/aj3-anthropic-mock.mjs [port=18790] [dumpDir]
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const port = Number(process.argv[2] ?? 18790);
const dumpDir = process.argv[3] ?? 'node_modules/.cache/aj3-wire-dumps';
fs.mkdirSync(dumpDir, { recursive: true });

/** 请求序号（按序落盘） */
let seq = 0;
/** 每会话请求计数（缓存命中模拟：第 2 轮起命中） */
const sessionCounts = new Map();

const server = http.createServer((req, res) => {
  if (req.method !== 'POST' || !req.url.endsWith('/messages')) {
    res.writeHead(404).end();
    return;
  }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    seq += 1;
    const file = path.join(dumpDir, `wire-${String(seq).padStart(3, '0')}.json`);
    fs.writeFileSync(file, raw, 'utf8');

    let body = {};
    try {
      body = JSON.parse(raw);
    } catch {
      res.writeHead(400).end('bad json');
      return;
    }

    // info 场景 1 证据：统计 assistant 轮 thinking 块（补齐则 wire 可见占位块）
    const assistantTurns = (body.messages ?? []).filter((m) => m.role === 'assistant');
    const withThinking = assistantTurns.filter((m) =>
      Array.isArray(m.content) && m.content.some((b) => b.type === 'thinking'),
    );
    const padReport = {
      file: path.basename(file),
      model: body.model,
      thinkingParam: body.thinking ?? null,
      assistantTurns: assistantTurns.length,
      assistantTurnsWithThinking: withThinking.length,
      cacheControlBlocks: JSON.stringify(body.system ?? []).includes('cache_control')
        ? 'system'
        : (body.messages ?? []).some((m) => JSON.stringify(m).includes('cache_control')) ? 'messages' : 'none',
    };
    console.log(`[mock] #${seq} ${JSON.stringify(padReport)}`);

    // info 会话维度请求计数（按 system 前 64 字节粗略聚合）
    const sessionKey = crypto.createHash('sha256').update(JSON.stringify(body.system ?? '').slice(0, 64)).digest('hex').slice(0, 8);
    const count = (sessionCounts.get(sessionKey) ?? 0) + 1;
    sessionCounts.set(sessionKey, count);
    const cacheRead = count > 1 ? 4200 + count * 137 : 0;

    // info SSE 响应：message_start → thinking 块 → text 块 → message_delta(usage) → message_stop
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
    });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const msgId = `msg_mock_${seq}`;
    send('message_start', {
      type: 'message_start',
      message: { id: msgId, type: 'message', role: 'assistant', model: body.model ?? 'mock', usage: { input_tokens: 1200 + count, output_tokens: 8, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: count === 1 ? 3300 : 0 } },
    });
    send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } });
    send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '用户意图简单，直接作答。' } });
    send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: `mock-sig-${seq}` } });
    send('content_block_stop', { type: 'content_block_stop', index: 0 });
    send('content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } });
    send('content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: `mock 回复 #${seq}（缓存命中=${cacheRead > 0}）` } });
    send('content_block_stop', { type: 'content_block_stop', index: 1 });
    send('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 24, input_tokens: 1200 + count, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: count === 1 ? 3300 : 0 } });
    send('message_stop', { type: 'message_stop' });
    res.end();
  });
});

server.listen(port, () => console.log(`[mock] anthropic mock 中转就绪 :${port}，wire 落盘 ${dumpDir}`));
