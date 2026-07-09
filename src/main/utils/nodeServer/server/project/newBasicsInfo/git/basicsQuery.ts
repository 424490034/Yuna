import {
  getBranchInfo,
  getCurrentBranchStatus,
  getTotalCommitCountForBranches,
} from '../../../../../git';
import { getGitRepositorySize } from '../../../../../git/gitRepositorySize';
import { LogicFuncProps } from '../../../../router';
import { BasicsProject } from '../../../../store/project/basicsProject';
import { StoreCacheManager } from '../../../../utils/cacheStore';

export type ProjectGitBasicsInfoRequest = {
  id: number;
};

export type ProjectGitBasicsInfoResponse = {
  nowBranch?: string;
  localBranches?: string[];
  remoteBranches?: string[];
  commitTotal?: number;
  gitSize?: string;
};

type ProjectGitBasicsInfoPackageProps = LogicFuncProps<
  ProjectGitBasicsInfoResponse,
  ProjectGitBasicsInfoRequest
>;

export default async function (
  requestData: ProjectGitBasicsInfoPackageProps,
): Promise<ProjectGitBasicsInfoResponse> {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(id);

  if (detail) {
    // info 生成缓存键
    const cacheId = `git-basics-info-${id}-${detail.projectLocalPath}`;

    // info 尝试从缓存获取数据
    const cachedResult =
      await StoreCacheManager.getCachedData<ProjectGitBasicsInfoResponse>(
        cacheId,
      );
    if (cachedResult) {
      return cachedResult;
    }

    // info 并行执行所有Git操作以提高性能
    const [branchInfo, branchStatus, gitSize] = await Promise.all([
      getBranchInfo(detail.projectLocalPath),
      getCurrentBranchStatus(detail.projectLocalPath),
      getGitRepositorySize(detail.projectLocalPath),
    ]);

    const { localBranches, remoteBranches } = branchInfo || {};

    // info 获取总提交数（需要等待分支状态获取完成）
    const commitTotal = await getTotalCommitCountForBranches(
      detail.projectLocalPath,
      [branchStatus?.tracking as string],
    );

    const result: ProjectGitBasicsInfoResponse = {
      // info git相关
      nowBranch: branchStatus?.current as string,
      localBranches,
      remoteBranches,
      commitTotal,
      gitSize,
    };

    // info 缓存结果，设置3分钟缓存时间
    await StoreCacheManager.cacheData(cacheId, result, 3 * 60 * 1000);

    return result;
  } else {
    throw '未查询到详细项目';
  }
}
