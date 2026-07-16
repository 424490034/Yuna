// info MCP 管理器 API handler
import {
  getMcpList,
  addMcpServer,
  updateMcpServer,
  removeMcpServer,
  connectMcpServer,
  disconnectMcpServer,
  retryMcpServer,
  restartMcpServer,
  trustMcpServer,
  listMcpTools,
  listMcpResources,
  readMcpResource,
  listMcpPrompts,
  getMcpPrompt,
  getMcpServerLogs,
  abortMcpToolCall,
} from '../../../aiRuntime/mcp/McpService';
import {
  getBuiltinMcpSettings,
  updateBuiltinMcpSettings,
} from '../../../aiRuntime/mcp/builtins/builtinSettings';
import { BUILTIN_SEED } from '../../../aiRuntime/mcp/builtins/seed';
import type {
  CreateMcpServerParams,
  UpdateMcpServerParams,
  McpServerEntry,
  McpImportResult,
  McpImportConfig,
} from '../../../aiRuntime/mcp/types';
import { aiLogger } from '../../../../utils/logger';

// info 内置 server 名称集合(用于导入时拒绝同名,避免工具命名空间碰撞)
const BUILTIN_SERVER_NAMES = new Set(BUILTIN_SEED.map((seed) => seed.name));

// info 获取所有 MCP server
export async function mcpListServersHandler(): Promise<{ data: unknown }> {
  const result = await getMcpList();
  return { data: result };
}

// info 同步 shareWithOpenclaw=true 的 MCP server 到 OpenClaw 配置
export async function syncMcpServersToOpenClaw(): Promise<void> {
  try {
    const [{ McpServerStore }, { readOpenClawConfig, writeOpenClawConfig }] = await Promise.all([
      import('../../store/ai/mcp'),
      import('../../../openclaw/utils/channel-config').catch(() => ({ readOpenClawConfig: undefined, writeOpenClawConfig: undefined })),
    ]);
    if (!readOpenClawConfig || !writeOpenClawConfig) return; // info OpenClaw 未安装
    const servers = await McpServerStore.getAll();
    const shared = servers.filter((s: { shareWithOpenclaw: boolean; isBuiltin?: boolean }) => s.shareWithOpenclaw && !s.isBuiltin);

    const mcpServers: Record<string, unknown> = {};
    for (const sv of shared) {
      if (sv.transport === 'stdio') {
        mcpServers[sv.name] = {
          command: sv.command || 'npx',
          args: sv.args || [],
          env: sv.env || {},
        };
      } else if (sv.transport === 'sse' || sv.transport === 'streamableHttp') {
        mcpServers[sv.name] = {
          url: sv.baseUrl || '',
          headers: sv.headers || {},
        };
      }
    }

    const config = await readOpenClawConfig() as Record<string, unknown>;
    if (Object.keys(mcpServers).length > 0) {
      // info OpenClaw 2026.6.10+ 的 MCP 配置在 mcp.servers 下，顶级 mcpServers 不被识别
      const mcpSection = (config.mcp ?? {}) as Record<string, unknown>;
      mcpSection.servers = mcpServers;
      config.mcp = mcpSection;
    } else {
      const mcpSection = config.mcp as Record<string, unknown> | undefined;
      if (mcpSection?.servers) {
        delete mcpSection.servers;
      }
    }
    await writeOpenClawConfig(config);
    aiLogger.info(`[McpHandler] 已同步 ${Object.keys(mcpServers).length} 个 MCP server 到 OpenClaw`);
  } catch {
    // info 同步失败不阻塞(OpenClaw 可能未安装)
  }
}

// info 添加 MCP server
export async function mcpAddServerHandler({
  requestBody,
}: {
  requestBody: { body: CreateMcpServerParams };
}): Promise<{ data: unknown }> {
  const config = await addMcpServer(requestBody.body);
  void syncMcpServersToOpenClaw();
  return { data: { ok: true, serverId: config.id } };
}

// info 更新 MCP server
export async function mcpUpdateServerHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string; patch: UpdateMcpServerParams } };
}): Promise<{ data: unknown }> {
  await updateMcpServer(requestBody.body.serverId, requestBody.body.patch);
  void syncMcpServersToOpenClaw();
  return { data: { ok: true } };
}

// info 删除 MCP server
export async function mcpRemoveServerHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  await removeMcpServer(requestBody.body.serverId);
  void syncMcpServersToOpenClaw();
  return { data: { ok: true } };
}

// info 连接 MCP server
export async function mcpConnectHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const info = await connectMcpServer(requestBody.body.serverId);
  return { data: info };
}

// info 断开 MCP server
export async function mcpDisconnectHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  await disconnectMcpServer(requestBody.body.serverId);
  return { data: { ok: true } };
}

// info 列出 MCP 工具(从运行时缓存读)
export async function mcpListToolsHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const tools = await listMcpTools(requestBody.body.serverId);
  return { data: { tools } };
}

// info 列出 MCP 资源
export async function mcpListResourcesHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const resources = await listMcpResources(requestBody.body.serverId);
  return { data: { resources } };
}

// info 读取 MCP 资源
export async function mcpReadResourceHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string; uri: string } };
}): Promise<{ data: unknown }> {
  const content = await readMcpResource(requestBody.body.serverId, requestBody.body.uri);
  return { data: content };
}

// info 列出 MCP 提示模板
export async function mcpListPromptsHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const prompts = await listMcpPrompts(requestBody.body.serverId);
  return { data: { prompts } };
}

// info 获取 MCP 提示模板内容
export async function mcpGetPromptHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string; name: string; args?: Record<string, string> } };
}): Promise<{ data: unknown }> {
  const content = await getMcpPrompt(requestBody.body.serverId, requestBody.body.name, requestBody.body.args);
  return { data: content };
}

// info 获取 MCP Server 日志
export async function mcpGetServerLogsHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const logs = await getMcpServerLogs(requestBody.body.serverId);
  return { data: { logs } };
}

// info 中止工具调用
export async function mcpAbortToolHandler({
  requestBody,
}: {
  requestBody: { body: { callId: string } };
}): Promise<{ data: unknown }> {
  await abortMcpToolCall(requestBody.body.callId);
  return { data: { ok: true } };
}

// info 重试连接(内置 server 重建 transport+重新连接,用户 server 断开后重连)
export async function mcpRetryHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const info = await retryMcpServer(requestBody.body.serverId);
  return { data: info };
}

// info 重启 MCP server(断开→重连→注册工具,内置 server 不允许)
export async function mcpRestartHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const info = await restartMcpServer(requestBody.body.serverId);
  return { data: info };
}

// info 信任 MCP server（stdio 安全门控确认后调用，设置 isTrusted=true 并自动连接）
export async function mcpTrustServerHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const info = await trustMcpServer(requestBody.body.serverId);
  return { data: info };
}

// info npm MCP 搜索(使用内置 Node.js 原生 fetch 查 npm 注册表,免 CORS)
export async function mcpNpmSearchHandler({
  requestBody,
}: {
  requestBody: { body: { query: string; size?: number } };
}): Promise<{ data: unknown }> {
  const { query, size = 50 } = requestBody.body;
  if (!query?.trim()) {
    return { data: { packages: [] } };
  }

  try {
    const searchQuery = query.startsWith('@')
      ? `scope:${query}&size=${size}`
      : `${query}&size=${size}`;
    const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(searchQuery)}`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`npm API 返回 ${res.status}`);
    }
    const data = await res.json() as {
      objects: Array<{ package: Record<string, unknown> }>;
    };

    const packages = (data.objects || []).map((obj) => {
      const pkg = obj.package as { name: string; description?: string; version?: string; links?: { npm?: string } };
      return {
        name: pkg.name.includes('/') ? pkg.name.split('/')[1] || pkg.name : pkg.name,
        description: pkg.description || '暂无描述',
        version: pkg.version || 'latest',
        npmLink: pkg.links?.npm || `https://www.npmjs.com/package/${pkg.name}`,
        fullName: pkg.name,
        scope: pkg.name.startsWith('@') ? pkg.name.split('/')[0] || '' : '',
      };
    });

    return { data: { packages } };
  } catch (err) {
    aiLogger.error(`[McpHandler] npm 搜索失败: ${String(err)}`);
    return { data: { packages: [], error: String(err) } };
  }
}

// info 获取内置 server 全局设置
export async function mcpBuiltinListSettingsHandler(): Promise<{ data: unknown }> {
  const settings = getBuiltinMcpSettings();
  return { data: settings };
}

// info 更新内置 server 全局设置
export async function mcpBuiltinUpdateSettingHandler({
  requestBody,
}: {
  requestBody: { body: { patch: Record<string, unknown> } };
}): Promise<{ data: unknown }> {
  const updated = updateBuiltinMcpSettings(requestBody.body.patch);
  aiLogger.info('[McpHandler] 内置 server 设置已更新,重启后生效');
  return { data: updated };
}

// info 导入 MCP 配置（标准 mcpServers JSON 格式）
export async function mcpImportConfigHandler({
  requestBody,
}: {
  requestBody: { body: McpImportConfig };
}): Promise<{ data: unknown }> {
  const importBody = requestBody.body;
  const entries: Record<string, McpServerEntry> = importBody?.mcpServers || {};
  const results: McpImportResult[] = [];

  for (const [name, entry] of Object.entries(entries)) {
    try {
      // info 拒绝与内置 server 同名(避免工具命名空间 mcp__{name}__{tool} 碰撞)
      if (BUILTIN_SERVER_NAMES.has(name)) {
        results.push({ name, success: false, error: `${name} 为内置 server 名称,不可导入同名配置` });
        continue;
      }

      const rawType = (entry.type || 'stdio').toLowerCase();
      // info 兼容 http/https 等变体 → 统一映射为 streamableHttp(参考标准 MCP 协议规范)
      const normalizedType = rawType.includes('http') ? 'streamableHttp' : rawType;
      const transport = normalizedType as 'stdio' | 'sse' | 'streamableHttp';

      if (transport === 'stdio') {
        // info stdio 模式: command + args + env
        const params: CreateMcpServerParams = {
          name,
          transport: 'stdio',
          command: entry.command || 'npx',
          args: entry.args || [],
          env: entry.env || {},
          autoStart: false,
          autoApproveTools: [],
          disabledTools: [],
          disabledAutoApproveTools: [],
          isTrusted: false,
          sortOrder: 0,
          isActive: true,
          shareWithOpenclaw: true,
          timeout: 30000,
          source: 'imported',
        };
        const config = await addMcpServer(params);
        results.push({ name, success: true, serverId: config.id });
      } else if (transport === 'sse' || transport === 'streamableHttp') {
        // info SSE/HTTP 模式: url + headers
        const params: CreateMcpServerParams = {
          name,
          transport,
          baseUrl: entry.url || entry.command || '',
          headers: entry.headers || {},
          env: entry.env || {},
          autoStart: false,
          autoApproveTools: [],
          disabledTools: [],
          disabledAutoApproveTools: [],
          isTrusted: false,
          sortOrder: 0,
          isActive: true,
          shareWithOpenclaw: true,
          timeout: 30000,
          source: 'imported',
        };
        const config = await addMcpServer(params);
        results.push({ name, success: true, serverId: config.id });
      } else {
        results.push({ name, success: false, error: `不支持的传输类型: ${transport}` });
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      aiLogger.error(`[McpHandler] 导入 ${name} 失败: ${errorMsg}`);
      results.push({ name, success: false, error: errorMsg });
    }
  }

  void syncMcpServersToOpenClaw();
  return { data: { results } };
}
