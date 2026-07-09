import { StoreStorageKey } from '../../../../consts';
import {
  ElectronControlKey,
  ElectronControlType,
} from '../../types/electron/control';
import { assignIfNotExists } from '../../utils/assignIfNotExists';
import { ListModel } from '../listModel';

class ElectronControlModelClass extends ListModel {
  modelKey = StoreStorageKey.ElectronControlStore;

  // info 初始化配置项配置
  public init() {
    const config = this.getElectronControl();

    // info 不存在默认数据 默认生成
    if (!config) {
      const initData: ElectronControlType = {
        isOpenVideoWallPaper: false,
        isOpenAppShortcut: true,
        isOpenGameMode: false,
        isTraceEnabled: false,
        createTime: +new Date(),
      };

      this.updateElectronControlStore(initData);
    } else {
      const isOpenAppShortcut =
        config.isOpenAppShortcut === undefined
          ? true
          : config.isOpenAppShortcut;

      const isOpenGameMode =
        config.isOpenGameMode === undefined
          ? false
          : config.isOpenGameMode;

      const isTraceEnabled =
        config.isTraceEnabled === undefined ? false : config.isTraceEnabled;

      // info 检查对应参数是否存在
      this.updateElectronControlStore(
        assignIfNotExists(
          {
            isOpenAppShortcut,
            isOpenGameMode,
            isTraceEnabled,
            updateTime: +new Date(),
          },
          config,
        ),
      );
    }

    return;
  }

  // info 修改配置项相关配置
  public query(data?: ElectronControlKey) {
    const config = this.getElectronControl();

    return data ? config[data] : config;
  }

  // info 修改配置项相关配置
  public update(data: Partial<ElectronControlType>) {
    const config = this.getElectronControl();

    const newConfig = {
      ...config,
      ...data,
      updateTime: +new Date(),
    } as ElectronControlType;

    this.updateElectronControlStore(newConfig);
  }

  // info 获取配置项数据 判断是否已存在
  public async queryIsFormat(): Promise<boolean> {
    const control = this.getElectronControl();

    const keys = Object.keys(control);

    // info 判断是否存在配置项数据
    return keys.length >= 3;
  }

  //info 全量更新配置项任务
  private updateElectronControlStore(projectDatas: ElectronControlType) {
    const { modelKey } = this;

    this.setStore<ElectronControlType>(modelKey, projectDatas);
  }

  // info 获取所有配置项任务
  private getElectronControl(): ElectronControlType {
    const { modelKey } = this;

    return (
      this.getStore<ElectronControlType>(modelKey) ||
      ({} as ElectronControlType)
    );
  }
}

// info 默认导出单例模式
export const ElectronControlModel = new ElectronControlModelClass();
