import { LogicFuncProps } from '../../../router';
import type { AIKKConfig, WriteResult } from '../../../types/ai/aikkTypes';
import { FileGenerator } from './services/fileGenerator';

export type FilesGenerateRequest = AIKKConfig & {
  overwrite?: boolean;
  backup?: boolean;
};

type FilesGenerateProps = LogicFuncProps<WriteResult, FilesGenerateRequest>;

/** 生成并写入人设文件 */
export default async function (requestData: FilesGenerateProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { overwrite, backup, ...config } = body;

  return FileGenerator.writeFiles(config, { overwrite, backup });
}
