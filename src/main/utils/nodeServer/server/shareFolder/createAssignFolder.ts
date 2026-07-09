import path from 'path';
import { errorLogger } from '../../../logger';
import { mkdirFolder } from '../../../node/utils';
import { LogicFuncProps } from '../../router';
import { getShareFolderPhysicalPath } from '../../utils/staticResourceHost';

export type CreateAssignShareFolderRequest = {
  folderName: string;
  baseUrl: string;
};

type CreateAssignTaskListProps = LogicFuncProps<
  void,
  CreateAssignShareFolderRequest
>;

export default async function (requestData: CreateAssignTaskListProps) {
  const {
    requestBody: {
      body: { baseUrl, folderName },
    },
  } = requestData;
  try {
    // 解码 baseUrl（前端可能传入 URL-encoded 的中文路径）
    let decodedBaseUrl: string;
    try {
      decodedBaseUrl = decodeURIComponent(baseUrl);
    } catch {
      decodedBaseUrl = baseUrl;
    }

    // 从注册表查找物理路径映射
    const physicalDir = getShareFolderPhysicalPath(decodedBaseUrl);
    if (!physicalDir) {
      throw new Error(`无法解析路径: ${decodedBaseUrl}`);
    }

    const targetPath = path.join(physicalDir, folderName);

    // 可选：进一步规范化路径（处理 ..、. 等）
    const normalizedPath = path.normalize(targetPath);
    mkdirFolder(normalizedPath);
    return 'success';
  } catch (e) {
    errorLogger.error(e);
    throw '后台错误';
  }
}
