import { StoreStorageKey } from '../../../../../consts';
import {
  VideoFormatProgress,
  VideoTask,
  VideoTaskFormat,
} from '../../../types/video';
import { TaskListModel } from '../task/taskList';
import { ListModel } from '../../listModel';
import { VideoTaskStatus } from '../../../types/video/taskStatus';

class FormatControlModelClass extends ListModel {
  modelKey = StoreStorageKey.VideoFormatPregoressStore;

  // info 获取转码数据 判断是否已存在

  public async queryIsFormat(): Promise<boolean> {
    const control = this.getFormatControl();

    const keys = Object.keys(control);

    // info 判断是否存在转码数据
    return keys.length >= 3;
  }

  // info 进行视频转码
  public async addFormat(videoFormat: VideoTask) {
    const control = this.getFormatControl();

    const data: VideoFormatProgress = {
      ...control,
      [videoFormat.id]: {
        ...videoFormat,
        progress: 0,
        status: VideoTaskStatus.Formating,
      },
      createTime: +new Date(),
    } as VideoTaskFormat;

    this.updateFormatControlStore(data);

    return;
  }

  // info 视频转码进度修改
  public updateFormatProgress(id: string, progress: number) {
    const control = this.getFormatControl();
    if (control[id]) {
      const newControl = {
        ...control,
        [id]: {
          ...control[id],
          progress,
        },
        updateTime: +new Date(),
      };

      this.updateFormatControlStore(newControl as VideoFormatProgress);
    }
  }

  // info 获取转码进度
  public getFormatProgress(id: string): number {
    const control = this.getFormatControl();
    if (control?.[id]) {
      return control?.[id]?.progress;
    } else {
      return 0;
    }
  }

  // info 关闭软件 - 默认清除缓存数据
  public clearFormatControl() {
    this.updateFormatControlStore({});
  }

  // info 转码完成-进行数据移除
  public async removeFormatProgress(
    id: string,
    status: VideoTaskStatus = VideoTaskStatus.Done
  ) {
    await TaskListModel.updateStatus(id, status);
    const control = this.getFormatControl();
    if (control[id]) {
      delete control[id];

      this.updateFormatControlStore(control);
    }
  }

  // info 转码错误-进行移除和状态修改
  public async formatProgressError(id: string) {
    await this.removeFormatProgress(id, VideoTaskStatus.Error);
  }

  // info 转码开始-进行移除和状态修改
  public startFormatProgress(id: string) {
    TaskListModel.updateStatus(id, VideoTaskStatus.Formating);
    this.updateFormatProgress(id, 0);
  }

  //info 全量更新转码任务
  private updateFormatControlStore(projectDatas: VideoFormatProgress) {
    const { modelKey } = this;

    this.setStore<VideoFormatProgress>(modelKey, projectDatas);
  }

  // info 获取所有转码任务
  private getFormatControl(): VideoFormatProgress {
    const { modelKey } = this;

    return (
      this.getStore<VideoFormatProgress>(modelKey) || ({} as VideoTaskFormat)
    );
  }
}

// info 默认导出单例模式
export const FormatControlModel = new FormatControlModelClass();
