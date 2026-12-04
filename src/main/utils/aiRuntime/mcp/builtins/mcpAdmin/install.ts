// info MCP 管理工具安装主流程
// info 写配置 → 启动握手 → 刷新工具，任一步失败回滚配置并返回可读错误

import type { CreateMcpServerParams } from '../../types';
import type {
  McpAdminApprovalMode,
  McpAdminDeps,
  McpAdminErrorCode,
  McpAdminInstallPlan,
  McpAdminResult,
} from './types';
import { McpAdminOperationError, resolveNow, withTimeout } from './runtime';
import { finalizeFailure, finalizeSuccess } from './results';
import { isEquivalentServerConfig, normalizeServerName } from './validation';

// info 由安装计划构建持久化参数（模型安装来源固定为 agent，默认不自动批准工具）
function buildCreateParams(plan: McpAdminInstallPlan): CreateMcpServerParams {
  return {
    name: plan.name,
    transport: plan.transport,
    ...(plan.transport === 'stdio'
      ? { command: plan.command, args: plan.args, env: plan.env }
      : { baseUrl: plan.url, headers: plan.headers }),
    autoStart: plan.autoStart,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: false,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    timeout: plan.timeoutMs,
    source: 'agent',
  };
}

// info 安全读取工具列表（幂等分支读取失败按 0 处理，不影响既有安装）
async function safeListTools(deps: McpAdminDeps, serverId: string): Promise<number> {
  try {
    const tools = await deps.listTools(serverId);
    return tools.length;
  } catch {
    return 0;
  }
}

// info 执行安装主流程入参
export interface ExecuteInstallParams {
  // info 已校验安装计划
  plan: McpAdminInstallPlan;
  // info 依赖注入
  deps: McpAdminDeps;
  // info 开始时间
  startedAt: number;
  // info 审批方式（用于审计）
  approvalMode: McpAdminApprovalMode;
}

// info 执行安装主流程
export async function executeInstall(params: ExecuteInstallParams): Promise<McpAdminResult> {
  const { plan, deps, startedAt, approvalMode } = params;
  const now = resolveNow(deps);
  let serverId: string | undefined;

  try {
    const servers = await deps.listServers();
    const wantedName = normalizeServerName(plan.name);
    const existing = servers.find((server) => normalizeServerName(server.name) === wantedName);

    if (existing) {
      // info 内置/插件托管 server 不允许模型覆盖
      if (
        existing.isBuiltin ||
        existing.source === 'builtin' ||
        existing.id.startsWith('plugin-mcp:')
      ) {
        return finalizeFailure({
          action: 'install',
          name: plan.name,
          plan,
          approvalMode,
          errorCode: 'protected_server',
          error: `"${plan.name}" 属于内置或插件托管 server，禁止覆盖安装`,
          deps,
          startedAt,
          now: now(),
        });
      }
      // info 同名且同构 → 幂等返回既有配置
      if (isEquivalentServerConfig(existing, plan)) {
        const info = deps.getRuntimeInfo(existing.id);
        const toolCount = info.status === 'connected' ? await safeListTools(deps, existing.id) : 0;
        return finalizeSuccess({
          action: 'install',
          name: existing.name,
          serverId: existing.id,
          status: info.status,
          toolCount,
          plan,
          approvalMode,
          deps,
          startedAt,
          now: now(),
          outcome: 'idempotent',
        });
      }
      return finalizeFailure({
        action: 'install',
        name: plan.name,
        plan,
        approvalMode,
        errorCode: 'name_conflict',
        error: `名称 "${plan.name}" 已存在且配置不同，请更换名称或先卸载`,
        deps,
        startedAt,
        now: now(),
      });
    }

    const config = await deps.addServer(buildCreateParams(plan));
    serverId = config.id;

    // info 显式关闭自动握手时只落配置，不连接
    if (!plan.autoStart) {
      return finalizeSuccess({
        action: 'install',
        name: plan.name,
        serverId,
        status: 'disconnected',
        toolCount: 0,
        plan,
        approvalMode,
        deps,
        startedAt,
        now: now(),
        outcome: 'success',
      });
    }

    const connection = await withTimeout(
      deps.connectServer(serverId),
      plan.timeoutMs,
      'MCP 启动握手',
    );
    // info stdio 未信任时停在 pending-trust，属于可接受终态（等待用户信任，不回滚）
    if (connection.status === 'pending-trust') {
      return finalizeSuccess({
        action: 'install',
        name: plan.name,
        serverId,
        status: 'pending-trust',
        toolCount: 0,
        plan,
        approvalMode,
        deps,
        startedAt,
        now: now(),
        outcome: 'success',
      });
    }
    if (connection.status !== 'connected') {
      throw new McpAdminOperationError(
        'connect_failed',
        connection.error
          ? `启动握手失败: ${connection.error}`
          : `启动握手未连接: ${connection.status}`,
      );
    }

    // info 连接成功后刷新工具注册表并回读工具数量
    await withTimeout(deps.refreshTools(), plan.timeoutMs, 'MCP 工具刷新');
    const tools = await withTimeout(
      deps.listTools(serverId),
      plan.timeoutMs,
      'MCP 工具列表读取',
    );

    return finalizeSuccess({
      action: 'install',
      name: plan.name,
      serverId,
      status: 'connected',
      toolCount: tools.length,
      plan,
      approvalMode,
      deps,
      startedAt,
      now: now(),
      outcome: 'success',
    });
  } catch (error) {
    let errorCode: McpAdminErrorCode =
      error instanceof McpAdminOperationError ? error.code : 'connect_failed';
    let message = error instanceof Error ? error.message : String(error);

    // info 任一步失败回滚已写入配置，避免残留半状态
    if (serverId) {
      try {
        await deps.removeServer(serverId);
      } catch (rollbackError) {
        errorCode = 'rollback_failed';
        const rollbackMessage =
          rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
        message = `${message}；回滚配置失败: ${rollbackMessage}`;
      }
    }

    return finalizeFailure({
      action: 'install',
      name: plan.name,
      plan,
      approvalMode,
      errorCode,
      error: message,
      deps,
      startedAt,
      now: now(),
      ...(serverId ? { serverId } : {}),
    });
  }
}
