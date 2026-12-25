/**
 * IDE 云端模型服务：读取 IDE 模型设置、保存已选模型并生成云端页状态。
 */
import path from 'node:path';
import type {
  CloudModelOption,
  CloudProviderGroup,
  CloudState,
  IdeCloudModelKey,
} from '../../../shared/localLlm/cloud';
import {
  decodeIdeCloudModelKey,
  encodeIdeCloudModelKey,
  selectIdeCloudModels,
} from '../../../shared/localLlm/cloud';
import { StoreStorageKey } from '../../consts';
import { getIdeYunaSettingsStore } from '../aiRuntime/ide/chat/ideYunaSettingsStore';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// IDE 模型条目最小快照
export interface IdeCloudModelEntry {
  id: string;
  providerId: string;
  displayName?: string;
  requestName?: string;
}

// IDE 模型提供商最小快照
export interface IdeCloudModelProvider {
  id: string;
  displayName?: string;
  paradigm?: string;
}

// 云端页需要读取的 IDE 模型设置
export interface IdeCloudModelSettings {
  providers: IdeCloudModelProvider[];
  entries: IdeCloudModelEntry[];
  enabledIds: string[];
}

// 单模型可用性解析结果
export type IdeCloudResolveResult = { ok: true } | { ok: false; error: string };

// 云端状态构建入参
export interface BuildIdeCloudStateInput {
  settings: IdeCloudModelSettings;
  selected: readonly string[];
  resolve: (ref: IdeCloudModelKey) => IdeCloudResolveResult;
  now?: number;
}

// 服务构造入参
export interface IdeCloudModelServiceDeps {
  dir: string;
  readSettings: () => IdeCloudModelSettings;
  resolve: (ref: IdeCloudModelKey) => IdeCloudResolveResult;
  now?: () => number;
}

// 持久化文件结构
interface IdeCloudSelectionFile {
  version: number;
  selected: string[];
}

// 选择文件版本
const IDE_CLOUD_SELECTION_VERSION = 1;

// 选择文件名
const IDE_CLOUD_SELECTION_FILE = 'ide-cloud-models.json';

// 从任意值中提取合法的 IDE 云端模型引用
export function normalizeIdeCloudSelection(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || seen.has(item)) continue;
    if (!decodeIdeCloudModelKey(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

// 读取 IDE 设置根快照中的模型域（缺省 enabledIds 时按 IDE 旧口径视作全部启用）
export function readIdeCloudModelSettings(): IdeCloudModelSettings {
  const root = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
    | { models?: { providers?: unknown; entries?: unknown; enabledIds?: unknown } }
    | undefined;
  const providers = Array.isArray(root?.models?.providers)
    ? (root.models.providers as IdeCloudModelProvider[])
    : [];
  const entries = Array.isArray(root?.models?.entries)
    ? (root.models.entries as IdeCloudModelEntry[])
    : [];
  const enabledIds = Array.isArray(root?.models?.enabledIds)
    ? root.models.enabledIds.filter((item): item is string => typeof item === 'string')
    : entries.map((entry) => entry.id);
  return { providers, entries, enabledIds };
}

// 按提供商分组并计算每个模型的可用性与勾选状态
export function buildIdeCloudState(input: BuildIdeCloudStateInput): CloudState {
  const enabled = new Set(input.settings.enabledIds);
  const selected = new Set(input.selected);
  const providerById = new Map(input.settings.providers.map((provider) => [provider.id, provider]));
  const groupById = new Map<string, CloudProviderGroup>();

  for (const entry of input.settings.entries) {
    const key = encodeIdeCloudModelKey({ providerId: entry.providerId, entryId: entry.id });
    const enabledInIde = enabled.has(entry.id);
    const resolved = enabledInIde ? input.resolve({ providerId: entry.providerId, entryId: entry.id }) : null;
    const available = resolved?.ok === true;
    const reason = !enabledInIde
      ? '未在 IDE 设置中启用这个模型。'
      : resolved && !resolved.ok
        ? resolved.error
        : null;
    const provider = providerById.get(entry.providerId);
    let group = groupById.get(entry.providerId);
    if (!group) {
      group = {
        id: entry.providerId,
        name: provider?.displayName?.trim() || entry.providerId,
        paradigm: provider?.paradigm ?? null,
        models: [],
      };
      groupById.set(entry.providerId, group);
    }
    const option: CloudModelOption = {
      key,
      providerId: entry.providerId,
      entryId: entry.id,
      displayName: entry.displayName?.trim() || entry.id,
      requestName: entry.requestName?.trim() || '',
      selected: selected.has(key),
      available,
      reason,
    };
    group.models.push(option);
  }

  const providers = [...groupById.values()];
  const options = providers.flatMap((provider) => provider.models);
  const effectiveSelected = selectIdeCloudModels(options, input.selected);
  const enabledCount = input.settings.entries.filter((entry) => enabled.has(entry.id)).length;
  return {
    rev: input.selected.length,
    providers,
    enabledCount,
    availableCount: options.filter((option) => option.available).length,
    selectedCount: effectiveSelected.length,
    refreshedAt: input.now ?? Date.now(),
  };
}

// 云端模型选择服务
export class IdeCloudModelService {
  private readonly filePath: string;

  constructor(private readonly deps: IdeCloudModelServiceDeps) {
    this.filePath = path.join(deps.dir, IDE_CLOUD_SELECTION_FILE);
  }

  // 读取已保存的勾选引用
  private async readSelected(): Promise<string[]> {
    const raw = await readJson<Partial<IdeCloudSelectionFile>>(this.filePath, {});
    return normalizeIdeCloudSelection(raw.selected);
  }

  // 读取当前云端页状态
  async getState(): Promise<CloudState> {
    const selected = await this.readSelected();
    return buildIdeCloudState({
      settings: this.deps.readSettings(),
      selected,
      resolve: this.deps.resolve,
      now: (this.deps.now ?? Date.now)(),
    });
  }

  // 保存完整勾选集合并返回新状态
  async setSelected(keys: readonly string[]): Promise<CloudState> {
    const selected = normalizeIdeCloudSelection(keys);
    await writeJsonAtomic(this.filePath, {
      version: IDE_CLOUD_SELECTION_VERSION,
      selected,
    } satisfies IdeCloudSelectionFile);
    return buildIdeCloudState({
      settings: this.deps.readSettings(),
      selected,
      resolve: this.deps.resolve,
      now: (this.deps.now ?? Date.now)(),
    });
  }
}
