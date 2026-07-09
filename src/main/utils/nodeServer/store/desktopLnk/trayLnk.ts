import { DesktopLnk } from '.';
import { StoreStorageKey } from '../../../../consts';
import { getDesktopShortcuts, getDeskLnkList } from '../../../desktopLnk';
import { DesktopTrayLnkModel, LnkFiles } from '../../types/desktopLnk';
import { ListModel } from '../listModel';

class DesktopTrayLnkClass extends ListModel {
  modelKey = StoreStorageKey.WindowDesktopTrayLnkStore;
  private initPromise: Promise<void> | null = null;

  async init() {
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      try {
        // 获取最新桌面lnk文件列表
        const currentLnkFiles = (await getDeskLnkList()) || [];
        // 获取缓存中的lnk文件列表
        const { lnkFiles: cachedLnkFiles = [] } = this.getDesktopTrayLnk();
        const cachedLnkPaths = cachedLnkFiles.map((item) => item.lnkPath);

        // 比较两者是否一致
        const isSame =
          currentLnkFiles.length === cachedLnkPaths.length &&
          currentLnkFiles
            .sort()
            .every((path, index) => path === cachedLnkPaths.sort()[index]);

        if (isSame) {
          return;
        }

        const list = (await getDesktopShortcuts()).lnkFiles || [];

        DesktopLnk.init(list);

        this.updateDesktopTrayLnkStore({
          createTime: +new Date(),
          updateTime: +new Date(),
          lnkFiles: list,
        });
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  async get(id: string) {
    const { lnkFiles = [] } = this.getDesktopTrayLnk();

    return lnkFiles.find((res) => res.id === id);
  }

  // info 查询托盘图标相关配置
  public async queryAll(): Promise<LnkFiles[]> {
    const { lnkFiles } = this.getDesktopTrayLnk();

    if (!lnkFiles) {
      await this.init();
      return await this.queryAll();
    }
    return lnkFiles;
  }

  //info 全量更新所有托盘图标缓存数据
  private updateDesktopTrayLnkStore(
    projectDatas: Partial<DesktopTrayLnkModel>,
  ) {
    const { modelKey } = this;

    const data = this.getDesktopTrayLnk() || {};

    this.setStore<DesktopTrayLnkModel>(modelKey, {
      updateTime: +new Date(),
      ...data,
      ...projectDatas,
    });
  }

  // info 获取所有托盘图标缓存数据
  private getDesktopTrayLnk(): DesktopTrayLnkModel {
    const { modelKey } = this;

    return (
      this.getStore<DesktopTrayLnkModel>(modelKey) ||
      ({} as DesktopTrayLnkModel)
    );
  }
}

export const DesktopTrayLnk = new DesktopTrayLnkClass();
