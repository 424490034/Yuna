/**
 * workspaceMcpWarmup — 工作区选择/切换后的 MCP 预热入口。
 *
 * 工作区 MCP 采用直连发现（不导入落库），选中工作区后主动扫描并按需连接，
 * 避免等到用户打开 MCP 面板或手动启动后才连接。
 */
import { aiLogger } from '../../logger';

/**
 * 预热指定工作区的 MCP server（工作区发现 + 项目插件贡献）
 *
 * @param workspaceRoot 工作区根（null/空串跳过）
 */
export async function prewarmWorkspaceMcpServers(
  workspaceRoot: string | null | undefined,
): Promise<void> {
  if (!workspaceRoot || !workspaceRoot.trim()) {
    return;
  }
  try {
    const [{ McpServerStore }, { McpClientRuntime }] = await Promise.all([
      import('../../nodeServer/store/ai/mcp'),
      import('./McpClientRuntime'),
    ]);
    // info 读取即完成工作区/插件配置登记（运行时按 id 解析的前置）
    const servers = await McpServerStore.getAll(workspaceRoot);
    const targets = servers.filter(
      (server) =>
        server.isActive &&
        server.autoStart &&
        (server.id.startsWith('workspace-mcp:') || server.id.startsWith('plugin-mcp:')),
    );
    await Promise.allSettled(targets.map((server) => McpClientRuntime.warmToolsCache(server.id)));
  } catch (error) {
    aiLogger.warn(
      `[McpDiscovery] 工作区 MCP 预热失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
