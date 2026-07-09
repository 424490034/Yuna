import { isStatFolder } from '../../node/utils';
import { QuickOpenListModel } from '../../nodeServer/store/systemFile/quickOpenList';
import { videoFileVerify } from '../videoFile';

export async function quickAudio(filePath: string) {
  // info 判断是否为文件夹
  const isFolder = isStatFolder(filePath);

  if (isFolder) {
    // info 获取该文件下所有文件
  } else {
    // info 获取当前文件是否为音频
    // info 判断是否为音频
    const audioType = await videoFileVerify(filePath, true);
    if (audioType) {
      // info 进行数据埋点
      QuickOpenListModel.add(audioType);
      return audioType;
    }
  }
}
