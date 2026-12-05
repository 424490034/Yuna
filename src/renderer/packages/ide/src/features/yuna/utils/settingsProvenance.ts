// info 设置来源格式化：归一化 RPC 响应、统计已改项并映射来源层文案
import type { TFunction } from '../i18n';

// info 设置来源层（与主进程作用域解析一致）
export type SettingsProvenanceSource = 'default' | 'user' | 'project' | 'path' | 'env';

// info 归一化后的单键来源
export interface SettingsProvenanceValue {
  // info 生效值
  readonly value: unknown;
  // info 生效来源层
  readonly provenance: SettingsProvenanceSource;
  // info 设置项声明的环境变量名（缺省表示未声明）
  readonly envName?: string;
  // info 设置项默认值（缺省表示注册表未提供）
  readonly defaultValue?: unknown;
}

// info 合法来源层集合
const PROVENANCE_SOURCES = new Set<string>(['default', 'user', 'project', 'path', 'env']);

// info 判定来源层是否合法
function isProvenanceSource(value: unknown): value is SettingsProvenanceSource {
  return typeof value === 'string' && PROVENANCE_SOURCES.has(value);
}

/** 归一化 RPC 返回的来源映射：非法条目丢弃，未知来源回落 default */
export function normalizeSettingsProvenance(
  raw: unknown,
): Record<string, SettingsProvenanceValue> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const normalized: Record<string, SettingsProvenanceValue> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const entry = value as {
      value?: unknown;
      provenance?: unknown;
      envName?: unknown;
      defaultValue?: unknown;
    };
    // info 仅接受非空字符串作为环境变量名
    const envName =
      typeof entry.envName === 'string' && entry.envName.trim() !== ''
        ? entry.envName.trim()
        : undefined;
    // info 默认值仅在响应显式携带时保留，避免把缺省当成真实默认
    const hasDefaultValue = Object.prototype.hasOwnProperty.call(entry, 'defaultValue');
    normalized[key] = {
      value: entry.value,
      provenance: isProvenanceSource(entry.provenance) ? entry.provenance : 'default',
      ...(envName ? { envName } : {}),
      ...(hasDefaultValue ? { defaultValue: entry.defaultValue } : {}),
    };
  }
  return normalized;
}

/** 已改计数：来源非 default 即视为已配置 */
export function countModifiedSettings(
  entries: Record<string, Pick<SettingsProvenanceValue, 'provenance'>>,
): number {
  let count = 0;
  for (const entry of Object.values(entries)) {
    if (entry.provenance !== 'default') {
      count += 1;
    }
  }
  return count;
}

/** 来源层对应的 i18n 键 */
export function settingsProvenanceLabelKey(source: SettingsProvenanceSource): string {
  switch (source) {
    case 'env':
      return 'settingsProvenance.source.env';
    case 'path':
      return 'settingsProvenance.source.path';
    case 'project':
      return 'settingsProvenance.source.project';
    case 'user':
      return 'settingsProvenance.source.user';
    default:
      return 'settingsProvenance.source.default';
  }
}

/** 格式化来源层文案（UI 与测试共用） */
export function formatSettingsProvenanceLabel(
  source: SettingsProvenanceSource,
  t: TFunction,
): string {
  return t(settingsProvenanceLabelKey(source));
}
