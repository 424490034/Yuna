/**
 * IDE 设置快照 mock 泄漏剥离（纯函数，供 settingsRpc / 存量迁移 / OAuth 凭证刷新等
 * 所有整域写回方统一设防，避免陈旧实例内存缓存把泄漏条目再写回磁盘）。
 *
 * 背景：早期 yunaShellMock 在平台环境用 mockSettings 兜底 settings:get，
 * 且目录落地把当前 state 整域回写，导致 3 个示例模型/提供商被持久化进真实快照。
 */

/** mock 泄漏的固定提供商 id 集合（与渲染层 features/yuna/mock/data/settings.ts 的 mockModelProviders 一致） */
const LEAKED_MOCK_PROVIDER_IDS: ReadonlySet<string> = new Set([
  'provider-deepseek',
  'provider-poe',
  'provider-anthropic',
]);

/** mock 泄漏的固定模型条目 id 集合（与渲染层 mockModelEntries 一致；真实 id 由 randomUUID 生成不会碰撞） */
const LEAKED_MOCK_ENTRY_IDS: ReadonlySet<string> = new Set([
  'model-deepseek-chat',
  'model-poe-llama',
  'model-claude-sonnet',
]);

/** 剥离结果（changed=是否发生剥离，需回写持久化） */
export type StripLeakedMockModelsResult = {
  /** 剥离后的快照（无泄漏时保持原引用） */
  next: Record<string, unknown> | undefined;
  /** 是否发生剥离 */
  changed: boolean;
};

/** 判断值是否为普通对象（排除数组与 null） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 过滤字符串 id 列表中的泄漏条目。
 * @returns 无泄漏时返回 undefined（避免无谓重建数组）
 */
function filterLeakedIds(list: unknown, leaked: ReadonlySet<string>): string[] | undefined {
  if (!Array.isArray(list)) {
    return undefined;
  }
  const filtered = (list as unknown[]).filter(
    (id): id is string => !(typeof id === 'string' && leaked.has(id)),
  );
  return filtered.length === list.length ? undefined : filtered;
}

/**
 * 剥离历史版本 mock 泄漏进真实快照的固定模型/提供商（幂等）。
 *
 * 清理规则（按 mock 固定 id 精确匹配）：
 * - entries/providers/enabledIds 剔除泄漏条目（provider 仍被保留条目引用时防御性保留）；
 * - defaultModel 指向泄漏条目时回退到首个保留的启用条目，无则清空；
 * - thinkingByModelId/speedByModelId/maxContextByModelId/multimodalByModelId/team 模型引用同步剔除。
 */
export function stripLeakedMockModels(
  snapshot: Record<string, unknown> | undefined,
): StripLeakedMockModelsResult {
  if (!isPlainObject(snapshot)) {
    return { next: snapshot, changed: false };
  }

  let changed = false;
  const next: Record<string, unknown> = { ...snapshot };

  // info 剥离泄漏模型条目（models 域缺失时跳过整域剥离，defaultModel/team 仍独立清洗）
  const models = snapshot.models;
  /** 剥离后保留的条目（defaultModel 回退候选源） */
  let keptEntries: unknown[] = [];
  if (isPlainObject(models)) {
    const nextModels: Record<string, unknown> = { ...models };

    const entries = Array.isArray(models.entries) ? models.entries : [];
    keptEntries = entries.filter(
      (entry) => !(isPlainObject(entry) && typeof entry.id === 'string' && LEAKED_MOCK_ENTRY_IDS.has(entry.id)),
    );
    if (keptEntries.length !== entries.length) {
      nextModels.entries = keptEntries;
      changed = true;
    }

    // info 剥离泄漏提供商（仍被保留条目引用时防御性保留，避免条目悬空）
    const providers = Array.isArray(models.providers) ? models.providers : [];
    const referencedProviderIds = new Set(
      keptEntries
        .filter(isPlainObject)
        .map((entry) => entry.providerId)
        .filter((v): v is string => typeof v === 'string'),
    );
    const keptProviders = providers.filter((provider) => {
      if (
        isPlainObject(provider) &&
        typeof provider.id === 'string' &&
        LEAKED_MOCK_PROVIDER_IDS.has(provider.id)
      ) {
        return referencedProviderIds.has(provider.id);
      }
      return true;
    });
    if (keptProviders.length !== providers.length) {
      nextModels.providers = keptProviders;
      changed = true;
    }

    // info 剥离启用列表中的泄漏条目 id
    const filteredEnabled = filterLeakedIds(models.enabledIds, LEAKED_MOCK_ENTRY_IDS);
    if (filteredEnabled) {
      nextModels.enabledIds = filteredEnabled;
      changed = true;
    }

    // info 剥离 per-model 思考档位/速度档/更大上下文映射中的泄漏键
    for (const key of ['thinkingByModelId', 'speedByModelId', 'maxContextByModelId', 'multimodalByModelId'] as const) {
      const map = models[key];
      if (!isPlainObject(map)) {
        continue;
      }
      const nextMap: Record<string, unknown> = {};
      let mapChanged = false;
      for (const [id, value] of Object.entries(map)) {
        if (LEAKED_MOCK_ENTRY_IDS.has(id)) {
          mapChanged = true;
          continue;
        }
        nextMap[id] = value;
      }
      if (mapChanged) {
        nextModels[key] = nextMap;
        changed = true;
      }
    }

    if (changed) {
      next.models = nextModels;
    }
  }

  // info defaultModel 指向泄漏条目时回退到首个保留的启用条目（无条目可回退则清空，由渲染层引导选择）
  if (typeof next.defaultModel === 'string' && LEAKED_MOCK_ENTRY_IDS.has(next.defaultModel)) {
    const enabledIds = isPlainObject(next.models) ? next.models.enabledIds : undefined;
    const enabledSet = new Set((Array.isArray(enabledIds) ? enabledIds : []) as string[]);
    const fallback = keptEntries
      .filter(isPlainObject)
      .map((entry) => entry.id)
      .filter((v): v is string => typeof v === 'string')
      .find((id) => enabledSet.has(id));
    next.defaultModel = fallback ?? '';
    changed = true;
  }

  // info 剥离 team 域对泄漏条目的模型引用（未单独指定的角色按继承策略回退）
  const team = snapshot.team;
  if (isPlainObject(team)) {
    const nextTeam: Record<string, unknown> = { ...team };
    let teamChanged = false;
    if (
      typeof nextTeam.builtinGlobalModelId === 'string' &&
      LEAKED_MOCK_ENTRY_IDS.has(nextTeam.builtinGlobalModelId)
    ) {
      delete nextTeam.builtinGlobalModelId;
      teamChanged = true;
    }
    const overrides = nextTeam.builtinExpertModelOverrides;
    if (isPlainObject(overrides)) {
      const nextOverrides: Record<string, unknown> = {};
      let overridesChanged = false;
      for (const [role, modelId] of Object.entries(overrides)) {
        if (typeof modelId === 'string' && LEAKED_MOCK_ENTRY_IDS.has(modelId)) {
          overridesChanged = true;
          continue;
        }
        nextOverrides[role] = modelId;
      }
      if (overridesChanged) {
        nextTeam.builtinExpertModelOverrides = nextOverrides;
        teamChanged = true;
      }
    }
    if (teamChanged) {
      next.team = nextTeam;
      changed = true;
    }
  }

  return changed ? { next, changed: true } : { next: snapshot, changed: false };
}
