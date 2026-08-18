import { StoreStorageKey } from '../../../../consts';
import { downloadDesktopLnkIcon } from '../../../desktopLnk';
import { DesktopLnkModel, LnkFiles } from '../../types/desktopLnk';
import { ListModel } from '../listModel';

class DesktopLnkClass extends ListModel {
  modelKey = StoreStorageKey.WindowDesktopLnkStore;

  constructor() {
    super();
  }

  async init(
    lnkFiles: LnkFiles[],
    options?: {
      onProgress?: (p: { done: number; total: number; currentName: string }) => void;
      skipExtract?: boolean;
    },
  ) {
    this.updateDesktopLnkStore({
      createTime: +new Date(),
      loading: true,
    });

    // skipExtract=true 时直接落库（调用方已传入富化数据，避免重复提取图标）
    const list = options?.skipExtract
      ? lnkFiles
      : await downloadDesktopLnkIcon(lnkFiles, options?.onProgress);

    this.updateDesktopLnkStore({
      createTime: +new Date(),
      updateTime: +new Date(),
      lnkFiles: list,
      loading: false,
    });
  }

  async get(id: string) {
    const { lnkFiles = [] } = this.getDesktopLnk();

    return lnkFiles.find((res) => res.id === id);
  }
  // info 查询桌面图标相关配置
  public queryAllSync(): LnkFiles[] {
    return this.getDesktopLnk().lnkFiles;
  }
  // info 查询桌面图标相关配置
  public async queryAll(): Promise<LnkFiles[]> {
    const checkLnkFiles = async (): Promise<LnkFiles[]> => {
      const { lnkFiles, loading } = this.getDesktopLnk();

      if (loading) {
        // 如果 loading 为 true，则等待 1 秒后再次检查
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return checkLnkFiles(); // 递归调用直到 loading 为 false
      } else {
        // loading 为 false，返回 lnkFiles
        return lnkFiles;
      }
    };

    // 开始第一次检查
    return checkLnkFiles();
  }

  //info 全量更新所有桌面图标缓存数据
  private updateDesktopLnkStore(projectDatas: Partial<DesktopLnkModel>) {
    const { modelKey } = this;

    const data = this.getDesktopLnk() || {};

    this.setStore<DesktopLnkModel>(modelKey, {
      updateTime: +new Date(),
      ...data,
      ...projectDatas,
    });
  }

  // info 获取所有桌面图标缓存数据
  private getDesktopLnk(): DesktopLnkModel {
    const { modelKey } = this;

    return this.getStore<DesktopLnkModel>(modelKey) || ({} as DesktopLnkModel);
  }
}

export const DesktopLnk = new DesktopLnkClass();
