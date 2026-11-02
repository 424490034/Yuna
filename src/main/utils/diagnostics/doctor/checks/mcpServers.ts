// info 检查：MCP 连接健康（error/crashed 状态的 server 汇总；修复项：按 server 定向重启）

import { getMcpList, restartMcpServer } from '../../../aiRuntime/mcp/McpService';
import type { DoctorContext, DoctorFixContext, DoctorProbeOutcome } from '../types';

type McpServersOutcome = DoctorProbeOutcome<'mcp-servers-connected'>;

// info 构造 server 异常证据条目（serverId 可公开）
function serverEvidence(serverId: string, error?: string) {
  return {
    key: 'serverId',
    value: error ? `${serverId}（${error}）` : serverId,
    dataClass: 'public' as const,
  };
}

async function run(_ctx: DoctorContext): Promise<McpServersOutcome> {
  const { runtimes } = await getMcpList();
  // info 无任何运行时记录视为通过（未启用 MCP 不构成问题）
  if (Object.keys(runtimes).length === 0) {
    return { status: 'pass', devMessage: '无已连接的 MCP server' };
  }
  const broken = Object.values(runtimes).filter((info) => info.status === 'error' || info.status === 'crashed');
  if (broken.length === 0) {
    return { status: 'pass', devMessage: '全部 MCP server 连接正常' };
  }
  return {
    status: 'warn',
    attribution: 'user-fixable',
    detail: { variant: 'server_errors', params: { count: broken.length } },
    // info 定向修复：动作携带 target（serverId），修复请求须回传同一 target
    actions: broken.map((info) => ({ kind: 'fix' as const, fixId: 'restart', target: info.serverId })),
    devMessage: `${broken.length} 个 MCP server 连接异常: ${broken.map((info) => info.serverId).join(', ')}`,
    evidence: broken.map((info) => serverEvidence(info.serverId, info.error)),
  };
}

// info 定向重启：按 target 重启对应 server 并复验运行时状态
async function restart(ctx: DoctorFixContext): Promise<{ status: 'fixed' } | { status: 'failed'; message: string }> {
  if (!ctx.target) return { status: 'failed', message: '缺少目标 server' };
  const info = await restartMcpServer(ctx.target);
  if (info.status === 'connected') return { status: 'fixed' };
  return { status: 'failed', message: `重启后仍为 ${info.status} 状态${info.error ? `：${info.error}` : ''}` };
}

export const mcpServersCheck = {
  id: 'mcp-servers-connected' as const,
  run,
  fixes: { restart },
};
