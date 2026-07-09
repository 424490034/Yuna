// info 路径是否为文件夹
import { isExistFile, isStatFile, isStatFolder } from '../../../node/utils';
import { LogicFuncProps } from '../../router';

export type FolderVerifyRequest = {
  folderPath: string; // info 文件夹路径
  type?: 'folder' | 'file' | 'have'; // info 判断文件还是文件夹 或是 是否存在
};

export type FolderVerifyResponse = {
  result: boolean;
};

type FolderVerifyProps = LogicFuncProps<
  FolderVerifyResponse,
  FolderVerifyRequest
>;

export default async function (requestData: FolderVerifyProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { type = 'folder', folderPath } = body;
  // info 文件是否存在
  if (type === 'have') {
    return {
      result: isExistFile(folderPath),
    };
  }

  // info 存在且为文件
  if (type === 'file') {
    return {
      result: isStatFile(folderPath),
    };
  }

  // info 存在且为文件夹
  return {
    result: isStatFolder(folderPath),
  };
}
