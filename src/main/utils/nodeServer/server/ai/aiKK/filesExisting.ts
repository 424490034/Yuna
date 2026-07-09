import { LogicFuncProps } from '../../../router';
import { FileGenerator } from './services/fileGenerator';

export type FilesExistingRequest = {
  targetDir?: string;
};

type FilesExistingProps = LogicFuncProps<string[], FilesExistingRequest>;

/** 获取已存在的人设文件列表 */
export default async function (requestData: FilesExistingProps) {
  const {
    requestBody: { body },
  } = requestData;

  return FileGenerator.getExistingFiles(body.targetDir);
}
