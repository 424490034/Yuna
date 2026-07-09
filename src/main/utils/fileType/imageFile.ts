import { SystemFile } from '../../consts/fileType';
import { SystemImageFormatList } from '../../consts/fileType/image';
import { SystemFileKeys } from '../../consts/fileType/type';

export async function imageFileVerify(
  filePath: string
): Promise<SystemFile | false> {
  const ext = filePath.slice(filePath.lastIndexOf('.') + 1);

  const isImage =
    SystemImageFormatList.filter((item) => item === ext).length > 0;

  if (isImage) {
    return {
      type: SystemFileKeys.Image,
      path: filePath,
      isHave: true,
    };
  }

  return false;
}
