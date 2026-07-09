import { StoreStorageKey } from '../../../../consts';
import {
  WallpaperAttachConfigType,
  DefaultWallpaperAttachConfig,
} from '../../types/desktopWallpaper/wallpaperAttachConfig';
import { assignIfNotExists } from '../../utils/assignIfNotExists';
import { ListModel } from '../listModel';

class WallpaperAttachConfigStoreClass extends ListModel {
  // info 存储键
  modelKey = StoreStorageKey.WallpaperAttachConfig;

  constructor() {
    super();
    this.init();
  }

  // info 初始化壁纸窗口附加配置
  public init(): void {
    const config = this.getAttachConfig();

    if (!config) {
      this.updateAttachConfigStore({
        ...DefaultWallpaperAttachConfig,
        createTime: +new Date(),
      });
    } else {
      this.updateAttachConfigStore(
        assignIfNotExists(
          {
            ...DefaultWallpaperAttachConfig,
            updateTime: +new Date(),
          },
          config,
        ),
      );
    }
  }

  // info 查询壁纸窗口附加配置
  public query(): WallpaperAttachConfigType {
    return this.getAttachConfig() as WallpaperAttachConfigType;
  }

  // info 编辑壁纸窗口附加配置
  public edit(data: Partial<WallpaperAttachConfigType>): WallpaperAttachConfigType {
    const config = this.getAttachConfig();
    const newConfig = {
      ...config,
      ...data,
      updateTime: +new Date(),
    } as WallpaperAttachConfigType;
    this.updateAttachConfigStore(newConfig);
    return newConfig;
  }

  // info 更新存储
  private updateAttachConfigStore(config: WallpaperAttachConfigType): void {
    this.setStore<WallpaperAttachConfigType>(this.modelKey, config);
  }

  // info 读取存储
  private getAttachConfig(): WallpaperAttachConfigType | null {
    return this.getStore<WallpaperAttachConfigType>(this.modelKey) || null;
  }
}

export const WallpaperAttachConfigStore = new WallpaperAttachConfigStoreClass();
