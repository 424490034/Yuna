// info E12 验收夹具：最小真实 MCP stdio server（echo 工具），用于连接/调用/关闭无孤儿验证
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

/** MCP 服务器实例 */
const server = new Server(
  { name: 'e12-stdio-fixture', version: '1.0.0' },
  { capabilities: { tools: {} } },
);

// info 工具清单：固定一个 echo 工具
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'echo',
      description: '回显输入文本',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
    },
  ],
}));

// info 工具调用：返回带前缀的文本
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const text =
    typeof request.params.arguments?.text === 'string' ? request.params.arguments.text : '';
  return { content: [{ type: 'text', text: `echo:${text}` }] };
});

await server.connect(new StdioServerTransport());
