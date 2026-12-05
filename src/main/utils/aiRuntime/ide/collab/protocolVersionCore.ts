/**
 * 协作协议版本与能力协商纯核。
 * v1 是只读观察基线，v3 在基线之上声明写令牌与追问能力；
 * 协商只取双方都声明且协商版本支持的交集，绝不把 v3 能力下放给 v1。
 * 本模块只处理版本号与能力标识，任何房间密钥、口令或写令牌都不参与序列化。
 */
import { collabFail, collabOk, type CollabResult } from './types';

/** 支持的协议版本（升序，作为协商的最小版本来源） */
export const COLLAB_SUPPORTED_PROTOCOL_VERSIONS = [1, 3] as const;

/** 协议版本联合类型 */
export type CollabProtocolVersion = (typeof COLLAB_SUPPORTED_PROTOCOL_VERSIONS)[number];

/** v1 基线版本：协商前与旧对端默认使用的帧版本 */
export const COLLAB_PROTOCOL_VERSION_V1: CollabProtocolVersion = 1;

/** v3 版本：在基线之上声明新能力 */
export const COLLAB_PROTOCOL_VERSION_V3: CollabProtocolVersion = 3;

/** 本端首选协议版本（对端能力不足时按最小版本降级） */
export const COLLAB_PREFERRED_PROTOCOL_VERSION: CollabProtocolVersion = COLLAB_PROTOCOL_VERSION_V3;

/** 协作协议能力标识（仅标识名称，不承载任何令牌值） */
export type CollabProtocolCapability =
  | 'snapshot-chunk'
  | 'resume'
  | 'deliverQueue'
  | 'writeToken'
  | 'followUp';

/** 能力定义：记录引入该能力的最低协议版本 */
interface CollabCapabilityDefinition {
  /** 引入该能力的最低协议版本 */
  minVersion: CollabProtocolVersion;
}

/**
 * 能力矩阵：按本仓库现有协议字段映射到协议版本。
 * snapshot-chunk/resume/deliverQueue 在 v1 基线可用；
 * writeToken/followUp 为 v3 专属能力，只有协商为 v3 时才允许收发对应帧。
 */
const CAPABILITY_DEFINITIONS: Record<CollabProtocolCapability, CollabCapabilityDefinition> = {
  'snapshot-chunk': { minVersion: COLLAB_PROTOCOL_VERSION_V1 },
  resume: { minVersion: COLLAB_PROTOCOL_VERSION_V1 },
  deliverQueue: { minVersion: COLLAB_PROTOCOL_VERSION_V1 },
  writeToken: { minVersion: COLLAB_PROTOCOL_VERSION_V3 },
  followUp: { minVersion: COLLAB_PROTOCOL_VERSION_V3 },
};

/** 全部能力标识（保持声明顺序，便于稳定序列化） */
export const COLLAB_ALL_PROTOCOL_CAPABILITIES: CollabProtocolCapability[] = Object.keys(
  CAPABILITY_DEFINITIONS,
) as CollabProtocolCapability[];

/** 已支持版本集合，用于快速判定 */
const SUPPORTED_VERSION_SET = new Set<number>(COLLAB_SUPPORTED_PROTOCOL_VERSIONS);

/** 判断值是否为受支持的协议版本 */
export function isSupportedProtocolVersion(value: unknown): value is CollabProtocolVersion {
  return typeof value === 'number' && SUPPORTED_VERSION_SET.has(value);
}

/** 判断协议版本是否为 v3 及以上（v3 专属帧的收发门槛） */
export function isV3ProtocolVersion(value: number): boolean {
  return value >= COLLAB_PROTOCOL_VERSION_V3;
}

/** 计算某协议版本完整的能力集 */
export function capabilitiesForVersion(version: CollabProtocolVersion): CollabProtocolCapability[] {
  return COLLAB_ALL_PROTOCOL_CAPABILITIES.filter((capability) => CAPABILITY_DEFINITIONS[capability].minVersion <= version);
}

/** 判断值是否为普通对象 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 归一化能力列表：忽略未知能力，裁剪版本不支持的能力，保留稳定顺序 */
export function normalizeCapabilityList(
  value: unknown,
  version: CollabProtocolVersion,
): CollabResult<CollabProtocolCapability[]> {
  if (value === undefined) {
    return collabOk(capabilitiesForVersion(version));
  }
  if (!Array.isArray(value)) {
    return collabFail('invalid-field', 'capabilities 必须是数组');
  }
  const allowed = new Set(capabilitiesForVersion(version));
  const selected = new Set<CollabProtocolCapability>();
  for (const item of value) {
    if (typeof item !== 'string') {
      return collabFail('invalid-field', 'capability 必须是字符串');
    }
    if (allowed.has(item as CollabProtocolCapability)) {
      selected.add(item as CollabProtocolCapability);
    }
  }
  return collabOk(COLLAB_ALL_PROTOCOL_CAPABILITIES.filter((capability) => selected.has(capability)));
}

/** 协商结果 */
export interface CollabNegotiatedProtocol {
  /** 双方共同协议版本（取双方较低版本） */
  version: CollabProtocolVersion;
  /** 双方共同能力（已按协商版本裁剪） */
  capabilities: CollabProtocolCapability[];
  /** 是否因版本不一致发生降级 */
  downgraded: boolean;
}

/** 协商入参 */
export interface CollabProtocolNegotiationInput {
  /** 本端协议版本 */
  localVersion: number;
  /** 对端协议版本 */
  peerVersion: number;
  /** 本端声明能力（缺省为该版本完整能力） */
  localCapabilities?: unknown;
  /** 对端声明能力（缺省为该版本完整能力） */
  peerCapabilities?: unknown;
}

/** 协商协议版本与共同能力：未知版本拒绝，版本不一致按较低版本降级 */
export function negotiateCollabProtocol(
  input: CollabProtocolNegotiationInput,
): CollabResult<CollabNegotiatedProtocol> {
  if (!isSupportedProtocolVersion(input.localVersion)) {
    return collabFail('unsupported-version', `本端不支持协议版本：${input.localVersion}`);
  }
  if (!isSupportedProtocolVersion(input.peerVersion)) {
    return collabFail('unsupported-version', `对端协议版本不受支持：${input.peerVersion}`);
  }
  const version = Math.min(input.localVersion, input.peerVersion) as CollabProtocolVersion;
  const localCapabilities = normalizeCapabilityList(input.localCapabilities, input.localVersion);
  if (!localCapabilities.ok) {
    return localCapabilities;
  }
  const peerCapabilities = normalizeCapabilityList(input.peerCapabilities, input.peerVersion);
  if (!peerCapabilities.ok) {
    return peerCapabilities;
  }
  const peerSet = new Set(peerCapabilities.value);
  const capabilities = localCapabilities.value.filter(
    (capability) =>
      peerSet.has(capability) && CAPABILITY_DEFINITIONS[capability].minVersion <= version,
  );
  return collabOk({
    version,
    capabilities,
    downgraded: input.localVersion !== version || input.peerVersion !== version,
  });
}

/** 判断协商结果是否启用了指定能力 */
export function isCapabilityEnabled(
  negotiated: CollabNegotiatedProtocol,
  capability: CollabProtocolCapability,
): boolean {
  return negotiated.capabilities.includes(capability);
}

/** 协作协议描述（仅版本与能力，不含任何密钥或令牌） */
export interface CollabProtocolDescriptor {
  /** 协议版本 */
  protocolVersion: CollabProtocolVersion;
  /** 能力列表 */
  capabilities: CollabProtocolCapability[];
}

/** 读取协议版本：缺省回落 v1 基线，未知版本直接拒绝 */
function readProtocolVersion(value: unknown): CollabResult<CollabProtocolVersion> {
  if (value === undefined) {
    return collabOk(COLLAB_PROTOCOL_VERSION_V1);
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return collabFail('invalid-field', 'protocolVersion 必须是整数');
  }
  if (!isSupportedProtocolVersion(value)) {
    return collabFail('unsupported-version', `不支持的协作协议版本：${value}`);
  }
  return collabOk(value);
}

/** 解析协议描述（缺省版本按 v1，能力按版本裁剪） */
export function parseProtocolDescriptor(value: unknown): CollabResult<CollabProtocolDescriptor> {
  if (!isPlainRecord(value)) {
    return collabFail('invalid-frame', '协议描述必须是对象');
  }
  const version = readProtocolVersion(value.protocolVersion);
  if (!version.ok) {
    return version;
  }
  const capabilities = normalizeCapabilityList(value.capabilities, version.value);
  if (!capabilities.ok) {
    return capabilities;
  }
  return collabOk({ protocolVersion: version.value, capabilities: capabilities.value });
}

/** 解析可选协议描述：版本与能力均缺省时返回 undefined，兼容旧对端 */
export function parseOptionalProtocolDescriptor(
  value: unknown,
): CollabResult<CollabProtocolDescriptor | undefined> {
  if (!isPlainRecord(value)) {
    return collabFail('invalid-frame', '协议描述必须是对象');
  }
  if (value.protocolVersion === undefined && value.capabilities === undefined) {
    return collabOk(undefined);
  }
  return parseProtocolDescriptor(value);
}

/** 序列化协议描述：只输出版本与能力名称，顺序稳定 */
export function serializeProtocolDescriptor(descriptor: CollabProtocolDescriptor): {
  protocolVersion: number;
  capabilities: CollabProtocolCapability[];
} {
  const capabilities = normalizeCapabilityList(descriptor.capabilities, descriptor.protocolVersion);
  return {
    protocolVersion: descriptor.protocolVersion,
    capabilities: capabilities.ok
      ? [...capabilities.value]
      : [...capabilitiesForVersion(descriptor.protocolVersion)],
  };
}
