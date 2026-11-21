// info P8-05 真实 legacy MCP stdio server 夹具
// info 只实现握手时代协议：initialize → notifications/initialized → tools/list / tools/call
// info 对 server/discover 返回 -32601；验证 host 的 legacy 适配与会话归属

import { createInterface } from 'node:readline';

const rl = createInterface({ input: process.stdin });

const counters = { discover: 0, initialize: 0, initialized: 0, list: 0, call: 0 };
let roots = [];
let rootsRequestId = 1000;

// info 写响应
function respond(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
}

// info 写错误
function respondError(id, code, message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
}

// info 写通知
function notify(method, params) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
}

// info 向客户端发起 roots/list 请求
function requestRoots() {
  const id = rootsRequestId++;
  process.stdout.write(
    `${JSON.stringify({ jsonrpc: '2.0', id, method: 'roots/list', params: {} })}\n`,
  );
  return id;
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
    name: 'notify',
    description: '发送 tools/list_changed',
    inputSchema: { type: 'object', properties: {} },
  },
];

// info 文本结果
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
  // info 客户端对 roots/list 的响应
  if (message.method === undefined && message.id !== undefined) {
    if (message.result !== undefined) {
      roots = Array.isArray(message.result.roots) ? message.result.roots : [];
    }
    return;
  }
  if (message.method === undefined) return;
  const { id, method, params } = message;
  if (id === undefined) {
    if (method === 'notifications/initialized') {
      counters.initialized++;
      requestRoots();
    }
    return;
  }
  switch (method) {
    case 'initialize':
      counters.initialize++;
      respond(id, {
        protocolVersion: '2025-11-25',
        capabilities: {
          tools: { listChanged: true },
          prompts: { listChanged: true },
          resources: { listChanged: true, subscribe: true },
        },
        serverInfo: { name: 'legacy-fixture', version: '1.0.0' },
      });
      break;
    case 'server/discover':
      counters.discover++;
      respondError(id, -32601, 'legacy server does not implement server/discover');
      break;
    case 'tools/list':
      counters.list++;
      respond(id, { tools });
      break;
    case 'tools/call':
      counters.call++;
      handleCall(id, params);
      break;
    case 'resources/list':
      respond(id, { resources: [] });
      break;
    case 'prompts/list':
      respond(id, { prompts: [] });
      break;
    case 'resources/subscribe':
      respond(id, {});
      break;
    case 'resources/unsubscribe':
      respond(id, {});
      break;
    case 'resources/templates/list':
      respondError(id, -32601, 'not implemented');
      break;
    case 'ping':
      respond(id, {});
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
    respond(id, textResult(JSON.stringify({ ...counters, pid: process.pid, roots })));
    return;
  }
  if (name === 'crash') {
    process.exit(8);
    return;
  }
  if (name === 'notify') {
    notify('notifications/tools/list_changed', {});
    respond(id, textResult('notified'));
    return;
  }
  respondError(id, -32602, `unknown tool: ${name}`);
}
