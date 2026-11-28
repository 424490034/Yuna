// info 模型目录纯核心：网关目录项归一、roster 解析、去重与本地/网关合并

/* 模型目录项（provider/model 复合 id） */
export interface ProviderCatalogItem {
  /* 模型 ID */
  id: string;
  /* 模型显示名称 */
  name?: string;
  /* 提供商 */
  provider?: string;
  /* 上下文窗口大小 */
  contextWindow?: number;
  /* 模型类型 */
  type?: string;
  /* 是否支持推理 */
  supportsReasoning?: boolean;
  /* 是否支持图像输入 */
  supportsImage?: boolean;
}

/* 读取对象记录（非对象返回 undefined） */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/* 将单个目录项归一为 provider/model 复合 id（非法项返回 undefined） */
export function normalizeCatalogItem(item: unknown): ProviderCatalogItem | undefined {
  const record = asRecord(item);
  if (!record) return undefined;
  const rawId = typeof record.id === 'string' ? record.id.trim() : '';
  if (!rawId) return undefined;
  const provider = typeof record.provider === 'string' ? record.provider.trim() : '';
  const name = typeof record.name === 'string' && record.name ? record.name : rawId;
  /* 如果 id 不包含 /，则组合为 provider/model 格式 */
  const normalizedId = rawId.includes('/') ? rawId : provider ? `${provider}/${rawId}` : rawId;
  const contextWindow = typeof record.contextWindow === 'number' ? record.contextWindow : undefined;
  const type = typeof record.type === 'string' ? record.type : undefined;
  const supportsReasoning =
    typeof record.supportsReasoning === 'boolean' ? record.supportsReasoning : undefined;
  const supportsImage = typeof record.supportsImage === 'boolean' ? record.supportsImage : undefined;
  return { id: normalizedId, name, provider, contextWindow, type, supportsReasoning, supportsImage };
}

/* 按归一 id 去重（保留首次出现的条目，后续重复项丢弃） */
export function dedupeCatalogItems(items: ProviderCatalogItem[]): ProviderCatalogItem[] {
  const seen = new Set<string>();
  const result: ProviderCatalogItem[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

/* 归一目录项数组并去重（非法项跳过） */
export function normalizeCatalogItems(items: unknown[]): ProviderCatalogItem[] {
  const normalized: ProviderCatalogItem[] = [];
  for (const item of items) {
    const mapped = normalizeCatalogItem(item);
    if (mapped) normalized.push(mapped);
  }
  return dedupeCatalogItems(normalized);
}

/* 解析网关 roster 数组（pi-native 形状：id/provider/name/contextWindow 等） */
export function parseRosterItems(value: unknown): ProviderCatalogItem[] {
  if (!Array.isArray(value)) return [];
  return normalizeCatalogItems(value);
}

/*
 * 读取网关模型目录响应：
 * - 数组形状按目录项处理；
 * - 对象形状兼容 models / roster 两个字段（roster 为网关直出的模型 roster）；
 * - 两段合并后按 id 去重，roster 中与目录重复的模型只保留首次目录项。
 */
export function readGatewayCatalogItems(result: unknown): ProviderCatalogItem[] {
  if (Array.isArray(result)) {
    return normalizeCatalogItems(result);
  }
  const record = asRecord(result);
  if (!record) return [];
  const models = Array.isArray(record.models) ? normalizeCatalogItems(record.models) : [];
  const roster = parseRosterItems(record.roster);
  return dedupeCatalogItems([...models, ...roster]);
}

/*
 * 合并本地账户目录与网关目录：
 * 本地优先（provider 与前端账户 id 一致），网关按 id 补齐缺失能力与额外模型。
 */
export function mergeCatalogs(
  localItems: ProviderCatalogItem[],
  gatewayItems: ProviderCatalogItem[],
): ProviderCatalogItem[] {
  const byId = new Map<string, ProviderCatalogItem>();
  for (const item of localItems) {
    byId.set(item.id, { ...item });
  }
  for (const item of gatewayItems) {
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, { ...item });
    } else {
      /* 本地项保留 provider（与账户 id 一致），网关项补齐缺失的能力字段 */
      byId.set(item.id, { ...existing, ...item, id: existing.id, provider: existing.provider });
    }
  }
  return Array.from(byId.values());
}
