import fsp from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import type { MarketplaceAdvisoryDecision } from './types';

/** 安全公告文件名 */
export const SECURITY_POLICY_FILENAME = 'marketplace-security.json';

/** 安全公告字段版本 */
export const SECURITY_POLICY_SCHEMA_VERSION = 1;

/** 公告选择器 */
export type AdvisorySelector =
  | { type: 'id'; id: string }
  | {
      type: 'version';
      id: string;
      fromInclusive?: string;
      beforeExclusive?: string;
    }
  | { type: 'archive'; sha256: string };

/** 单条安全公告 */
export interface SecurityAdvisory {
  /** 公告标识 */
  id: string;
  /** 公告状态 */
  status: 'active' | 'withdrawn';
  /** 公告原因 */
  reason: string;
  /** 影响范围 */
  affected: AdvisorySelector[];
  /** 修复版本 */
  fixedVersion?: string;
  /** 公告详情链接 */
  url?: string;
}

/** 安全公告策略 */
export interface MarketplaceSecurityPolicy {
  /** 结构版本 */
  schemaVersion: 1;
  /** 策略修订号 */
  revision?: number;
  /** 生成时间 */
  generatedAt?: string;
  /** 公告列表 */
  advisories: SecurityAdvisory[];
}

/** 公告匹配身份 */
export interface AdvisoryIdentity {
  /** 插件标识 */
  id: string;
  /** 插件版本 */
  version?: string;
  /** 归档摘要 */
  archiveSha256?: string;
}

/** 判断是否为对象 */
const asRecord = (value: unknown): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
};

/** 读取非空字符串 */
const readString = (value: unknown, field: string, max = 512): string => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`安全公告字段 ${field} 必须为非空字符串`);
  }
  if (value.length > max) {
    throw new Error(`安全公告字段 ${field} 超过长度限制`);
  }
  return value;
};

/** 解析单个选择器 */
const parseSelector = (value: unknown): AdvisorySelector => {
  const record = asRecord(value);
  if (!record) {
    throw new Error('安全公告影响范围格式非法');
  }
  if (record.type === 'id') {
    return { type: 'id', id: readString(record.id, 'selector.id', 128) };
  }
  if (record.type === 'archive') {
    if (
      typeof record.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(record.sha256)
    ) {
      throw new Error('安全公告归档摘要格式非法');
    }
    return { type: 'archive', sha256: record.sha256.toLowerCase() };
  }
  if (record.type === 'version') {
    const selector: AdvisorySelector = {
      type: 'version',
      id: readString(record.id, 'selector.id', 128),
    };
    if (record.fromInclusive !== undefined) {
      const from = record.fromInclusive;
      if (typeof from !== 'string' || !semver.valid(from)) {
        throw new Error('安全公告版本下限非法');
      }
      selector.fromInclusive = from;
    }
    if (record.beforeExclusive !== undefined) {
      const before = record.beforeExclusive;
      if (typeof before !== 'string' || !semver.valid(before)) {
        throw new Error('安全公告版本上限非法');
      }
      selector.beforeExclusive = before;
    }
    if (
      selector.fromInclusive &&
      selector.beforeExclusive &&
      !semver.lt(selector.fromInclusive, selector.beforeExclusive)
    ) {
      throw new Error('安全公告版本区间必须非空');
    }
    return selector;
  }
  throw new Error('安全公告影响范围类型不受支持');
};

/** 解析单条公告 */
const parseAdvisory = (value: unknown): SecurityAdvisory => {
  const record = asRecord(value);
  if (!record) {
    throw new Error('安全公告条目格式非法');
  }
  const id = readString(record.id, 'id', 80);
  if (!/^[A-Za-z0-9._-]+$/.test(id)) {
    throw new Error(`安全公告标识非法：${id}`);
  }
  if (record.status !== 'active' && record.status !== 'withdrawn') {
    throw new Error(`安全公告状态非法：${id}`);
  }
  const reason = readString(record.reason, 'reason', 64);
  if (!Array.isArray(record.affected) || record.affected.length === 0) {
    throw new Error(`安全公告缺少影响范围：${id}`);
  }
  const advisory: SecurityAdvisory = {
    id,
    status: record.status,
    reason,
    affected: record.affected.map(parseSelector),
  };
  if (record.fixedVersion !== undefined) {
    const fixed = record.fixedVersion;
    if (typeof fixed !== 'string' || !semver.valid(fixed)) {
      throw new Error(`安全公告修复版本非法：${id}`);
    }
    advisory.fixedVersion = fixed;
  }
  if (record.url !== undefined) {
    advisory.url = readString(record.url, 'url', 512);
  }
  return advisory;
};

/**
 * 解析安全公告策略
 * @param value 原始 JSON
 * @returns 合法策略
 */
export const parseSecurityPolicy = (
  value: unknown,
): MarketplaceSecurityPolicy => {
  const record = asRecord(value);
  if (!record || record.schemaVersion !== SECURITY_POLICY_SCHEMA_VERSION) {
    throw new Error('安全公告策略版本不受支持');
  }
  if (!Array.isArray(record.advisories)) {
    throw new Error('安全公告策略缺少公告列表');
  }
  const policy: MarketplaceSecurityPolicy = {
    schemaVersion: 1,
    advisories: record.advisories.map(parseAdvisory),
  };
  if (record.revision !== undefined) {
    if (
      typeof record.revision !== 'number' ||
      !Number.isSafeInteger(record.revision) ||
      record.revision < 0
    ) {
      throw new Error('安全公告策略修订号非法');
    }
    policy.revision = record.revision;
  }
  if (record.generatedAt !== undefined) {
    policy.generatedAt = readString(record.generatedAt, 'generatedAt', 64);
  }
  return policy;
};

/** 判断公告选择器是否命中 */
const selectorMatches = (
  selector: AdvisorySelector,
  identity: AdvisoryIdentity,
): boolean => {
  if (selector.type === 'archive') {
    return (
      identity.archiveSha256 !== undefined &&
      identity.archiveSha256.toLowerCase() === selector.sha256
    );
  }
  if (selector.id !== identity.id) {
    return false;
  }
  if (selector.type === 'id') {
    return true;
  }
  if (!identity.version || !semver.valid(identity.version)) {
    return false;
  }
  if (
    selector.fromInclusive &&
    !semver.gte(identity.version, selector.fromInclusive)
  ) {
    return false;
  }
  if (
    selector.beforeExclusive &&
    !semver.lt(identity.version, selector.beforeExclusive)
  ) {
    return false;
  }
  return true;
};

/**
 * 查找命中的生效公告
 * @param policy 安全公告策略，缺失时返回空
 * @param identity 插件身份
 * @returns 命中的公告
 */
export const matchingAdvisories = (
  policy: MarketplaceSecurityPolicy | null | undefined,
  identity: AdvisoryIdentity,
): SecurityAdvisory[] => {
  if (!policy) {
    return [];
  }
  return policy.advisories.filter(
    (advisory) =>
      advisory.status === 'active' &&
      advisory.affected.some((selector) => selectorMatches(selector, identity)),
  );
};

/**
 * 评估安全公告阻断结果
 * 公告源缺失时保持现有行为，不产生阻断。
 * @param policy 安全公告策略
 * @param identity 插件身份
 * @returns 阻断结果
 */
export const evaluateSecurityAdvisories = (
  policy: MarketplaceSecurityPolicy | null | undefined,
  identity: AdvisoryIdentity,
): MarketplaceAdvisoryDecision => {
  const advisories = matchingAdvisories(policy, identity);
  if (advisories.length === 0) {
    return { blocked: false, advisoryIds: [] };
  }
  const first = advisories[0];
  return {
    blocked: true,
    advisoryIds: advisories.map((advisory) => advisory.id),
    reason: first.reason,
    ...(first.fixedVersion ? { fixedVersion: first.fixedVersion } : {}),
    ...(first.url ? { url: first.url } : {}),
  };
};

/** 解析安全公告策略文件路径 */
export const resolveSecurityPolicyPath = (
  baseDir: string,
): string => path.join(baseDir, SECURITY_POLICY_FILENAME);

/**
 * 读取可选的本地安全公告策略
 * 文件缺失或损坏时返回 null，保持既有行为。
 * @param baseDir 插件数据根目录
 * @returns 安全公告策略
 */
export const loadSecurityPolicy = async (
  baseDir: string,
): Promise<MarketplaceSecurityPolicy | null> => {
  try {
    const raw = await fsp.readFile(resolveSecurityPolicyPath(baseDir), 'utf8');
    return parseSecurityPolicy(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
};
