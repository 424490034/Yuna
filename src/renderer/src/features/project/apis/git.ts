import {
  ProjectGitBasicsInfoRequest,
  ProjectGitBasicsInfoResponse,
} from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/git/basicsQuery';
import {
  ProjectGitCodeInfoRequest,
  ProjectGitCodeInfoResponse,
} from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/git/codeQuery';
import {
  ProjectGitCommitDiffRequest,
  ProjectGitCommitDiffResponse,
} from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/git/commitDiffQuery';
import {
  ProjectCommitInfoRequest,
  ProjectCommitInfoResponse,
} from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/git/commitsQuery';
import {
  ProjectGitCommitsStatRequest,
  ProjectGitCommitsStatResponse,
} from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/git/commitsStat';
import {
  ProjectGitFileInfoRequest,
  ProjectGitFileInfoResponse,
} from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/git/fileQuery';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 查询项目对应git基础信息
export const useProjectGitInfo = (projectId?: number) =>
  useRequest<ProjectGitBasicsInfoResponse, ProjectGitBasicsInfoRequest>(
    {
      url: NodeIPCServerUrl.ProjectGitBasicsQuery,
      method: 'post',
      data: {
        id: projectId as number,
      },
    },
    {
      manual: !projectId,
    }
  );

// info 查询项目对应git基础信息
export const useProjectGitFileInfo = (projectId: number) =>
  useRequest<ProjectGitFileInfoResponse, ProjectGitFileInfoRequest>(
    {
      url: NodeIPCServerUrl.ProjectGitFileQuery,
      method: 'post',
      data: {
        id: projectId,
      },
    },
    {
      manual: true,
    }
  );

// info 查询项目对应git commit 信息
export const useProjectCommitInfo = (projectId: number, branch?: string) =>
  useRequest<ProjectCommitInfoResponse, ProjectCommitInfoRequest>(
    {
      url: NodeIPCServerUrl.ProjectGitCommitsQuery,
      method: 'post',
      data: {
        id: projectId,
        branch: {
          branch,
        },
      },
    },
    {
      manual: true,
    }
  );

// info 查询项目指定hash的文件修改记录
export const useProjectCommitDiffInfo = () =>
  useRequest<ProjectGitCommitDiffResponse, ProjectGitCommitDiffRequest>(
    {
      url: NodeIPCServerUrl.ProjectGitCommitDiffQuery,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 查询项目指定文件内容
export const useProjectFileCodeInfo = () =>
  useRequest<ProjectGitCodeInfoResponse, ProjectGitCodeInfoRequest>(
    {
      url: NodeIPCServerUrl.ProjectGitFileCodeQuery,
      method: 'post',
    },
    {
      manual: true,
    }
  );

// info 查询项目提交统计
export const useProjectCommitStatInfo = () =>
  useRequest<ProjectGitCommitsStatResponse, ProjectGitCommitsStatRequest>(
    {
      url: NodeIPCServerUrl.ProjectGitCommitsStat,
      method: 'post',
    },
    {
      manual: true,
    }
  );
