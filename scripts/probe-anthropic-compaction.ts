/**
 * Anthropic 原生压缩 beta 契约探针执行器
 *
 * 从本机凭据库读取 anthropic-messages 协议的账户，向其端点发送一次最小请求，
 * 核对压缩 beta 的响应结构与账号权限，结论落档为 JSON 记录。
 *
 * 脱敏约束：输出与落档均不含 API Key 与完整端点地址，只保留端点形态标识。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import {
  ANTHROPIC_API_VERSION,
  ANTHROPIC_COMPACTION_BETA,
  buildAnthropicCompactionProbeRequest,
  parseAnthropicCompactionProbeResponse,
} from '../src/main/utils/aiRuntime/ide/chat/nativeCompaction/anthropicCompactionProbe';

/** 探针记录落盘路径 */
const OUTPUT_PATH = path.join(
  process.cwd(),
  'docs',
  'omp1期',
  'evidence',
  'T0.2-anthropic-compaction-probe.json',
);

/** 读取 JSON 文件，失败返回 null */
function readJsonSafe(filePath: string): Record<string, unknown> | null {
  try {
    if (!existsSync(filePath)) {
      return null;
    }
    return JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 列出凭据库候选路径 */
function listStoreCandidates(): string[] {
  const appData = process.env.APPDATA || path.join(homedir(), 'AppData', 'Roaming');
  const candidates = [
    path.join(appData, 'Yuna', 'yuanx-providers.json'),
    path.join(appData, 'Yuna-dev', 'yuanx-providers.json'),
  ];
  const debugUserData = process.env.YUNA_DEBUG_USER_DATA;
  if (debugUserData) {
    candidates.push(path.join(process.cwd(), debugUserData, 'yuanx-providers.json'));
  }
  return candidates;
}

/** 读取 openclaw 配置中的 provider 条目 */
function readOpenClawProviders(): Record<string, Record<string, unknown>> {
  const config = readJsonSafe(path.join(homedir(), '.openclaw', 'openclaw.json'));
  const providers = config?.models?.providers;
  if (!providers || typeof providers !== 'object') {
    return {};
  }
  return providers as Record<string, Record<string, unknown>>;
}

/** 归类端点形态（不泄露完整地址） */
function classifyEndpoint(baseUrl: string, vendorId: string): string {
  const lower = baseUrl.toLowerCase();
  if (lower.includes('api.anthropic.com')) {
    return 'official-anthropic';
  }
  if (lower.includes('bedrock-runtime')) {
    return 'bedrock-runtime';
  }
  if (lower.includes('aiplatform.googleapis.com')) {
    return 'vertex';
  }
  if (lower.includes('services.ai.azure.com')) {
    return 'azure-anthropic';
  }
  if (vendorId === 'anthropic') {
    return 'official-anthropic-fallback';
  }
  return 'custom-relay';
}

/** 探针候选账户 */
interface ProbeCandidate {
  /** 账户 ID */
  accountId: string;
  /** 厂商标识 */
  vendorId: string;
  /** 是否启用 */
  enabled: boolean;
  /** 是否默认账户 */
  isDefault: boolean;
  /** 生效协议 */
  apiProtocol: string;
  /** 生效端点 */
  baseUrl: string;
  /** 探测模型 */
  modelId: string;
  /** 有效凭据 */
  apiKey: string;
  /** 端点形态 */
  endpointKind: string;
}

/** 收集具备 anthropic-messages 协议且凭据可用的候选账户 */
function collectCandidates(): ProbeCandidate[] {
  const openClawProviders = readOpenClawProviders();
  const candidates: ProbeCandidate[] = [];
  for (const storePath of listStoreCandidates()) {
    const store = readJsonSafe(storePath);
    if (!store) {
      continue;
    }
    const accounts = (store.providerAccounts ?? {}) as Record<string, Record<string, unknown>>;
    const secrets = (store.providerSecrets ?? {}) as Record<string, Record<string, unknown>>;
    const legacyKeys = (store.apiKeys ?? {}) as Record<string, string>;
    for (const [accountId, account] of Object.entries(accounts)) {
      const protocol = String(account.apiProtocol ?? '').trim();
      const vendorId = String(account.vendorId ?? '').trim();
      const isAnthropicProtocol = protocol === 'anthropic-messages';
      const isOfficialVendor = vendorId === 'anthropic';
      if (!isAnthropicProtocol && !isOfficialVendor) {
        continue;
      }
      const secret = secrets[accountId];
      const apiKey =
        typeof secret?.apiKey === 'string' && secret.apiKey ? secret.apiKey : legacyKeys[accountId];
      if (!apiKey) {
        continue;
      }
      const providerEntry = openClawProviders[account.id] ?? openClawProviders[vendorId] ?? null;
      const providerModels = providerEntry?.models;
      const firstModel = Array.isArray(providerModels) ? providerModels[0] : undefined;
      const modelId =
        String(account.model ?? '') ||
        String((firstModel as Record<string, unknown> | undefined)?.id ?? '') ||
        'claude-opus-4-8';
      const baseUrl = String(account.baseUrl ?? providerEntry?.baseUrl ?? '').trim();
      candidates.push({
        accountId,
        vendorId,
        enabled: account.enabled !== false,
        isDefault: account.isDefault === true,
        apiProtocol: protocol || 'anthropic-messages',
        baseUrl,
        modelId,
        apiKey,
        endpointKind: classifyEndpoint(baseUrl, vendorId),
      });
    }
  }
  return candidates;
}

/** 执行一次探针请求 */
async function probe(candidate: ProbeCandidate): Promise<Record<string, unknown>> {
  const request = buildAnthropicCompactionProbeRequest({
    baseUrl: candidate.baseUrl,
    apiKey: candidate.apiKey,
    model: candidate.modelId,
    endpointKind: candidate.endpointKind,
  });
  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: request.headers,
      body: JSON.stringify(request.body),
    });
    const contentType = response.headers.get('content-type') ?? '';
    const bodyText = await response.text();
    return parseAnthropicCompactionProbeResponse({
      endpointKind: candidate.endpointKind,
      model: candidate.modelId,
      status: response.status,
      contentType,
      bodyText,
    }) as unknown as Record<string, unknown>;
  } catch (err) {
    return {
      endpointKind: candidate.endpointKind,
      model: candidate.modelId,
      status: 0,
      contentType: '',
      streamed: false,
      responseFields: [],
      contentBlockTypes: [],
      compactionBlockFields: [],
      compactionSigned: false,
      permission: 'unknown',
      contract: 'unknown',
      conclusion: `网络异常，未取得服务端结论：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/** 主流程 */
async function main(): Promise<void> {
  const candidates = collectCandidates();
  const usable = candidates.filter(item => item.enabled);
  const selected =
    usable.find(item => item.vendorId === 'anthropic') ??
    usable.find(item => item.isDefault) ??
    usable[0] ??
    null;

  const summary: Record<string, unknown> = {
    probedAt: new Date().toISOString(),
    beta: ANTHROPIC_COMPACTION_BETA,
    apiVersion: ANTHROPIC_API_VERSION,
    candidateCount: candidates.length,
    anthropicVendorAccountCount: candidates.filter(item => item.vendorId === 'anthropic').length,
    anthropicProtocolAccountCount: candidates.filter(
      item => item.apiProtocol === 'anthropic-messages',
    ).length,
    endpointKinds: [...new Set(candidates.map(item => item.endpointKind))],
    selected: selected
      ? {
          endpointKind: selected.endpointKind,
          apiProtocol: selected.apiProtocol,
          model: selected.modelId,
        }
      : null,
    result: null,
  };

  if (!selected) {
    summary.result = {
      endpointKind: 'none',
      model: 'none',
      status: 0,
      contentType: '',
      streamed: false,
      responseFields: [],
      contentBlockTypes: [],
      compactionBlockFields: [],
      compactionSigned: false,
      permission: 'unknown',
      contract: 'unknown',
      conclusion: '本机未找到可用的 anthropic-messages 协议账户，探针无法发出请求',
    };
  } else {
    summary.result = await probe(selected);
  }

  mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  writeFileSync(OUTPUT_PATH, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

  console.log('[probe] 候选账户数:', summary.candidateCount);
  console.log('[probe] anthropic 厂商账户数:', summary.anthropicVendorAccountCount);
  console.log('[probe] anthropic-messages 协议账户数:', summary.anthropicProtocolAccountCount);
  console.log('[probe] 端点形态:', (summary.endpointKinds as string[]).join(', ') || '(无)');
  console.log('[probe] 探测结论:', JSON.stringify(summary.result, null, 2));
  console.log('[probe] 记录落盘:', OUTPUT_PATH);
}

main().catch((err: unknown) => {
  console.error('[probe] 执行失败:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
