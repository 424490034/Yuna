/**
 * 来源标记（provenance）
 *
 * 口径：
 * - 安全扫描结果必须带「产出方 + 时间 + 上游 + 指纹」四要素，便于跨环境复现与去重；
 * - 凭据不以明文进入标记：账号信息只保留「凭据亲和度」哈希；
 * - 对外公开的扫描快照必须剥除账号 / 组织 / 邮箱 / token 等私有字段。
 */
import { createHash } from 'node:crypto';

/** 产出方 */
export interface SecurityProducer {
  /** 产出方类型 */
  kind: string;
  /** 名称 */
  name: string;
  /** 版本 */
  version: string;
}

/** 本条工作流的版本号 */
export const SECURITY_WORKFLOW_VERSION = '1.0.0';

/** 规范化 JSON（键排序，保证指纹稳定） */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (!value || typeof value !== 'object') {
    return JSON.stringify(value ?? null);
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
}

/**
 * 计算 SHA-256（hex）
 *
 * @param text 文本
 * @returns 十六进制摘要
 */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * 创建本机安全扫描产出方
 *
 * @param name 名称
 * @param version 版本
 * @returns 产出方
 */
export function createSecurityProducer(
  name = 'Native Security',
  version = SECURITY_WORKFLOW_VERSION,
): SecurityProducer {
  return { kind: 'native', name, version };
}

/**
 * 计算凭据亲和度（不暴露账号明文）
 *
 * @param account 账号信息
 * @returns 亲和度标记
 */
export function createCredentialAffinity(account: Record<string, unknown>): string {
  return `credential-affinity/v1:sha256:${sha256Hex(canonicalJson(account))}`;
}

/** 私有字段名（归一化后匹配） */
const PRIVATE_KEYS = new Set([
  'account',
  'accountid',
  'accesstoken',
  'apikey',
  'credentialid',
  'email',
  'organizationid',
  'organizationname',
  'orgid',
  'orgname',
  'refreshtoken',
  'secret',
  'sessionid',
  'token',
  'username',
]);

/**
 * 剥除私有元数据（递归）
 *
 * @param value 任意值
 * @returns 剥除后的值
 */
export function redactPrivateMetadata(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactPrivateMetadata(item));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (PRIVATE_KEYS.has(normalized)) {
      continue;
    }
    result[key] = redactPrivateMetadata(item);
  }
  return result;
}

/** 来源标记 */
export interface SecurityProvenance {
  /** 产出方 */
  producer: SecurityProducer;
  /** 创建时间（ISO） */
  createdAt: string;
  /** 元数据（含指纹与亲和度） */
  metadata: Record<string, unknown>;
}

/**
 * 创建来源标记
 *
 * @param input 输入
 * @returns 来源标记
 */
export function createSecurityProvenance(input: {
  account: Record<string, unknown>;
  planFingerprint: string;
  workflowFingerprint: string;
  createdAt?: string;
  sessionId?: string;
  operationId?: string;
}): SecurityProvenance {
  const metadata: Record<string, unknown> = {
    planFingerprint: input.planFingerprint,
    workflowFingerprint: input.workflowFingerprint,
    credentialAffinity: createCredentialAffinity(input.account),
  };
  if (input.sessionId) {
    metadata.sessionAffinity = `session-affinity/v1:sha256:${sha256Hex(input.sessionId)}`;
  }
  if (input.operationId) {
    metadata.operationId = input.operationId;
  }
  return {
    producer: createSecurityProducer(),
    createdAt: input.createdAt ?? new Date().toISOString(),
    metadata,
  };
}

/**
 * 计算工作流指纹
 *
 * @param inputs 工作流输入
 * @returns 指纹
 */
export function createWorkflowFingerprint(inputs: readonly string[]): string {
  return `workflow/v1:sha256:${sha256Hex(
    canonicalJson({ workflowVersion: SECURITY_WORKFLOW_VERSION, inputs: [...inputs] }),
  )}`;
}
