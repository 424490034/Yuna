/**
 * channelRestoreCore — 渠道启动期恢复决策纯核心（洋葱圈 Core 层，无 IO）
 *
 * 背景：渠道配置存在两处存储
 * - SQLite `agentChannel` 表（Bots 面板与渠道设置页写入的主存储）
 * - electron-store `CHANNEL_CONFIGS_STORE`（历史兼容与内存缓存快照）
 *
 * 启动时两处都要读，且同一 accountId 可能两处都有（以 SQLite 为准）。
 * 本模块只负责「合并去重 + 筛选可启动项」，IO 由调用方执行，便于单测。
 */

/** 恢复决策的输入项（字段取自 SQLite 行的宽松形状） */
export type ChannelRestoreRow = {
  /** 渠道类型 */
  type: string;
  /** 是否启用 */
  isActive: boolean;
  /** 渠道配置对象 */
  config: unknown;
  /** 绑定的 Agent id */
  agentId?: string | null;
};

/** 恢复决策输出项 */
export type ChannelRestorePlan = {
  /** 合并去重后的全部启用配置（供内存缓存使用） */
  configs: Array<Record<string, unknown>>;
  /** 需要真正启动适配器的配置 */
  toStart: Array<Record<string, unknown>>;
  /** 因渠道类型未注册适配器工厂而跳过的数量 */
  unsupportedSkipped: number;
  /** 因同一 accountId 重复而被覆盖的数量 */
  overridden: number;
};

/** 宽松对象读取 */
function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

/** 归一单条恢复项；缺 channelType/accountId 或非启用返回 null */
function normalizeRow(
  row: ChannelRestoreRow,
  agentId?: string | null,
): Record<string, unknown> | null {
  const config = obj(row.config);
  if (!config) {
    return null;
  }
  const channelType = String(config.channelType ?? row.type ?? '').trim();
  const accountId = String(config.accountId ?? '').trim();
  if (channelType === '' || accountId === '') {
    return null;
  }
  const merged: Record<string, unknown> = {
    ...config,
    channelType,
    accountId,
    enabled: row.isActive !== false,
  };
  // info SQLite 的 agentId 列覆盖配置内值（渠道绑定以列为准）
  const boundAgentId = agentId ?? (typeof config.agentId === 'string' ? config.agentId : undefined);
  if (boundAgentId !== undefined && boundAgentId !== null) {
    merged.agentId = boundAgentId;
  } else {
    delete merged.agentId;
  }
  return merged;
}

/**
 * 计算启动期恢复计划。
 *
 * @param stored electron-store 快照（渠道类型 → 配置数组）
 * @param dbRows SQLite `agentChannel` 全部行
 * @param supportedTypes 已注册适配器工厂的渠道类型集合
 */
export function planChannelRestore(args: {
  stored: Record<string, unknown> | null | undefined;
  dbRows: ChannelRestoreRow[];
  supportedTypes: ReadonlySet<string>;
}): ChannelRestorePlan {
  const { stored, dbRows, supportedTypes } = args;
  const byKey = new Map<string, Record<string, unknown>>();
  let overridden = 0;
  let unsupportedSkipped = 0;

  // info 1. 先铺 electron-store 快照（历史兼容数据）
  // info 快照项本身就是配置对象，需包装成与 SQLite 行一致的形状
  if (stored && typeof stored === 'object') {
    for (const [channelType, list] of Object.entries(stored)) {
      if (!Array.isArray(list)) {
        continue;
      }
      for (const raw of list) {
        const snapshot = obj(raw);
        if (!snapshot) {
          continue;
        }
        const config = normalizeRow({
          type: channelType,
          isActive: snapshot.enabled !== false,
          config: snapshot,
        });
        if (!config) {
          continue;
        }
        const key = `${config.channelType}:${config.accountId}`;
        if (byKey.has(key)) {
          overridden += 1;
        }
        byKey.set(key, config);
      }
    }
  }

  // info 2. 再铺 SQLite 行（同键覆盖，面板写入为最新）
  for (const row of dbRows) {
    const config = normalizeRow(row, row.agentId);
    if (!config) {
      continue;
    }
    const key = `${config.channelType}:${config.accountId}`;
    if (byKey.has(key)) {
      overridden += 1;
    }
    byKey.set(key, config);
  }

  // info 3. 拆分「可启动」与「不支持类型」
  const configs: Array<Record<string, unknown>> = [];
  const toStart: Array<Record<string, unknown>> = [];
  for (const config of byKey.values()) {
    if (config.enabled !== true) {
      // info 停用项仍进内存缓存（供面板与表单读取），但不启动适配器
      configs.push(config);
      continue;
    }
    if (!supportedTypes.has(String(config.channelType))) {
      unsupportedSkipped += 1;
      continue;
    }
    configs.push(config);
    toStart.push(config);
  }

  return { configs, toStart, unsupportedSkipped, overridden };
}
