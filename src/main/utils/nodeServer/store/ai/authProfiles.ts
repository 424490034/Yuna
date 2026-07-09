import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

export type AIAuthProviderConfig = {
  apiKeys?: string[];
  apiKey?: string;
  baseUrl?: string;
  modelIds?: string[];
};

export type AIAuthProfile = {
  profileId: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  aiSdk?: AIAuthProviderConfig;
  pi?: AIAuthProviderConfig & { provider?: string };
  env?: Record<string, string>;
};

type StoreShape = {
  profiles: AIAuthProfile[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toStringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    const key = String(k || '').trim();
    if (!key) continue;
    if (v === undefined || v === null) continue;
    result[key] = typeof v === 'string' ? v : String(v);
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeProvider(value: unknown): AIAuthProviderConfig | undefined {
  if (!isRecord(value)) return undefined;
  const apiKey = typeof value.apiKey === 'string' ? value.apiKey : undefined;
  const apiKeysRaw = Array.isArray(value.apiKeys) ? value.apiKeys : undefined;
  const apiKeys = apiKeysRaw
    ? apiKeysRaw
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim())
        .filter(Boolean)
    : undefined;
  const baseUrl = typeof value.baseUrl === 'string' ? value.baseUrl : undefined;
  const modelIdsRaw = Array.isArray(value.modelIds)
    ? value.modelIds
    : undefined;
  const modelIds = modelIdsRaw
    ? modelIdsRaw
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim())
        .filter(Boolean)
    : undefined;
  const result: AIAuthProviderConfig = {};
  if (apiKey && apiKey.trim()) result.apiKey = apiKey.trim();
  if (apiKeys && apiKeys.length > 0) result.apiKeys = apiKeys;
  if (baseUrl && baseUrl.trim()) result.baseUrl = baseUrl.trim();
  if (modelIds && modelIds.length > 0) result.modelIds = modelIds;
  return Object.keys(result).length > 0 ? result : undefined;
}

function isMaskedSecret(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!s) return false;
  return s.includes('****') || s.includes('*');
}

function mergeProvider(
  base: AIAuthProviderConfig | undefined,
  incoming: unknown,
): AIAuthProviderConfig | undefined {
  if (!isRecord(incoming)) return base;
  const incomingRecord = incoming as Record<string, unknown>;
  const next: AIAuthProviderConfig = { ...(base || {}) };
  const norm = normalizeProvider(incoming);
  if (!norm) return base;

  if (norm.baseUrl !== undefined) next.baseUrl = norm.baseUrl;
  if (norm.modelIds !== undefined) next.modelIds = norm.modelIds;

  const rawApiKey = incomingRecord.apiKey;
  const rawApiKeys = incomingRecord.apiKeys;

  if (norm.apiKey !== undefined && !isMaskedSecret(rawApiKey)) {
    next.apiKey = norm.apiKey;
    next.apiKeys = undefined;
  }
  if (norm.apiKeys !== undefined) {
    const allMasked =
      Array.isArray(rawApiKeys) &&
      rawApiKeys.length > 0 &&
      rawApiKeys.every((x) => isMaskedSecret(x));
    if (!allMasked) {
      next.apiKeys = norm.apiKeys;
      next.apiKey = undefined;
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function mergeEnv(
  base: Record<string, string> | undefined,
  incoming: unknown,
): Record<string, string> | undefined {
  const next = { ...(base || {}) };
  const norm = toStringRecord(incoming);
  if (!norm) return base;
  for (const [k, v] of Object.entries(norm)) {
    next[k] = v;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function normalizePi(value: unknown): AIAuthProfile['pi'] | undefined {
  if (!isRecord(value)) return undefined;
  const provider =
    typeof value.provider === 'string' && value.provider.trim()
      ? value.provider.trim()
      : undefined;
  const base = normalizeProvider(value);
  if (!provider && !base) return undefined;
  return { ...base, provider };
}

function normalizeProfile(input: Partial<AIAuthProfile>): AIAuthProfile {
  const now = Date.now();
  const profileId = input.profileId?.trim() || '';
  const name = input.name?.trim() || '未命名';
  const createdAt =
    typeof input.createdAt === 'number' && Number.isFinite(input.createdAt)
      ? input.createdAt
      : now;
  const updatedAt =
    typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt)
      ? input.updatedAt
      : now;
  const aiSdk = normalizeProvider(input.aiSdk);
  const pi = normalizePi(input.pi);
  const env = toStringRecord(input.env);
  return {
    profileId,
    name,
    createdAt,
    updatedAt,
    aiSdk,
    pi,
    env,
  };
}

export function maskSecret(value: string): string {
  const s = (value || '').trim();
  if (s.length <= 8) return s ? '********' : '';
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

export function maskProfile(profile: AIAuthProfile): AIAuthProfile {
  const maskProvider = (
    p?: AIAuthProviderConfig,
  ): AIAuthProviderConfig | undefined => {
    if (!p) return undefined;
    const apiKeys = p.apiKeys?.map(maskSecret);
    const apiKey = p.apiKey ? maskSecret(p.apiKey) : undefined;
    const result: AIAuthProviderConfig = {
      ...p,
      apiKeys,
      apiKey,
    };
    return result;
  };
  return {
    ...profile,
    aiSdk: maskProvider(profile.aiSdk),
    pi: profile.pi
      ? { ...maskProvider(profile.pi), provider: profile.pi.provider }
      : undefined,
  };
}

class AIAuthProfilesModelClass extends ListModel {
  modelKey = StoreStorageKey.AIAuthProfilesStore;

  constructor() {
    super();
    this.init();
  }

  init() {
    const current = this.getStore<StoreShape>(this.modelKey);
    if (!current || !Array.isArray(current.profiles)) {
      this.setStore<StoreShape>(this.modelKey, { profiles: [] });
    }
  }

  list(): AIAuthProfile[] {
    const store = this.getStore<StoreShape>(this.modelKey) || { profiles: [] };
    const profiles = Array.isArray(store.profiles) ? store.profiles : [];
    return profiles;
  }

  get(profileId: string): AIAuthProfile | undefined {
    const id = (profileId || '').trim();
    if (!id) return undefined;
    return this.list().find((p) => p.profileId === id);
  }

  upsert(input: Partial<AIAuthProfile> & { name: string }): AIAuthProfile {
    const store = this.getStore<StoreShape>(this.modelKey) || { profiles: [] };
    const profiles = Array.isArray(store.profiles) ? [...store.profiles] : [];
    const now = Date.now();
    const profileId = (input.profileId || '').trim() || this.getId();
    const existingIdx = profiles.findIndex((p) => p.profileId === profileId);
    const base =
      existingIdx >= 0
        ? profiles[existingIdx]
        : ({
            profileId,
            name: input.name,
            createdAt: now,
            updatedAt: now,
          } as AIAuthProfile);
    const merged: Partial<AIAuthProfile> = {
      ...base,
      profileId,
      name: input.name,
      updatedAt: now,
      createdAt: base.createdAt,
    };
    if (input.aiSdk !== undefined) {
      merged.aiSdk = mergeProvider(base.aiSdk, input.aiSdk);
    }
    if (input.pi !== undefined) {
      const nextPi = mergeProvider(base.pi, input.pi);
      const providerRaw = isRecord(input.pi)
        ? (input.pi as Record<string, unknown>).provider
        : undefined;
      const provider =
        typeof providerRaw === 'string' && providerRaw.trim()
          ? providerRaw.trim()
          : base.pi?.provider;
      merged.pi = nextPi
        ? { ...nextPi, provider }
        : provider
          ? { provider }
          : undefined;
    }
    if (input.env !== undefined) {
      merged.env = mergeEnv(base.env, input.env);
    }
    const next = normalizeProfile(merged);
    if (existingIdx >= 0) {
      profiles[existingIdx] = next;
    } else {
      profiles.push(next);
    }
    this.setStore<StoreShape>(this.modelKey, { profiles });
    return next;
  }

  remove(profileId: string): boolean {
    const id = (profileId || '').trim();
    if (!id) return false;
    const store = this.getStore<StoreShape>(this.modelKey) || { profiles: [] };
    const profiles = Array.isArray(store.profiles) ? store.profiles : [];
    const next = profiles.filter((p) => p.profileId !== id);
    if (next.length === profiles.length) return false;
    this.setStore<StoreShape>(this.modelKey, { profiles: next });
    return true;
  }
}

export const AIAuthProfilesModel = new AIAuthProfilesModelClass();
