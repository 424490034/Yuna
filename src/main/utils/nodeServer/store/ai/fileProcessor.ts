import { store } from '../basicsModel';
import type { StoreStorageKey } from '../../../../consts';
import type { FileProcessorOverride, FileProcessorOverrides, FileProcessorCapabilityOverride } from '../../../../../shared/fileProcessingPresets'

/**
 * 合并后的文件处理器配置存储结构
 * 将原来的 defaults（FileProcessorRecord）和 overrides 统一到一个 store key 中
 */
interface MergedFileProcessorStore {
  /** feature -> processorId 的默认处理器映射 */
  defaults: Record<string, string>;
  /** 各处理器的覆盖配置 */
  overrides: FileProcessorOverrides;
}

const STORE_KEY = 'ai_file_processor' as unknown as StoreStorageKey;

const DEFAULT_STORE: MergedFileProcessorStore = {
  defaults: {},
  overrides: {},
};

/**
 * 文件处理器配置存储
 * 统一管理默认处理器和覆盖配置，通过单个 store key 存储
 */
class AIFileProcessorStoreClass {
  private getStore(): MergedFileProcessorStore {
    return (store.get(STORE_KEY) as MergedFileProcessorStore) ?? { ...DEFAULT_STORE };
  }

  private saveStore(data: MergedFileProcessorStore): void {
    store.set(STORE_KEY, data);
  }

  // ====== 默认处理器相关方法 ======

  /** 获取指定 feature 的默认处理器 ID */
  getDefaultProcessor(feature: string): string | null {
    const data = this.getStore();
    return data.defaults[feature] ?? null;
  }

  /** 设置默认处理器 */
  setDefaultProcessor(feature: string, processorId: string): void {
    const data = this.getStore();
    data.defaults[feature] = processorId;
    this.saveStore(data);
  }

  // ====== Override 覆盖层方法 ======

  /** 获取所有处理器覆盖配置 */
  getAllOverrides(): FileProcessorOverrides {
    const data = this.getStore();
    return data.overrides;
  }

  /** 获取指定处理器的覆盖配置 */
  getProcessorOverride(processorId: string): FileProcessorOverride | null {
    const data = this.getStore();
    return data.overrides[processorId] ?? null;
  }

  /** 设置指定处理器的覆盖配置 */
  setProcessorOverride(processorId: string, override: FileProcessorOverride): void {
    const data = this.getStore();
    data.overrides[processorId] = override;
    this.saveStore(data);
  }

  /** 更新指定处理器的 API Keys */
  updateApiKeys(processorId: string, apiKeys: string[]): void {
    const data = this.getStore();
    const existing = data.overrides[processorId] ?? {};
    data.overrides[processorId] = { ...existing, apiKeys };
    this.saveStore(data);
  }

  /** 更新指定处理器的能力覆盖（apiHost/modelId） */
  updateCapabilityOverride(processorId: string, feature: string, override: FileProcessorCapabilityOverride): void {
    const data = this.getStore();
    const existing = data.overrides[processorId] ?? {};
    const capabilities = { ...(existing.capabilities ?? {}), [feature]: override };
    data.overrides[processorId] = { ...existing, capabilities };
    this.saveStore(data);
  }

  /** 更新指定处理器的选项（如 languages） */
  updateOptions(processorId: string, options: Record<string, unknown>): void {
    const data = this.getStore();
    const existing = data.overrides[processorId] ?? {};
    data.overrides[processorId] = { ...existing, options };
    this.saveStore(data);
  }
}

export const AIFileProcessorStore = new AIFileProcessorStoreClass();