import { StoreStorageKey } from '../../../../../consts';
import { VideoTaskConfig } from '../../../types/video';
import { ListModel } from '../../listModel';
import { TaskListModel } from './taskList';
import { VideoTaskStatus } from '../../../types/video/taskStatus';

class VideoTaskConfigModelClass extends ListModel {
  modelKey = StoreStorageKey.VideoTaskConfigStore;

  constructor() {
    super();
    this.init();
  }

  // info 初始化视频转码配置
  public init() {
    const config = this.getVideoTaskConfig();

    // info 不存在默认数据 默认生成
    if (!config) {
      const initData: VideoTaskConfig = {
        autoFormat: false,
        formating: false,
        createTime: +new Date(),
      };

      this.updateVideoTaskConfigStore(initData);
    }

    return;
  }

  // info 查询视频转码相关配置
  public async query(): Promise<VideoTaskConfig> {
    // info 转换状态因为ffmpeg有时会异常终止
    // info 需要检查是否存在进行中的任务
    const list = await TaskListModel.queryAll(VideoTaskStatus.Formating);

    if (list.length === 0) {
      this.update({
        formating: false,
      });
    }

    return this.getVideoTaskConfig() as VideoTaskConfig;
  }

  // info 修改转码相关配置
  public update(data: Partial<VideoTaskConfig>) {
    const config = this.getVideoTaskConfig();

    const newConfig = {
      ...config,
      ...data,
      updateTime: +new Date(),
    } as VideoTaskConfig;

    this.updateVideoTaskConfigStore(newConfig);
  }

  //info 全量更新转码任务
  private updateVideoTaskConfigStore(projectDatas: VideoTaskConfig) {
    const { modelKey } = this;

    this.setStore<VideoTaskConfig>(modelKey, projectDatas);
  }

  // info 获取所有转码任务
  private getVideoTaskConfig(): VideoTaskConfig | undefined {
    const { modelKey } = this;

    return this.getStore<VideoTaskConfig>(modelKey);
  }
}

// info 默认导出单例模式
export const VideoTaskConfigModel = new VideoTaskConfigModelClass();
