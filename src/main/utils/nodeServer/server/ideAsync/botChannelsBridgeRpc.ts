/**
 * botChannelsBridgeRpc — Bots 面板 → Channels 运行时桥接 handler
 * 从 settingsActionsRpc 拆出：syncBotChannels（幂等同步+生命周期）与 botChannelStatus（状态查询）
 */
import { syncPlan } from './botChannelBridgeCore';

/** 支持的平台清单（与 botChannelBridgeCore.SUPPORTED 一致） */
const PLATFORMS = ['telegram', 'discord', 'feishu', 'slack'];

/** 同步结果单项 */
export type BotChannelSyncResult = { id: string; ok: boolean; error?: string };

/** 读取现有 bot 配置（四平台并集，形状与转换产物一致；SQLite 不可用视为空） */
async function readCurrentBots(): Promise<Array<Record<string, unknown>>> {
  const { agentChannelService } = await import(
    '../../../../data/services/AgentChannelService'
  );
  const current: Array<Record<string, unknown>> = [];
  try {
    for (const type of PLATFORMS) {
      const list = await agentChannelService.listChannels({ type });
      for (const item of list) {
        const config = item.config as Record<string, unknown>;
        const accountId = typeof config?.accountId === 'string' ? config.accountId : '';
        if (accountId.startsWith('bot-')) {
          const merged: Record<string, unknown> = { ...config };
          // info agentId/isActive 以 SQLite 列为准（列缺失时保留 config 原值，不引入 undefined 键）
          if (item.agentId != null) {
            merged.agentId = item.agentId;
          } else {
            delete merged.agentId;
          }
          merged.enabled = item.isActive != null ? item.isActive !== false : config.enabled !== false;
          current.push(merged);
        }
      }
    }
  } catch {
    // info SQLite 不可用时现状视为空（转换计划全量走 upsert，channelConfig 内部有 electron-store 降级）
  }
  return current;
}

/**
 * settings:syncBotChannels — 幂等同步配置并联动适配器生命周期
 * 单项失败仅记录不阻塞；返回同 id 聚合结果（失败优先）
 */
export async function syncBotChannels(payload: Record<string, unknown>): Promise<{
  ok: boolean;
  results: BotChannelSyncResult[];
  skipped: number;
}> {
  const integrations = Array.isArray(payload.integrations) ? payload.integrations : [];
  // info 惰性加载 channels 桥接（该模块依赖 knex/electron，避免拉入非桥接路径）
  const channels = await import('../channels/index');
  const current = await readCurrentBots();
  const plan = syncPlan(current, integrations);

  // info 同 id 多动作聚合（upsert+connect 成对出现）；失败优先，确保单项失败可见
  const resultById = new Map<string, BotChannelSyncResult>();
  const record = (id: string, ok: boolean, error?: string): void => {
    const prev = resultById.get(id);
    if (!prev || (!ok && prev.ok)) {
      resultById.set(id, { id, ok, error });
    }
  };

  // info 执行 upsert（单项失败仅记录，不阻塞其余项）
  for (const cfg of plan.upserts) {
    const id = String(cfg.accountId ?? '');
    try {
      const r = await channels.channelConfig({ data: cfg as never });
      record(id, r.success, r.error);
    } catch (err) {
      record(id, false, String(err));
    }
  }
  // info 执行 connect
  for (const key of plan.connects) {
    const [channelType, accountId] = key.split(':');
    try {
      const r = await channels.channelConnect({ data: { channelType, accountId } });
      record(accountId, r.success, r.error);
    } catch (err) {
      record(accountId, false, String(err));
    }
  }
  // info 执行 disconnect
  for (const key of plan.disconnects) {
    const [channelType, accountId] = key.split(':');
    try {
      const r = await channels.channelDisconnect({ data: { channelType, accountId } });
      record(accountId, r.success, r.error);
    } catch (err) {
      record(accountId, false, String(err));
    }
  }
  // info 执行 delete（内部先 stop）
  for (const item of plan.deletes) {
    try {
      const r = await channels.channelDelete({ data: item });
      record(item.accountId, r.success, r.error);
    } catch (err) {
      record(item.accountId, false, String(err));
    }
  }

  return { ok: true, results: Array.from(resultById.values()), skipped: plan.skipped };
}

/**
 * settings:botChannelStatus — 适配器在线态 + 最近错误摘要 + Agent 绑定判定
 */
export async function botChannelStatus(payload: Record<string, unknown>): Promise<{
  ok: boolean;
  statuses: Array<{ id: string; state: 'running' | 'stopped' | 'error' | 'unbound'; errorSummary?: string }>;
}> {
  const items = Array.isArray(payload.items) ? payload.items : [];
  const channelsMod = await import('../channels/index');
  const { agentChannelService } = await import(
    '../../../../data/services/AgentChannelService'
  );
  const registryMod = await import('../channels/ChannelAdapterRegistry');

  // info 一次性拉取账号在线态与配置（bot 前缀过滤）
  let accounts: Array<{ channelType: string; accountId: string; status: string }> = [];
  try {
    const list = await registryMod.channelAdapterRegistry.getChannelAccounts();
    accounts = (list.channels ?? []).flatMap((g) =>
      (g.accounts ?? []).map((a) => ({
        channelType: a.channelType,
        accountId: a.accountId,
        status: a.status,
      })),
    );
  } catch {
    // info registry 不可用按全离线处理
  }
  const configs = new Map<string, Record<string, unknown>>();
  try {
    for (const type of PLATFORMS) {
      const list = await agentChannelService.listChannels({ type });
      for (const item of list) {
        const config = item.config as Record<string, unknown>;
        if (typeof config?.accountId === 'string' && config.accountId.startsWith('bot-')) {
          configs.set(`${type}:${config.accountId}`, { ...config, agentId: item.agentId });
        }
      }
    }
  } catch {
    // info 存储不可用时绑定判定退化为无 agentId
  }

  const statuses = items.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id : '';
    const platform = typeof item.platform === 'string' ? item.platform : '';
    const key = `${platform}:${id}`;
    const online = accounts.some(
      (a) => a.channelType === platform && a.accountId === id && a.status === 'connected',
    );
    const hasAgent = Boolean((configs.get(key) as { agentId?: string } | undefined)?.agentId);
    // info 错误摘要：最近一条 error 级日志
    let errorSummary: string | undefined;
    try {
      const entries = channelsMod.channelLogBuffer.get(key) ?? [];
      const lastError = entries.filter((e: { level: string }) => e.level === 'error').pop();
      if (lastError) {
        errorSummary = String(lastError.message).slice(0, 160);
      }
    } catch {
      // info 日志缓冲不可用时忽略
    }

    let state: 'running' | 'stopped' | 'error' | 'unbound' = 'stopped';
    if (online && !hasAgent) {
      state = 'unbound';
    } else if (online) {
      state = 'running';
    } else if (errorSummary) {
      state = 'error';
    }
    return { id, state, ...(errorSummary ? { errorSummary } : {}) };
  });

  return { ok: true, statuses };
}
