import { LogicFuncProps } from '../../../router';
import { FileGenerator } from './services/fileGenerator';
import { ConfigService } from './services/configService';
import { resolveAiKKWorkspaceDir } from './services/workspaceResolver';

export type FilesExistingRequest = {
  targetDir?: string;
};

type FilesExistingProps = LogicFuncProps<string[], FilesExistingRequest>;

/** 获取已存在的人设文件列表 */
export default async function (requestData: FilesExistingProps) {
  const {
    requestBody: { body },
  } = requestData;

  /* 未显式指定目录时，默认解析当前配置对应的 OpenClaw workspace（与写入目录一致） */
  const targetDir =
    body.targetDir ||
    (await resolveAiKKWorkspaceDir(ConfigService.getInstance().getConfig()));

  return FileGenerator.getExistingFiles(targetDir);
}
