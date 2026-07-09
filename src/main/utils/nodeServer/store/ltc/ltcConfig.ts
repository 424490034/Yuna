import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import { LTCFormat, LTCMergeMode } from '../../../ltc';

// LTC配置类型（不包含 input 字段）
export type LTCConfigType = {
  outputFile?: string;
  downloadOnly?: boolean;
  format?: LTCFormat;
  mergeMode?: LTCMergeMode;
  fileName?: string;
  createTime?: number;
  updateTime?: number;
};

class LTCConfigModelClass extends ListModel {
  modelKey = StoreStorageKey.LTCConfigStore;

  constructor() {
    super();
    this.init();
  }

  // 初始化配置，设置默认值
  public init() {
    const config = this.getLTCConfigStore();

    if (!config) {
      const initData: LTCConfigType = {
        downloadOnly: false,
        format: 'srt', // 与工具默认保持一致
        mergeMode: 1,
        createTime: +new Date(),
        updateTime: +new Date(),
      };
      this.updateLTCConfigStore(initData);
    }
  }

  // 查询当前配置（不包含 input）
  public query(): LTCConfigType {
    return this.getLTCConfigStore();
  }

  // 全量更新（部分字段更新）
  public update(partial: Partial<LTCConfigType>) {
    const current = this.getLTCConfigStore();
    this.updateLTCConfigStore({
      ...current,
      ...partial,
      updateTime: +new Date(),
    });
  }

  // 重置为默认配置（保留输出目录与文件名可选）
  public reset(keepOutputPath = false) {
    const current = this.getLTCConfigStore();
    const base: LTCConfigType = {
      downloadOnly: false,
      format: 'srt',
      mergeMode: 1,
      createTime: current.createTime || +new Date(),
      updateTime: +new Date(),
    };

    if (keepOutputPath) {
      base.outputFile = current.outputFile;
      base.fileName = current.fileName;
    }

    this.updateLTCConfigStore(base);
  }

  // 内部：更新存储
  private updateLTCConfigStore(projectDatas: LTCConfigType) {
    const { modelKey } = this;
    this.setStore<LTCConfigType>(modelKey, projectDatas);
  }

  // 内部：获取存储
  private getLTCConfigStore(): LTCConfigType {
    const { modelKey } = this;
    return this.getStore<LTCConfigType>(modelKey) || ({} as LTCConfigType);
  }
}

export const LTCConfigModel = new LTCConfigModelClass();
