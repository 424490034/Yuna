#!/usr/bin/env node
/**
 * @file 工具并发验证用的慢端点 fixture（配合 scripts/verify-ide-tool-concurrency.mjs）
 *
 * 作用：提供一个 HTTP 服务，其 `/slow?ms=N` 端点按 N 毫秒延迟后返回。
 * verify 脚本让模型对「等耗时慢端点」发起多个 web__fetch：并行时各调用完成时刻聚成同簇，
 * 串行时相邻完成间隔≈单端点耗时，从而让「最小相邻完成间隔」成为有判别力的判据。
 *
 * 同时提供 OpenAI 兼容的最小 `/v1/chat/completions`（mock 链路使用，非 --real-model 时生效）：
 *   - 首轮（无 tool 消息）→ 一条 assistant 消息里一次性给出 2 个慢端点 web__fetch + 1 个 TaskStop；
 *   - 次轮（已有 tool 消息）→ 返回收尾文本；
 *   - 其它请求 → 空补全，避免影响调试实例的其它用途。
 *
 * 启动：node scripts/tool-concurrency-stub-server.mjs [port]（默认 8787）
 */
import http from 'node:http';

/** 监听端口（默认 8787，与 verify 脚本默认提示词中的慢端点 URL 一致） */
const PORT = Number(process.argv[2] || 8787);

/** mock 链路识别标记：只有携带该标记的模型请求才会被返回确定性的工具调用 */
const MARKER = '[[YC_TOOL_CONCURRENCY_VERIFY]]';

/** 慢端点地址：两路耗时相同，保证「并行则同簇」的判别前提成立 */
const SLOW_A = `http://127.0.0.1:${PORT}/slow?ms=800&id=a`;
const SLOW_B = `http://127.0.0.1:${PORT}/slow?ms=800&id=b`;

/** 构造单个 SSE chunk 行 */
const chunk = (model, delta, finishReason) =>
  `data: ${JSON.stringify({
    id: 'chatcmpl-stub',
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: model || 'stub-model',
    choices: [{ index: 0, delta, finish_reason: finishReason === undefined ? null : finishReason }],
  })}\n\n`;

/**
 * 首轮响应：一次性给出 2 个慢 shared（web__fetch）+ 1 个独占工具
 * （TaskStop 非白名单且无副作用，用于验证独占屏障不会与 in-flight shared 重叠）。
 */
function toolCallSse(model) {
  let s = chunk(model, { role: 'assistant', content: '' });
  const calls = [
    { name: 'web__fetch', args: { url: SLOW_A } },
    { name: 'web__fetch', args: { url: SLOW_B } },
    { name: 'TaskStop', args: { taskId: 'yc-verify-nonexistent' } },
  ];
  calls.forEach((c, i) => {
    s += chunk(model, {
      tool_calls: [{
        index: i,
        id: `call_stub_${i}`,
        type: 'function',
        function: { name: c.name, arguments: JSON.stringify(c.args) },
      }],
    });
  });
  s += chunk(model, {}, 'tool_calls');
  s += 'data: [DONE]\n\n';
  return s;
}

/** 普通文本响应 */
function textSse(model, text) {
  return chunk(model, { role: 'assistant', content: text })
    + chunk(model, {}, 'stop')
    + 'data: [DONE]\n\n';
}

const server = http.createServer((req, res) => {
  // 慢端点：供 web__fetch 制造可控耗时
  if (req.method === 'GET' && String(req.url).startsWith('/slow')) {
    const ms = Number(new URL(String(req.url), 'http://127.0.0.1').searchParams.get('ms') || 500);
    const body = `slow endpoint ok after ${ms}ms`;
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(body);
      console.log(`[stub] GET /slow ms=${ms} 已响应`);
    }, ms);
    return;
  }
  if (req.method !== 'POST' || !String(req.url).includes('/chat/completions')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'stub: only GET /slow and POST /v1/chat/completions' } }));
    return;
  }
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(raw); } catch { body = {}; }
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    const hasToolMsg = msgs.some((m) => m && m.role === 'tool');
    const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
    const hasMarker = raw.includes(MARKER);

    // 非流式请求（如记忆检索）：返回空补全，避免破坏调试实例其它用途
    if (body.stream !== true) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: 'chatcmpl-stub', object: 'chat.completion', created: Math.floor(Date.now() / 1000),
        model: body.model || 'stub-model',
        choices: [{ index: 0, message: { role: 'assistant', content: '' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }));
      console.log(`[stub] non-stream tools=${hasTools} marker=${hasMarker} -> empty completion`);
      return;
    }

    const useToolCalls = !hasToolMsg && hasTools && hasMarker;
    const sse = useToolCalls
      ? toolCallSse(body.model)
      : textSse(body.model, hasToolMsg ? '已并行抓取两个端点。' : '（stub：未命中并发验证请求）');
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(sse);
    console.log(`[stub] stream tools=${hasTools} marker=${hasMarker} toolMsg=${hasToolMsg} -> ${useToolCalls ? '2x web__fetch + TaskStop' : 'text'}`);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[stub] listening on http://127.0.0.1:${PORT} (slow endpoint: /slow?ms=N, marker=${MARKER})`);
});
