// info e2e 用最小 MCP stdio server（真实协议链路；无 mock 语义）
// info 提供：tool echo（无副作用）、tool write_note（写类，供审批闭环测试）、resource demo://note（资源读取）
// info 用法：node scripts/e2e-browser/fixtures/xdevMcpServer.mjs（经 /api/ide/mcp/rpc connect 注册）
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const server = new McpServer({ name: 'xdev-e2e', version: '1.0.0' });

// info echo：无副作用文本回显（断言真实调用结果）
server.tool('echo', { text: z.string() }, async ({ text }) => ({
  content: [{ type: 'text', text: `echo:${text}` }],
}));

// info write_note：写类工具（审批闭环测试用；落内存计数，不触盘）
let noteCounter = 0;
server.tool('write_note', { note: z.string() }, async ({ note }) => {
  noteCounter += 1;
  return {
    content: [{ type: 'text', text: `note-saved:#${noteCounter}:${note}` }],
  };
});

// info demo://note 资源（mcp:// 正常读取路径）
server.resource('demo-note', 'demo://note', async (uri) => ({
  contents: [{ uri: uri.href, mimeType: 'text/plain', text: 'MCP demo resource body' }],
}));

const transport = new StdioServerTransport();
await server.connect(transport);
