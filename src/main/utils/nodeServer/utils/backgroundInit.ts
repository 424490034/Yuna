/**
 * @file 后台并行初始化任务
 * @description 所有任务互不依赖，并行执行以加速启动，各自捕获异常不互相影响
 */

// info 安全执行单个初始化任务，捕获异常防止拖垮其他任务
export async function safeRun(
  fn: () => Promise<void>,
  tag: string,
): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(`${tag} 初始化失败:`, (e as Error).message);
  }
}

// info MCP 用户服务初始化
export async function initMcpUserService(): Promise<void> {
  const { initMcpService } = await import('../../aiRuntime/mcp/McpService');
  await initMcpService();
}

// info 同步 shareWithOpenclaw 的 MCP server 到 OpenClaw
export async function syncMcpServersToOpenClaw(): Promise<void> {
  const { syncMcpServersToOpenClaw: syncFn } = await import('../server/ai/mcp');
  await syncFn();
}

// info 启动时发现工作区 MCP 配置（无工作区或读取失败时静默跳过）
export async function discoverWorkspaceMcpServers(): Promise<void> {
  const [{ syncWorkspaceDiscoveredMcpServers }, { readIdeWorkspaceRoot }] = await Promise.all([
    import('../../aiRuntime/mcp/workspaceDiscovery'),
    import('../server/ideAsync/workspaceSnapshot'),
  ]);
  await syncWorkspaceDiscoveredMcpServers(readIdeWorkspaceRoot(), { force: true });
  console.log('[McpDiscovery] 工作区 MCP 配置发现完成');
}

// info 根据继承开关同步内置 skills 到 SkillStore
export async function syncBundledSkills(): Promise<void> {
  const { SkillManagerStore } = await import('../store/ai/skillManager');
  const inherit = await SkillManagerStore.getInherit();
  if (inherit) {
    const { SkillService } = await import('../../aiRuntime/skills/SkillService');
    await SkillService.syncBundledSkills(true);
    console.log('[SkillInit] 内置 skills 已同步到 SkillStore');
  }
}

// info 渠道管理初始化
export async function initChannelAdapter(): Promise<void> {
  const { channelAdapterRegistry } = await import('../server/channels');
  await channelAdapterRegistry.init();
  console.log('[ChannelInit] 渠道管理初始化完成');
}

// info 自主任务调度器初始化
export async function initScheduler(): Promise<void> {
  const { ideSchedulerService } = await import(
    '../server/scheduler/IdeSchedulerService'
  );
  await ideSchedulerService.start();
  console.log('[SchedulerInit] 自主任务调度器初始化完成');
}

// info API 网关初始化
export async function initApiGateway(): Promise<void> {
  const { apiKeyManager } = await import('../server/gateway/ApiKeyManager');
  apiKeyManager.init();
  console.log('[GatewayInit] ApiKeyManager 初始化完成');

  const { modelAliasResolver } = await import(
    '../server/gateway/ModelAliasResolver'
  );
  modelAliasResolver.init();
  console.log('[GatewayInit] ModelAliasResolver 初始化完成');
}

// info OpenClaw 平台账户缓存预热（IDE 同步解析路径依赖，避免首启 miss）
export async function warmOpenClawAccountCache(): Promise<void> {
  const { refreshOpenClawAccountCache } = await import(
    '../../aiRuntime/ide/chat/openclawAccountCache'
  );
  await refreshOpenClawAccountCache();
}

// info Yuna IDE 存量本地模型配置迁移（幂等；settingsRpc get/set 亦会触发，此处启动前置兜底）
export async function runYunaProviderMigration(): Promise<void> {
  const { runYunaProviderMigrationOnce } = await import(
    '../../aiRuntime/ide/chat/yunaProviderMigration'
  );
  await runYunaProviderMigrationOnce();
}

// info 知识库索引任务进度事件广播（渲染层事件驱动刷新，替代高频轮询）
export async function initKnowledgeProgressBroadcast(): Promise<void> {
  const { initKnowledgeProgressBroadcast: init } = await import(
    '../../ai/tools/repository/knowledgeProgressBroadcast'
  );
  init();
}
