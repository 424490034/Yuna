import { DesktopPlayKeys } from '../../../../../renderer/src/features/videoDesktop/consts/desktopPlay';
import { DesktopPlayPattern } from '../../../../../renderer/src/features/videoDesktop/consts/desktopPlayPattern';
import { StoreStorageKey } from '../../../../consts';
import { DesktopVideoPlayControlType } from '../../types/desktopWallpaper/desktopVideoPlayControl';
import { assignIfNotExists } from '../../utils/assignIfNotExists';
import { ListModel } from '../listModel';

class DesktopVideoPlayControlClass extends ListModel {
  modelKey = StoreStorageKey.WallpaperPlayControl;

  constructor() {
    super();
    this.init();
  }
  // info 查询乐享壁纸相关配置
  public query(): DesktopVideoPlayControlType {
    return this.getDesktopVideoPlayControl() as DesktopVideoPlayControlType;
  }

  // info 初始化乐享壁纸全局配置
  public init() {
    const config = this.getDesktopVideoPlayControl();

    // info 不存在默认数据 默认生成
    if (!config) {
      const initData: DesktopVideoPlayControlType = {
        playPattern: DesktopPlayPattern.Cycle,
        playVolume: 100,
        playStatus: DesktopPlayKeys.Play,
        createTime: +new Date(),
        quickLock: false,
        wallpaperAssignPlay: {},
        wallpaperPlayerListPattern: 'initPlayer',
      };

      this.updateDesktopVideoPlayControlStore(initData);
    } else {
      // info 检查终端对应参数是否存在
      const playVolume = !config.playVolume ? 100 : undefined;

      const playPattern = !config.playPattern
        ? DesktopPlayPattern.Cycle
        : undefined;

      const quickLock = config.quickLock === undefined ? false : undefined;

      const playStatus = DesktopPlayKeys.Play;

      const wallpaperPlayerListPattern = config?.wallpaperPlayerListPattern
        ? config.wallpaperPlayerListPattern
        : 'initPlayer';

      const wallpaperAssignPlay =
        config.wallpaperAssignPlay === undefined ? {} : undefined;

      this.updateDesktopVideoPlayControlStore(
        assignIfNotExists(
          {
            wallpaperPlayerListPattern,
            playVolume,
            playPattern,
            playStatus,
            quickLock,
            wallpaperAssignPlay,
          } as DesktopVideoPlayControlType,
          config,
        ),
      );
    }

    return;
  }

  // info 修改乐享壁纸相关配置
  public update(data: Partial<DesktopVideoPlayControlType>) {
    const config = this.getDesktopVideoPlayControl();

    const newConfig = {
      ...config,
      ...data,
      updateTime: +new Date(),
    } as DesktopVideoPlayControlType;

    this.updateDesktopVideoPlayControlStore(newConfig);
  }

  private updateDesktopVideoPlayControlStore(
    playControl: DesktopVideoPlayControlType,
  ) {
    const { modelKey } = this;

    this.setStore<DesktopVideoPlayControlType>(modelKey, playControl);
  }

  private getDesktopVideoPlayControl(): DesktopVideoPlayControlType {
    const { modelKey } = this;

    return (
      this.getStore<DesktopVideoPlayControlType>(modelKey) ||
      ({} as DesktopVideoPlayControlType)
    );
  }
}

export const DesktopVideoPlayControl = new DesktopVideoPlayControlClass();
