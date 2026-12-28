// info MCP 管理器 API handler
import fs from 'fs';
import path from 'path';
import os from 'os';
import yauzl from 'yauzl';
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
  setBuiltinServerEnabled,
  listMcpTools,
  listMcpResources,
  readMcpResource,
  listMcpPrompts,
  getMcpPrompt,
  getMcpServerLogs,
  abortMcpToolCall,
  reauthorizeMcpServer,
  unauthorizeMcpServer,
  mountMcpServer,
  unmountMcpServer,
  listMountedMcpServers,
  describeMcpServer,
  type MountMcpServerInput,
} from '../../../aiRuntime/mcp/McpService';
import {
  getBuiltinMcpSettings,
  updateBuiltinMcpSettings,
  type McpAdminBuiltinSettings,
} from '../../../aiRuntime/mcp/builtins/builtinSettings';
import { startGhLogin, getGhAuthStatus } from '../../../aiRuntime/mcp/builtins/github/auth';
import {
  readMcpAdminSettings,
  updateMcpAdminSettings,
} from '../../../aiRuntime/mcp/builtins/mcpAdmin/settings';
import { BUILTIN_SEED } from '../../../aiRuntime/mcp/builtins/seed';
import { readIdeRootForWindow } from '../ideAsync/workspaceWindowRoots';
import type {
  CreateMcpServerParams,
  UpdateMcpServerParams,
  McpServerEntry,
  McpImportResult,
  McpImportConfig,
} from '../../../aiRuntime/mcp/types';
import { aiLogger } from '../../../../utils/logger';
import {
  ensureBuiltinServerToolsReady,
  ensureEnabledBuiltinServers,
  MCP_BUILTIN_DISCOVERY_TIMEOUT_MS,
} from '../../../aiRuntime/mcp/mcpBuiltinLazyService';

// info 内置 server 名称集合(用于导入时拒绝同名,避免工具命名空间碰撞)
const BUILTIN_SERVER_NAMES = new Set(BUILTIN_SEED.map((seed) => seed.name));

// info 获取所有 MCP server（按调用窗口工作区补充工作区直连发现与项目插件贡献）
export async function mcpListServersHandler(props?: {
  requestBody?: { body?: { yunaWinId?: unknown } };
}): Promise<{ data: unknown }> {
  const rawWinId = props?.requestBody?.body?.yunaWinId;
  const yunaWinId = typeof rawWinId === 'string' ? rawWinId : '';
  const workspaceRoot = readIdeRootForWindow(yunaWinId || undefined);
  // info 打开设置即“需要工具”信号：后台按需连接已启用内置 server，状态随响应/SSE 可观测
  void ensureEnabledBuiltinServers().catch((error: unknown) => {
    aiLogger.warn(`[McpHandler] 内置 server 按需连接失败: ${String(error)}`);
  });
  const result = await getMcpList(workspaceRoot);
  return { data: result };
}

// info 同步 shareWithOpenclaw=true 的 MCP server 到 OpenClaw 配置
export async function syncMcpServersToOpenClaw(): Promise<void> {
  try {
    const [{ McpServerStore }, { mutateOpenClawConfig }] = await Promise.all([
      import('../../store/ai/mcp'),
      import('../../../openclaw/gateway/config-delivery').catch(() => ({ mutateOpenClawConfig: undefined })),
    ]);
    if (!mutateOpenClawConfig) return; // info OpenClaw 未安装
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

    let syncedCount = 0;
    await mutateOpenClawConfig((snapshot) => {
      const config = snapshot as Record<string, unknown>;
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
      syncedCount = Object.keys(mcpServers).length;
    });
    aiLogger.info(`[McpHandler] 已同步 ${syncedCount} 个 MCP server 到 OpenClaw`);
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

// info 列出 MCP 工具(内置 server 先按需等待就绪,超时显式回传 readiness)
export async function mcpListToolsHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const { serverId } = requestBody.body;
  const readiness = await ensureBuiltinServerToolsReady(
    serverId,
    MCP_BUILTIN_DISCOVERY_TIMEOUT_MS,
  );
  const tools = await listMcpTools(serverId);
  return { data: { tools, readiness } };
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
  requestBody: {
    body: {
      serverId: string;
      name: string;
      args?: Record<string, string>;
      tokens?: string[];
    };
  };
}): Promise<{ data: unknown }> {
  const { serverId, name, args, tokens } = requestBody.body;
  const content = await getMcpPrompt({ serverId, name, args, tokens });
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

// info 重新授权远程 server（清空旧凭据后重连，401 时拉起授权流程）
export async function mcpReauthorizeHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string; scope?: string } };
}): Promise<{ data: unknown }> {
  const { serverId, scope } = requestBody.body;
  const result = await reauthorizeMcpServer(serverId, scope ? { scope } : {});
  return { data: result };
}

// info 运行时挂载 server
export async function mcpMountHandler({
  requestBody,
}: {
  requestBody: { body: MountMcpServerInput };
}): Promise<{ data: unknown }> {
  const summary = await mountMcpServer(requestBody.body);
  return { data: summary };
}

// info 卸载运行时挂载 server
export async function mcpUnmountHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  await unmountMcpServer(requestBody.body.serverId);
  return { data: { ok: true } };
}

// info 列出运行时挂载 server
export async function mcpMountListHandler(): Promise<{ data: unknown }> {
  return { data: { servers: listMountedMcpServers() } };
}

// info 描述单个 server
export async function mcpDescribeHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const summary = await describeMcpServer(requestBody.body.serverId);
  return { data: { server: summary ?? null } };
}

// info 取消授权（清空凭据并断开连接）
export async function mcpUnauthorizeHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string } };
}): Promise<{ data: unknown }> {
  const result = await unauthorizeMcpServer(requestBody.body.serverId);
  return { data: result };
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

// info 获取 MCP 包描述（从 npm 注册表获取 README）
export async function mcpGetDescriptionHandler({
  requestBody,
}: {
  requestBody: { body: { packageName: string } };
}): Promise<{ data: unknown }> {
  const { packageName } = requestBody.body;
  if (!packageName?.trim()) {
    return { data: { description: '' } };
  }

  try {
    // info 从 npm registry 获取最新版本元数据（含 README）
    const url = `https://registry.npmjs.org/${encodeURIComponent(packageName)}/latest`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`npm API 返回 ${res.status}`);
    }
    const data = await res.json() as { readme?: string; description?: string; name?: string };
    const description = data.readme || data.description || '暂无描述';
    return { data: { description } };
  } catch (err) {
    aiLogger.error(`[McpHandler] 获取包描述失败: ${String(err)}`);
    return { data: { description: '', error: String(err) } };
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

// info 启用/停用按需内置 server（如 GitHub CLI）
export async function mcpBuiltinSetEnabledHandler({
  requestBody,
}: {
  requestBody: { body: { serverId: string; enabled: boolean } };
}): Promise<{ data: unknown }> {
  const { serverId, enabled } = requestBody.body;
  if (!serverId || typeof enabled !== 'boolean') {
    throw new Error('缺少 serverId 或 enabled 参数');
  }
  const info = await setBuiltinServerEnabled(serverId, enabled);
  return { data: info };
}

// info gh CLI 设备码登录：发起登录并返回一次性码与验证 URL（gh 进程后台等待用户浏览器授权）
export async function mcpGhAuthStartHandler(): Promise<{ data: unknown }> {
  try {
    const session = await startGhLogin();
    return { data: session };
  } catch (err) {
    aiLogger.error(`[McpHandler] gh 登录发起失败: ${String(err)}`);
    throw new Error(`gh 登录发起失败：${String(err)}`);
  }
}

// info gh CLI 登录状态查询（渲染层轮询判断授权完成）
export async function mcpGhAuthStatusHandler(): Promise<{ data: unknown }> {
  const status = await getGhAuthStatus();
  return { data: status };
}

// info 读取模型自主安装设置（默认关闭、空白名单）
export async function mcpGetBuiltinSettingsHandler(): Promise<{
  data: McpAdminBuiltinSettings;
}> {
  return { data: readMcpAdminSettings() };
}

// info 更新模型自主安装设置（白名单归一 + schema 校验）
export async function mcpSetBuiltinSettingsHandler({
  requestBody,
}: {
  requestBody: { body: { settings: unknown } };
}): Promise<{ data: McpAdminBuiltinSettings }> {
  const updated = updateMcpAdminSettings(requestBody.body?.settings);
  aiLogger.info('[McpHandler] 模型自主安装设置已更新');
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

// info 包类型定义（DXT/MCPB 通用格式）
interface McpPackageManifest {
  name: string;
  display_name?: string;
  version: string;
  description?: string;
  long_description?: string;
  icon?: string;
  server: {
    type: string;
    entry_point: string;
    mcp_config: {
      command: string;
      args: string[];
      env?: Record<string, string>;
      platform_overrides?: Record<string, {
        command?: string;
        args?: string[];
        env?: Record<string, string>;
      }>;
    };
  };
  tools?: Array<{ name: string; description: string }>;
  keywords?: string[];
  license?: string;
  compatibility?: {
    claude_desktop?: string;
    platforms?: string[];
  };
}

// info 定义 MCP 包存储根目录
const MCP_PACKAGES_DIR = path.join(os.homedir(), '.yuan-platform', 'mcp-packages');

// info 确保包目录存在
function ensureMcpPackagesDir(): void {
  if (!fs.existsSync(MCP_PACKAGES_DIR)) {
    fs.mkdirSync(MCP_PACKAGES_DIR, { recursive: true });
  }
}

// info 使用 yauzl 异步提取 ZIP 缓冲区到目标目录
function extractZipBuffer(buffer: Buffer, destDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, decodeStrings: true }, (err, zipfile) => {
      if (err) return reject(err);
      if (!zipfile) return reject(new Error('无法打开 ZIP 文件'));

      zipfile.readEntry();
      zipfile.on('entry', (entry: yauzl.Entry) => {
        // info 防止 zip-slip 路径穿越
        const resolvedPath = path.resolve(destDir, entry.fileName);
        if (!resolvedPath.startsWith(path.resolve(destDir))) {
          zipfile.close();
          return reject(new Error(`路径穿越检测: ${entry.fileName}`));
        }

        if (/\/$/.test(entry.fileName)) {
          // info 目录项
          fs.mkdirSync(resolvedPath, { recursive: true });
          zipfile.readEntry();
        } else {
          // info 文件项
          fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
          zipfile.openReadStream(entry, (openErr, readStream) => {
            if (openErr) {
              zipfile.close();
              return reject(openErr);
            }
            const writeStream = fs.createWriteStream(resolvedPath);
            readStream.on('end', () => {
              writeStream.close();
              zipfile.readEntry();
            });
            readStream.on('error', (streamErr) => {
              zipfile.close();
              reject(streamErr);
            });
            readStream.pipe(writeStream);
          });
        }
      });
      zipfile.on('end', () => resolve());
      zipfile.on('error', (zipErr) => reject(zipErr));
    });
  });
}

// info 导入 MCP 包（.dxt/.mcpb 格式的 ZIP 包）
export async function mcpUploadPackageHandler({
  requestBody,
}: {
  requestBody: { body: { fileName: string; fileData: string } };
}): Promise<{ data: unknown }> {
  const { fileName, fileData } = requestBody.body;

  if (!fileName?.trim() || !fileData) {
    return { data: { success: false, error: '缺少文件名或文件数据' } };
  }

  // info 校验文件扩展名
  const ext = path.extname(fileName).toLowerCase();
  if (ext !== '.dxt' && ext !== '.mcpb') {
    return { data: { success: false, error: '不支持的文件格式，仅支持 .dxt 和 .mcpb' } };
  }

  const packageFormat = ext === '.mcpb' ? 'MCPB' : 'DXT';

  try {
    // info 解码 base64 数据
    const buffer = Buffer.from(fileData, 'base64');
    if (buffer.byteLength === 0) {
      return { data: { success: false, error: '文件数据为空' } };
    }

    // info 写入临时文件（yauzl 需要从文件或 buffer 读取，我们用 fromBuffer）
    ensureMcpPackagesDir();

    // info 提取到临时目录
    const tempDir = path.join(MCP_PACKAGES_DIR, `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(tempDir, { recursive: true });

    try {
      await extractZipBuffer(buffer, tempDir);

      // info 读取并解析 manifest.json
      const manifestPath = path.join(tempDir, 'manifest.json');
      if (!fs.existsSync(manifestPath)) {
        throw new Error('ZIP 包中缺少 manifest.json');
      }

      const manifestContent = fs.readFileSync(manifestPath, 'utf-8');
      const manifest = JSON.parse(manifestContent) as McpPackageManifest;

      // info 验证必填字段
      if (!manifest.name) throw new Error('manifest 缺少 name 字段');
      if (!manifest.version) throw new Error('manifest 缺少 version 字段');
      if (!manifest.server?.mcp_config?.command) throw new Error('manifest 缺少 server.mcp_config.command 字段');
      if (!Array.isArray(manifest.server.mcp_config.args)) throw new Error('manifest 缺少 server.mcp_config.args 数组');

      // info 应用平台覆盖
      const platform = process.platform;
      let resolvedCommand = manifest.server.mcp_config.command;
      let resolvedArgs = [...manifest.server.mcp_config.args];
      let resolvedEnv = manifest.server.mcp_config.env ? { ...manifest.server.mcp_config.env } : {};

      if (manifest.server.mcp_config.platform_overrides?.[platform]) {
        const override = manifest.server.mcp_config.platform_overrides[platform];
        if (override.command) resolvedCommand = override.command;
        if (override.args) resolvedArgs = [...override.args];
        if (override.env) resolvedEnv = { ...resolvedEnv, ...override.env };
      }

      // info 变量替换：${__dirname} → 包目录
      const resolveVars = (val: string): string =>
        val.replace(/\$\{__dirname\}/g, tempDir)
          .replace(/\$\{HOME\}/g, os.homedir());

      resolvedCommand = resolveVars(resolvedCommand);
      resolvedArgs = resolvedArgs.map(resolveVars);

      // info 创建 MCP server 配置
      const serverName = manifest.display_name || manifest.name;
      const params: CreateMcpServerParams = {
        name: serverName,
        transport: 'stdio',
        command: resolvedCommand,
        args: resolvedArgs,
        env: Object.keys(resolvedEnv).length > 0
          ? Object.fromEntries(
              Object.entries(resolvedEnv).map(([k, v]) => [k, resolveVars(v)]),
            )
          : {},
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
      void syncMcpServersToOpenClaw();

      aiLogger.info(`[McpHandler] ${packageFormat} 包导入成功: ${serverName} (${manifest.version})`);

      return {
        data: {
          success: true,
          serverId: config.id,
          name: serverName,
          version: manifest.version,
          description: manifest.description || '',
          extractDir: tempDir,
        },
      };
    } catch (extractErr) {
      // info 清理临时目录
      try {
        if (fs.existsSync(tempDir)) {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      } catch { /* 清理失败不阻塞 */ }
      throw extractErr;
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    aiLogger.error(`[McpHandler] ${packageFormat} 包导入失败: ${errorMsg}`);
    return { data: { success: false, error: errorMsg } };
  }
}

// info 重新排序 MCP server
export async function mcpReorderServersHandler({
  requestBody,
}: {
  requestBody: { body: { orderedIds: string[] } };
}): Promise<{ data: unknown }> {
  const { orderedIds } = requestBody.body;
  if (!orderedIds || !Array.isArray(orderedIds) || orderedIds.length === 0) {
    return { data: { ok: false, error: 'orderedIds 不能为空' } };
  }

  const { McpServerStore } = await import('../../store/ai/mcp');
  await McpServerStore.reorderServers(orderedIds);
  return { data: { ok: true } };
}
