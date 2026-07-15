import { store } from '../basicsModel';
import type { StoreStorageKey } from '../../../../consts';

// 文件处理器记录接口
export interface FileProcessorRecord {
  processorId: string;
  feature: string;
  isDefault: number;
  configJson: string;
  createdAt: string;
  updatedAt: string;
}

const STORE_KEY = 'ai_file_processor' as unknown as StoreStorageKey;

/**
 * 文件处理器配置存储
 * 管理 OCR 处理器列表、默认处理器、API Key 等配置
 */
class AIFileProcessorStoreClass {
  // 获取所有处理器配置
  getAllProcessors(): FileProcessorRecord[] {
    return (store.get(STORE_KEY) as FileProcessorRecord[]) ?? [];
  }

  // 按 feature 获取默认处理器
  getDefaultProcessor(feature: string): FileProcessorRecord | null {
    const all = this.getAllProcessors();
    return all.find((p) => p.feature === feature && p.isDefault === 1) ?? null;
  }

  // 设置默认处理器
  setDefaultProcessor(feature: string, processorId: string): void {
    const all = this.getAllProcessors();
    // 先清除该 feature 的所有默认标记
    const updated = all.map((p) => {
      if (p.feature === feature) {
        return {
          ...p,
          isDefault: p.processorId === processorId ? 1 : 0,
          updatedAt: new Date().toISOString(),
        };
      }
      return p;
    });
    // 如果不存在则新增
    if (!updated.some((p) => p.processorId === processorId)) {
      updated.push({
        processorId,
        feature,
        isDefault: 1,
        configJson: '{}',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
    store.set(STORE_KEY, updated);
  }

  // 更新处理器配置
  updateProcessorConfig(
    processorId: string,
    config: Record<string, unknown>,
  ): void {
    const all = this.getAllProcessors();
    const idx = all.findIndex((p) => p.processorId === processorId);
    if (idx >= 0) {
      all[idx] = {
        ...all[idx],
        configJson: JSON.stringify(config),
        updatedAt: new Date().toISOString(),
      };
    } else {
      all.push({
        processorId,
        feature: 'image_to_text',
        isDefault: 0,
        configJson: JSON.stringify(config),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
    store.set(STORE_KEY, all);
  }
}

export const AIFileProcessorStore = new AIFileProcessorStoreClass();
