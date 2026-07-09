import { isDevelopment } from '../../../../../config/config';
import { StoreStorageKey } from '../../../../../consts';
import { isExistFile, unlinkFile } from '../../../../node/utils';
import { VideoFileInfo } from '../../../../node/videoInfoGet';
import { VideoInfoCacheType } from '../../../types/video/videoInfoCache';
import { ListModel } from '../../listModel';

class VideoInfoCacheClass extends ListModel {
  modelKey = StoreStorageKey.VideoInfoCacheStore;

  // info 清理所有超过5天的缓存数据
  public clearAllTimeoutData() {
    const allData = this.getVideoInfoCacheStore();

    const currentTime = Date.now();
    const fiveDaysAgo = currentTime - 5 * 24 * 60 * 60 * 1000;

    const newData = {
      ...allData,
    };

    // 遍历对象的每个属性
    for (const key in newData) {
      if (Object.prototype.hasOwnProperty.call(newData, key)) {
        const entry = newData[key];
        if (entry.cacheTime < fiveDaysAgo) {
          // info 如果存在预览图 - 先清理
          const previewCover = entry.data?.previewCover;
          if (previewCover && isExistFile(previewCover)) {
            unlinkFile(previewCover);
          }
          // 如果cacheTime超过5天，则移除该条目
          delete newData[key];
        }
      }
    }

    this.updateVideoInfoCacheStore(newData);
  }

  // info 添加缓存
  public addVideoCache(data: VideoFileInfo) {
    const allData = this.getVideoInfoCacheStore();

    this.updateVideoInfoCacheStore({
      ...allData,
      [data.id]: {
        data: data,
        cacheTime: Date.now(),
      },
    });
  }

  // info 查询是否有缓存数据
  public queryCache(id: string): undefined | VideoFileInfo {
    if (isDevelopment) {
      return;
    }
    const data = this.getVideoInfoCacheStore();

    const cacheData = data[id];
    if (!cacheData) {
      return;
    }

    const { cacheTime, data: videoData } = cacheData;

    const isTimeOut = this.isCacheOlderThanFiveDays(cacheTime);

    if (isTimeOut) {
      return;
    }

    return videoData;
  }

  //info 缓存时长最大为5天
  private isCacheOlderThanFiveDays(timestampMs: number) {
    // 获取当前时间的时间戳（毫秒）
    const currentTimeMs = Date.now();

    // 计算5天前的时间戳（毫秒）
    const fiveDaysAgoMs = currentTimeMs - 5 * 24 * 60 * 60 * 1000;

    // 比较传入的时间戳和5天前的时间戳
    // 如果时间戳比5天前更早，则输出true，否则输出false
    return timestampMs < fiveDaysAgoMs;
  }

  //info 全量更新缓存视频
  private updateVideoInfoCacheStore(projectDatas: VideoInfoCacheType) {
    const { modelKey } = this;

    this.setStore<VideoInfoCacheType>(modelKey, projectDatas);
  }

  // info 获取所有缓存视频数据
  private getVideoInfoCacheStore(): VideoInfoCacheType {
    const { modelKey } = this;

    return (
      this.getStore<VideoInfoCacheType>(modelKey) || ({} as VideoInfoCacheType)
    );
  }
}

// info 默认导出单例模式
export const VideoInfoCacheModel = new VideoInfoCacheClass();
