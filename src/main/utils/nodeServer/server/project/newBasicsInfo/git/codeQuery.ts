import { isExistFile, readFileStr } from '../../../../../node/utils';
import { LogicFuncProps } from '../../../../router';

export type ProjectGitCodeInfoRequest = {
  filePath: string;
};

export type ProjectGitCodeInfoResponse = {
  file: string;
};

type ProjectGitCodeInfoPackageProps = LogicFuncProps<
  ProjectGitCodeInfoResponse,
  ProjectGitCodeInfoRequest
>;

export default async function (
  requestData: ProjectGitCodeInfoPackageProps,
): Promise<ProjectGitCodeInfoResponse> {
  const {
    requestBody: {
      body: { filePath },
    },
  } = requestData;

  const isHave = isExistFile(filePath);

  if (isHave) {
    const fileStr = await readFileStr(filePath);

    return {
      file: fileStr,
    };
  }
  throw '文件路径不存在';
}
