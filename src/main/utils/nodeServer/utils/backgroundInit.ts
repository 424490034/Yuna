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