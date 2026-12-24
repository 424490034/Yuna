/**
 * OpenRouter 云模型服务：密钥（加密保存）、模型目录、已添加模型、每日限额与花费记录。
 */
import path from 'node:path';
import type {
  CloudCatalog,
  CloudKeyInfo,
  CloudModelDef,
  CloudModelInfo,
  CloudModelPatch,
  CloudOptions,
  CloudSpend,
  CloudState,
} from '../../../shared/localLlm/cloud';
import {
  DEFAULT_CONTEXT_LIMIT,
  DEFAULT_REPLY_LIMIT,
  usd,
  MIN_CONTEXT_LIMIT,
  MIN_REPLY_LIMIT,
} from '../../../shared/localLlm/cloud';
import type { CloudErrorKind } from '../../../shared/localLlm/cloud';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// OpenRouter 地址
const OPENROUTER_BASE = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';

// 加密存储端口（Electron safeStorage）
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
}

// 服务依赖
export interface OpenRouterServiceDeps {
  dir: string;
  fetchImpl?: typeof fetch;
  safeStorage?: SafeStorageLike;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

// 重试退避（首次失败后等 1s / 4s 再试）
const RETRY_DELAYS_MS = [1000, 4000];
// Retry-After 上限
const RETRY_AFTER_CAP_MS = 30_000;

// 解析 Retry-After 头（秒）
function retryAfterMs(header: string | null): number | null {
  const n = Number(header);
  return header && Number.isFinite(n) && n > 0 ? Math.min(Math.round(n * 1000), RETRY_AFTER_CAP_MS) : null;
}

// 本地保存的数据
interface CloudFile {
  key?: string;
  options: CloudOptions;
  models: CloudModelDef[];
  spend: CloudSpend;
}

// 把价格（美元 / token 字符串或数字）转为微美元 / token
function priceOf(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : 0;
  return Number.isFinite(n) ? n * 1_000_000 : 0;
}

// 解析一个 OpenRouter 模型
export function parseCloudModel(raw: unknown): CloudModelInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const slug = typeof r.id === 'string' ? r.id : '';
  if (!slug) return null;
  const pricing = (r.pricing ?? {}) as Record<string, unknown>;
  const prompt = priceOf(pricing.prompt);
  const completion = priceOf(pricing.completion);
  const supported = Array.isArray(r.supported_parameters)
    ? (r.supported_parameters as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const architecture = (r.architecture ?? {}) as Record<string, unknown>;
  const modalities = Array.isArray(architecture.input_modalities)
    ? (architecture.input_modalities as unknown[])
    : [];
  const topProvider = (r.top_provider ?? {}) as Record<string, unknown>;
  return {
    slug,
    name: typeof r.name === 'string' ? r.name : slug,
    description: typeof r.description === 'string' ? r.description : '',
    contextLength: typeof r.context_length === 'number' ? r.context_length : DEFAULT_CONTEXT_LIMIT,
    // 模型支持的参数（tools / response_format 等）
    supportedParameters: supported,
    maxReply: typeof topProvider.max_completion_tokens === 'number' ? topProvider.max_completion_tokens : null,
    prices: {
      prompt,
      completion,
      promptMax: prompt,
      completionMax: completion,
      request: priceOf(pricing.request),
      image: priceOf(pricing.image),
    },
    free: prompt === 0 && completion === 0,
    vision: modalities.includes('image'),
    tools: supported.includes('tools'),
    reasoning: null,
    supported,
    created: typeof r.created === 'number' ? r.created : 0,
    expires: typeof r.expiration_date === 'string' ? r.expiration_date : null,
  };
}

// 今日日期字符串
function today(now: number): string {
  const d = new Date(now);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// OpenRouter 服务
export class OpenRouterService {
  private state: CloudState;
  private catalogCache: CloudCatalog | null = null;
  // 内存中的密钥（不返回给渲染层）
  private apiKey: string | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: OpenRouterServiceDeps) {
    this.now = deps.now ?? Date.now;
    this.state = {
      rev: 1,
      keySaved: false,
      key: null,
      error: null,
      options: { dailyLimitUsd: 1, allowTraining: false },
      models: [],
      spend: { day: today(this.now()), spent: 0, reserved: 0, models: {}, days: [] },
      spendError: null,
    };
  }

  // 文件路径
  private file(): string {
    return path.join(this.deps.dir, 'openrouter.json');
  }

  // 读取文件
  private async load(): Promise<void> {
    const raw = await readJson<Partial<CloudFile>>(this.file(), {});
    const key = await this.readKey(raw.key);
    this.apiKey = key;
    this.state = {
      ...this.state,
      keySaved: key !== null,
      options: raw.options ?? this.state.options,
      models: Array.isArray(raw.models) ? raw.models : [],
      spend: raw.spend && raw.spend.day === today(this.now())
        ? raw.spend
        : { day: today(this.now()), spent: 0, reserved: 0, models: {}, days: raw.spend?.days ?? [] },
    };
  }

  // 解密密钥
  private async readKey(stored: string | undefined): Promise<string | null> {
    if (!stored) return null;
    try {
      const storage = this.deps.safeStorage;
      if (!storage?.isEncryptionAvailable()) return null;
      return storage.decryptString(Buffer.from(stored, 'base64')).trim() || null;
    } catch {
      return null;
    }
  }

  // 写入文件
  private async save(): Promise<void> {
    const data: CloudFile = {
      options: this.state.options,
      models: this.state.models,
      spend: this.state.spend,
    };
    if (this.apiKey) {
      const storage = this.deps.safeStorage;
      if (storage?.isEncryptionAvailable()) {
        data.key = storage.encryptString(this.apiKey).toString('base64');
      }
    }
    await writeJsonAtomic(this.file(), data);
  }

  // 当前状态
  async getState(): Promise<CloudState> {
    await this.load();
    return structuredClone(this.state);
  }

  // 保存密钥并检查
  async setKey(key: string): Promise<CloudState> {
    await this.load();
    const trimmed = key.trim();
    if (!trimmed) {
      this.apiKey = null;
      this.state = { ...this.state, keySaved: false, key: null, rev: this.state.rev + 1 };
      await this.save();
      return structuredClone(this.state);
    }
    const info = await this.fetchKey(trimmed);
    this.apiKey = trimmed;
    this.state = { ...this.state, keySaved: true, key: info, error: null, rev: this.state.rev + 1 };
    await this.save();
    return structuredClone(this.state);
  }

  // 重新检查密钥
  async checkKey(): Promise<CloudState> {
    await this.load();
    const key = this.apiKey;
    if (!key) {
      this.state = { ...this.state, keySaved: false, key: null, rev: this.state.rev + 1 };
      return structuredClone(this.state);
    }
    try {
      this.state = { ...this.state, key: await this.fetchKey(key), error: null };
    } catch (error) {
      this.state = { ...this.state, error: error instanceof Error ? error.message : String(error) };
    }
    return structuredClone(this.state);
  }

  // 读取密钥信息
  private async fetchKey(key: string): Promise<CloudKeyInfo> {
    const f = this.deps.fetchImpl ?? fetch;
    const res = await f(`${OPENROUTER_BASE}/key`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`OpenRouter key check failed (HTTP ${res.status})`);
    const body = (await res.json()) as { data?: Record<string, unknown> };
    const d = body.data ?? {};
    return {
      label: typeof d.label === 'string' ? d.label : '',
      limitRemaining:
        typeof d.limit_remaining === 'number' ? d.limit_remaining : null,
      usageToday: typeof d.usage_daily === 'number' ? d.usage_daily : 0,
      freeTier: d.is_free_tier === true,
      freeRequestsLeft: null,
    };
  }

  // 读取模型目录
  async catalog(refresh: boolean): Promise<CloudCatalog> {
    if (!refresh && this.catalogCache && this.now() - this.catalogCache.at < 24 * 3600_000) {
      return this.catalogCache;
    }
    const f = this.deps.fetchImpl ?? fetch;
    const res = await f(`${OPENROUTER_BASE}/models`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`OpenRouter models failed (HTTP ${res.status})`);
    const body = (await res.json()) as { data?: unknown[] };
    const models = (body.data ?? [])
      .map((raw) => parseCloudModel(raw))
      .filter((model): model is CloudModelInfo => model !== null);
    this.catalogCache = { models, at: this.now() };
    await writeJsonAtomic(path.join(this.deps.dir, 'openrouter-catalog.json'), this.catalogCache).catch(
      () => undefined,
    );
    return this.catalogCache;
  }

  // 添加模型
  async addModel(slug: string): Promise<CloudState> {
    await this.load();
    if (this.state.models.some((model) => model.slug === slug)) return structuredClone(this.state);
    const catalog = await this.catalog(false);
    const info = catalog.models.find((model) => model.slug === slug);
    if (!info) throw new Error('OpenRouter 目录里没有这个模型。');
    const def: CloudModelDef = {
      slug,
      contextLimit: Math.min(info.contextLength, DEFAULT_CONTEXT_LIMIT),
      replyLimit: DEFAULT_REPLY_LIMIT,
      allowApps: false,
      info,
      addedAt: this.now(),
    };
    this.state = {
      ...this.state,
      models: [...this.state.models, def],
      rev: this.state.rev + 1,
    };
    await this.save();
    return structuredClone(this.state);
  }

  // 修改模型
  async updateModel(slug: string, patch: CloudModelPatch): Promise<CloudState> {
    await this.load();
    this.state = {
      ...this.state,
      models: this.state.models.map((model) => {
        if (model.slug !== slug) return model;
        const contextLimit =
          typeof patch.contextLimit === 'number'
            ? Math.min(model.info.contextLength, Math.max(MIN_CONTEXT_LIMIT, Math.floor(patch.contextLimit)))
            : model.contextLimit;
        const replyLimit =
          typeof patch.replyLimit === 'number'
            ? Math.max(MIN_REPLY_LIMIT, Math.floor(patch.replyLimit))
            : model.replyLimit;
        return {
          ...model,
          contextLimit,
          replyLimit,
          allowApps: patch.allowApps ?? model.allowApps,
        };
      }),
      rev: this.state.rev + 1,
    };
    await this.save();
    return structuredClone(this.state);
  }

  // 删除模型
  async removeModel(slug: string): Promise<CloudState> {
    await this.load();
    this.state = {
      ...this.state,
      models: this.state.models.filter((model) => model.slug !== slug),
      rev: this.state.rev + 1,
    };
    await this.save();
    return structuredClone(this.state);
  }

  // 修改选项
  async setOptions(patch: Partial<CloudOptions>): Promise<CloudState> {
    await this.load();
    this.state = {
      ...this.state,
      options: { ...this.state.options, ...patch },
      rev: this.state.rev + 1,
    };
    await this.save();
    return structuredClone(this.state);
  }

  // 对话请求结果
  async chat(
    body: Record<string, unknown>,
  ): Promise<
    | { ok: true; value: unknown; cost: number }
    | { ok: false; error: string; kind: CloudErrorKind }
  > {
    await this.load();
    const key = this.apiKey;
    if (!key) return { ok: false, error: '未保存 OpenRouter 密钥。', kind: 'cloud_key' };
    const slug = typeof body.model === 'string' ? body.model : '';
    const def = this.state.models.find((model) => model.slug === slug);
    if (!def) return { ok: false, error: '模型未添加到 OpenRouter 列表。', kind: 'cloud_request' };
    const limit = this.state.options.dailyLimitUsd;
    if (limit !== null && usd(this.state.spend.spent) >= limit) {
      return { ok: false, error: '已达到每日限额。', kind: 'cloud_limit' };
    }
    const f = this.deps.fetchImpl ?? fetch;
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    let res: Response | null = null;
    // 网络错误 / 429 / 5xx 按退避重试，最多 3 次尝试
    for (let attempt = 0; ; attempt += 1) {
      const last = attempt >= RETRY_DELAYS_MS.length;
      try {
        res = await f(`${OPENROUTER_BASE}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...body,
            ...(this.state.options.allowTraining ? {} : { provider: { data_collection: 'deny' } }),
            model: slug,
          }),
        });
      } catch (error) {
        if (!last) {
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        }
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
          kind: 'cloud_error',
        };
      }
      if (res.status === 429 || res.status >= 500) {
        if (!last) {
          const wait = res.status === 429 ? retryAfterMs(res.headers.get('retry-after')) ?? RETRY_DELAYS_MS[attempt] : RETRY_DELAYS_MS[attempt];
          await sleep(wait);
          continue;
        }
      }
      break;
    }
    if (!res.ok) {
      const kind: CloudErrorKind =
        res.status === 401 || res.status === 403
          ? 'cloud_key'
          : res.status === 402
            ? 'cloud_credits'
            : res.status === 429
              ? 'cloud_rate'
              : res.status === 400
                ? 'cloud_request'
                : 'cloud_error';
      return { ok: false, error: `OpenRouter 请求失败（HTTP ${res.status}）。`, kind };
    }
    let json: Record<string, unknown>;
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      return { ok: false, error: 'OpenRouter 返回了无法解析的响应。', kind: 'cloud_error' };
    }
    const usage = (json.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
    const cost = Math.round(
      (usage.prompt_tokens ?? 0) * def.info.prices.promptMax +
        (usage.completion_tokens ?? 0) * def.info.prices.completionMax +
        def.info.prices.request,
    );
    if (cost > 0) {
      this.state = {
        ...this.state,
        spend: {
          ...this.state.spend,
          spent: this.state.spend.spent + cost,
          models: {
            ...this.state.spend.models,
            [slug]: (this.state.spend.models[slug] ?? 0) + cost,
          },
        },
        rev: this.state.rev + 1,
      };
      await this.save();
    }
    return { ok: true, value: json, cost };
  }

  // 流式对话：原始 SSE 转发给 onChunk，结束后按 usage 记花费
  async chatStream(
    body: Record<string, unknown>,
    onChunk: (chunk: Uint8Array) => void,
    signal?: AbortSignal,
  ): Promise<
    | { ok: true; cost: number }
    | { ok: false; error: string; kind: CloudErrorKind }
  > {
    // 用量形状
    type ChatUsage = { prompt_tokens?: number; completion_tokens?: number };
    await this.load();
    const key = this.apiKey;
    if (!key) return { ok: false, error: '未保存 OpenRouter 密钥。', kind: 'cloud_key' };
    const slug = typeof body.model === 'string' ? body.model : '';
    const def = this.state.models.find((model) => model.slug === slug);
    if (!def) return { ok: false, error: '模型未添加到 OpenRouter 列表。', kind: 'cloud_request' };
    const limit = this.state.options.dailyLimitUsd;
    if (limit !== null && usd(this.state.spend.spent) >= limit) {
      return { ok: false, error: '已达到每日限额。', kind: 'cloud_limit' };
    }
    const f = this.deps.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await f(`${OPENROUTER_BASE}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({
          ...body,
          ...(this.state.options.allowTraining ? {} : { provider: { data_collection: 'deny' } }),
          model: slug,
          stream: true,
        }),
        signal,
      });
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        kind: 'cloud_error',
      };
    }
    if (!res.ok || !res.body) {
      return { ok: false, error: `OpenRouter 请求失败（HTTP ${res.status}）。`, kind: 'cloud_error' };
    }
    // 转发原始字节并从 data 行里找 usage
    const decoder = new TextDecoder();
    let buffer = '';
    let usage: ChatUsage | null = null;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      onChunk(value);
      buffer += decoder.decode(value, { stream: true });
      let at = buffer.indexOf('\n');
      while (at >= 0) {
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (payload && payload !== '[DONE]') {
            try {
              const parsed = JSON.parse(payload) as { usage?: ChatUsage };
              if (parsed.usage) usage = parsed.usage;
            } catch {
              // 忽略非 JSON 行
            }
          }
        }
        at = buffer.indexOf('\n');
      }
    }
    const cost = Math.round(
      (usage?.prompt_tokens ?? 0) * def.info.prices.promptMax +
        (usage?.completion_tokens ?? 0) * def.info.prices.completionMax +
        def.info.prices.request,
    );
    if (cost > 0) {
      this.state = {
        ...this.state,
        spend: {
          ...this.state.spend,
          spent: this.state.spend.spent + cost,
          models: {
            ...this.state.spend.models,
            [slug]: (this.state.spend.models[slug] ?? 0) + cost,
          },
        },
        rev: this.state.rev + 1,
      };
      await this.save();
    }
    return { ok: true, cost };
  }
}
