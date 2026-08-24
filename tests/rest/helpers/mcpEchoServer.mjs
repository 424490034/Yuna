/**
 * 本地内嵌 MCP echo 服务器（stdio transport）
 *
 * 供 08-mcp.spec.ts 做「真实外部 MCP 服务器」连接测试：
 * - initialize → tools/list → tools/call(echo) → 断开
 * 实现最小 MCP JSON-RPC 协议，无外部依赖，由 node 子进程启动。
 */

import { createInterface } from 'node:readline';

const rl = createInterface({ input: process.stdin });

/** 发送 JSON-RPC 响应到 stdout */
function respond(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
}

/** 发送 JSON-RPC 错误 */
function respondError(id, code, message) {
  process.stdout.write(
    `${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`,
  );
}

// 工具定义
const ECHO_TOOL = {
  name: 'echo',
  description: '原样返回输入文本（测试用）',
  inputSchema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
  },
};

rl.on('line', (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.id === undefined) {
    return; // 通知类消息无响应
  }
  const { id, method, params } = msg;
  switch (method) {
    case 'initialize':
      respond(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'test-echo-mcp', version: '1.0.0' },
      });
      break;
    case 'tools/list':
      respond(id, { tools: [ECHO_TOOL] });
      break;
    case 'tools/call': {
      const toolName = params?.name;
      if (toolName === 'echo') {
        const text = params?.arguments?.text ?? '';
        respond(id, { content: [{ type: 'text', text }] });
      } else {
        respondError(id, -32602, `未知工具: ${toolName}`);
      }
      break;
    }
    default:
      respondError(id, -32601, `未实现方法: ${method}`);
  }
});

// 通知 MCP 客户端服务器已就绪
process.stdout.write(
  `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`,
);
