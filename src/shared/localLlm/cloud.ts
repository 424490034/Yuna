/**
 * IDE 云端模型：复合引用、选择状态与页面共享类型。
 */

// IDE 云端模型引用前缀
export const IDE_CLOUD_MODEL_PREFIX = 'ide-cloud/';

// 云端模型引用：必须同时保留 IDE 的提供商与模型条目
export interface IdeCloudModelKey {
  providerId: string;
  entryId: string;
}

// 单个可选模型
export interface CloudModelOption extends IdeCloudModelKey {
  key: string;
  displayName: string;
  requestName: string;
  // 保存的勾选状态（即使当前不可用也保留）
  selected: boolean;
  // 当前是否允许勾选与调用
  available: boolean;
  // 不可用时的可读原因
  reason: string | null;
}

// 按 IDE 提供商分组的模型卡
export interface CloudProviderGroup {
  id: string;
  name: string;
  paradigm: string | null;
  models: CloudModelOption[];
}

// 云端页状态
export interface CloudState {
  rev: number;
  providers: CloudProviderGroup[];
  // IDE 已启用且可解析的模型数
  enabledCount: number;
  // 当前可用的模型数
  availableCount: number;
  // 已选且当前可用的模型数
  selectedCount: number;
  // 最近一次读取 IDE 设置的时间
  refreshedAt: number;
}

// 可用性判断所需的最小选项结构
export interface CloudModelAvailability {
  key: string;
  available: boolean;
}

// 生成同时带提供商标识的模型引用
export function encodeIdeCloudModelKey(ref: IdeCloudModelKey): string {
  return `${IDE_CLOUD_MODEL_PREFIX}${encodeURIComponent(ref.providerId)}/${encodeURIComponent(ref.entryId)}`;
}

// 解析复合引用；非法结构与旧引用返回 null
export function decodeIdeCloudModelKey(key: string): IdeCloudModelKey | null {
  if (!key.startsWith(IDE_CLOUD_MODEL_PREFIX)) return null;
  const rest = key.slice(IDE_CLOUD_MODEL_PREFIX.length);
  const separator = rest.indexOf('/');
  if (separator <= 0 || separator === rest.length - 1) return null;
  if (rest.indexOf('/', separator + 1) !== -1) return null;
  try {
    const providerId = decodeURIComponent(rest.slice(0, separator));
    const entryId = decodeURIComponent(rest.slice(separator + 1));
    if (!providerId.trim() || !entryId.trim()) return null;
    return { providerId, entryId };
  } catch {
    return null;
  }
}

// 是否 IDE 云端模型引用；旧 OpenRouter 前缀不再视为云端模型
export const isCloudModelId = (id: string): boolean => decodeIdeCloudModelKey(id) !== null;

// 过滤出仍存在且可用的勾选项，顺序与模型列表一致并去重
export function selectIdeCloudModels(
  options: readonly CloudModelAvailability[],
  selected: readonly string[],
): string[] {
  const chosen = new Set(selected);
  return options
    .filter((option) => option.available && chosen.has(option.key))
    .map((option) => option.key);
}
