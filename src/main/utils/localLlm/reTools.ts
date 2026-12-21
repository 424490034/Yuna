/**
 * REA MCP 工具的发现与调用：复用 Yuna 的 MCP 服务，筛选 rea__ 前缀的工具。
 */
import type { ReToolInfo } from '../../../shared/localLlm/re';
import { getMcpList, listMcpTools } from '../aiRuntime/mcp/McpService';
import { mcpDataPlane } from '../aiRuntime/mcp/dataPlane';

// REA 工具名前缀
export const REA_TOOL_PREFIX = 'rea__';

// 列出可用的 REA 工具
export async function listReaTools(): Promise<ReToolInfo[]> {
  const list = await getMcpList();
  const out: ReToolInfo[] = [];
  for (const server of list.servers) {
    let tools: Awaited<ReturnType<typeof listMcpTools>> = [];
    try {
      tools = await listMcpTools(server.id);
    } catch {
      continue;
    }
    for (const tool of tools) {
      if (!tool.name.startsWith(REA_TOOL_PREFIX)) continue;
      out.push({
        serverId: server.id,
        serverName: server.name,
        name: tool.name,
        description: tool.description ?? '',
        inputSchema: tool.inputSchema,
      });
    }
  }
  return out;
}

// 调用一个 REA 工具
export async function callReaTool(
  tool: ReToolInfo,
  args: Record<string, unknown>,
): Promise<{ text: string; isError: boolean }> {
  const list = await getMcpList();
  const server = list.servers.find((item) => item.id === tool.serverId);
  if (!server) throw new Error('REA 工具所属的 MCP 服务器不存在。');
  const result = await mcpDataPlane.callTool(server, tool.name, args);
  const text = result.content
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map((part) => part.text)
    .join('\n');
  return { text, isError: result.isError };
}
