/**
 * botChannelsBridgeRpc — Bots 面板 → Channels 运行时桥接 handler
 * 从 settingsActionsRpc 拆出：syncBotChannels（幂等同步+生命周期）与 botChannelStatus（状态查询）
 */
import { syncPlan } from './botChannelBridgeCore';

/** 支持的平台清单（与 botChannelBridgeCore.SUPPORTED 一致） */
const PLATFORMS = ['telegram', 'feishu', 'qq', 'wechat', 'onebot'];

/**
 * 从渠道配置的 custom.bot_meta 读取绑定 Agent id。
 * 解析失败或字段缺失返回 undefined（调用方据此回落到 SQLite agentId 列）。
 */
function readAgentIdFromBotMeta(config: Record<string, unknown>): string | undefined {
  const custom = config.custom as Record<string, string> | undefined;
  const raw = custom?.bot_meta;
  if (typeof raw !== 'string' || raw === '') {
    return undefined;
  }
  try {
    const meta = JSON.parse(raw) as Record<string, unknown>;
    const agentId = meta.agentId;
    return typeof agentId === 'string' && agentId.trim() !== '' ? agentId.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** 同步结果单项 */
export type BotChannelSyncResult = { id: string; ok: boolean; error?: string };

/** 判别配置是否由面板写入（custom.bot_meta 是面板管理的可靠标记） */
function hasPanelBotMeta(config: Record<string, unknown>): boolean {
  const custom = config.custom as Record<string, string> | undefined;
  return typeof custom?.bot_meta === 'string' && custom.bot_meta.trim() !== '';
}

/**
 * 判别是否为面板管理的 bot：
 * 新面板使用 UUID，不能依赖 `bot-` 前缀；`bot-` 前缀保留兼容历史配置。
 */
function isPanelManagedBot(config: Record<string, unknown>): boolean {
  const accountId = typeof config?.accountId === 'string' ? config.accountId : '';
  return accountId !== '' && (accountId.startsWith('bot-') || hasPanelBotMeta(config));
}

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
        if (isPanelManagedBot(config)) {
          const merged: Record<string, unknown> = { ...config };
          // info agentId 以 SQLite 列为准，列缺失时回落到 bot_meta.agentId（面板绑定的唯一来源）
          const metaAgentId = readAgentIdFromBotMeta(config);
          if (item.agentId != null) {
            merged.agentId = item.agentId;
          } else if (metaAgentId !== undefined) {
            merged.agentId = metaAgentId;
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
 * settings:botChannelStatus — 适配器在线态 + 最近错误摘要
 *
 * 状态语义：在线即 `running`。绑定 Agent 与绑定模型均为可选项，
 * 未绑定时分别回落到渠道默认人设与全局默认模型，不影响可用性，
 * 因此不再单列 `unbound` 态（该态是历史 agentId 误填模型 id 时的产物）。
 */
export async function botChannelStatus(payload: Record<string, unknown>): Promise<{
  ok: boolean;
  statuses: Array<{
    id: string;
    state: 'running' | 'stopped' | 'error';
    errorSummary?: string;
    detail?: string;
  }>;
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
        if (isPanelManagedBot(config)) {
          configs.set(`${type}:${String(config.accountId)}`, { ...config });
        }
      }
    }
  } catch {
    // info 存储不可用时按无配置处理（不影响在线态判定）
  }

  const statuses = await Promise.all(
    items.map(async (raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      const id = typeof item.id === 'string' ? item.id : '';
      const platform = typeof item.platform === 'string' ? item.platform : '';
      const key = `${platform}:${id}`;
      // info 适配器条目是运行态的直接来源；账号快照仅作兼容兜底，避免新面板渠道未进旧内存配置时误判离线
      const entry = registryMod.channelAdapterRegistry.getAdapterEntry(key);
      const online =
        Boolean(entry) ||
        accounts.some(
          (a) => a.channelType === platform && a.accountId === id && a.status === 'connected',
        );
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

      // info 已配置但离线且有错误 → error；已配置未连接 → stopped；其余（未同步）→ stopped
      const configured = configs.has(key);
      let state: 'running' | 'stopped' | 'error' = 'stopped';
      // info OneBot 以协议端实连为准：注册表有条目不等于协议端在线
      if (platform === 'onebot' && entry) {
        try {
          const health = await entry.adapter.healthCheck();
          if (health.healthy) {
            state = 'running';
          } else {
            state = configured && errorSummary ? 'error' : 'stopped';
          }
          const detail = health.healthy ? undefined : health.detail ?? '协议端未连接';
          return {
            id,
            state,
            ...(errorSummary ? { errorSummary } : {}),
            ...(detail ? { detail } : {}),
          };
        } catch (error) {
          return {
            id,
            state: 'error' as const,
            ...(errorSummary ? { errorSummary } : {}),
            detail: `协议端健康检查失败: ${String(error)}`,
          };
        }
      }
      if (online) {
        state = 'running';
      } else if (configured && errorSummary) {
        state = 'error';
      }
      return { id, state, ...(errorSummary ? { errorSummary } : {}) };
    }),
  );

  return { ok: true, statuses };
}
