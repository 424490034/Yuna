import { isStatFolder } from '../../node/utils';
import { QuickOpenListModel } from '../../nodeServer/store/systemFile/quickOpenList';
import { videoFileVerify } from '../videoFile';

export async function quickVideo(filePath: string) {
  // info 判断是否为文件夹
  const isFolder = isStatFolder(filePath);

  if (isFolder) {
    // info 获取该文件下所有文件
  } else {
    // info 获取当前文件是否为视频
    // info 判断是否为视频
    const videoType = await videoFileVerify(filePath);
    if (videoType) {
      // info 进行数据埋点
      QuickOpenListModel.add(videoType);
      return videoType;
    }
  }
}
