// info 本地模型网关配置持久化：归一化、端口分配与 API Key 生成

import { randomUUID } from 'crypto';

import {
  LOCAL_MODEL_GATEWAY_API_KEY_PREFIX,
  normalizeLocalModelGatewayFailover,
  normalizeLocalModelGatewayMode,
  normalizeLocalModelGatewayProtocol,
  normalizeLocalModelGatewayProviders,
  pickLocalModelGatewayPort,
  type LocalModelGatewayConfig,
  type LocalModelGatewayProviderBinding,
} from '../../../../../shared/ide/localModelGateway';
import { StoreStorageKey } from '../../../../consts';
import { store } from '../../../nodeServer/store/basicsModel';

// info 有效端口范围
function isValidPort(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= 65535
  );
}

// info 归一化展示地址列表（去空、去重、保留字符串）
function normalizeVisibleHosts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  // info 有序集合保持用户勾选顺序
  const hosts = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) {
      hosts.add(item.trim());
    }
  }
  return [...hosts];
}

// info 生成网关 id
export function createLocalModelGatewayId(): string {
  return `lmg-${randomUUID()}`;
}

// info 生成每网关独立 API Key
export function generateLocalModelGatewayApiKey(): string {
  return `${LOCAL_MODEL_GATEWAY_API_KEY_PREFIX}${randomUUID().replace(/-/g, '')}`;
}

// info 归一化单条持久化配置（非法条目返回 null）
export function normalizeStoredGatewayConfig(
  raw: unknown,
): LocalModelGatewayConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  // info 原始配置对象
  const source = raw as Record<string, unknown>;
  // info id 缺失则无法管理
  const id = typeof source.id === 'string' ? source.id.trim() : '';
  if (!id) return null;

  // info 新结构：供应商绑定列表
  const providers = normalizeLocalModelGatewayProviders(source.providers);
  // info 旧结构迁移：providerId/modelId 转单供应商单模型
  if (providers.length === 0) {
    const legacy = migrateLegacyProvider(source);
    if (legacy) providers.push(legacy);
  }
  // info 无任何有效模型绑定则丢弃
  if (providers.length === 0) return null;

  // info 时间戳归一化
  const now = Date.now();
  const createdAt =
    typeof source.createdAt === 'number' ? source.createdAt : now;
  const updatedAt =
    typeof source.updatedAt === 'number' ? source.updatedAt : createdAt;
  // info 首个供应商首个模型用于默认名称
  const primary = providers[0];
  const primaryModel = primary.models[0];

  return {
    id,
    name:
      typeof source.name === 'string' && source.name.trim()
        ? source.name.trim()
        : `${primary.providerLabel}/${primaryModel.modelLabel}`,
    mode: normalizeLocalModelGatewayMode(source.mode, providers.length),
    providers,
    failover: normalizeLocalModelGatewayFailover(source.failover),
    protocol: normalizeLocalModelGatewayProtocol(source.protocol),
    lanEnabled: source.lanEnabled === true,
    apiKey:
      typeof source.apiKey === 'string' && source.apiKey
        ? source.apiKey
        : generateLocalModelGatewayApiKey(),
    port: isValidPort(source.port) ? source.port : 0,
    enabled: source.enabled === true,
    visibleHosts: normalizeVisibleHosts(source.visibleHosts),
    createdAt,
    updatedAt,
  };
}

// info 旧结构单供应商单模型迁移为供应商绑定
function migrateLegacyProvider(
  source: Record<string, unknown>,
): LocalModelGatewayProviderBinding | null {
  const providerId =
    typeof source.providerId === 'string' ? source.providerId.trim() : '';
  const modelId =
    typeof source.modelId === 'string' ? source.modelId.trim() : '';
  if (!providerId || !modelId) return null;
  return {
    providerId,
    providerLabel:
      typeof source.providerLabel === 'string' && source.providerLabel.trim()
        ? source.providerLabel.trim()
        : providerId,
    priority: 1,
    models: [
      {
        modelId,
        modelLabel:
          typeof source.modelLabel === 'string' && source.modelLabel.trim()
            ? source.modelLabel.trim()
            : modelId,
      },
    ],
  };
}

// info 为配置集合分配唯一端口（保留已有合法端口，冲突时递增重排）
export function assignGatewayPorts(
  configs: LocalModelGatewayConfig[],
): LocalModelGatewayConfig[] {
  // info 已占用端口集合
  const used = new Set<number>();
  return configs.map((config) => {
    // info 合法且未占用则保留
    if (isValidPort(config.port) && !used.has(config.port)) {
      used.add(config.port);
      return config;
    }
    // info 重新分配端口
    const port = pickLocalModelGatewayPort(used);
    used.add(port);
    return { ...config, port };
  });
}

// info 读取持久化配置（归一化 + 去重 + 端口分配）
export function loadLocalModelGatewayConfigs(): LocalModelGatewayConfig[] {
  // info 原始数组
  const raw = store.get<unknown>(StoreStorageKey.LocalModelGatewayStore);
  const list = Array.isArray(raw) ? raw : [];
  // info id 去重
  const seen = new Set<string>();
  const normalized: LocalModelGatewayConfig[] = [];
  for (const item of list) {
    const config = normalizeStoredGatewayConfig(item);
    if (!config || seen.has(config.id)) continue;
    seen.add(config.id);
    normalized.push(config);
  }
  // info 端口分配
  const assigned = assignGatewayPorts(normalized);
  // info 端口有变化时回写
  const changed =
    assigned.length !== normalized.length ||
    assigned.some((config, index) => config.port !== normalized[index]?.port);
  if (changed) {
    saveLocalModelGatewayConfigs(assigned);
  }
  return assigned;
}

// info 写入持久化配置
export function saveLocalModelGatewayConfigs(
  configs: LocalModelGatewayConfig[],
): void {
  store.set(StoreStorageKey.LocalModelGatewayStore, configs);
}

// info 收集已占用端口（可排除指定网关，用于更新时复用自身端口）
export function collectUsedPorts(
  configs: LocalModelGatewayConfig[],
  excludeId?: string,
): Set<number> {
  // info 端口集合
  const used = new Set<number>();
  for (const config of configs) {
    if (config.id === excludeId) continue;
    if (isValidPort(config.port)) used.add(config.port);
  }
  return used;
}
