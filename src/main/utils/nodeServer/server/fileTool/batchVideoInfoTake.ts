// info 视频文件详情获取
import { isExistFile } from '../../../node/utils';
import {
  BasicsVideoFileInfo,
  getBasicsFileInfo,
} from '../../../node/VideoBasicsGet';
import { LogicFuncProps } from '../../router';

export type BatchVideoInfoTakeRequest = {
  filePaths: string[]; // info 文件路径
  needCover?: boolean;
};

export type BatchVideoInfoTakeResponse = BasicsVideoFileInfo[];

type BatchVideoInfoTakeProps = LogicFuncProps<
  BatchVideoInfoTakeResponse,
  BatchVideoInfoTakeRequest
>;

export default async function (requestData: BatchVideoInfoTakeProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { filePaths, needCover = false } = body;

  const results = await Promise.all(
    filePaths.map(async (item: string) => {
      const isHave = isExistFile(item);
      if (!isHave) {
        return;
      }
      const info = await getBasicsFileInfo(item, needCover);
      return info;
    }),
  );

  return results;
}
