// info P8-05 真实 modern MCP stdio server 夹具
// info 只实现 MCP 2026-07-28：server/discover、tools/list、tools/call、subscriptions/listen
// info 不实现 initialize；用于验证 host 的 modern 分流与跨会话共享

import { createInterface } from 'node:readline';

const rl = createInterface({ input: process.stdin });

const counters = { discover: 0, initialize: 0, list: 0, call: 0, listen: 0 };
let listenId;

// info 写一条 JSON-RPC 响应
function respond(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
}

// info 写一条 JSON-RPC 错误
function respondError(id, code, message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
}

// info 写一条通知
function notify(method, params) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
}

const tools = [
  {
    name: 'echo',
    description: '回显文本',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  {
    name: 'pid',
    description: '返回 server 进程 pid',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'stats',
    description: '返回调用计数',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'crash',
    description: '立即退出进程',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'slow',
    description: '延迟返回',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'notify',
    description: '发送 tools/list_changed',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'progress',
    description: '发送进度通知',
    inputSchema: { type: 'object', properties: {} },
  },
];

// info 工具调用结果
function textResult(text) {
  return { content: [{ type: 'text', text }] };
}

rl.on('line', (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (message.method === undefined || message.id === undefined) {
    return;
  }
  const { id, method, params } = message;
  switch (method) {
    case 'server/discover':
      counters.discover++;
      respond(id, {
        resultType: 'complete',
        supportedVersions: ['2026-07-28'],
        capabilities: {
          tools: { listChanged: true },
          prompts: { listChanged: true },
          resources: { listChanged: true, subscribe: false },
        },
        instructions: 'modern fixture',
        ttlMs: 60000,
        cacheScope: 'public',
      });
      break;
    case 'tools/list':
      counters.list++;
      respond(id, { resultType: 'complete', ttlMs: 60000, cacheScope: 'public', tools });
      break;
    case 'tools/call':
      counters.call++;
      handleCall(id, params);
      break;
    case 'subscriptions/listen': {
      counters.listen++;
      listenId = id;
      notify('notifications/subscriptions/acknowledged', {
        notifications: {
          toolsListChanged: true,
          promptsListChanged: true,
          resourcesListChanged: true,
        },
        _meta: { 'io.modelcontextprotocol/subscriptionId': id },
      });
      break;
    }
    case 'ping':
      respond(id, {});
      break;
    case 'resources/list':
      respond(id, { resultType: 'complete', ttlMs: 60000, cacheScope: 'public', resources: [] });
      break;
    case 'prompts/list':
      respond(id, { resultType: 'complete', ttlMs: 60000, cacheScope: 'public', prompts: [] });
      break;
    case 'initialize':
      counters.initialize++;
      respondError(id, -32601, 'modern server does not implement initialize');
      break;
    default:
      respondError(id, -32601, `unknown method: ${method}`);
      break;
  }
});

// info 处理工具调用
function handleCall(id, params) {
  const name = params?.name;
  const args = params?.arguments ?? {};
  if (name === 'echo') {
    respond(id, textResult(String(args.text ?? '')));
    return;
  }
  if (name === 'pid') {
    respond(id, textResult(String(process.pid)));
    return;
  }
  if (name === 'stats') {
    respond(id, textResult(JSON.stringify({ ...counters, pid: process.pid })));
    return;
  }
  if (name === 'crash') {
    process.exit(7);
    return;
  }
  if (name === 'slow') {
    setTimeout(() => respond(id, textResult('slow:' + String(args.text ?? ''))), 400);
    return;
  }
  if (name === 'notify') {
    notify('notifications/tools/list_changed', {
      _meta: listenId === undefined ? {} : { 'io.modelcontextprotocol/subscriptionId': listenId },
    });
    respond(id, textResult('notified'));
    return;
  }
  if (name === 'progress') {
    const token = params?._meta?.progressToken;
    notify('notifications/progress', {
      progressToken: token,
      progress: 1,
      total: 2,
      message: 'first',
    });
    notify('notifications/progress', {
      progressToken: token,
      progress: 2,
      total: 2,
      message: 'second',
    });
    respond(id, textResult('progressed'));
    return;
  }
  respondError(id, -32602, `unknown tool: ${name}`);
}
