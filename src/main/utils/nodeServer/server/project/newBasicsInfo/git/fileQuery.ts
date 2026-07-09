import {
  CommitList,
  getSimpleGitLatestCommit,
} from '../../../../../git/gitCommit';
import {
  FileInfo,
  getLatestCommitMessages,
} from '../../../../../git/gitFileAndMessage';
import { LogicFuncProps } from '../../../../router';
import { BasicsProject } from '../../../../store/project/basicsProject';
import { StoreCacheManager } from '../../../../utils/cacheStore';

export type ProjectGitFileInfoRequest = {
  id: number;
  childFilePath?: string;
  noCache?: boolean;
};

export type ProjectGitFileInfoResponse = {
  gitFile?: FileInfo[];
  newestCommit: CommitList[];
};

type ProjectGitFileInfoPackageProps = LogicFuncProps<
  ProjectGitFileInfoResponse,
  ProjectGitFileInfoRequest
>;

export default async function (
  requestData: ProjectGitFileInfoPackageProps,
): Promise<ProjectGitFileInfoResponse> {
  const {
    requestBody: {
      body: { id, childFilePath, noCache = false },
    },
  } = requestData;

  const cacheId = `project_file_${id}`;

  const cacheData =
    StoreCacheManager.getCachedData<ProjectGitFileInfoResponse>(cacheId);

  if (cacheData && !noCache && !childFilePath) {
    return cacheData;
  }

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(id);

  if (detail) {
    const lastData = await getSimpleGitLatestCommit(detail.projectLocalPath);
    // info 获取分支文件
    const gitFile = await getLatestCommitMessages(
      detail.projectLocalPath,
      childFilePath,
    );

    const result = {
      gitFile,
      newestCommit: [lastData],
    };
    StoreCacheManager.cacheData(cacheId, result);
    return result;
  } else {
    throw '未查询到详细项目';
  }
}
