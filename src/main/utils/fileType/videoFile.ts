import { SystemFile } from '../../consts/fileType';
import { SystemVideoFormatList } from '../../consts/fileType/video';
import { SystemFileKeys } from '../../consts/fileType/type';
import { SystemAudioFormatList } from '../../consts/fileType/audio';

export async function videoFileVerify(
  filePath: string,
  isAudio?: boolean
): Promise<SystemFile | false> {
  const ext = filePath.slice(filePath.lastIndexOf('.') + 1);

  if (isAudio) {
    const isAudio =
      SystemAudioFormatList.filter((item) => item === ext).length > 0;

    if (isAudio) {
      return {
        type: SystemFileKeys.Audio,
        path: filePath,
        isHave: true,
      };
    }
  }
  const isVideo =
    SystemVideoFormatList.filter((item) => item === ext).length > 0;

  if (isVideo) {
    return {
      type: SystemFileKeys.Video,
      path: filePath,
      isHave: true,
    };
  }

  return false;
}
