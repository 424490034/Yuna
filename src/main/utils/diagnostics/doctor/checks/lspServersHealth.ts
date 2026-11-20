// info 检查：语言服务器可用性（总开关关闭跳过；启用但安装失败的服务器告警）

import { getLspStatus } from '../../../nodeServer/server/ideAsync/lspControlCore';
import type { DoctorContext, DoctorProbeOutcome } from '../types';

type LspHealthOutcome = DoctorProbeOutcome<'lsp-servers-health'>;

/** 判定服务器是否处于不可用状态 */
function isBroken(status: string): boolean {
  return status === 'failed' || status === 'not-installed';
}

async function run(_ctx: DoctorContext): Promise<LspHealthOutcome> {
  const state = await getLspStatus();
  if (!state.enabled) {
    return { status: 'skip', detail: { variant: 'disabled' }, devMessage: '语言支持总开关已关闭' };
  }
  const enabled = state.servers.filter((server) => server.enabled);
  const broken = enabled.filter((server) => isBroken(server.status));
  if (broken.length === 0) {
    return {
      status: 'pass',
      devMessage: `${enabled.length} 个已启用语言服务器可用`,
      evidence: [{ key: 'enabledCount', value: enabled.length, dataClass: 'public' }],
    };
  }
  return {
    status: 'warn',
    attribution: 'user-fixable',
    detail: { variant: 'servers_failed', params: { count: broken.length } },
    actions: [],
    devMessage: `语言服务器异常：${broken
      .map((server) => `${server.id}（${server.status}${server.error ? `: ${server.error}` : ''}）`)
      .join(', ')}`,
    evidence: broken.map((server) => ({ key: 'serverId', value: server.id, dataClass: 'public' as const })),
  };
}

export const lspServersHealthCheck = {
  id: 'lsp-servers-health' as const,
  run,
  fixes: {},
};
